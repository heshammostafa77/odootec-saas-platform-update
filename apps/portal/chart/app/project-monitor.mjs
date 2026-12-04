import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {podRequest,quantity} from './staging-capacity.mjs';
import {localPostgresDiskUsage} from './pvc-disk-usage.mjs';

const measureLocalDisk = localPostgresDiskUsage();

export async function projectResourceSnapshot({projects, namespace, kubernetes, prometheusUrl, fetcher=fetch, localDiskUsage=measureLocalDisk}) {
  const checkedAt = new Date().toISOString();
  if (!projects.length) return {checkedAt, instances:[], partial:false};
  const core = '/api/v1/namespaces/' + namespace;
  const scope = 'namespace=' + JSON.stringify(namespace);
  const containers = scope + ',container!="",container!="POD",image!=""';
  async function list(resource) {
    const items = [];
    let cursor;
    do {
      const query = new URLSearchParams({limit:'500', ...(cursor && {continue:cursor})});
      const result = await kubernetes(core + '/' + resource + '?' + query);
      if (result.status!==200) throw Error('Project resource inventory is unavailable.');
      items.push(...result.data.items);
      cursor = result.data.metadata?.continue;
    } while (cursor);
    return items;
  }
  async function metric(query, label) {
    if (!prometheusUrl) throw Error('Prometheus is unavailable.');
    const url = new URL('/api/v1/query',prometheusUrl);
    url.search = new URLSearchParams({query,time:Date.parse(checkedAt)/1000});
    const response = await fetcher(url,{signal:AbortSignal.timeout(6500)});
    const body = await response.json();
    if (!response.ok || body.status!=='success') throw Error('Metric query failed.');
    return new Map(body.data.result.flatMap(sample=>{
      const value = Number(sample.value[1]);
      return Number.isFinite(value) && value>=0 ? [[sample.metric[label],value]] : [];
    }));
  }
  const network = direction => 'sum by (pod) (max by (pod,interface) (rate(container_network_'+direction+'_bytes_total{'+scope+',pod!="",interface!="lo"}[5m])))';
  const [pods,claims,metrics] = await Promise.all([
    list('pods'), list('persistentvolumeclaims'),
    Promise.allSettled([
      metric('sum by (pod) (rate(container_cpu_usage_seconds_total{'+containers+'}[5m]))','pod'),
      metric('sum by (pod) (container_memory_working_set_bytes{'+containers+'})','pod'),
      metric('max by (cnpg_cluster) (cnpg_pg_database_size_bytes{'+scope+',datname="odoo"})','cnpg_cluster'),
      metric('max by (persistentvolumeclaim) (kubelet_volume_stats_used_bytes{'+scope+'})','persistentvolumeclaim'),
      metric(network('receive'),'pod'), metric(network('transmit'),'pod')
    ])
  ]);
  const [cpu,memory,database,disk,rx,tx] = metrics.map(result=>result.value || new Map());
  const sum = values => values.length && values.every(Number.isFinite) ? values.reduce((a,b)=>a+b,0) : null;
  const configuredBytes = value => {
    try { return quantity(value) || null; } catch { return null; }
  };
  const requested = (pod, resource) => {
    try { return podRequest(pod,resource); } catch { return null; }
  };
  const running = pods.filter(pod=>pod.status?.phase==='Running' && !pod.metadata.deletionTimestamp &&
    !pod.metadata.ownerReferences?.some(owner=>owner.kind==='Job'));
  const byLabel = (items,key) => Map.groupBy(items,item=>item.metadata.labels?.[key]);
  const appPods = byLabel(running,'hmlab.io/project');
  const dbPods = byLabel(running,'cnpg.io/cluster');
  const dbClaims = byLabel(claims.filter(claim=>claim.status?.phase==='Bound'),'cnpg.io/cluster');
  const runningInstances = projects.flatMap(({id,name})=>{
    const app = (appPods.get(name) || []).filter(pod=>pod.spec.containers.some(container=>container.name==='odoo'));
    if (!app.some(pod=>pod.status.containerStatuses?.some(container=>container.name==='odoo'&&container.ready))) return [];
    const cluster = name+'-db';
    return [{id, cluster, app, postgres:dbPods.get(cluster) || [], storage:dbClaims.get(cluster) || []}];
  });
  const localDisk = localDiskUsage(namespace, runningInstances.flatMap(({cluster,postgres,storage}) =>
    storage.map(claim => ({claim, pods:postgres, cluster}))));
  const instances = runningInstances.map(({id,cluster,app,postgres,storage})=>{
    const group = [...new Set([...app, ...postgres])];
    const podSum = (values,pods=group) => sum(pods.map(pod=>values.get(pod.metadata.name)));
    const limits = (resource,pods=group) => sum(pods.flatMap(pod=>pod.spec.containers.map(container=>
      configuredBytes(container.resources?.limits?.[resource]))));
    // Combined figures stay for the totals; the per-role figures let the table show which pod is busy.
    const role = pods => ({
      memoryBytes:podSum(memory,pods), memoryLimitBytes:limits('memory',pods),
      memoryRequestBytes:sum(pods.map(pod=>requested(pod,'memory'))),
      cpuCores:podSum(cpu,pods), cpuLimitCores:limits('cpu',pods),
      cpuRequestCores:sum(pods.map(pod=>requested(pod,'cpu')))
    });
    return {
      id, cpuCores:podSum(cpu), memoryBytes:podSum(memory),
      cpuRequestCores:sum(group.map(pod=>requested(pod,'cpu'))),
      cpuLimitCores:limits('cpu'),
      memoryRequestBytes:sum(group.map(pod=>requested(pod,'memory'))),
      memoryLimitBytes:limits('memory'),
      odoo:role(app), postgres:role(postgres),
      databaseBytes:database.get(cluster) ?? null,
      diskUsedBytes:sum(storage.map(claim =>
        (claim.spec?.storageClassName === 'hmlab-project-local' ? localDisk : disk).get(claim.metadata.name))),
      diskCapacityBytes:sum(storage.map(claim=>configuredBytes(claim.status.capacity?.storage))),
      receiveBytesPerSecond:podSum(rx), transmitBytesPerSecond:podSum(tx)
    };
  });
  const cluster = await clusterRoom({kubernetes,metric}).catch(()=>null);
  return {checkedAt,instances,cluster,partial:metrics.some(result=>result.status==='rejected')};
}

