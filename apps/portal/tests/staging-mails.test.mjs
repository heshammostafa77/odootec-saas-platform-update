import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAIL_INSTALLED_QUERY, mailBodyQuery, mailListQuery, parseMailList, stagingMails } from '../chart/app/staging-mails.mjs';
import { developerRequest } from '../chart/app/project-access.mjs';

const pilot = {project: 'sample-stg-abc', workloadNamespace: 'projects'};
const kubernetes = async path => { assert.equal(path, '/apis/postgresql.cnpg.io/v1/namespaces/projects/clusters/sample-stg-abc-db'); return {status: 200, data: {status: {currentPrimary: 'sample-stg-abc-db-1'}}}; };
const row = {id: 7, state: 'exception', date: '2026-11-21T04:13:24', sender: '"OdooBot" <odoobot@example.com>', recipients: 'a@example.com, b@example.com',
  cc: null, failure: '111\nConnection refused', subject: 'Invitation', model: 'res.partner', res_id: 3, attachments: ['quote.pdf']};

test('the list reads the Staging queue read-only from its own primary and only after checking the mail tables exist',async()=>{
  const asked = [];
  const read = async (ns, pod, sql, max) => { asked.push({ns, pod, sql}); return sql === MAIL_INSTALLED_QUERY ? 't' : JSON.stringify({installed: true, total: 1, mails: [row]}); };
  const [status, body] = await stagingMails({kubernetes, read})(pilot);
  assert.equal(status, 200);
  assert.deepEqual(body.mails[0], {id: 7, state: 'exception', date: '2026-11-21T04:13:24', from: '"OdooBot" <odoobot@example.com>', to: 'a@example.com, b@example.com',
    cc: '', subject: 'Invitation', failure: '111\nConnection refused', model: 'res.partner', resId: 3, attachments: ['quote.pdf']});
  assert.deepEqual(asked.map(a => [a.ns, a.pod]), [['projects', 'sample-stg-abc-db-1'], ['projects', 'sample-stg-abc-db-1']]);
  assert.equal(asked[0].sql, MAIL_INSTALLED_QUERY);
});
test('without the mail module the tab says so; a database that does not answer is an error',async()=>{
  assert.deepEqual((await stagingMails({kubernetes, read: async () => 'f'})(pilot))[1].installed, false);
  assert.equal((await stagingMails({kubernetes, read: async () => null})(pilot))[0], 502);
  assert.equal((await stagingMails({kubernetes: async () => ({status: 404}), read: async () => 't'})(pilot))[0], 409);
});
test('one message body by numeric id only',async()=>{
  const read = async (ns, pod, sql) => { assert.match(sql, /WHERE mm\.id=42$/); return JSON.stringify({id: 42, body: '<p>Hello</p>'}); };
  assert.deepEqual(await stagingMails({kubernetes, read})(pilot, '42'), [200, {id: 42, body: '<p>Hello</p>'}]);
  for (const bad of ['0', '-1', '1;DROP', 'abc', '12345678901']) assert.equal((await stagingMails({kubernetes, read: async () => { throw Error('no read'); }})(pilot, bad))[0], 400, bad);
  assert.equal((await stagingMails({kubernetes, read: async () => ''})(pilot, '5'))[0], 404);
});
test('queries are bounded and parsing drops malformed rows',()=>{
  assert.match(mailListQuery(), /LIMIT 100\) r$/); assert.match(mailBodyQuery(9), /left\(.*200000\)/);
  assert.match(mailListQuery(), /to_jsonb\(mm\)->>'failure_reason'/, 'Odoo 10 has no failure_reason column');
  assert.equal(parseMailList('not json'), null);
  assert.deepEqual(parseMailList(JSON.stringify({mails: [{id: 'x'}, {id: 2, subject: 'ok'}]})).mails.map(m => m.id), [2]);
});
test('Mails are Staging only, Admins and that Staging’s Developers',()=>{
  const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  assert.match(github, /path === '\/api\/project-mails' && req\.method === 'GET'/);
  assert.match(github, /if \(!stage\) \{ send\(404, \{ error: 'Mails are captured on Staging environments only\.' \}\); return true; \}/);
  const data = {branch: 'PRD', developers: JSON.stringify(['dev'])};
  const stages = () => [{branch: 'STG-1', configured: true, developers: ['dev']}];
  assert.equal(developerRequest('/api/project-mails', 'POST', 'STG-1', data, stages), false);
  const setup = readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8');
  assert.match(setup, /staging-mails\.mjs: \|\n\{\{ \.Files\.Get "app\/staging-mails\.mjs" \| indent 4 \}\}/);
});

test('the sender falls back to the author when the message has no From address', () => {
  assert.match(mailListQuery(), /coalesce\(nullif\(msg\.email_from,''\), \(SELECT coalesce\(nullif\(p\.email,''\), p\.name\) FROM res_partner p WHERE p\.id=msg\.author_id\)\) AS sender/);
});
