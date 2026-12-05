import { choosePlacement, databaseInstances, growableProvisioning, placementBudget, podRequest, quantity, resourceProfile, stagingStorage, storageMode } from './staging-capacity.mjs';
import { saasSizingDefaults } from './saas-sizing.mjs';
import { saasSharedDatabaseSettings } from './saas-shared-database.mjs';
import { sizePresets } from './production-size.mjs';
import { developmentResourceName, developmentResources, developmentSettings } from './development-instances.mjs';
import { stagingEnvironments } from './subscriptions.mjs';
import { projectResourceSnapshot } from './project-monitor.mjs';
import { localPostgresDiskUsage } from './pvc-disk-usage.mjs';

const identity = object => ({ name: object.metadata.name, namespace: object.metadata.namespace || '' });
const conditions = object => (object.status?.conditions || []).map(item => ({
  type: item.type, status: item.status, reason: item.reason || '', changedAt: item.lastTransitionTime || null
}));
const truth = (object, type) => object.status?.conditions?.find(item => item.type === type)?.status === 'True';
const labels = object => object.metadata.labels || {};
const environment = object => labels(object)['hmlab.io/project'] ||
  labels(object)['cnpg.io/cluster']?.replace(/-db$/, '') || '';
const measure = read => { try { return read(); } catch { return null; } };

export function runningProjectResources(kubernetes, config, catalogRequest, localDiskUsage=localPostgresDiskUsage()) {
  const namespace = config.provisioning?.namespace || 'hmlab-projects';
  let cached, pending;
  async function collect() {
    const response = await catalogRequest('/api/v1/namespaces/' + namespace +
      '/configmaps?labelSelector=hmlab.io%2Fproject-record%3Dtrue');
    if (response.status !== 200) throw Error('Project catalog is unavailable.');
    const projects = response.data.items.flatMap(({data}) => {
      if (!data.provisioned || !data.name || data.deleting) return [];
      const project = {
        name:data.name, project:data.name, namespace,
        displayName:data.displayName || data.name,
        type:data.saasOrderId || data.saasWorkspaceOrderId ? 'saas' : 'project'
      };
      const staging = (measure(() => stagingEnvironments(data)) || [])
        .filter(stage=>stage.configured && !stage.deleting);
      return [{...project, id:data.name, branch:data.branch, host:data.host, environment:'production'},
        ...staging.map(stage=>({...project, name:stage.name, id:stage.name,
          branch:stage.branch, host:stage.host, environment:'staging'}))];
    });
    const snapshot = await projectResourceSnapshot({projects, namespace, kubernetes,
      prometheusUrl:config.prometheusUrl, localDiskUsage});
    const names = new Map(projects.map(project=>[project.id,project]));
    return {...snapshot, instances:snapshot.instances.map(row=>({...row,...names.get(row.id)}))};
  }
  return async () => {
    if (cached && Date.now()-Date.parse(cached.checkedAt)<15000) return cached;
    pending ??= collect().then(value=>cached=value).finally(()=>{pending=null;});
    return pending;
  };
}

