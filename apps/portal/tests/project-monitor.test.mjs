import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorMarkers, projectMonitor } from '../chart/app/project-monitor.mjs';

const fakePrometheus = queries => async url => {
  queries.push(url.searchParams.get('query'));
  const range = url.pathname.endsWith('query_range');
  return Response.json({ status: 'success', data: { result: [{ metric: {}, ...(range ? { values: [[1, '1']] } : { value: [1, '2'] }) }] } });
};

test('HTTP panels follow Odoo.sh: requests split, concurrency max, response time and range tiles', async () => {
  const queries = [];
  const monitor = await projectMonitor({ prometheusUrl: 'http://prometheus.test', environment: 'sample', hours: 48, fetcher: fakePrometheus(queries) });
  const titles = monitor.panels.map(panel => panel.title);
  const http = titles.slice(titles.indexOf('HTTP') + 1, titles.indexOf('Mail'));
  assert.deepEqual(http, ['Requests', 'Concurrent requests (max)', 'Average response time', 'Average Response Time', 'Average Request Rate', 'Total Successful Requests']);
  assert.deepEqual(monitor.panels.find(panel => panel.title === 'Requests').series.map(series => series.name), ['Successes', 'Errors', 'Rate limited']);
  // Every Grafana-style placeholder is resolved; the step and range reach the queries.
  assert.ok(queries.every(query => !query.includes('$__')), queries.find(query => query.includes('$__')));
  assert.ok(queries.some(query => query.includes('envoy_response_code="429"')));
  assert.ok(queries.some(query => /max_over_time\(.*\[720s:30s\]\)/.test(query)));
  assert.ok(queries.some(query => query.includes('/ 172800')));
  assert.ok(queries.some(query => query.includes('[1440s]')), 'response time is smoothed over at least 10 minutes (2 steps)');
  // The store's panels are not shown on the project Monitor.
  assert.ok(!titles.includes('Request rate by response class'));
});

test('callers that ask by title still get the store panels with their series names', async () => {
  const monitor = await projectMonitor({ prometheusUrl: 'http://prometheus.test', environment: 'sample', hours: 24, fetcher: fakePrometheus([]),
    panelTitles: ['Request rate by response class', 'Active upstream requests', 'Average upstream response time', 'Requests'] });
  assert.deepEqual(monitor.panels.map(panel => panel.title), ['Requests', 'Request rate by response class', 'Active upstream requests', 'Average upstream response time']);
  assert.deepEqual(monitor.panels.find(panel => panel.title === 'Average upstream response time').series.map(series => series.name), ['Mean']);
});

test('deploy markers: this environment\'s deploys, automatic rollbacks and restores inside the range', () => {
  const at = seconds => new Date(seconds * 1000).toISOString();
  const markers = monitorMarkers({ environment: 'sample', start: 1000, end: 5000,
    builds: [
      { environment: 'sample', phase: 'succeeded', sha: 'a'.repeat(40), updatedAt: at(2000), commitMessage: 'Fix invoices\n\nbody' },
      { environment: 'sample', phase: 'rolled_back', sha: 'b'.repeat(40), updatedAt: at(3000) },
      { environment: 'sample', phase: 'failed', sha: 'c'.repeat(40), updatedAt: at(3500) },
      { environment: 'sample-stg-1', phase: 'succeeded', sha: 'd'.repeat(40), updatedAt: at(2500) },
      { environment: 'sample', development: true, phase: 'succeeded', sha: 'e'.repeat(40), updatedAt: at(2600) },
      { environment: 'sample', phase: 'succeeded', sha: 'f'.repeat(40), updatedAt: at(500) }],
    imports: [{ phase: 'completed', updatedAt: at(4000), restoredFrom: 'backup-1' }, { phase: 'failed', updatedAt: at(4100) },
      { phase: 'completed', environment: 'other', updatedAt: at(4200) }] });
  assert.deepEqual(markers, [
    { time: 2000, kind: 'deploy', label: 'Deployed aaaaaaa: Fix invoices' },
    { time: 3000, kind: 'rollback', label: 'Update bbbbbbb rolled back' },
    { time: 4000, kind: 'restore', label: 'Backup restored' }]);
});

