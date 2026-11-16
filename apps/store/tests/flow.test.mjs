import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { storeApp, storeInternalApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { hmlab } from '../server/hmlab.mjs';
import { workOnce } from '../server/jobs.mjs';
import { hashPassword } from '../server/security.mjs';
import { enrollAdmin, testMfaKey } from './mfa-helper.mjs';
import { verifiedAccount } from './signup-helper.mjs';

test('customer request, admin approval and provisioned instance are isolated by account', {skip:!process.env.STORE_TEST_DATABASE_URL}, async t => {
  const db=connect({DATABASE_URL:process.env.STORE_TEST_DATABASE_URL});
  t.after(()=>db.end());
  await db.query(await readFile(new URL('../db/schema.psql',import.meta.url),'utf8'));
  const provisioning=[];
  const template='package:construction@'+'c'.repeat(64);
  let source=null;
  // Emulates the portal's managed HMLAB API, the Store's only provisioning provider.
  const base='/api/internal/managed-saas';
  let instanceId=null;
  const fixture=createServer(async (req,res)=>{
    res.setHeader('Content-Type','application/json');
    assert.equal(req.headers.authorization,'Bearer local-test-token');
    if (req.url===base+'/source?package=construction') {
      res.statusCode=source?200:404;
      return res.end(JSON.stringify(source ? {template:source} : {error:'No release.'}));
    }
    if (req.method==='POST' && req.url===base) {
      let body='';
      for await (const chunk of req) body+=chunk;
      const request=JSON.parse(body);
      assert.equal(req.headers['idempotency-key'],request.id);
      provisioning.push(request);
      instanceId='managed-'+request.id;
      res.end(JSON.stringify({id:instanceId,status:'provisioning'}));
    } else if (req.url===base+'/'+instanceId+'/details') {
      res.end(JSON.stringify({monitoring:{status:'Operational',readiness:{coverage:.5,observedPercent:98},
        metrics:{start:100,end:86500,panels:[
          {title:'CPU usage',series:[{name:'Odoo',points:[[100,.2],[101,null],[86501,1]]},{name:'internal-pod',points:[[100,1]]}]},
          {title:'Private metrics',series:[{name:'Odoo',points:[[100,1]]}]}
        ]}},logs:[{level:'INFO',message:'Odoo ready',internal:'hidden'}],internal:'hidden'}));
    } else if (req.url===base+'/'+instanceId+'/access') {
      res.end(JSON.stringify({login:'one@example.test',password:'a'.repeat(43)}));
    } else {
      assert.equal(req.url,base+'/'+instanceId);
      res.end(JSON.stringify({id:instanceId,status:'ready',url:'https://example.com/odoo'}));
    }
  }).listen(0,'127.0.0.1');
  t.after(()=>fixture.close());
  await once(fixture,'listening');
  const env={
    HMLAB_MANAGED_API_URL:'http://127.0.0.1:'+fixture.address().port,
    HMLAB_MANAGED_API_TOKEN:'local-test-token',
    STORE_ORIGIN:'http://127.0.0.1:4173', STORE_PREVIEW:'true', STORE_ACCEPT_REQUESTS:'true',
    STORE_MANAGED_TEST_EMAIL:'one@example.test', STORE_TENANT_ACCESS_KEY:'local-test-access-key',
    STORE_REPORT_TOKEN:'local-test-report-token', STORE_MFA_KEY:testMfaKey,
    // Separate rate-limit buckets per request (X-Forwarded-For from loopback is trusted).
    STORE_TRUST_PROXY:'loopback'
  };
  const provider=hmlab(env);
  const server=storeApp({db,provider,env}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const internal=storeInternalApp({db,env}).listen(0,'127.0.0.1');
  t.after(()=>internal.close());
  await once(internal,'listening');
  let clientIp=0;
  async function call(path,{method='GET',body,cookie,origin=env.STORE_ORIGIN}={}) {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api'+path,{
      method,headers:{'Content-Type':'application/json','X-Store-Request':'1','X-Forwarded-For':'203.0.113.'+(++clientIp%250),Origin:origin,...(cookie && {Cookie:cookie})},
      body:body && JSON.stringify(body)
    });
    return {status:response.status,cookie:response.headers.get('set-cookie')?.split(';')[0],
      body:response.headers.get('content-type')?.includes('json') ? await response.json() : null};
  }
  const password='a-local-integration-test-password';
  const adminEmail='admin@example.test';
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES($1,'Store',$2,'admin')",[adminEmail,await hashPassword(password)]);
  const post=(path,body)=>call(path,{method:'POST',body});
  const owner=await verifiedAccount(db,post,{email:'one@example.test',company:'Harbor',password});
  const other=await verifiedAccount(db,post,{email:'two@example.test',company:'Other',password});
  const admin=await call('/session',{method:'POST',body:{email:adminEmail,password}});
  assert.equal(owner.status,201);
  assert.equal(other.status,201);
  assert.equal(admin.body.account.role,'admin');
  // Admin APIs stay closed until this session is verified with an authenticator code.
  assert.equal((await call('/admin/requests',{cookie:admin.cookie})).status,403);
  await enrollAdmin(async (path,body)=>call(path,{method:'POST',body,cookie:admin.cookie}));
  const request={method:'POST',cookie:owner.cookie,body:{solution:'construction',term:12,seats:20}};
  assert.equal((await call('/subscriptions',{...request,origin:'https://different.example'})).status,403);
  const result=await call('/subscriptions',request);
  assert.equal(result.status,201);
  const {id}=result.body.subscription;
  const report = async (token, query='', target=internal) => fetch('http://127.0.0.1:'+target.address().port+'/api/internal/saas-subscriptions'+query, {
    headers: token ? {Authorization:'Bearer '+token} : {}
  });
  // The public listener never serves the internal report, even with the right token.
  assert.equal((await report(env.STORE_REPORT_TOKEN,'',server)).status,404);
  assert.equal((await report()).status,403);
  assert.equal((await report('local-test-token')).status,403);
  assert.deepEqual((await (await report(env.STORE_REPORT_TOKEN)).json()).subscriptions,[]);
  assert.equal((await report(env.STORE_REPORT_TOKEN,'?id='+id)).status,404);
  const unused=await call('/subscriptions',request);
  const unusedId=unused.body.subscription.id;
  const unusedPath='/admin/requests/'+unusedId;
  assert.equal((await call(unusedPath,{method:'DELETE',cookie:owner.cookie})).status,403);
  assert.equal((await call(unusedPath,{method:'DELETE',cookie:admin.cookie})).status,204);
  assert.equal((await db.query('SELECT 1 FROM jobs WHERE dedupe_key=$1',['received:'+unusedId])).rowCount,0);
  assert.equal((await db.query("SELECT 1 FROM jobs WHERE kind='provision'")).rowCount,0);
  const approval='/admin/requests/'+id+'/decision';
  const decision={method:'POST',body:{decision:'approve'}};
  assert.equal((await call(approval,{...decision,cookie:owner.cookie})).status,403);
  assert.equal((await call(approval,{...decision,cookie:admin.cookie})).status,503);
  assert.equal((await call('/subscriptions',{cookie:owner.cookie})).body.subscriptions[0].status,'review');
  source=template;
  const otherOrder=await call('/subscriptions',{...request,cookie:other.cookie});
  const otherId=otherOrder.body.subscription.id;
  assert.equal((await call('/admin/requests/'+otherId+'/decision',{...decision,cookie:admin.cookie})).status,403);
  assert.equal((await call('/admin/requests/'+otherId,{method:'DELETE',cookie:admin.cookie})).status,204);
  const approvals=await Promise.all([1,2].map(()=>call(approval,{...decision,cookie:admin.cookie})));
  assert.deepEqual(approvals.map(r=>r.status).sort(),[200,409]);
  assert.equal((await call('/admin/requests/'+id,{method:'DELETE',cookie:admin.cookie})).status,409);
  source=null;
  const messages=[];
  const deliver=async (recipient,email)=>messages.push({recipient,subject:email.subject,text:email.text});
  const worker={db,provider,deliver,origin:env.STORE_ORIGIN,tenantAccessKey:env.STORE_TENANT_ACCESS_KEY};
  while(await workOnce(worker)) {}
  assert.equal(provisioning.length,1);
  assert.equal(provisioning[0].template,template);
  assert.equal((await call('/subscriptions',{cookie:owner.cookie})).body.subscriptions[0].status,'provisioning');
  const inProgress=(await call('/admin/requests',{cookie:admin.cookie})).body.requests.find(row=>row.id===id);
  assert.equal(inProgress.status,'provisioning');
  assert.ok(inProgress.reviewed_at);
  assert.equal(inProgress.provisioning_finished_at,null);
  assert.equal(inProgress.access_email_sent_at,null);
  await db.query("UPDATE jobs SET available_at=now() WHERE kind='provision'");
  while(await workOnce(worker)) {}
  assert.equal((await call('/subscriptions',{cookie:owner.cookie})).body.subscriptions[0].status,'ready');
  const completed=(await call('/admin/requests',{cookie:admin.cookie})).body.requests.find(row=>row.id===id);
  assert.equal(completed.status,'ready');
  assert.ok(completed.provisioning_finished_at);
  assert.ok(completed.access_email_sent_at);
  assert.equal(completed.access_email_error,null);
  const {subscriptions:[reported],hasMore}=await (await report(env.STORE_REPORT_TOKEN)).json();
  assert.equal(reported.id,id);
  assert.equal(reported.company,'Harbor');
  assert.equal(reported.status,'ready');
  assert.equal(reported.instance_url,'https://example.com/odoo');
  assert.equal(hasMore,false);
  for (const q of ['HARBOR','odoo construction']) {
    const response = await report(env.STORE_REPORT_TOKEN,'?'+new URLSearchParams({q}));
    assert.deepEqual((await response.json()).subscriptions,[reported]);
  }
  for (const q of ['unknown company','%']) {
    const response = await report(env.STORE_REPORT_TOKEN,'?'+new URLSearchParams({q}));
    assert.deepEqual((await response.json()).subscriptions,[]);
  }
  const {subscription:detail}=await (await report(env.STORE_REPORT_TOKEN,'?id='+id)).json();
  assert.deepEqual(detail,{...reported,provisioning_finished_at:completed.provisioning_finished_at});
  assert.deepEqual(Object.keys(reported).sort(),[
    'company','id','instance_url','ready_at','reviewed_at','seats','solution','status','term'
  ]);
  assert.deepEqual((await call('/subscriptions/'+id+'/details',{cookie:owner.cookie})).body.details,{
    monitoring:{status:'Operational',availability:null,readiness:{coverage:.5,observedPercent:98},
      metrics:{start:100,end:86500,charts:{cpu:[{name:'Odoo',points:[[100,.2]]}]}}},
    backup:{completedAt:null},logs:[{level:'INFO',message:'Odoo ready'}]
  });
  assert.equal((await call('/subscriptions/'+id+'/details',{cookie:other.cookie})).status,404);
  assert.equal((await call('/subscriptions',{cookie:other.cookie})).body.subscriptions.length,0);
  assert.deepEqual(messages.map(m=>m.subject),['We received your request','Your Odoo instance is ready']);
  assert.ok(messages.every(message=>message.recipient==='one@example.test'));
  const accessToken=messages[1].text.match(/#access=([\w-]{43})/)?.[1];
  assert.ok(accessToken);
  assert.ok(!messages[1].text.includes('a'.repeat(43)));
  const access='/subscriptions/'+id+'/access';
  const credentials=await call(access,{method:'POST',cookie:owner.cookie,body:{token:accessToken}});
  assert.deepEqual(credentials.body,{login:'one@example.test',password:'a'.repeat(43),url:'https://example.com/odoo'});
  assert.equal((await call(access,{method:'POST',cookie:other.cookie,body:{token:accessToken}})).status,404);
  assert.equal((await call(access,{method:'POST',cookie:owner.cookie,body:{token:'z'.repeat(43)}})).status,403);
  await db.query("UPDATE subscriptions SET ready_at=now()-interval '25 hours' WHERE id=$1",[id]);
  assert.equal((await call(access,{method:'POST',cookie:owner.cookie,body:{token:accessToken}})).status,403);
  await db.query("UPDATE subscriptions SET status='retired' WHERE id=$1",[id]);
  assert.deepEqual((await (await report(env.STORE_REPORT_TOKEN)).json()).subscriptions,[]);
  assert.equal((await report(env.STORE_REPORT_TOKEN,'?id='+id)).status,404);
  assert.equal((await call(access,{method:'POST',cookie:owner.cookie,body:{token:accessToken}})).status,404);
  assert.equal((await call('/admin/requests',{cookie:admin.cookie})).body.requests.find(row=>row.id===id).status,'retired');
});

test('public preview exposes catalog mode and blocks account and subscription writes', async t => {
  const origin='http://127.0.0.1:4173';
  const server=storeApp({env:{STORE_ORIGIN:origin,STORE_PREVIEW:'true'}}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api';
  assert.deepEqual(await (await fetch(base+'/session')).json(),{account:null,preview:true,acceptingRequests:false});
  for (const path of ['/accounts','/subscriptions','/password/request','/admin/requests/00000000-0000-0000-0000-000000000000/decision']) {
    const response=await fetch(base+path,{method:'POST',headers:{'X-Store-Request':'1',Origin:origin}});
    assert.equal(response.status,503);
  }
});