// Room on the worker nodes: what the pods have booked (requests) against what the workers can allocate. Best effort:
// a missing figure is null and the page leaves the line out.
async function clusterRoom({kubernetes,metric}) {
  const nodes = await kubernetes('/api/v1/nodes');
  if (nodes.status!==200) return null;
  const workers = nodes.data.items.filter(node=>!Object.hasOwn(node.metadata.labels||{},'node-role.kubernetes.io/control-plane'));
  const allocatable = resource => sum(workers.map(node=>{
    try { return quantity(node.status?.allocatable?.[resource] ?? '0'); } catch { return null; }
  }));
  const booked = async query => {
    try { return [...(await metric(query,'')).values()][0] ?? null; } catch { return null; }
  };
  return {
    workers:workers.length,
    memoryAllocatableBytes:allocatable('memory'), cpuAllocatableCores:allocatable('cpu'),
    memoryBookedBytes:await booked('sum(namespace_memory:kube_pod_container_resource_requests:sum)'),
    cpuBookedCores:await booked('sum(namespace_cpu:kube_pod_container_resource_requests:sum)')
  };
}
const sum = values => values.length && values.every(Number.isFinite) ? values.reduce((a,b)=>a+b,0) : null;

export { projectResourceSnapshot as saasResourceSnapshot };

