const identity = object => ({ name: object.metadata.name, namespace: object.metadata.namespace || '' });
const conditions = object => (object.status?.conditions || []).map(item => ({
  type: item.type, status: item.status, reason: item.reason || '', changedAt: item.lastTransitionTime || null
}));
const truth = (object, type) => object.status?.conditions?.find(item => item.type === type)?.status === 'True';

export function infrastructureMonitor(kubernetes, config, platformNamespace, platformDatabase) {
  let cached;
  let pending;

  async function collect() {
    const errors = [];
    async function list(key, path, map) {
      try {
        const items = [];
        let cursor = '';
        do {
          const query = new URLSearchParams({ limit: '500', ...(cursor && { continue: cursor }) });
          const response = await kubernetes(path + '?' + query);
          if (response.status !== 200) throw new Error('Kubernetes returned HTTP ' + response.status);
          items.push(...response.data.items.map(map));
          cursor = response.data.metadata?.continue;
          if (cursor && items.length >= 10000) {
            errors.push({ source: key, message: 'Results limited to 10,000 resources.' });
            break;
          }
        } while (cursor);
        return items;
      } catch (error) {
        errors.push({ source: key, message: error.message });
        return [];
      }
    }
    async function metric(key, query) {
      if (!config.prometheusUrl) {
        errors.push({ source: key, message: 'Prometheus is not configured.' });
        return [];
      }
      try {
        const url = new URL('/api/v1/query', config.prometheusUrl);
        url.search = new URLSearchParams({ query });
        const response = await fetch(url, { signal: AbortSignal.timeout(6500) });
        const result = await response.json();
        if (!response.ok || result.status !== 'success') throw new Error('Metric query failed.');
        return result.data.result.map(item => ({
          labels: item.metric, value: Number.isFinite(Number(item.value[1])) ? Number(item.value[1]) : null
        }));
      } catch (error) {
        errors.push({ source: key, message: error.message });
        return [];
      }
    }
    const [nodes, namespaces, pods, pvs, pvcs, deployments, statefulsets, daemonsets,
      databases, backups, schedules, stores, services, gateways, routes, certificates, events,
      cpu, memory, volumes, scrapeTargets, version, apiReady] = await Promise.all([
      list('nodes', '/api/v1/nodes', object => ({
        ...identity(object), conditions: conditions(object), ready: truth(object, 'Ready'),
        unschedulable: Boolean(object.spec.unschedulable),
        capacity: object.status.capacity, allocatable: object.status.allocatable,
        version: object.status.nodeInfo?.kubeletVersion, os: object.status.nodeInfo?.osImage,
        roles: Object.keys(object.metadata.labels || {}).filter(key => key.startsWith('node-role.kubernetes.io/'))
          .map(key => key.split('/')[1])
      })),
      list('namespaces', '/api/v1/namespaces', object => ({ ...identity(object), phase: object.status.phase })),
      list('pods', '/api/v1/pods', object => ({
        ...identity(object), node: object.spec.nodeName || '', phase: object.status.phase,
        deleting: Boolean(object.metadata.deletionTimestamp), ready: truth(object, 'Ready'),
        createdAt: object.metadata.creationTimestamp, cluster: object.metadata.labels?.['cnpg.io/cluster'] || null,
        containers: [...(object.status.initContainerStatuses || []), ...(object.status.containerStatuses || [])].map(item => ({
          name: item.name, ready: item.ready, restarts: item.restartCount,
          state: Object.keys(item.state || {})[0] || 'unknown',
          reason: item.state?.waiting?.reason || item.state?.terminated?.reason || '',
          lastExit: item.lastState?.terminated?.reason || ''
        })),
        resources: (object.spec.containers || []).map(item => ({ name: item.name, ...item.resources }))
      })),
      list('persistent volumes', '/api/v1/persistentvolumes', object => ({
        ...identity(object), phase: object.status.phase, capacity: object.spec.capacity?.storage,
        storageClass: object.spec.storageClassName || '', reclaim: object.spec.persistentVolumeReclaimPolicy,
        claim: object.spec.claimRef && object.spec.claimRef.namespace + '/' + object.spec.claimRef.name,
        driver: object.spec.csi?.driver || (object.spec.local ? 'Local' : object.spec.hostPath ? 'HostPath' : 'Other'),
        nodes: object.spec.nodeAffinity?.required?.nodeSelectorTerms?.flatMap(term =>
          term.matchExpressions?.filter(item => item.key === 'kubernetes.io/hostname').flatMap(item => item.values || []) || []) || []
      })),
      list('persistent volume claims', '/api/v1/persistentvolumeclaims', object => ({
        ...identity(object), phase: object.status.phase, requested: object.spec.resources?.requests?.storage,
        capacity: object.status.capacity?.storage, volume: object.spec.volumeName || '',
        storageClass: object.spec.storageClassName || '', accessModes: object.spec.accessModes || []
      })),
      ...['deployments', 'statefulsets', 'daemonsets'].map(resource =>
        list(resource, '/apis/apps/v1/' + resource, object => ({
          ...identity(object), kind: { deployments: 'Deployment', statefulsets: 'StatefulSet', daemonsets: 'DaemonSet' }[resource],
          desired: resource === 'daemonsets'
            ? object.status.desiredNumberScheduled : object.spec.replicas ?? 1,
          ready: object.status.readyReplicas ?? object.status.numberReady ?? 0,
          updated: object.status.updatedReplicas ?? object.status.updatedNumberScheduled ?? 0,
          conditions: conditions(object)
        }))),
      list('PostgreSQL clusters', '/apis/postgresql.cnpg.io/v1/clusters', object => ({
        ...identity(object), desired: object.spec.instances, ready: object.status?.readyInstances ?? 0,
        primary: object.status?.currentPrimary || '', targetPrimary: object.status?.targetPrimary || '',
        phase: object.status?.phase || '', conditions: conditions(object), healthy: truth(object, 'Ready'),
        storage: object.spec.storage?.size, storageClass: object.spec.storage?.storageClass || '',
        synchronous: object.spec.postgresql?.synchronous || null,
        objectStore: object.spec.plugins?.find(item => item.name === 'barman-cloud.cloudnative-pg.io' && item.enabled !== false)
          ?.parameters?.barmanObjectName || null,
        backupServer: object.spec.plugins?.find(item => item.name === 'barman-cloud.cloudnative-pg.io' && item.enabled !== false)
          ?.parameters?.serverName || object.metadata.name,
        recoveryPoint: object.status?.firstRecoverabilityPoint || null
      })),
      list('PostgreSQL backups', '/apis/postgresql.cnpg.io/v1/backups', object => ({
        ...identity(object), cluster: object.spec.cluster?.name || '', method: object.spec.method || 'barmanObjectStore',
        phase: object.status?.phase || 'Pending', startedAt: object.status?.startedAt || null,
        stoppedAt: object.status?.stoppedAt || null, createdAt: object.metadata.creationTimestamp
      })),
      list('backup schedules', '/apis/postgresql.cnpg.io/v1/scheduledbackups', object => ({
        ...identity(object), cluster: object.spec.cluster?.name || '', schedule: object.spec.schedule,
        suspended: Boolean(object.spec.suspend), lastRun: object.status?.lastScheduleTime || null,
        nextRun: object.status?.nextScheduleTime || null
      })),
      list('backup object stores', '/apis/barmancloud.cnpg.io/v1/objectstores', object => ({
        ...identity(object), conditions: conditions(object), retention: object.spec.retentionPolicy || '',
        recoveryWindows: Object.entries(object.status?.serverRecoveryWindow || {}).map(([server, window]) => ({
          server, lastBackup: window.lastSuccessfulBackupTime || null,
          firstRecovery: window.firstRecoverabilityPoint || null
        }))
      })),
      list('services', '/api/v1/services', object => ({
        ...identity(object), type: object.spec.type, address: object.spec.clusterIP || '',
        external: (object.status?.loadBalancer?.ingress || []).map(item => item.ip || item.hostname).join(', '),
        ports: (object.spec.ports || []).map(item => item.port + '/' + item.protocol).join(', ')
      })),
      list('gateways', '/apis/gateway.networking.k8s.io/v1/gateways', object => ({
        ...identity(object), conditions: conditions(object),
        addresses: (object.status?.addresses || []).map(item => item.value),
        listeners: (object.status?.listeners || []).map(item => ({ name: item.name, conditions: conditions({ status: item }) }))
      })),
      list('HTTPS routes', '/apis/gateway.networking.k8s.io/v1/httproutes', object => ({
        ...identity(object), hostnames: object.spec.hostnames || [],
        parents: (object.status?.parents || []).map(item => ({
          name: item.parentRef.name, conditions: conditions({ status: item })
        }))
      })),
      list('certificates', '/apis/cert-manager.io/v1/certificates', object => ({
        ...identity(object), ready: truth(object, 'Ready'), conditions: conditions(object),
        domains: object.spec.dnsNames || [], expiresAt: object.status?.notAfter || null,
        renewAt: object.status?.renewalTime || null
      })),
      list('warning events', '/api/v1/events', object => ({
        ...identity(object), type: object.type, reason: object.reason || '', count: object.count || 1,
        object: object.involvedObject?.kind + '/' + object.involvedObject?.name,
        timestamp: object.lastTimestamp || object.eventTime || object.metadata.creationTimestamp
      })),
      metric('workload CPU', 'sum by (node) (rate(container_cpu_usage_seconds_total{container!="",image!=""}[5m]))'),
      metric('workload memory', 'sum by (node) (container_memory_working_set_bytes{container!="",image!=""})'),
      metric('volume usage', 'max by (namespace,persistentvolumeclaim) (kubelet_volume_stats_used_bytes)'),
      metric('Prometheus scrape targets', 'count by (job) (up == 0)'),
      kubernetes('/version').then(result => result.status === 200 ? result.data.gitVersion : null).catch(() => null),
      kubernetes('/readyz', undefined, 'GET', { plainText: true })
        .then(result => result.status === 200 && result.data.trim() === 'ok').catch(() => null)
    ]);
    const primaryPods = pods.filter(pod => pod.phase === 'Running' && pod.ready && !pod.deleting);
    for (const database of databases) {
      database.main = database.namespace === platformNamespace && database.name === platformDatabase;
      database.instanceNodes = [...new Set(primaryPods.filter(pod =>
        pod.namespace === database.namespace && pod.cluster === database.name).map(pod => pod.node))];
      database.ha = database.desired < 2 ? 'Single instance' :
        database.healthy && database.ready >= database.desired && database.instanceNodes.length >= 2
          ? 'Ready across nodes' : 'Degraded or starting';
      database.lastBackup = backups.filter(backup => backup.namespace === database.namespace &&
        backup.cluster === database.name && backup.phase === 'completed')
        .sort((a, b) => (b.stoppedAt || b.createdAt).localeCompare(a.stoppedAt || a.createdAt))[0]?.stoppedAt || null;
      const window = stores.find(store => store.namespace === database.namespace && store.name === database.objectStore)
        ?.recoveryWindows.find(window => window.server === database.backupServer);
      database.recoveryPoint ||= window?.firstRecovery || null;
      database.lastBackup ||= window?.lastBackup || null;
    }
    return {
      checkedAt: new Date().toISOString(), errors, version, apiReady,
      nodes, namespaces, pods, pvs, pvcs, workloads: [...deployments, ...statefulsets, ...daemonsets],
      databases, backups, schedules, stores, services, gateways, routes, certificates,
      events: events.filter(event => event.type === 'Warning').sort((a, b) =>
        b.timestamp.localeCompare(a.timestamp)).slice(0, 200),
      metrics: { cpu, memory, volumes, scrapeTargets }
    };
  }

  return async () => {
    if (cached && Date.now() - cached.time < 15000) return cached.value;
    if (!pending) pending = collect().then(value => {
      cached = { time: Date.now(), value };
      return value;
    }).finally(() => { pending = null; });
    return pending;
  };
}