test('System panels follow Odoo.sh; the old System panels stay available by title for the store', async () => {
  const queries = [];
  const monitor = await projectMonitor({ prometheusUrl: 'http://prometheus.test', environment: 'sample', hours: 6, fetcher: fakePrometheus(queries) });
  const titles = monitor.panels.map(panel => panel.title);
  assert.deepEqual(titles.slice(titles.indexOf('System') + 1, titles.indexOf('Storage')),
    ['Memory', 'CPU', 'IOPS', 'Average IO Throughput', 'Average IO Operation Rate', 'Average IO Operation Size', 'Total IO Throughput']);
  assert.deepEqual(monitor.panels.filter(panel => panel.tile).map(panel => panel.series.map(series => series.name).join('/')), ['Read/Write', 'Read/Write', 'Read/Write', 'Read/Write']);
  assert.ok(queries.some(query => /kube_pod_container_resource_limits\{.*resource="cpu"\}/.test(query)), 'CPU is a share of the limit');
  const titled = await projectMonitor({ prometheusUrl: 'http://prometheus.test', environment: 'sample', hours: 6, fetcher: fakePrometheus([]),
    panelTitles: ['CPU usage', 'Memory working set', 'Pod disk operations', 'Pod disk throughput'] });
  assert.deepEqual(titled.panels.map(panel => panel.title), ['Memory working set', 'CPU usage', 'Pod disk operations', 'Pod disk throughput']);
  assert.deepEqual(titled.panels[0].series.map(series => series.name), ['Odoo', 'PostgreSQL']);
});

test('Monitor pod patterns match only the environment\'s own pods, never a project whose name extends it (audit run 3)', async () => {
  const { readFileSync } = await import('node:fs');
  const { gunzipSync } = await import('node:zlib');
  const definitions = JSON.parse(gunzipSync(readFileSync(new URL('../chart/app/project-monitor.json.gz', import.meta.url))));
  const exprs = definitions.flatMap(p => (p.targets || []).map(t => t.expr));
  const patterns = [...new Set(exprs.flatMap(e => [...e.matchAll(/(?:pod|persistentvolumeclaim)=~"([^"]+)"/g)].map(m => m[1])))];
  assert.ok(patterns.length >= 3);
  const own = ['a-odoo-6f4f449bbc-ss5sg', 'a-odoo-7d6c94zzvb', 'a-db-1'], others = ['a-odoo-x-odoo-6f4f449bbc-ss5sg', 'a-odoo-x-db-1', 'a-odoo-x-odoo-7d6c94zzvb'];
  for (const pattern of patterns) {
    const re = new RegExp('^(?:' + pattern.replaceAll('${environment:regex}', 'a') + ')$');
    assert.ok(own.some(name => re.test(name)), pattern + ' matches an own pod');
    for (const name of others) assert.equal(re.test(name), false, pattern + ' must not match ' + name);
  }
});

test('CPU splits Odoo by worker type from the worker counter and falls back to one Odoo series without it', async () => {
  const { readFileSync } = await import('node:fs');
  const definitions = JSON.parse(readFileSync(new URL('../chart/app/project-monitor.json', import.meta.url), 'utf8'));
  const cpu = definitions.find(panel => panel.title === 'CPU');
  // Odoo and PostgreSQL keep their positions, so their colours do not change when the split appears.
  assert.deepEqual(cpu.targets.map(target => target.legendFormat), ['Odoo', 'PostgreSQL', 'Odoo HTTP workers', 'Odoo cron workers']);
  const [rest, , http, cron] = cpu.targets.map(target => target.expr);
  assert.match(http, /hmlab_odoo_process_cpu_seconds_total\{.*kind=~"http"\}/);
  assert.match(cron, /hmlab_odoo_process_cpu_seconds_total\{.*kind=~"cron"\}/);
  const total = 'sum(rate(container_cpu_usage_seconds_total{' + rest.split('container_cpu_usage_seconds_total{')[1].split('}[')[0] + '}[$__rate_interval]))';
  const workers = rest.split(' - ')[1].split(', 0)')[0];
  assert.equal(rest.split(' / ')[0], '100 * (clamp_min(' + total + ' - ' + workers + ', 0) or ' + total + ')');
  assert.match(workers, /^sum\(rate\(hmlab_odoo_process_cpu_seconds_total\{.*kind=~"http\|cron"\}\[\$__rate_interval\]\)\)$/);
  for (const expr of [rest, http, cron]) assert.match(expr, /\/ sum\(kube_pod_container_resource_limits\{.*resource="cpu"\}\)$/);
});