export function projectResourceUsage(namespace, pods, claims, metrics) {
  const environments = new Map(), jobs = new Map();
  const index = (series, label) => new Map(series.map(sample => [sample.labels[label], sample.value]));
  const cpu = index(metrics.podCpu, 'pod'), memory = index(metrics.podMemory, 'pod');
  const peakCpu = index(metrics.buildCpu, 'pod'), peakMemory = index(metrics.buildMemory, 'pod');
  const volumeDisk = index(metrics.volumeDisk || [], 'claim');
  // Kubelet usage covers CSI volumes (e.g. growable hmlab-lvm) that the local-disk probe does not measure.
  const kubeletDisk = new Map((metrics.volumeUsage || []).filter(sample => sample.labels.namespace === namespace)
    .map(sample => [sample.labels.persistentvolumeclaim, sample.value]));
  const claimDisk = claim => volumeDisk.get(claim) ?? kubeletDisk.get(claim) ?? null;
  // The database's claims are <environment>-db-<serial>; the serial changes after a switchover.
  const databaseDisk = (name, group) => {
    const values = group.claims.map(claim => claim.name).filter(claim => typeof claim === 'string' &&
      claim.startsWith(name + '-db-') && /^[0-9]+$/.test(claim.slice(name.length + 4))).map(claimDisk).filter(Number.isFinite);
    return values.length ? Math.max(...values) : claimDisk(name + '-db-1');
  };
  const scratchDisk = index(metrics.scratchDisk || [], 'build_job');
  const scratchPeak = index(metrics.scratchPeak || [], 'build_job');
  const databases = index(metrics.databaseSize, 'cnpg_cluster');
  const active = pod => !['Succeeded', 'Failed'].includes(pod.phase);
  const sum = values => values.every(Number.isFinite) ? values.reduce((a, b) => a + b, 0) : null;
  const live = (group, series) => sum(group.filter(p => p.node).map(p => series.get(p.name)));
  const peak = (group, series) => {
    const values = group.map(p => series.get(p.name)).filter(Number.isFinite);
    return values.length ? Math.max(...values) : null;
  };
  function groupFor(name) {
    if (!environments.has(name)) environments.set(name, { pods: [], claims: [] });
    return environments.get(name);
  }
  for (const pod of pods) {
    if (pod.namespace !== namespace || !pod.environment) continue;
    if (pod.buildJob) {
      if (!jobs.has(pod.buildJob)) jobs.set(pod.buildJob, []);
      jobs.get(pod.buildJob).push(pod);
    } else if (active(pod)) groupFor(pod.environment).pods.push(pod);
  }
  for (const claim of claims) {
    if (claim.namespace === namespace && claim.environment) groupFor(claim.environment).claims.push(claim);
  }
  function compute(group) {
    const running = group.filter(active);
    return {
      cpu: live(running, cpu), memory: live(running, memory),
      cpuRequest: sum(running.map(p => p.cpuRequest)),
      memoryRequest: sum(running.map(p => p.memoryRequest)),
      activePods: running.length,
      nodes: [...new Set(running.map(p => p.node).filter(Boolean))].sort().join(', ')
    };
  }
  return {
    environments: [...environments].map(([name, group]) => ({
      name, namespace, ...compute(group.pods),
      databaseBytes: databases.get(name + '-db') ?? null,
      volumeDisk: databaseDisk(name, group),
      backupDisk: claimDisk(name+'-build-backups'),
      storageRequest: sum(group.claims.filter(c => !c.buildStorage).map(c => c.requestBytes)),
      buildStorageRequest: sum(group.claims.filter(c => c.buildStorage).map(c => c.requestBytes))
    })),
    jobs: [...jobs].map(([name, group]) => ({
      name, namespace, environment: group[0].environment, ...compute(group),
      nodes: [...new Set(group.map(p => p.node).filter(Boolean))].sort().join(', '),
      phase: group.some(active) ? 'Active' : group.some(p => p.phase === 'Failed') ? 'Failed' : 'Succeeded',
      createdAt: group.map(p => p.createdAt).sort().at(-1),
      peakCpu: peak(group, peakCpu), peakMemory: peak(group, peakMemory),
      scratchDisk: group.some(active) ? scratchDisk.get(name) ?? null : null,
      scratchPeak: scratchPeak.get(name) ?? null,
      scratchLimit: peak(group, new Map(group.map(p => [p.name, p.scratchLimit])))
    })).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  };
}

