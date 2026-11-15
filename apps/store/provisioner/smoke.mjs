import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { hmlab } from '../server/hmlab.mjs';
import { workOnce } from '../server/jobs.mjs';
import { hashPassword } from '../server/security.mjs';

const database = process.env.PILOT_TEST_DATABASE_URL;
const endpoint = process.env.PILOT_PROVIDER_URL;
const token = readFileSync(0, 'utf8').trim();
assert.ok(database && endpoint && token, 'Supply the disposable database, pilot URL, and token on stdin');
assert.equal(new URL(database).hostname, '127.0.0.1');
const db = connect({DATABASE_URL:database});
const origin = 'http://127.0.0.1:4173';
const env = {
  STORE_ORIGIN:origin, STORE_PREVIEW:'true', STORE_ACCEPT_REQUESTS:'true',
  HMLAB_STORE_API_URL:endpoint, HMLAB_STORE_API_TOKEN:token,
  HMLAB_PACKAGE_API_URL:endpoint, HMLAB_PACKAGE_READER_TOKEN:token
};
const provider = hmlab(env);
const server = storeApp({db,provider,env}).listen(0,'127.0.0.1');
const customer = 'construction-cycle@example.test';
try {
  await once(server,'listening');
  await db.query(readFileSync(new URL('../db/schema.psql',import.meta.url),'utf8'));
  assert.equal((await db.query('SELECT count(*)::int AS count FROM accounts')).rows[0].count,0);
  const retryId = process.env.PILOT_RETRY_ORDER_ID;
  if (retryId) {
    assert.match(retryId,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    await db.query("ALTER TABLE subscriptions ALTER COLUMN id SET DEFAULT '" + retryId + "'::uuid");
  }
  const password = randomBytes(24).toString('base64url');
  const adminEmail = 'pilot-admin@example.test';
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES($1,'Pilot',$2,'admin')",
    [adminEmail,await hashPassword(password)]);
  async function api(path,{method='GET',json,cookie}={}) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path,{
      method,headers:{'Content-Type':'application/json','X-Store-Request':'1',Origin:origin,...(cookie && {Cookie:cookie})},
      body:json && JSON.stringify(json)
    });
    return {
      status:response.status,cookie:response.headers.get('set-cookie')?.split(';')[0],
      data:response.headers.get('content-type')?.includes('json') ? await response.json() : null
    };
  }
  assert.equal((await fetch(new URL('/v1/instances',endpoint),{method:'POST'})).status,403);
  const buyer = await api('/accounts',{method:'POST',json:{email:customer,company:'Construction Cycle Pilot',password}});
  const stranger = await api('/accounts',{method:'POST',json:{email:'unrelated@example.test',company:'Unrelated',password}});
  const operator = await api('/session',{method:'POST',json:{email:adminEmail,password}});
  assert.equal(buyer.status,201);
  assert.equal(operator.status,200);
  const submitted = await api('/subscriptions',{method:'POST',cookie:buyer.cookie,json:{solution:'construction',term:1,seats:1}});
  assert.equal(submitted.status,201);
  const {id,status} = submitted.data.subscription;
  assert.equal(status,'review');
  assert.equal((await db.query("SELECT count(*)::int AS count FROM jobs WHERE kind='provision'")).rows[0].count,0);
  const decision = await api('/admin/requests/'+id+'/decision',{method:'POST',cookie:operator.cookie,json:{decision:'approve'}});
  assert.equal(decision.status,200);
  console.log('Order approved:',id);
  const mail = [];
  const deliver = async (recipient,message) => mail.push({recipient,subject:message.subject,text:message.text});
  const deadline = Date.now() + 8 * 60_000;
  let ready;
  while (Date.now() < deadline) {
    await workOnce({db,provider,deliver,origin});
    const state = (await api('/subscriptions',{cookie:buyer.cookie})).data.subscriptions[0];
    assert.notEqual(state.status,'failed');
    if (state.status === 'ready') { ready=state; break; }
    await sleep(6000);
    // Speed up the production retry schedule in the disposable test database only.
    await db.query("UPDATE jobs SET available_at=now() WHERE kind='provision' AND completed_at IS NULL");
  }
  assert.ok(ready, 'Pilot tenant did not become ready before the test deadline');
  await workOnce({db,provider,deliver,origin});
  const tenant = await fetch(ready.instance_url,{redirect:'manual',signal:AbortSignal.timeout(15000)});
  assert.equal(tenant.status,200);
  assert.match(await tenant.text(),/name=["']login["']/);
  const details = await api('/subscriptions/'+id+'/details',{cookie:buyer.cookie});
  assert.equal(details.data.details.monitoring.status,'ready');
  assert.equal((await api('/subscriptions/'+id+'/details',{cookie:stranger.cookie})).status,404);
  assert.deepEqual(mail.map(m=>m.subject),['We received your request','Your Odoo instance is ready']);
  assert.ok(mail.every(m=>m.recipient===customer));
  assert.ok(mail[1].text.includes(ready.instance_url));
  const template = await provider.resolveTemplate('construction');
  const duplicate = await provider.provision({id,template,company:'Construction Cycle Pilot',customerEmail:customer,term:1,seats:1});
  assert.equal(duplicate.id,id);
  assert.equal(duplicate.url,ready.instance_url);
  console.log('Tenant ready:',ready.instance_url);
  console.log('Cross-account access denied, duplicate order reused, receipt and ready emails captured.');
} finally {
  server.close();
  await db.end();
}
