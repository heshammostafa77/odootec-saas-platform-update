import {readFileSync} from 'node:fs';

export async function projectMonitor({prometheusUrl, environment, hours, namespace, panelTitles, fetcher = fetch}) {
  const end = Math.floor(Date.now() / 1000);
  const duration = hours * 3600;
  const step = Math.max(30, Math.ceil(duration / 240));
  const definitions = JSON.parse(readFileSync(new URL('./project-monitor.json', import.meta.url)));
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