// Capacity planner (Infrastructure > Capacity): what is booked and used per node and per area, and what
// one more environment of each kind books, from this install's settings (Projects, Staging, SaaS) or from
// the newest running demo (the Demos engine is a separate install with its own settings). The browser
// simulates placements with these numbers; nothing here changes the cluster.
const activePhase = pod => !['Succeeded', 'Failed'].includes(pod.phase) && !pod.deleting;
const pressureTypes = ['DiskPressure', 'MemoryPressure', 'PIDPressure'];
export function capacityPlanner({settings, projectNamespace, nodes, pods, pvcs, names, podCpu = [], podMemory = [],
  alertCpu = [], alertMemory = [], memoryAvailable = [], openebs = null, complete = true, databases = [], saasShared = null}) {
  const key = (namespace, name) => namespace + '/' + name;
  const usage = series => new Map(series.filter(sample => Number.isFinite(sample.value))
    .map(sample => [key(sample.labels.namespace, sample.labels.pod), sample.value]));
  const cpuUsed = usage(podCpu), memoryUsed = usage(podMemory);
  const demoNamespaces = new Set(pods.filter(pod => pod.namespace !== projectNamespace && pod.hmlabProject).map(pod => pod.namespace));
  const area = pod => {
    if (pod.namespace === projectNamespace && pod.environment) {
      if (pod.buildJob) return 'builds';
      const record = names.get(pod.environment);
      return record?.subscription ? 'saas' : record?.staging ? 'staging' : 'projects';
    }
    if (demoNamespaces.has(pod.namespace) && pod.environment) return pod.buildJob ? 'builds' : 'demos';
    return 'platform';
  };
  const labels = {projects: 'Projects (Production)', staging: 'Projects (Staging)', saas: 'SaaS clients', demos: 'Demo clients',
    builds: 'Builds and jobs', platform: 'Platform and system'};
  const areas = new Map(Object.entries(labels).map(([id, label]) => [id, {id, label, environments: new Set(),
    cpu: {booked: 0, used: 0}, memory: {booked: 0, used: 0}}]));
  const nodeRows = new Map(nodes.map(node => {
    const allocatable = resource => measure(() => quantity(node.status?.allocatable?.[resource] ?? '0')) ?? 0;
    const role = Object.hasOwn(node.metadata.labels || {}, 'node-role.kubernetes.io/control-plane') ? 'control-plane' : 'worker';
    const ready = truth(node, 'Ready');
    const taint = node.spec?.taints?.find(taint => ['NoSchedule', 'NoExecute'].includes(taint.effect));
    const pressure = node.status?.conditions?.find(condition => pressureTypes.includes(condition.type) && condition.status === 'True');
    // Why a node does not take new environments (null when it does), shown on the Capacity tab.
    const reason = role !== 'worker' ? 'control plane' : !ready ? 'not ready' : node.spec?.unschedulable ? 'cordoned' :
      node.metadata.deletionTimestamp ? 'being removed' : taint ? 'tainted ' + taint.key + (taint.value ? '=' + taint.value : '') :
      pressure ? pressure.type : null;
    const usable = reason === null;
    const free = (openebs?.nodes || []).filter(group => group.node === node.metadata.name && Number.isFinite(group.freeBytes));
    return [node.metadata.name, {name: node.metadata.name, role, ready, usable, reason,
      cpu: {allocatable: allocatable('cpu'), booked: 0, used: 0}, memory: {allocatable: allocatable('memory'), booked: 0, used: 0},
      hostAvailableMemory: memoryAvailable.find(sample => sample.labels.nodename === node.metadata.name)?.value ?? null,
      storageFree: free.length ? Math.max(...free.map(group => group.freeBytes)) : null}];
  }));
  for (const pod of pods) {
    const id = key(pod.namespace, pod.name), row = areas.get(area(pod)), node = nodeRows.get(pod.node);
    const used = {cpu: cpuUsed.get(id) ?? 0, memory: memoryUsed.get(id) ?? 0};
    const booked = activePhase(pod) ? {cpu: pod.cpuRequest ?? 0, memory: pod.memoryRequest ?? 0} : {cpu: 0, memory: 0};
    for (const target of [row, node].filter(Boolean)) for (const resource of ['cpu', 'memory']) {
      target[resource].booked += booked[resource];
      target[resource].used += used[resource];
    }
    if (activePhase(pod) && pod.environment && !pod.buildJob && !['builds', 'platform'].includes(area(pod))) row.environments.add(pod.environment);
  }
  // KubeCPUOvercommit / KubeMemoryOvercommit fire when booked > sum(allocatable) - max(allocatable) over all nodes.
  const all = [...nodeRows.values()];
  const alert = resource => {
    const values = all.map(node => node[resource].allocatable);
    const rule = (resource === 'cpu' ? alertCpu : alertMemory)[0]?.value;
    return {allocatable: values.reduce((a, b) => a + b, 0), largest: values.length ? Math.max(...values) : 0,
      booked: Number.isFinite(rule) ? rule : all.reduce((sum, node) => sum + node[resource].booked, 0),
      source: Number.isFinite(rule) ? 'prometheus' : 'pods'};
  };
  // One more environment of each kind: the requests this install sets on new environments.
  const growable = growableProvisioning(settings) && openebs !== null;
  const gateway = (settings.proxy?.mode || 'nginx') !== 'envoy-only';
  // parts lets the page swap the Odoo container's requests for a size preset or a client's sizes.
  const booking = (production, instances) => {
    const profile = resourceProfile(settings, production);
    const part = name => ({cpu: quantity(profile[name].requests.cpu), memory: quantity(profile[name].requests.memory)});
    const parts = {odoo: part('odoo'), database: part('database'), gateway: gateway ? part('gateway') : {cpu: 0, memory: 0}};
    const sum = resource => parts.odoo[resource] + instances * parts.database[resource] + parts.gateway[resource];
    return {cpu: sum('cpu'), memory: sum('memory'), parts};
  };
  const local = storageMode(settings) === 'local';
  const headroom = production => (production ? settings.projectCapacity?.enabled : settings.stagingCapacity?.enabled) && local
    ? (({cpu, memory}) => ({cpu, memory}))(placementBudget(settings, production)) : null;
  const productionInstances = databaseInstances(settings, true), stagingInstances = databaseInstances(settings, false);
  const stage = stagingStorage(settings), gib = 1024 ** 3;
  const disk = (database, backup) => growable ? {database, backup} : null;
  const kinds = [
    {id: 'projects', label: 'Project (Production)', source: 'Portal settings', ...booking(true, productionInstances),
      storage: growable ? quantity(settings.storageSize) * productionInstances + quantity(settings.buildBackupSize || '10Gi') : null,
      disk: disk(quantity(settings.storageSize), quantity(settings.buildBackupSize || '10Gi')),
      databaseInstances: productionInstances, headroom: headroom(true), limit: null},
    // Staging has no platform-wide count cap (stagingCapacity.maxTotal is ignored since 2026-11-18, PR 660): only
    // maxPerProject and the CPU, memory and disk checks decide.
    {id: 'staging', label: 'Staging copy', source: 'Portal settings', ...booking(false, stagingInstances),
      storage: growable ? quantity(stage.storageSize) * stagingInstances + quantity(stage.buildBackupSize || '10Gi') : null,
      disk: disk(quantity(stage.storageSize), quantity(stage.buildBackupSize || '10Gi')),
      databaseInstances: stagingInstances, headroom: headroom(false), limit: null,
      perProject: settings.stagingCapacity?.maxPerProject || 2},
    {id: 'saas', label: 'SaaS client', source: 'Portal settings · smallest package storage', ...booking(true, productionInstances),
      storage: growable ? (saasSizingDefaults.databaseGiB * productionInstances + saasSizingDefaults.backupGiB) * gib : null,
      disk: disk(saasSizingDefaults.databaseGiB * gib, saasSizingDefaults.backupGiB * gib),
      databaseInstances: productionInstances, headroom: headroom(true), limit: null}
  ];
  // Shared PostgreSQL servers: a new SaaS client (Odoo 20+) or demo gets a database on a shared server instead of
  // its own cluster, so it books only Odoo (and gateway) plus its share of the server's requests. A server books
  // instances x requests whatever its number of clients, so the share is the server's booking over the clients it
  // serves: the cap (25) for SaaS, the demos running now for demos. Staging servers are left out.
  const serverBooking = servers => servers.length
    ? {cpu: Math.max(...servers.map(server => server.cpuRequest * server.desired)), memory: Math.max(...servers.map(server => server.memoryRequest * server.desired))} : null;
  const serversOf = (namespaces, test) => databases.filter(server => namespaces.has(server.namespace) && test.test(server.name) &&
    server.desired > 0 && Number.isFinite(server.cpuRequest) && Number.isFinite(server.memoryRequest));
  const saasServers = saasShared?.provisionNew ? serversOf(new Set([projectNamespace]), /^saas-db-[1-9][0-9]*$/) : [];
  const demoServers = serversOf(demoNamespaces, /^demos-shared-db$/);
  const shareOf = (servers, clients) => {
    const booking = serverBooking(servers);
    return booking && clients > 0 ? {cpu: booking.cpu / clients, memory: booking.memory / clients} : null;
  };
  const saasKind = kinds.find(kind => kind.id === 'saas');
  const saasShare = shareOf(saasServers, saasShared?.cap || 25);
  if (saasShare) {
    const {odoo, gateway} = saasKind.parts;
    Object.assign(saasKind, {source: 'Portal settings · database share on ' + saasServers.map(server => server.name).join(', '),
      parts: {odoo, gateway, database: saasShare}, cpu: odoo.cpu + gateway.cpu + saasShare.cpu, memory: odoo.memory + gateway.memory + saasShare.memory,
      storage: null, disk: null, databaseInstances: 1,
      sharedDatabase: {servers: saasServers.length, clients: null, serverBooked: serverBooking(saasServers), per: saasShared.cap}});
  }
  // A live Development instance: one pod with Odoo, its gateway and an in-pod PostgreSQL on scratch space (no volume).
  const development = measure(() => developmentSettings(settings));
  if (development?.enabled) {
    const budget = developmentResources(settings);
    const pod = {spec: {initContainers: [{resources: {requests: {cpu: '50m', memory: '64Mi'}}},
      {restartPolicy: 'Always', resources: budget.postgres}, {resources: budget.install}],
      containers: [{resources: budget.odoo}, ...(gateway ? [{resources: budget.gateway}] : [])]}};
    const running = new Set(pods.filter(pod => pod.namespace === projectNamespace && activePhase(pod) && !pod.buildJob &&
      developmentResourceName.test(pod.environment || '')).map(pod => pod.environment));
    kinds.push({id: 'development', label: 'Development instance', source: 'Portal settings · database on scratch space',
      cpu: podRequest(pod, 'cpu'), memory: podRequest(pod, 'memory'), storage: null, databaseInstances: 0, headroom: null,
      limit: {max: development.maxInstances, current: running.size}});
  }
  // A build or check Job: source extraction, rollback snapshot, an in-pod PostgreSQL and the Odoo check (builds.mjs).
  const small = {resources: {requests: {cpu: '50m', memory: '64Mi'}}};
  const build = {spec: {initContainers: [small, small, {...small, restartPolicy: 'Always'}],
    containers: [{resources: {requests: {cpu: '100m', memory: '256Mi'}}}]}};
  kinds.push({id: 'builds', label: 'Build or check', source: 'Build job definition · scratch disk on the worker',
    cpu: podRequest(build, 'cpu'), memory: podRequest(build, 'memory'), storage: null, databaseInstances: 0, headroom: null, limit: null});
  // Running Production environments (Projects and SaaS), so the page can plan "a client like this one".
  const clientGroups = new Map();
  for (const pod of pods) if (pod.namespace === projectNamespace && pod.environment && !pod.buildJob && activePhase(pod)) {
    const record = names.get(pod.environment);
    if (!record || record.staging) continue;
    if (!clientGroups.has(pod.environment)) clientGroups.set(pod.environment, {record, pods: []});
    clientGroups.get(pod.environment).pods.push(pod);
  }
  const clients = [...clientGroups].map(([name, {record, pods: group}]) => {
    const claims = pvcs.filter(claim => claim.namespace === projectNamespace && claim.environment === name && Number.isFinite(claim.requestBytes));
    // A SaaS client with no PostgreSQL pod of its own is on a shared server: add its share of the server.
    const onShared = Boolean(record.subscription && saasShare && !group.some(pod => pod.cluster));
    const share = onShared ? saasShare : {cpu: 0, memory: 0};
    return {id: name, label: record.displayName || record.project || name, kind: record.subscription ? 'saas' : 'projects', shared: onShared,
      cpu: group.reduce((sum, pod) => sum + (pod.cpuRequest ?? 0), 0) + share.cpu, memory: group.reduce((sum, pod) => sum + (pod.memoryRequest ?? 0), 0) + share.memory,
      storage: growable && claims.length ? claims.reduce((sum, claim) => sum + claim.requestBytes, 0) : null,
      databaseInstances: group.filter(pod => pod.cluster).length || 1};
  }).sort((a, b) => b.memory - a.memory || a.label.localeCompare(b.label));
  if (saasShare) saasKind.sharedDatabase.clients = clients.filter(client => client.shared).length;
  const sizes = sizePresets.map(preset => ({id: preset.id, label: preset.label,
    cpu: quantity(preset.requests.cpu), memory: quantity(preset.requests.memory)}));
  // Demos: the newest running demo shows what the Demos engine books today.
  const demoGroups = new Map();
  for (const pod of pods) if (demoNamespaces.has(pod.namespace) && pod.environment && !pod.buildJob && activePhase(pod)) {
    const id = key(pod.namespace, pod.environment);
    if (!demoGroups.has(id)) demoGroups.set(id, []);
    demoGroups.get(id).push(pod);
  }
  const newest = [...demoGroups.values()].sort((a, b) =>
    Math.max(...b.map(pod => Date.parse(pod.createdAt) || 0)) - Math.max(...a.map(pod => Date.parse(pod.createdAt) || 0)))[0];
  if (newest) {
    const [{namespace, environment}] = newest;
    const claims = pvcs.filter(claim => claim.namespace === namespace && claim.environment === environment && Number.isFinite(claim.requestBytes));
    const demoShare = !newest.some(pod => pod.cluster) ? shareOf(demoServers, demoGroups.size) : null;
    kinds.push({id: 'demos', label: 'Demo client', source: 'Newest running demo (' + environment + ')' + (demoShare ? ' · database share on demos-shared-db' : ''),
      cpu: newest.reduce((sum, pod) => sum + (pod.cpuRequest ?? 0), 0) + (demoShare?.cpu ?? 0), memory: newest.reduce((sum, pod) => sum + (pod.memoryRequest ?? 0), 0) + (demoShare?.memory ?? 0),
      ...(demoShare && {sharedDatabase: {servers: demoServers.length, clients: demoGroups.size, serverBooked: serverBooking(demoServers), per: null}}),
      storage: openebs !== null && claims.length ? claims.reduce((sum, claim) => sum + claim.requestBytes, 0) : null,
      databaseInstances: newest.filter(pod => pod.cluster).length || 1, headroom: null, limit: null});
  }
  return {complete, nodes: all, alert: {cpu: alert('cpu'), memory: alert('memory')}, kinds, clients, sizes, demoNamespaces: [...demoNamespaces],
    storage: growable ? settings.growableStorageClass : null,
    areas: [...areas.values()].map(row => ({...row, environments: row.environments.size}))};
}

