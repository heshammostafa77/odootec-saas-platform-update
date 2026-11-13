const panels = new Map([
  ['CPU usage', ['cpu', /^(Odoo|PostgreSQL)$/]],
  ['Memory working set', ['memory', /^(Odoo|PostgreSQL)$/]],
  ['Odoo database size', ['database', /^Database$/]],
  ['Filestore', ['filestore', /^PostgreSQL attachments$/]],
  ['Request rate by response class', ['http', /^[1-5]xx$/]]
]);

export function customerMetrics(metrics) {
  const {start,end} = metrics || {};
  if (!Number.isFinite(start) || !Number.isFinite(end) || end-start !== 86400 ||
      !Array.isArray(metrics.panels)) return null;
  const charts = {};
  for (const panel of metrics.panels) {
    const definition = panels.get(panel?.title);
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
