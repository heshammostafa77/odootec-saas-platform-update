import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { internalError, publicError, publicMessage, publicText } from '../chart/app/public-text.mjs';

test('internal addresses never reach users', () => {
  assert.equal(publicText('Could not connect to the endpoint URL: "https://10.0.0.54:9000/hmlab-postgres/portal/x.zip"'),
    'Could not connect to the endpoint URL: "[internal address]"');
  assert.equal(publicText('connect to 10.0.0.54:9000 failed'), 'connect to [internal address] failed');
  assert.equal(publicText('host kfc-db-rw.hmlab-projects.svc.cluster.local:5432 refused'), 'host [internal address] refused');
  assert.equal(publicText('http://platform-setup.hmlab-platform.svc/api/x'), '[internal address]');
  assert.equal(publicText('172.16.4.2 and 192.168.1.10 and 172.32.0.1'), '[internal address] and [internal address] and 172.32.0.1');
  assert.equal(publicText('GET /api/v1/namespaces/hmlab-projects/pods/x failed'), 'GET [internal path] failed');
  for (const keep of ['Odoo 18.0 · version 18.0.1.0.0', 'https://kfc.dev.odootec.com/web', '8.8.8.8 is public', 'Merge STG-1 into PRD'])
    assert.equal(publicText(keep), keep);
});

test('Kubernetes and plumbing errors become plain wording with a reference', () => {
  assert.equal(publicError('Backup Kubernetes operation failed (403)', 'ab12cd34'),
    'The backup service could not complete this step (code 403). Try again; if it keeps happening, contact support (reference ab12cd34).');
  assert.match(publicError('Import Kubernetes operation failed (500)', 'r'), /^The import service could not complete this step \(code 500\)/);
  assert.match(publicError('Kubernetes API timed out', 'r'), /^The platform did not answer in time\./);
  assert.match(publicError('Kubernetes response exceeded the bounded size limit.', 'r'), /^The platform could not complete this step\./);
  assert.match(publicError('GitHub request failed (502).', 'r'), /^GitHub did not accept the request \(code 502\)/);
  // Messages written for users pass through (only addresses are masked).
  assert.equal(publicError('Wait for the current build or backup to finish.', 'r'), 'Wait for the current build or backup to finish.');
  assert.equal(internalError('Type the exact project name to confirm deletion.'), null);
});

test('the portal masks its request errors and the texts it returns', () => {
  const read = name => readFileSync(new URL('../chart/app/' + name, import.meta.url), 'utf8');
  const github = read('github.mjs');
  assert.match(github, /send\(error\.status\|\|502, \{ error: publicError\(error\.message, reference\) \}\)/);
  assert.match(github, /console\.error\('Request failed \[' \+ reference \+ '\]'/);
  assert.match(github, /result\.body\.logs = publicText\(result\.body\.logs\)/);
  const builds = read('builds.mjs');
  assert.match(builds, /message: publicMessage\(message\)/);
  assert.match(builds, /logs: publicText\(logs\)/);
  assert.match(builds, /warnings\.map\(publicText\)/);
  assert.match(read('project-imports.mjs'), /message:publicMessage\(message\)/);
  assert.match(readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8'), /public-text\.mjs: \|/);
});

test('users see OdooTec, not HMLAB, and the Status page shows no storage address', () => {
  const read = name => readFileSync(new URL('../chart/app/' + name, import.meta.url), 'utf8');
  assert.match(read('project-merge.mjs'), /' via OdooTec' \+ mergedByTrailer/);
  assert.match(read('project-status.mjs'), /name:storage\?'Off-site backup storage'/);
  assert.doesNotMatch(read('project-status.mjs'), /new URL\(storage\.endpoint\)/);
  assert.match(read('project-shell.mjs'), /ODOOTEC CLOUD/);
  assert.match(read('github.mjs'), /OdooTec Starter Addon/);
});

test('the Logs view leaves kubelet page checks out of the newest 500 lines and hides session ids', async () => {
  const { logView } = await import('../chart/app/saas-subscriptions.mjs');
  const probe = '2026-11-25 20:36:51 16 INFO odoo odoo.http.server: 10.0.0.52 S/yGLAOmjF - "GET /web/login?db=odoo HTTP/1.1" 200 6599 5';
  const lines = [];
  for (let i = 0; i < 700; i++) lines.push(probe, 'INFO odoo S/abc-12 "POST /web/dataset/call_kw HTTP/1.1" 200 ' + i);
  lines.push('WARNING odoo "GET /web/login?db=odoo HTTP/1.1" 500 failed', '');
  const view = logView(lines.join('\n')).split('\n').filter(Boolean);
  assert.equal(view.length, 500);
  assert.ok(!view.some(line => line.includes('" 200 6599')), 'successful page checks are gone');
  assert.match(view.at(-1), /500 failed/); assert.match(view.at(-2), / 699$/);
  assert.ok(view.every(line => !/S\/(?!\[redacted\])\w/.test(line)), 'session ids are hidden');
  assert.match(readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8'), /tailLines:'3000',limitBytes:'2000000'/);
});

test('build and import messages never mention Kubernetes, including ones stored before the plain wording',()=>{
  assert.equal(publicMessage('Import job failed. Check Kubernetes events.'),'The import service could not complete this step.');
  assert.equal(publicMessage('Build job failed or timed out. Check its Kubernetes events.'),'The build service could not complete this step.');
  assert.equal(publicMessage('Checks passed and revision deployed without downtime'),'Checks passed and revision deployed without downtime');
  for (const file of ['builds.mjs','project-imports.mjs']) {
    const source = readFileSync(new URL('../chart/app/' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /Check (its )?Kubernetes events/, file);
    assert.match(source, /message: ?publicMessage\(message\)/, file + ' lists messages through publicMessage');
  }
  const builds = readFileSync(new URL('../chart/app/builds.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(builds, /return 'Build could not be scheduled: '\+/, 'the scheduler reason is logged, not shown');
});