export function infrastructureMonitor(kubernetes, config, platformNamespace, platformDatabase, catalogRequest = kubernetes) {
  let cached;
  let pending;

  async function collect() {
    const errors = [];
    const projectNamespace = config.provisioning?.namespace || 'hmlab-projects';
    const policy = config.provisioning?.stagingCapacity || {};
    const freshHost = query => '('+query+' and (time() - timestamp('+query+') < 120)) * on(instance) group_left(nodename) node_uname_info';
    const scope = 'namespace=' + JSON.stringify(projectNamespace) + ',container!="",container!="POD",image!=""';
    const buildScope = scope + ',pod=~"build-.*"';
    async function list(key, path, map, filters = {}) {
      try {
        const items = [];
        let cursor = '';
        do {
          const query = new URLSearchParams({ ...filters, limit: '500', ...(cursor && { continue: cursor }) });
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
    // OpenEBS LVM LocalPV (HMLAB growable volumes). Where the API group is absent (no OpenEBS, e.g.
    // DigitalOcean) the view is simply not shown, so a 404 is not reported as a collection error.
    async function openebsList(key, resource, map) {
      try {
        const response = await kubernetes('/apis/local.openebs.io/v1alpha1/' + resource + '?limit=1000');
        if (response.status === 404) return null;
        if (response.status !== 200) throw new Error('Kubernetes returned HTTP ' + response.status);
        return response.data.items.map(map);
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
    async function projectNames() {
      try {
        const response = await catalogRequest('/api/v1/namespaces/' + projectNamespace +
          '/configmaps?labelSelector=hmlab.io%2Fproject-record%3Dtrue');
        if (response.status !== 200) throw Error('Project catalog returned HTTP ' + response.status);
        const names = new Map();
        for (const {data} of response.data.items) {
          const project = {
            project: data.name, displayName: data.displayName || data.host?.split('.')[0] || data.name,
            host: data.host, subscription: data.saasOrderId || data.saasWorkspaceOrderId, branch: data.branch
          };
          names.set(data.name, project);
          for (const stage of measure(() => stagingEnvironments(data)) || []) {
            names.set(stage.name, {...project, branch: stage.branch, host: stage.host, staging: true});
          }
        }
        return names;
      } catch (error) {
        errors.push({source: 'project names', message: error.message});
        return new Map();
      }
    }
    const [rawNodes, namespaces, pods, rawPvs, rawPvcs, deployments, statefulsets, daemonsets,
      databases, backups, schedules, stores, services, gateways, routes, certificates, events,
      cpu, memory, volumes, scrapeTargets, podCpu, podMemory, buildCpu, buildMemory, databaseSize, volumeDisk, scratchDisk, scratchPeak,
      names, buildRecords, version, apiReady, diskAvailable, memoryAvailable, allPodCpu, allPodMemory, alertCpu, alertMemory, lvmNodes, lvmVolumes] = await Promise.all([
      list('nodes', '/api/v1/nodes', object => object),
      list('namespaces', '/api/v1/namespaces', object => ({ ...identity(object), phase: object.status.phase })),
      list('pods', '/api/v1/pods', object => ({
        ...identity(object), node: object.spec.nodeName || '', phase: object.status.phase,
        deleting: Boolean(object.metadata.deletionTimestamp), ready: truth(object, 'Ready'),
        createdAt: object.metadata.creationTimestamp, cluster: object.metadata.labels?.['cnpg.io/cluster'] || null,
        hmlabProject: Boolean(labels(object)['hmlab.io/project']),
        environment: environment(object),
        buildJob: labels(object)['hmlab.io/build'] === 'true' ?
          object.metadata.ownerReferences?.find(owner => owner.kind === 'Job')?.name : undefined,
        cpuRequest: measure(() => podRequest(object, 'cpu')),
        memoryRequest: measure(() => podRequest(object, 'memory')),
        scratchLimit: measure(() => (object.spec.volumes || []).reduce((total, volume) =>
          total + quantity(volume.emptyDir?.sizeLimit), 0)),
        containers: [...(object.status.initContainerStatuses || []), ...(object.status.containerStatuses || [])].map(item => ({
          name: item.name, ready: item.ready, restarts: item.restartCount,
          state: Object.keys(item.state || {})[0] || 'unknown',
          reason: item.state?.waiting?.reason || item.state?.terminated?.reason || '',
          lastExit: item.lastState?.terminated?.reason || ''
        })),
        resources: (object.spec.containers || []).map(item => ({ name: item.name, ...item.resources }))
      })),
      list('persistent volumes', '/api/v1/persistentvolumes', object => object),
      list('persistent volume claims', '/api/v1/persistentvolumeclaims', object => object),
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
        recoveryPoint: object.status?.firstRecoverabilityPoint || null,
        cpuRequest: measure(() => quantity(object.spec.resources?.requests?.cpu)),
        memoryRequest: measure(() => quantity(object.spec.resources?.requests?.memory))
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
      metric('project pod CPU', 'sum by (pod) (rate(container_cpu_usage_seconds_total{' + scope + '}[5m]))'),
      metric('project pod memory', 'sum by (pod) (container_memory_working_set_bytes{' + scope + '})'),
      metric('build CPU peaks', 'max_over_time((sum by (pod) (rate(container_cpu_usage_seconds_total{' + buildScope + '}[1m])))[24h:30s])'),
      metric('build memory peaks', 'max_over_time((sum by (pod) (container_memory_working_set_bytes{' + buildScope + '}))[24h:30s])'),
      metric('project database size', 'max by (cnpg_cluster) (cnpg_pg_database_size_bytes{namespace=' + JSON.stringify(projectNamespace) + ',datname="odoo"})'),
      metric('local volume disk usage', 'max by (claim) (hmlab_project_local_disk_bytes)'),
      metric('build scratch disk usage', 'sum by (build_job) (hmlab_build_scratch_disk_bytes)'),
      metric('build scratch disk peaks', 'max_over_time((sum by (build_job) (hmlab_build_scratch_disk_bytes))[24h:30s])'),
      projectNames(),
      list('build identities', '/api/v1/namespaces/' + projectNamespace + '/configmaps', object => {
        const state = measure(() => JSON.parse(object.data.state));
        return [object.metadata.name, {buildBranch: state?.branch, commit: state?.sha}];
      }, {labelSelector: 'hmlab.io/build-record=true'}),
      kubernetes('/version').then(result => result.status === 200 ? result.data.gitVersion : null).catch(() => null),
      kubernetes('/readyz', undefined, 'GET', { plainText: true })
        .then(result => result.status === 200 && result.data.trim() === 'ok').catch(() => null),
      metric('worker available disk',freshHost('node_filesystem_avail_bytes{mountpoint='+JSON.stringify(policy.diskMountpoint||'/')+'}')),
      metric('worker available memory',freshHost('node_memory_MemAvailable_bytes')),
      metric('pod CPU (all namespaces)', 'sum by (namespace,pod) (rate(container_cpu_usage_seconds_total{container!="",image!=""}[5m]))'),
      metric('pod memory (all namespaces)', 'sum by (namespace,pod) (container_memory_working_set_bytes{container!="",image!=""})'),
      // The same recording rules KubeCPUOvercommit and KubeMemoryOvercommit sum (kube-prometheus).
      metric('booked CPU (alert rule)', 'sum(namespace_cpu:kube_pod_container_resource_requests:sum)'),
      metric('booked memory (alert rule)', 'sum(namespace_memory:kube_pod_container_resource_requests:sum)'),
      openebsList('OpenEBS LVM nodes', 'lvmnodes', object => (object.volumeGroups || []).map(group => ({
        name: object.metadata.name, node: object.metadata.name, volumeGroup: group.name,
        sizeBytes: measure(() => quantity(group.size)), freeBytes: measure(() => quantity(group.free)),
        volumes: group.lvCount ?? null, physicalVolumes: group.pvCount ?? null
      }))),
      openebsList('OpenEBS LVM volumes', 'lvmvolumes', object => ({
        volume: object.metadata.name, node: object.spec?.ownerNodeID || '', volumeGroup: object.spec?.volGroup || '',
        capacityBytes: measure(() => quantity(object.spec?.capacity)), state: object.status?.state || 'Unknown',
        error: object.status?.error?.message || '', createdAt: object.metadata.creationTimestamp,
        deleting: Boolean(object.metadata.deletionTimestamp)
      }))
    ]);
    const nodes = rawNodes.map(object => ({
        ...identity(object), conditions: conditions(object), ready: truth(object, 'Ready'),
        unschedulable: Boolean(object.spec.unschedulable),
        capacity: object.status.capacity, allocatable: object.status.allocatable,
        version: object.status.nodeInfo?.kubeletVersion, os: object.status.nodeInfo?.osImage,
        roles: Object.keys(object.metadata.labels || {}).filter(key => key.startsWith('node-role.kubernetes.io/'))
          .map(key => key.split('/')[1])
    }));
    const pvs = rawPvs.map(object => ({
        ...identity(object), phase: object.status.phase, capacity: object.spec.capacity?.storage,
        storageClass: object.spec.storageClassName || '', reclaim: object.spec.persistentVolumeReclaimPolicy,
        claim: object.spec.claimRef && object.spec.claimRef.namespace + '/' + object.spec.claimRef.name,
        driver: object.spec.csi?.driver || (object.spec.local ? 'Local' : object.spec.hostPath ? 'HostPath' : 'Other'),
        nodes: object.spec.nodeAffinity?.required?.nodeSelectorTerms?.flatMap(term =>
          term.matchExpressions?.filter(item => item.key === 'kubernetes.io/hostname').flatMap(item => item.values || []) || []) || []
    }));
    const pvcs = rawPvcs.map(object => ({
        ...identity(object), phase: object.status.phase, requested: object.spec.resources?.requests?.storage,
        capacity: object.status.capacity?.storage, volume: object.spec.volumeName || '',
        environment: environment(object), buildStorage: object.metadata.name.endsWith('-build-backups'),
        requestBytes: measure(() => quantity(object.spec.resources?.requests?.storage)),
        storageClass: object.spec.storageClassName || '', accessModes: object.spec.accessModes || []
    }));
    // Each LVM volume is joined to its PersistentVolume and claim. A logical volume without a PV, or an
    // OpenEBS PV without a logical volume, is listed so leaks and failed deletions are visible.
    const openebs = lvmNodes === null && lvmVolumes === null ? null : (() => {
      const volumes = (lvmVolumes || []).map(lv => {
        const pv = pvs.find(item => item.name === lv.volume);
        const [namespace = '', claim = ''] = pv?.claim?.split('/') || [];
        return { ...lv, name: claim || lv.volume, namespace, claim, pvPhase: pv?.phase || 'No PersistentVolume',
          reclaim: pv?.reclaim || '', storageClass: pv?.storageClass || '' };
      });
      const missing = pvs.filter(pv => pv.driver === 'local.csi.openebs.io' && !(lvmVolumes || []).some(lv => lv.volume === pv.name))
        .map(pv => ({ name: pv.name, claim: pv.claim || '', phase: pv.phase }));
      return { nodes: (lvmNodes || []).flat(), volumes, missing };
    })();
    const settings = config.provisioning;
    // Local placement only; csi workers are admitted by chooseCsiPlacement (docs/PORTAL-PROVIDERS.md).
    const budget = settings?.projectCapacity?.enabled && storageMode(settings)==='local' && measure(() => placementBudget(settings,true));
    const asVector = samples => samples.filter(sample=>Number.isFinite(sample.value)).map(({labels,value})=>({metric:labels,value:[0,value]}));
    const capacity = budget ? {
      budget,
      workers: rawNodes.filter(node => !Object.hasOwn(node.metadata.labels || {}, 'node-role.kubernetes.io/control-plane')).map(node=>{
        const name = node.metadata.name;
        const assigned = pods.filter(pod => pod.node===name && !['Succeeded','Failed'].includes(pod.phase));
        const available = samples => samples.find(sample=>sample.labels.nodename===name)?.value ?? null;
        const unreserved = (key,request) => measure(()=>{
          if (!node.status.allocatable[key] || errors.some(error=>error.source==='pods') ||
              assigned.some(pod=>!Number.isFinite(pod[request]))) return null;
          return quantity(node.status.allocatable[key])-assigned.reduce((sum,pod)=>sum+pod[request],0);
        });
        const row={name, cpu:unreserved('cpu','cpuRequest'), memory:unreserved('memory','memoryRequest'),
          availableMemory:available(memoryAvailable), disk:available(diskAvailable)};
        try {
          if (settings.databaseInstances!==1 || errors.some(error=>['pods','nodes','persistent volumes','persistent volume claims'].includes(error.source))) throw Error('Placement inventory unavailable');
          choosePlacement({nodes:[node],pods:[],volumes:rawPvs,claims:rawPvcs.filter(claim=>claim.metadata.namespace===projectNamespace),
            disk:asVector(diskAvailable),memory:asVector(memoryAvailable),sourceBytes:0,settings,production:true});
          if(row.cpu===null || row.memory===null) throw Error('Pod requests unavailable');
          const gaps = [row.cpu<budget.cpu?'CPU headroom':'',row.memory<budget.memory?'Memory headroom':''].filter(Boolean);
          return {...row,result:gaps.length?gaps.join(' and ')+' below minimum':'Fits placement budget',fits:!gaps.length};
        } catch(error) { return {...row,result:error.message,fits:false}; }
      })
    } : null;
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
    const usage = projectResourceUsage(projectNamespace, pods, pvcs, {podCpu, podMemory, buildCpu, buildMemory, databaseSize, volumeDisk, volumeUsage: volumes, scratchDisk, scratchPeak});
    const builds = new Map(buildRecords);
    let plan = null;
    try { plan = capacityPlanner({settings: settings || {}, projectNamespace, nodes: rawNodes, pods, pvcs, names,
      podCpu: allPodCpu, podMemory: allPodMemory, alertCpu, alertMemory, memoryAvailable, openebs, databases, saasShared: measure(() => saasSharedDatabaseSettings(config.saasSharedDatabase)),
      complete: !errors.some(error => ['nodes', 'pods'].includes(error.source))}); }
    catch (error) { errors.push({source: 'capacity planner', message: error.message}); }
    return {
      checkedAt: new Date().toISOString(), errors, version, apiReady, capacity, capacityPlan: plan,
      nodes, namespaces, pods, pvs, pvcs, workloads: [...deployments, ...statefulsets, ...daemonsets],
      databases, backups, schedules, stores, services, gateways, routes, certificates, openebs,
      projectResources: {
        environments: usage.environments.map(row => ({...row, ...names.get(row.name)})),
        jobs: usage.jobs.map(row => ({...row, ...names.get(row.environment), ...builds.get(row.name.replace(/-(copy|check|backup|refresh|upgrade|restore)$/, ''))}))
      },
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