const adminPanels = [
  ['Database transactions','tx/s',[
    ['Committed','sum(rate(cnpg_pg_stat_database_xact_commit{DB}[$__rate_interval]))'],
    ['Rolled back','sum(rate(cnpg_pg_stat_database_xact_rollback{DB}[$__rate_interval]))']
  ]],
  ['Database row writes','rows/s',[
    ['Inserted','sum(rate(cnpg_pg_stat_database_tup_inserted{DB}[$__rate_interval]))'],
    ['Updated','sum(rate(cnpg_pg_stat_database_tup_updated{DB}[$__rate_interval]))'],
    ['Deleted','sum(rate(cnpg_pg_stat_database_tup_deleted{DB}[$__rate_interval]))']
  ]],
  ['Database block reads','blocks/s',[
    ['Cache hits','sum(rate(cnpg_pg_stat_database_blks_hit{DB}[$__rate_interval]))'],
    ['Disk reads','sum(rate(cnpg_pg_stat_database_blks_read{DB}[$__rate_interval]))']
  ]],
  ['Database temporary writes','B/s',[
    ['Temporary data','sum(rate(cnpg_pg_stat_database_temp_bytes{DB}[$__rate_interval]))']
  ]],
  ['Database deadlocks and conflicts','events / 15 min',[
    ['Deadlocks','sum(increase(cnpg_pg_stat_database_deadlocks{DB}[15m]))'],
    ['Conflicts','sum(increase(cnpg_pg_stat_database_conflicts{DB}[15m]))']
  ]],
  ['Odoo application latency (p95)','s',[
    ['p95','histogram_quantile(0.95, sum by (le) (rate(hmlab_odoo_request_duration_seconds_bucket{ENV}[$__rate_interval])))']
  ]],
  ['Odoo log events','events / 15 min',[
    ['Errors','sum(increase(hmlab_odoo_errors_total{ENV}[15m]))'],
    ['Warnings','sum(increase(hmlab_odoo_warnings_total{ENV}[15m]))'],
    ['Memory limit','sum(increase(hmlab_odoo_odoo_memory_limit_total{ENV}[15m]))'],
    ['Serialization failures','sum(increase(hmlab_odoo_serialization_failures_total{ENV}[15m]))']
  ]]
].map(([title,unit,targets])=>({title,type:'timeseries',fieldConfig:{defaults:{unit}},targets:targets.map(([legendFormat,expr])=>({
  legendFormat,expr:expr.replace('{DB}','{namespace="hmlab-projects",cnpg_cluster="${environment}-db",datname="odoo"}')
    .replace('{ENV}','{environment="${environment}"}')
}))}));

