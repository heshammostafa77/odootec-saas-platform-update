// QA report v2.0 improvements: All demos filtered by consultant (A3-B) and the consultants CSV export (A1-C).
import assert from 'node:assert/strict';
import test from 'node:test';
import { csvCell } from '../server/app.mjs';
import { adminClient, client, consultant, createAdmin, databaseUrl, startPortal, testDb } from './helpers.mjs';

test('CSV cells are quoted and never run as spreadsheet formulas', () => {
  assert.equal(csvCell('Sara'), 'Sara');
  assert.equal(csvCell('Doe, Sara'), '"Doe, Sara"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  for (const start of ['+', '-', '@']) assert.equal(csvCell(start + '1'), "'" + start + '1');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(3), '3');
});

test('administrators filter all demos by consultant and export consultants as CSV', { skip:!databaseUrl }, async t => {
  const db = await testDb('admin_lists_test');
  const portal = await startPortal({ db });
  t.after(async () => { await portal.close(); await db.end(); });
  await createAdmin(db);
  const { admin } = await adminClient(portal);
  const sara = await consultant(db, portal, admin, 'sara@odootec.com', { fullName:'=Sara Formula' });
  const omar = await consultant(db, portal, admin, 'omar@odootec.com', { fullName:'Omar, Consultant' });
  const demo = (owner, label) => db.query(`INSERT INTO demos(owner_id,template_id,template_name,company,label,status,expires_at,warning_days,grace_days)
    VALUES ($1,'hr','HR Demo',$2,$2,'ready',now()+interval '5 days',2,3)`, [owner, label]);
  await demo(sara.id, 'sara-one'); await demo(sara.id, 'sara-two'); await demo(omar.id, 'omar-one');

  assert.equal((await admin.get('/admin/demos')).body.demos.length, 3);
  const saras = await admin.get('/admin/demos?status=all&owner=' + sara.id);
  assert.equal(saras.status, 200);
  assert.deepEqual(saras.body.demos.map(item => item.label).sort(), ['sara-one', 'sara-two']);
  assert.equal((await admin.get('/admin/demos?owner=not-an-id')).status, 422);
  assert.equal((await admin.get('/admin/demos?owner=' + sara.id + '&owner=' + omar.id)).status, 422, 'one consultant at a time');
  assert.equal((await sara.person.get('/admin/demos?owner=' + sara.id)).status, 403, 'consultants cannot use it');

  const csv = await admin.get('/admin/consultants.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /^text\/csv/);
  assert.match(csv.headers.get('content-disposition'), /^attachment; filename="odootec-demos-consultants-\d{4}-\d{2}-\d{2}\.csv"$/);
  const lines = csv.body.replace(/^\ufeff/, '').trim().split('\r\n');
  assert.equal(lines[0], 'Name,Email,Status,Demos in use,Demo limit,Authenticator,Requested,Last sign-in');
  assert.equal(lines.length, 3);
  assert.ok(lines.some(line => line.startsWith('"Omar, Consultant",omar@odootec.com,active,1,default (3),off,')), lines.join('\n'));
  assert.ok(lines.some(line => line.startsWith("'=Sara Formula,sara@odootec.com,active,2,")), 'a formula-like name stays text');
  assert.equal((await sara.person.get('/admin/consultants.csv')).status, 403);
  assert.equal((await client(portal).get('/admin/consultants.csv')).status, 403, 'like every admin API');
});
