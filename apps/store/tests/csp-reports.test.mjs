import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { storeApp } from '../server/app.mjs';
import { createCspReportReceiver } from '../server/csp-reports.mjs';

test('CSP reports are opt-in and require bounded report or enforce JSON', async t => {
  for (const enabled of [false, true]) {
    const server = storeApp({ env: { STORE_CSP_REPORTS: String(enabled) } }).listen(0, '127.0.0.1');
    t.after(() => server.close());
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/__csp-report';
    const send = (report, type = 'application/csp-report') => fetch(url, {
      method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify({ 'csp-report': report })
    });
    const report = { disposition: 'report', 'effective-directive': 'script-src-elem' };
    assert.equal((await send(report)).status, enabled ? 204 : 404);
    if (!enabled) continue;
    assert.equal((await send(report, 'application/json')).status, 400);
    assert.equal((await send({ ...report, disposition: 'enforce' })).status, 204);
    assert.equal((await send({ ...report, disposition: 'other' })).status, 400);
    assert.equal((await send({ ...report, 'document-uri': 'a'.repeat(8192) })).status, 413);
  }
});

test('CSP logs contain only aggregate counts for a bounded set of directives', () => {
  const logs = [];
  const { receive, flush } = createCspReportReceiver({ log: line => logs.push(JSON.parse(line)) });
  for (const [disposition, directive] of [['report', 'script-src-elem'], ['report', 'script-src-elem'], ['enforce', 'untrusted-directive']]) {
    receive({ body: { 'csp-report': {
      disposition, 'effective-directive': directive,
      'document-uri': 'https://store.example.test/account?customer=synthetic',
      'blocked-uri': 'https://synthetic.example.test'
    } } }, { status(code) { assert.equal(code, 204); return this; }, end() {} });
  }
  flush();
  flush();
  assert.deepEqual(logs, [{ event: 'store.csp.violation', counts: { 'report:script-src-elem': 2, 'enforce:other': 1 } }]);
});