// The store (apps/store/server/monitoring.mjs), the subscription summary and the admin usage view read these System
// and HTTP panels by title and series name. The project Monitor shows the Odoo.sh-style panels from
// project-monitor.json instead; these stay available to callers that ask for them by title.
const titledPanels = [{"title": "Memory working set", "description": "", "type": "timeseries", "fieldConfig": {"defaults": {"unit": "bytes"}, "overrides": []}, "targets": [{"expr": "sum(container_memory_working_set_bytes{namespace=\"hmlab-projects\",pod=~\"${environment:regex}-odoo-[a-z0-9]+(-[a-z0-9]{5})?\",container=\"odoo\"})", "legendFormat": "Odoo", "instant": false}, {"expr": "sum(container_memory_working_set_bytes{namespace=\"hmlab-projects\",pod=~\"${environment:regex}-db-[0-9]+\",container=\"postgres\"})", "legendFormat": "PostgreSQL", "instant": false}]}, {"title": "CPU usage", "description": "", "type": "timeseries", "fieldConfig": {"defaults": {"unit": "cores"}, "overrides": []}, "targets": [{"expr": "sum(rate(container_cpu_usage_seconds_total{namespace=\"hmlab-projects\",pod=~\"${environment:regex}-odoo-[a-z0-9]+(-[a-z0-9]{5})?\",container=\"odoo\"}[$__rate_interval]))", "legendFormat": "Odoo", "instant": false}, {"expr": "sum(rate(container_cpu_usage_seconds_total{namespace=\"hmlab-projects\",pod=~\"${environment:regex}-db-[0-9]+\",container=\"postgres\"}[$__rate_interval]))", "legendFormat": "PostgreSQL", "instant": false}]}, {"title": "Pod disk operations", "description": "Combined Odoo and PostgreSQL pod I/O reported by kubelet.", "type": "timeseries", "fieldConfig": {"defaults": {"unit": "iops"}, "overrides": []}, "targets": [{"expr": "sum(rate(container_fs_reads_total{namespace=\"hmlab-projects\",pod=~\"${environment:regex}-(odoo-[a-z0-9]+(-[a-z0-9]{5})?|db-[0-9]+)\",container=\"\"}[$__rate_interval]))", "legendFormat": "Read", "instant": false}, {"expr": "sum(rate(container_fs_writes_total{namespace=\"hmlab-projects\",pod=~\"${environment:regex}-(odoo-[a-z0-9]+(-[a-z0-9]{5})?|db-[0-9]+)\",container=\"\"}[$__rate_interval]))", "legendFormat": "Write", "instant": false}]}, {"title": "Pod disk throughput", "description": "", "type": "timeseries", "fieldConfig": {"defaults": {"unit": "Bps"}, "overrides": []}, "targets": [{"expr": "sum(rate(container_fs_reads_bytes_total{namespace=\"hmlab-projects\",pod=~\"${environment:regex}-(odoo-[a-z0-9]+(-[a-z0-9]{5})?|db-[0-9]+)\",container=\"\"}[$__rate_interval]))", "legendFormat": "Read", "instant": false}, {"expr": "sum(rate(container_fs_writes_bytes_total{namespace=\"hmlab-projects\",pod=~\"${environment:regex}-(odoo-[a-z0-9]+(-[a-z0-9]{5})?|db-[0-9]+)\",container=\"\"}[$__rate_interval]))", "legendFormat": "Write", "instant": false}]}, {"title": "Request rate by response class", "description": "Envoy upstream responses. This excludes requests rejected before routing.", "type": "timeseries", "fieldConfig": {"defaults": {"unit": "reqps"}, "overrides": []}, "targets": [{"expr": "sum by (envoy_response_code_class) (rate(envoy_cluster_upstream_rq_xx{envoy_cluster_name=~\"httproute/hmlab-projects/${environment:regex}-odoo/rule/.+\"}[$__rate_interval]))", "legendFormat": "{{envoy_response_code_class}}xx", "instant": false}]}, {"title": "Active upstream requests", "description": "", "type": "timeseries", "fieldConfig": {"defaults": {"unit": "short"}, "overrides": []}, "targets": [{"expr": "sum(envoy_cluster_upstream_rq_active{envoy_cluster_name=~\"httproute/hmlab-projects/${environment:regex}-odoo/rule/.+\"})", "legendFormat": "Active", "instant": false}]}, {"title": "Average upstream response time", "description": "", "type": "timeseries", "fieldConfig": {"defaults": {"unit": "ms"}, "overrides": []}, "targets": [{"expr": "sum(rate(envoy_cluster_upstream_rq_time_sum{envoy_cluster_name=~\"httproute/hmlab-projects/${environment:regex}-odoo/rule/.+\"}[$__rate_interval])) / sum(rate(envoy_cluster_upstream_rq_time_count{envoy_cluster_name=~\"httproute/hmlab-projects/${environment:regex}-odoo/rule/.+\"}[$__rate_interval]))", "legendFormat": "Mean", "instant": false}]}, {"title": "Successful upstream responses", "description": "", "type": "stat", "fieldConfig": {"defaults": {"unit": "short"}, "overrides": []}, "targets": [{"expr": "sum(increase(envoy_cluster_upstream_rq_xx{envoy_cluster_name=~\"httproute/hmlab-projects/${environment:regex}-odoo/rule/.+\",envoy_response_code_class=\"2\"}[$__range]))", "legendFormat": "2xx", "instant": true}]}];

