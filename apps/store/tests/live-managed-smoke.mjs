// Explicit smoke test: create a real disposable HMLAB project via a local Store DB.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { hmlab } from '../server/hmlab.mjs';
import { workOnce } from '../server/jobs.mjs';
import { hashPassword } from '../server/security.mjs';
import { verifiedAccount } from './signup-helper.mjs';

const database = new URL(process.env.STORE_MANAGED_SMOKE_DATABASE_URL);
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/managed-smoke');
const gateway = new URL(process.env.STORE_MANAGED_SMOKE_API_URL);
assert.equal(gateway.protocol,'https:');
let input = '';
for await (const chunk of process.stdin) {
  input += chunk;
  assert.ok(input.length <= 128);
}
const providerToken = input.trim();
assert.match(providerToken,/^[0-9a-f]{64}$/);
const db = connect({DATABASE_URL:database.href});
let server;
try {
  await db.query(await readFile(new URL('../db/schema.psql',import.meta.url),'utf8'));
  assert.equal((await db.query('SELECT count(*)::int n FROM accounts')).rows[0].n,0,'Use an empty disposable database');
  const env = {HMLAB_MANAGED_API_URL:gateway.href,HMLAB_MANAGED_API_TOKEN:providerToken,
    STORE_TENANT_ACCESS_KEY:randomBytes(32).toString('hex')};
  const provider = hmlab(env);
  server = storeApp({db,provider,env}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:'+server.address().port;
  const post = async (path,body,cookie) => {
    const response = await fetch(origin+'/api'+path,{method:'POST',headers:{'Content-Type':'application/json',
      'X-Store-Request':'1',...(cookie&&{Cookie:cookie})},body:JSON.stringify(body)});
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const password = randomBytes(32).toString('hex');
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES('operator@example.test','Test Store',$1,'admin')",[await hashPassword(password)]);
  const email = 'managed-'+randomBytes(4).toString('hex')+'@example.test';
  const account = await verifiedAccount(db,post,{email,company:'HMLAB managed provisioning smoke test',password});
  const admin = await post('/session',{email:'operator@example.test',password});
  assert.equal(account.status,201);
  assert.equal(admin.status,200);
  const order = await post('/subscriptions',{solution:'construction',term:1,seats:3},account.cookie);
  assert.equal(order.status,201);
  const {id} = order.body.subscription;
  const decision = await post('/admin/requests/'+id+'/decision',{decision:'approve'},admin.cookie);
  if (decision.status !== 200) throw Error('Approval failed: '+(decision.body.error ?? decision.status));
  const start = Date.now();
  console.log('Approved disposable order',id);
  const delivered = [];
  const work = {db,provider,origin,tenantAccessKey:env.STORE_TENANT_ACCESS_KEY,
    deliver:async (to,message) => delivered.push({to,message})};
  let previous = '', row;
  while (Date.now()-start < 20*60_000) {
    await workOnce(work);
    ({rows:[row]} = await db.query('SELECT status,instance_id,instance_url FROM subscriptions WHERE id=$1',[id]));
    const phase = row.status + (row.instance_id ? ' (managed project reserved)' : '');
    if (phase !== previous) { console.log(phase); previous = phase; }
    if (['ready','failed'].includes(row.status)) break;
    await delay(5000);
  }
  assert.equal(row.status,'ready');
  assert.equal(row.instance_id,'managed-'+id);
  for (let i=0;i<4 && !delivered.some(m=>m.message.subject==='Your Odoo instance is ready');i++) await workOnce(work);
  const readyMail = delivered.find(m=>m.message.subject==='Your Odoo instance is ready');
  assert.equal(readyMail?.to,email);
  const accessToken = readyMail.message.text.match(/#access=([\w-]{43})/)?.[1];
  assert.ok(accessToken);
  const access = await post('/subscriptions/'+id+'/access',{token:accessToken},account.cookie);
  assert.equal(access.status,200);
  assert.equal(access.body.login,email);
  const login = await fetch(new URL('/web/session/authenticate',row.instance_url),{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',method:'call',
      params:{db:'odoo',login:email,password:access.body.password},id:1})});
  const session = await login.json();
  assert.ok(Number.isInteger(session.result?.uid),'The provisioned customer must be able to authenticate');
  console.log('Verified HTTPS, captured ready email, customer credentials and Odoo login.',row.instance_url,
    Math.round((Date.now()-start)/1000)+'s');
} finally {
  server?.close();
  await db.end();
}
