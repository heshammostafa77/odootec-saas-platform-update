// End-to-end flow against a fake engine that implements docs/demos-portal/ENGINE-API.md:
// approval gate, templates (pin and Test this commit), quota and cap, idempotent provisioning,
// access, extension rules, and the expiry timeline (warning, stop, delete after grace).
import assert from 'node:assert/strict';
import test from 'node:test';
import { engine as engineClient } from '../server/engine.mjs';
import { sweep } from '../server/jobs.mjs';
import { startFakeEngine } from './fake-engine.mjs';
import { adminClient, client, consultant, createAdmin, databaseUrl, drain, password, startPortal, testDb } from './helpers.mjs';

const sha = n => String(n).repeat(40).slice(0, 40);

test('Demos portal runs a consultant demo through its whole life', { skip:!databaseUrl }, async t => {
  const db = await testDb('demos_flow');
  t.after(() => db.end());
  const fake = await startFakeEngine();
  t.after(fake.close);
  const engine = engineClient({ DEMOS_ENGINE_URL:fake.url, DEMOS_ENGINE_TOKEN:fake.token });
  const portal = await startPortal({ db, engine });
  t.after(portal.close);
  const sent = [];
  const deliver = async (to, message) => { sent.push({ to, subject:message.subject, text:message.text }); };
  const work = () => drain(db, { engine, deliver, origin:portal.origin });
  fake.state.commits.set('odootec/hr-demo-kit', [
    { sha:sha(4), message:'HR kit 1.1', author:'dev', date:'2026-11-18T10:00:00Z' },
    { sha:sha(3), message:'HR kit 1.0', author:'dev', date:'2026-11-10T10:00:00Z' }]);
  fake.state.commits.set('odootec/fund-saas-kit', [{ sha:sha(5), message:'No seed module', hasInitialDatabase:false }]);

  await createAdmin(db);
  const { admin } = await adminClient(portal);

  await t.test('administrator maps, pins and tests templates through the engine', async () => {
    const empty = await admin.get('/admin/templates');
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    assert.deepEqual(empty.body.templates, []);
    // The pickers list the repositories the GitHub App can read on each allowed account, then branches.
    const repos = await admin.get('/admin/templates/repositories');
    assert.equal(repos.status, 200, JSON.stringify(repos.body));
    assert.deepEqual(repos.body.accounts, ['odootec', 'consultant-org']);
    assert.ok(repos.body.repositories.some(entry => entry.repository === 'odootec/hr-demo-kit' && entry.defaultBranch === 'main'));
    const branches = await admin.get('/admin/templates/branches?repository=odootec/hr-demo-kit');
    assert.deepEqual(branches.body, { defaultBranch:'main', branches:['main', 'feature'] });
    assert.equal((await admin.get('/admin/templates/branches?repository=not a repo')).status, 422);
    const commits = await admin.get('/admin/templates/commits?repository=odootec/hr-demo-kit&ref=main');
    assert.equal(commits.status, 200);
    assert.deepEqual(commits.body.commits.map(c => c.sha), [sha(4), sha(3)]);
    const source = { repository:'odootec/hr-demo-kit', ref:'main', commitSha:sha(3), odooRelease:'19-enterprise' };
    assert.equal((await admin.patch('/admin/templates/hr', { name:'HR Demo', source, revision:null })).status, 200);
    // Optimistic revision: a stale revision is refused by the engine.
    assert.equal((await admin.patch('/admin/templates/hr', { name:'HR Demo', source, revision:null })).status, 409);
    const missing = await admin.patch('/admin/templates/fund', { name:'Fund Management Demo',
      source:{ repository:'odootec/fund-saas-kit', ref:'main', odooRelease:'19-enterprise' }, revision:null });
    assert.equal(missing.status, 422);
    assert.match(missing.body.error, /initial_database/);
    assert.equal((await admin.patch('/admin/templates/fund', { name:'Fund Management Demo', source:null, revision:null })).status, 200);
    assert.equal((await admin.patch('/admin/templates/Bad!', { name:'x', source:null })).status, 422);

    // Test this commit: a newer candidate commit, without pinning it.
    const tried = await admin.post('/admin/templates/hr/test', { source:{ ...source, commitSha:sha(4) } });
    assert.equal(tried.status, 201, JSON.stringify(tried.body));
    assert.match(tried.body.demo.label, /^test-hr-[0-9a-f]{4}$/);
    await work();
    const testCall = fake.state.calls.find(call => call.path === '/api/internal/managed-saas/packages/test');
    assert.equal(testCall.body.package, 'hr');
    assert.equal(testCall.body.source.commitSha, sha(4));
    assert.equal(testCall.body.customerEmail, 'hmr@odootec.com');
    const listed = await admin.get('/admin/templates');
    assert.equal(listed.body.tests.length, 1);
    assert.equal(listed.body.tests[0].status, 'ready');
    // Pin the tested commit.
    const hr = listed.body.templates.find(item => item.id === 'hr');
    assert.equal(hr.source.revision, sha(3));
    assert.equal((await admin.patch('/admin/templates/hr', { name:'HR Demo', source:{ ...source, commitSha:sha(4) }, revision:hr.revision })).status, 200);
    assert.equal((await admin.get('/admin/templates')).body.templates.find(item => item.id === 'hr').source.revision, sha(4));

    // The test demo is removed after one day, outside every limit.
    await db.query("UPDATE demos SET expires_at=now()-interval '1 minute' WHERE kind='test'");
    await sweep(db);
    await work();
    const { rows:[testDemo] } = await db.query("SELECT status FROM demos WHERE kind='test'");
    assert.equal(testDemo.status, 'deleted');
    assert.ok(fake.state.calls.some(call => call.path.endsWith('/remove')));
  });

  let sara, demoId;
  await t.test('a consultant signs up, waits for approval, then sees only mapped templates', async () => {
    const pending = await consultant(db, portal, admin, 'sara.consultant@odootec.com', { approve:false });
    const waiting = await pending.person.post('/session', { email:'sara.consultant@odootec.com', password });
    assert.equal(waiting.status, 403);
    assert.equal(waiting.body.status, 'pending');
    assert.ok(sent.length === 0, 'mail is only sent by the worker');
    await work();
    assert.ok(sent.some(mail => mail.to === 'hmr@odootec.com' && /waiting for approval/.test(mail.subject)));
    assert.equal((await admin.post('/admin/consultants/' + pending.id + '/decision', { decision:'approve' })).status, 200);
    assert.equal((await admin.post('/admin/consultants/' + pending.id + '/decision', { decision:'decline' })).status, 409);
    await work();
    assert.ok(sent.some(mail => mail.to === 'sara.consultant@odootec.com' && /approved/.test(mail.subject)));
    assert.equal((await pending.person.post('/session', { email:'sara.consultant@odootec.com', password })).status, 200);
    sara = pending;
    const templates = await sara.person.get('/templates');
    assert.equal(templates.status, 200);
    assert.deepEqual(templates.body.templates.map(item => [item.id, item.available]).sort(), [['fund', false], ['hr', true]]);
    // The engine reports the edition capitalised ("Enterprise"); the card must still say Enterprise.
    assert.equal(templates.body.templates.find(item => item.id === 'hr').release, '19.0 Enterprise');
    // Consultants cannot reach administration.
    assert.equal((await sara.person.get('/admin/consultants')).status, 403);
  });

  await t.test('an administrator invites a consultant with any email; accepting creates an approved account', async () => {
    const outsider = 'partner@example.net';
    assert.equal((await client(portal).post('/accounts', { fullName:'Pat Partner', email:outsider, password })).status, 422);
    assert.equal((await admin.post('/admin/invitations', { role:'owner', email:outsider })).status, 422);
    assert.equal((await admin.post('/admin/invitations', { role:'consultant', email:'sara.consultant@odootec.com' })).status, 409);
    assert.equal((await sara.person.post('/admin/invitations', { role:'consultant', email:outsider })).status, 403);
    const invited = await admin.post('/admin/invitations', { role:'consultant', email:outsider, fullName:'Pat Partner' });
    assert.equal(invited.status, 201, JSON.stringify(invited.body));
    const listed = await admin.get('/admin/consultants');
    assert.deepEqual(listed.body.invitations.map(item => [item.email, item.invited_by]), [[outsider, 'hmr@odootec.com']]);
    assert.ok(!(await admin.get('/admin/administrators')).body.invitations.some(item => item.email === outsider));
    const { rows:[job] } = await db.query("SELECT payload->>'token' AS token FROM jobs WHERE kind='invite' AND payload->>'email'=$1", [outsider]);
    await work();
    const mail = sent.find(item => item.to === outsider);
    assert.match(mail.subject, /invited to OdooTec Demos/);
    assert.match(mail.text, /approved as soon as you accept/);
    const pat = client(portal);
    const lookup = await pat.post('/invitations/lookup', { token:job.token });
    assert.deepEqual(lookup.body.invitation, { email:outsider, fullName:'Pat Partner', invitedBy:'hmr@odootec.com', role:'consultant' });
    const accepted = await pat.post('/invitations/accept', { token:job.token, fullName:'Pat Partner', password });
    assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
    assert.equal(accepted.body.account.role, 'consultant');
    assert.equal(accepted.body.mfa, undefined);
    const session = await pat.get('/session');
    assert.equal(session.body.account.status ?? 'active', 'active');
    assert.equal(session.body.mfa.pending, false);
    assert.equal((await pat.get('/templates')).status, 200);
    assert.equal((await pat.get('/admin/consultants')).status, 403);
    assert.equal((await client(portal).post('/invitations/accept', { token:job.token, fullName:'Again', password })).status, 410);
    const after = (await admin.get('/admin/consultants')).body;
    assert.deepEqual(after.invitations, []);
    const person = after.consultants.find(item => item.email === outsider);
    assert.equal(person.status, 'active');
    const { rows:[reviewer] } = await db.query('SELECT b.email FROM accounts a JOIN accounts b ON b.id=a.reviewed_by WHERE a.email=$1', [outsider]);
    assert.equal(reviewer.email, 'hmr@odootec.com');
    const actions = (await admin.get('/admin/activity')).body.events.map(item => item.action);
    assert.ok(actions.includes('consultant.invited') && actions.includes('consultant.joined'));
    // A revoked consultant invitation stops working.
    const second = await admin.post('/admin/invitations', { role:'consultant', email:'other@example.net' });
    const { rows:[secondJob] } = await db.query("SELECT payload->>'token' AS token FROM jobs WHERE kind='invite' AND payload->>'email'='other@example.net'");
    assert.equal((await admin.del('/admin/invitations/' + second.body.invitation.id)).status, 204);
    assert.equal((await client(portal).post('/invitations/lookup', { token:secondJob.token })).status, 410);
  });

  await t.test('creating a demo checks the address, the template and the per-consultant limit', async () => {
    assert.deepEqual((await sara.person.get('/address?name=taken-name')).body.available, false);
    assert.equal((await sara.person.get('/address?name=portal')).body.available, false);
    assert.equal((await sara.person.get('/address?name=emaar-lettings')).body.available, true);
    const unavailable = await sara.person.post('/demos', { template:'fund', company:'Gulf Fund', label:'gulf-fund', language:'en_US' });
    assert.equal(unavailable.status, 422);
    // Provisioning survives a lost create response: the retry sends the same Idempotency-Key.
    fake.state.dropNextCreateResponse = true;
    fake.state.readyAfterPolls = 2;
    const created = await sara.person.post('/demos', { template:'hr', company:'Emaar Lettings', label:'emaar-lettings', language:'en_US' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    demoId = created.body.demo.id;
    assert.equal(created.body.demo.status, 'requested');
    assert.ok(new Date(created.body.demo.expires_at) - Date.now() > 9.9 * 86400000);
    await work();
    const creates = fake.state.calls.filter(call => call.method === 'POST' && call.path === '/api/internal/managed-saas');
    assert.equal(creates.length, 2, 'one lost answer, one retry');
    assert.deepEqual(creates[0].body, creates[1].body);
    assert.deepEqual(creates[0].body, { id:demoId, company:'Emaar Lettings', customerEmail:'sara.consultant@odootec.com',
      odooSubdomain:'emaar-lettings', template:'demo:hr@' + sha(4), term:1, seats:1 });
    assert.equal(fake.state.demos.size, 1);
    const mine = await sara.person.get('/demos');
    assert.equal(mine.body.demos[0].status, 'ready');
    assert.equal(mine.body.demos[0].host, 'emaar-lettings.demos.example.test');
    assert.equal(mine.body.demos[0].template_commit, sha(4));
    assert.ok(sent.some(mail => mail.to === 'sara.consultant@odootec.com' && mail.subject === 'Your demo is ready'));
    // Same address again is refused before the engine is asked.
    assert.equal((await sara.person.post('/demos', { template:'hr', company:'Again', label:'emaar-lettings', language:'en_US' })).status, 409);

    const opened = await sara.person.post('/demos/' + demoId + '/access');
    assert.equal(opened.status, 200);
    assert.deepEqual(opened.body, { login:'sara.consultant@odootec.com', password:'p'.repeat(24), url:'https://emaar-lettings.demos.example.test/web/login' });

    // Per-consultant limit: the administrator lowers it to 1.
    assert.equal((await admin.patch('/admin/consultants/' + sara.id, { demoLimit:1 })).status, 200);
    const over = await sara.person.post('/demos', { template:'hr', company:'Second', label:'second-demo', language:'en_US' });
    assert.equal(over.status, 409);
    assert.equal(over.body.reason, 'limit');
    assert.equal((await admin.patch('/admin/consultants/' + sara.id, { demoLimit:null })).status, 200);
  });

  await t.test('the running cap and the engine capacity answer are both enforced', async () => {
    const current = (await admin.get('/admin/settings')).body.settings;
    assert.equal(current.default_limit, 3);
    assert.equal(current.running_cap, 20);
    const capped = await admin.put('/admin/settings', { ...current, running_cap:1 });
    assert.equal(capped.status, 200, JSON.stringify(capped.body));
    const full = await sara.person.post('/demos', { template:'hr', company:'Third', label:'third-demo', language:'en_US' });
    assert.equal(full.status, 409);
    assert.equal(full.body.reason, 'cap');
    // A stale revision is refused.
    assert.equal((await admin.put('/admin/settings', { ...current, running_cap:20 })).status, 409);
    assert.equal((await admin.put('/admin/settings', { ...capped.body.settings, running_cap:20 })).status, 200);
    // The engine's own cap is the final word: the demo fails and frees its slot.
    fake.state.maxRunning = 1;
    const refused = await sara.person.post('/demos', { template:'hr', company:'Engine Full', label:'engine-full', language:'ar_001' });
    assert.equal(refused.status, 201);
    await work();
    const { rows:[failed] } = await db.query('SELECT status,last_error FROM demos WHERE id=$1', [refused.body.demo.id]);
    assert.equal(failed.status, 'failed');
    assert.match(failed.last_error, /capacity is full/);
    fake.state.maxRunning = 20;
    // The administrator retries a demo the engine refused: the same demo, with the template's current reference.
    assert.equal((await sara.person.post('/admin/demos/' + refused.body.demo.id + '/retry')).status, 403);
    const retried = await admin.post('/admin/demos/' + refused.body.demo.id + '/retry');
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.equal(retried.body.demo.status, 'requested');
    assert.equal(retried.body.demo.last_error, null);
    await work();
    assert.ok(['provisioning','ready'].includes((await db.query('SELECT status FROM demos WHERE id=$1', [refused.body.demo.id])).rows[0].status));
    assert.equal((await admin.post('/admin/demos/' + refused.body.demo.id + '/retry')).status, 409);
    assert.equal((await sara.person.del('/demos/' + refused.body.demo.id)).status, 202);
    await work();
    // A failed first build: the engine's reason (the Odoo module error) reaches the demo.
    const broken = await sara.person.post('/demos', { template:'hr', company:'Broken Build', label:'broken-build', language:'en_US' });
    assert.equal(broken.status, 201);
    fake.state.failStatus.add(broken.body.demo.id);
    fake.state.failReason = 'Initial deployment failed: ParseError: Invalid field hr.employee.x_grade (odootec_hr_demo)';
    await work();
    await work();
    const { rows:[build] } = await db.query('SELECT status,last_error FROM demos WHERE id=$1', [broken.body.demo.id]);
    assert.equal(build.status, 'failed');
    assert.equal(build.last_error, 'The demo engine could not create this demo: Initial deployment failed: ParseError: Invalid field hr.employee.x_grade (odootec_hr_demo)');
    // The engine accepted this one, so it has its own record: retry is refused, delete and recreate instead.
    const acceptedRetry = await admin.post('/admin/demos/' + broken.body.demo.id + '/retry');
    assert.equal(acceptedRetry.status, 409);
    assert.match(acceptedRetry.body.error, /already started/);
    fake.state.failStatus.delete(broken.body.demo.id);
    fake.state.failReason = '';
    assert.equal((await sara.person.del('/demos/' + broken.body.demo.id)).status, 202);
    await work();
  });

  await t.test('a consultant extends once by up to five days; the administrator can extend any demo', async () => {
    assert.equal((await sara.person.post('/demos/' + demoId + '/extend', { days:6 })).status, 422);
    const before = (await db.query('SELECT expires_at FROM demos WHERE id=$1', [demoId])).rows[0].expires_at;
    const extended = await sara.person.post('/demos/' + demoId + '/extend', { days:5 });
    assert.equal(extended.status, 200);
    assert.equal(new Date(extended.body.expiresAt) - before, 5 * 86400000);
    const again = await sara.person.post('/demos/' + demoId + '/extend', { days:1 });
    assert.equal(again.status, 409);
    assert.match(again.body.error, /already extended once/);
    assert.equal((await admin.post('/admin/demos/' + demoId + '/extend', { days:2 })).status, 200);
  });

  await t.test('expiry: warning email, stop at expiry, delete after the grace period', async () => {
    await db.query("UPDATE demos SET expires_at=now()+interval '1 day' WHERE id=$1", [demoId]);
    await sweep(db);
    await sweep(db);
    await work();
    const warnings = sent.filter(mail => /^Your demo expires on/.test(mail.subject));
    assert.equal(warnings.length, 1, 'one warning per expiry date');
    assert.equal(warnings[0].to, 'sara.consultant@odootec.com');

    await db.query("UPDATE demos SET expires_at=now()-interval '1 minute' WHERE id=$1", [demoId]);
    await sweep(db);
    await work();
    const stopped = (await db.query('SELECT status,delete_after-expires_at AS grace FROM demos WHERE id=$1', [demoId])).rows[0];
    assert.equal(stopped.status, 'stopped');
    assert.equal(stopped.grace.days, 2);
    assert.equal(fake.state.demos.get(demoId).suspended, true);
    assert.ok(fake.state.calls.some(call => call.path.endsWith('/lifecycle') && call.body.action === 'suspend'));
    // A stopped demo cannot be extended by its consultant, but still counts toward the limit.
    assert.equal((await sara.person.post('/demos/' + demoId + '/extend', { days:1 })).status, 409);
    assert.equal((await sara.person.get('/demos')).body.quota.used, 1);
    assert.equal((await sara.person.post('/demos/' + demoId + '/access')).status, 409);

    // The administrator extends the stopped demo: it restarts.
    assert.equal((await admin.post('/admin/demos/' + demoId + '/extend', { days:1 })).status, 200);
    await work();
    assert.equal((await db.query('SELECT status FROM demos WHERE id=$1', [demoId])).rows[0].status, 'ready');
    assert.equal(fake.state.demos.get(demoId).suspended, false);

    // Expire again, stop, then the grace period ends: the engine removes it.
    await db.query("UPDATE demos SET expires_at=now()-interval '1 minute' WHERE id=$1", [demoId]);
    await sweep(db);
    await work();
    assert.equal((await db.query('SELECT status FROM demos WHERE id=$1', [demoId])).rows[0].status, 'stopped');
    await db.query("UPDATE demos SET delete_after=now()-interval '1 minute' WHERE id=$1", [demoId]);
    await sweep(db);
    await work();
    assert.equal((await db.query('SELECT status FROM demos WHERE id=$1', [demoId])).rows[0].status, 'deleted');
    assert.equal(fake.state.demos.has(demoId), false);
    const removeCall = fake.state.calls.find(call => call.path === '/api/internal/managed-saas/managed-' + demoId + '/remove');
    assert.deepEqual(removeCall.body, { confirmation:'emaar-lettings.demos.example.test' });
    assert.equal((await sara.person.get('/demos')).body.demos.length, 0);
  });

  await t.test('disabling a consultant signs them out and stops their demos', async () => {
    const created = await sara.person.post('/demos', { template:'hr', company:'Gulf Build', label:'gulfbuild', language:'en_US' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    await work();
    assert.equal((await admin.post('/admin/consultants/' + sara.id + '/status', { status:'disabled' })).status, 200);
    assert.equal((await sara.person.get('/demos')).status, 401);
    assert.equal((await sara.person.post('/session', { email:'sara.consultant@odootec.com', password })).status, 403);
    await sweep(db);
    await work();
    assert.equal((await db.query('SELECT status FROM demos WHERE id=$1', [created.body.demo.id])).rows[0].status, 'stopped');
  });

  await t.test('the activity log records approvals, templates, demos and settings', async () => {
    const activity = await admin.get('/admin/activity');
    const actions = new Set(activity.body.events.map(item => item.action));
    for (const action of ['account.requested','account.approved','template.saved','template.test','demo.created','demo.ready','demo.extended',
      'demo.stopped','demo.removed','settings.changed','account.limit-changed','account.disabled'])
      assert.ok(actions.has(action), 'activity has ' + action);
    const overview = await admin.get('/admin/overview');
    assert.equal(overview.status, 200);
    assert.equal(overview.body.engine, 'connected');
    assert.equal(overview.body.counts.cap, 20);
  });
});