// Red dashed lines on the HTTP charts: deploys, automatic rollbacks and restores in the selected range.
export function monitorMarkers({ builds = [], imports = [], environment, start, end }) {
  const inRange = time => Number.isFinite(time) && time >= start && time <= end;
  const markers = [];
  for (const build of builds) {
    if (build.development || build.environment !== environment) continue;
    const time = Date.parse(build.updatedAt) / 1000;
    if (!inRange(time)) continue;
    const subject = String(build.commitMessage || '').split('\n')[0].slice(0, 80);
    if (build.phase === 'succeeded') markers.push({ time, kind: 'deploy', label: 'Deployed ' + String(build.sha).slice(0, 7) + (subject ? ': ' + subject : '') });
    else if (build.phase === 'rolled_back') markers.push({ time, kind: 'rollback', label: 'Update ' + String(build.sha).slice(0, 7) + ' rolled back' });
  }
  for (const item of imports) {
    if (item.phase !== 'completed' || (item.environment && item.environment !== environment)) continue;
    const time = Date.parse(item.updatedAt) / 1000;
    if (inRange(time)) markers.push({ time, kind: 'restore', label: item.restoredFrom ? 'Backup restored' : 'Database imported' });
  }
  return markers.sort((a, b) => a.time - b.time).slice(-50);
}

export const adminUsagePanelTitles = ['CPU usage','Memory working set','Odoo database size','Filestore',
  'PostgreSQL volume usage','Pod disk operations','Pod disk throughput','Request rate by response class',
  'Active upstream requests','Average upstream response time',...adminPanels.map(panel=>panel.title)];

export async function projectMonitor({prometheusUrl, environment, hours, namespace, panelTitles, adminUsage = false, fetcher = fetch}) {
  const end = Math.floor(Date.now() / 1000);
  const duration = hours * 3600;
  const step = Math.max(30, Math.ceil(duration / 240));
  const definitions = JSON.parse(gunzipSync(readFileSync(new URL('./project-monitor.json.gz', import.meta.url))));
  if (adminUsage) definitions.push(...adminPanels);
  if (panelTitles) definitions.push(...titledPanels);
  const expression = value => namespace
    ? value.replaceAll('hmlab-projects', namespace)
      .replaceAll('${environment:regex}-odoo/', '${environment:regex}/')
      .replaceAll('${environment:regex}-odoo-', '${environment:regex}-')
      .replaceAll('-(odoo-[a-z0-9]+(-[a-z0-9]{5})?|db-[0-9]+)', '-.+')
    : value;
  const panels = await Promise.all(definitions.filter(panel => !panelTitles || panelTitles.includes(panel.title)).map(async panel => {
    if (namespace && ['Mail', 'Odoo log statistics'].includes(panel.title)) return null;
    if (panel.type === 'row') return { title: panel.title, type: 'row' };
    const targets = namespace ? panel.targets.filter(target => target.expr.includes('hmlab-projects')) : panel.targets;
    if (!targets.length) return null;
    const queries = await Promise.allSettled(targets.map(async target => {
      const query = expression(target.expr).replaceAll('${environment:regex}', environment).replaceAll('${environment}', environment)
        .replaceAll('$__rate_interval', Math.max(120, step + 30) + 's').replaceAll('$__smooth_interval', Math.max(600, step * 2) + 's')
        .replaceAll('$__interval', step + 's').replaceAll('$__range_seconds', String(duration)).replaceAll('$__range', duration + 's');
      const url = new URL(target.instant ? '/api/v1/query' : '/api/v1/query_range', prometheusUrl);
      url.search = new URLSearchParams(target.instant ? { query, time: end } :
        { query, start: end - duration, end, step });
      const response = await fetcher(url, { signal: AbortSignal.timeout(6500) });
      const result = await response.json();
      if (!response.ok || result.status !== 'success') throw new Error('Metric query failed.');
      return result.data.result.map(series => ({
        name: target.legendFormat.replace(/\{\{(\w+)\}\}/g, (_, label) => series.metric[label] || ''),
        points: (series.values || [series.value]).map(([t, value]) => [t, Number.isFinite(Number(value)) ? Number(value) : null])
      }));
    }));
    return { title: panel.title, description: panel.description, type: panel.type, ...(panel.stack && { stack: true }), ...(panel.tile && { tile: true }),
      unit: panel.fieldConfig.defaults.unit, error: queries.some(q => q.status === 'rejected'),
      series: queries.flatMap(q => q.status === 'fulfilled' ? q.value : []) };
  }));
  return { panels: panels.filter(Boolean), start: end - duration, end };
}
