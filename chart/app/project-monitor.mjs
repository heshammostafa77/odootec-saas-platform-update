import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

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

export const adminUsagePanelTitles = ['CPU usage','Memory working set','Odoo database size','Filestore',
  'PostgreSQL volume usage','Pod disk operations','Pod disk throughput','Request rate by response class',
  'Active upstream requests','Average upstream response time',...adminPanels.map(panel=>panel.title)];

export async function projectMonitor({prometheusUrl, environment, hours, namespace, panelTitles, adminUsage = false, fetcher = fetch}) {
  const end = Math.floor(Date.now() / 1000);
  const duration = hours * 3600;
  const step = Math.max(30, Math.ceil(duration / 240));
  const definitions = JSON.parse(gunzipSync(readFileSync(new URL('./project-monitor.json.gz', import.meta.url))));
  if (adminUsage) definitions.push(...adminPanels);
  const expression = value => namespace
    ? value.replaceAll('hmlab-projects', namespace)
      .replaceAll('${environment:regex}-odoo/', '${environment:regex}/')
      .replaceAll('${environment:regex}-odoo-', '${environment:regex}-')
      .replaceAll('-(odoo-.+|db-[0-9]+)', '-.+')
    : value;
  const panels = await Promise.all(definitions.filter(panel => !panelTitles || panelTitles.includes(panel.title)).map(async panel => {
    if (namespace && ['Mail', 'Odoo log statistics'].includes(panel.title)) return null;
    if (panel.type === 'row') return { title: panel.title, type: 'row' };
    const targets = namespace ? panel.targets.filter(target => target.expr.includes('hmlab-projects')) : panel.targets;
    if (!targets.length) return null;
    const queries = await Promise.allSettled(targets.map(async target => {
      const query = expression(target.expr).replaceAll('${environment:regex}', environment).replaceAll('${environment}', environment)
        .replaceAll('$__rate_interval', Math.max(120, step + 30) + 's').replaceAll('$__range', duration + 's');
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
    return { title: panel.title, description: panel.description, type: panel.type,
      unit: panel.fieldConfig.defaults.unit, error: queries.some(q => q.status === 'rejected'),
      series: queries.flatMap(q => q.status === 'fulfilled' ? q.value : []) };
  }));
  return { panels: panels.filter(Boolean), start: end - duration, end };
}
