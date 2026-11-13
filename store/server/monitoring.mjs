const panels = new Map([
  ['CPU usage', ['cpu', /^(Odoo|PostgreSQL)$/]],
  ['Memory working set', ['memory', /^(Odoo|PostgreSQL)$/]],
  ['Odoo database size', ['database', /^Database$/]],
  ['Filestore', ['filestore', /^PostgreSQL attachments$/]],
  ['Request rate by response class', ['http', /^[1-5]xx$/]]
]);

const usagePanels=new Map([...panels,
  ['PostgreSQL volume usage',['volume',/^(Used|Capacity)$/]],
  ['Pod disk operations',['iops',/^(Read|Write)$/]],
  ['Pod disk throughput',['diskRate',/^(Read|Write)$/]],
  ['Active upstream requests',['activeRequests',/^Active$/]],
  ['Average upstream response time',['upstreamLatency',/^Mean$/]],
  ['Database transactions',['transactions',/^(Committed|Rolled back)$/]],
  ['Database row writes',['rowWrites',/^(Inserted|Updated|Deleted)$/]],
  ['Database block reads',['blockReads',/^(Cache hits|Disk reads)$/]],
  ['Database temporary writes',['tempWrites',/^Temporary data$/]],
  ['Database deadlocks and conflicts',['dbErrors',/^(Deadlocks|Conflicts)$/]],
  ['Odoo application latency (p95)',['odooLatency',/^p95$/]],
  ['Odoo log events',['logEvents',/^(Errors|Warnings|Memory limit|Serialization failures)$/]]
]);

export function customerMetrics(metrics,{adminUsage=false,hours=24}={}) {
  const {start,end} = metrics || {};
  if (!Number.isFinite(start) || !Number.isFinite(end) || end-start !== (adminUsage?hours:24)*3600 ||
      !Array.isArray(metrics.panels)) return null;
  const charts = {};
  for (const panel of metrics.panels) {
    const definition = (adminUsage?usagePanels:panels).get(panel?.title);
    if (!definition || !Array.isArray(panel.series)) continue;
    const [key, allowedNames] = definition;
    charts[key] = panel.series.filter(series => allowedNames.test(series?.name) && Array.isArray(series.points))
      .slice(0, 5).map(({name, points}) => ({
        name,
        points: points.slice(0, 241).filter(point => Array.isArray(point) &&
          Number.isFinite(point[0]) && point[0] >= start && point[0] <= end &&
          Number.isFinite(point[1]) && point[1] >= 0).map(([time,value]) => [time,value])
      }));
  }
  return {start,end,charts};
}
