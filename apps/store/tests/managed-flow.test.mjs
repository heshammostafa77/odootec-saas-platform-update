import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { managedSaasRoutes, managedOrderFingerprint, managedProjectSlug } from '../../portal/chart/app/managed-saas.mjs';
import { storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { hmlab } from '../server/hmlab.mjs';
import { workOnce } from '../server/jobs.mjs';
import { enrollAdmin, testMfaKey } from './mfa-helper.mjs';
import { verifiedAccount } from './signup-helper.mjs';
import { hashPassword } from '../server/security.mjs';
import { tenantAccessToken, validTenantAccess } from '../server/tenant-access.mjs';

const uid = '12cf4d37-b33b-42dd-830a-67cf5f384f66';
const release = {package:'construction',repository:'test-owner/approved-construction',revision:'a'.repeat(40),
  seedSha256:'b'.repeat(64),seedSecrets:['saas-seed-construction-part-000'],odooRelease:'20-enterprise',image:'registry.example.test/odoo@sha256:'+'c'.repeat(64)};

test('Store provisions a managed subscription and restores active and retired backups under its account',
  {skip:!process.env.STORE_MANAGED_TEST_DATABASE_URL}, async t => {
  const db = connect({DATABASE_URL:process.env.STORE_MANAGED_TEST_DATABASE_URL});
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql',import.meta.url),'utf8'));
  const projects = new Map(), restores = new Map(), requests = [], delivered = [], passwordResets = [];
  let resourceRows = [];
  const databaseCalls = [];
  let sharedReport = {settings:{cap:25},plans:[],servers:[]};
  const token = 'local-managed-test';
  let statusAttempts = 0;
  const statusScript = [], retried = [];
  const route = managedSaasRoutes({
    resources:async()=>({instances:resourceRows,checkedAt:'2026-11-14T10:00:00Z',partial:false}),
    database:async (orderId,input)=>{ databaseCalls.push([orderId,input]);
      return input ? {status:202,body:{server:'saas-db-1',shared:true,move:{phase:'scheduled',reason:input.reason,windowAt:'2026-11-14T21:00:00.000Z'}}}
        : {status:200,body:{server:'saas-db-1',shared:true,move:null,seatLimit:15}}; },
    sharedDatabases:async()=>sharedReport,
    token,releases:{[uid]:release},mappedTemplate:async name=>name==='construction'?'project:'+uid:null,
    addressAvailable: async name => name !== 'taken-name',
    reserve:async (order,approved) => {
      requests.push(order.id);
      const existing = projects.get(order.id);
      if (existing && existing.fingerprint !== managedOrderFingerprint(order)) return {status:409,body:{}};
      if (!existing && !approved) return {status:422,body:{}};
      if (!existing) projects.set(order.id,{name:managedProjectSlug(order.id),address:order.odooSubdomain,fingerprint:managedOrderFingerprint(order)});
      return {status:202,body:{id:'managed-'+order.id,status:'provisioning'}};
    },
    operations:async (id,section) => {
      const retired=projects.get(id)?.retirement?.phase==='retired';
      if (section==='usage') {
        const series=(name,value)=>({name,points:[[100,value],[99,1000]]});
        return {status:200,body:retired ? {metrics:null,state:'retired'} : {state:'active',metrics:{start:100,end:86500,panels:[
          {title:'CPU usage',series:[series('Odoo',.05),series('Other tenant',300)]},
          {title:'Memory working set',series:[series('PostgreSQL',1048576)]},
          {title:'Odoo database size',series:[series('Database',2097152)]},
          {title:'Filestore',series:[series('PostgreSQL attachments',4096)]},
          {title:'Request rate by response class',series:[series('2xx',1)]},
          {title:'Database transactions',series:[series('Committed',2)]},
          {title:'Odoo log events',series:[series('Warnings',3)]}
        ]}}};
      }
      return {status:200,body:section==='backups' ? {backups:[{id:retired?'final-verified':'backup-verified',type:retired?'final':'manual',restorable:true}]} :
        retired ? {pod:null,logs:'',state:'retired'} : {pod:'test-odoo',logs:'sample log'}};
    },
    retirement:async (id,action,confirmation) => {
      const project=projects.get(id);
      if (project?.failed) {
        if (!action) return {status:200,body:{retirement:project.retirement || null,discard:true,hostname:project.failed}};
        if (action!=='discard') return {status:409,body:{error:'This subscription never became ready. Discard it instead.'}};
        if (confirmation!==project.failed) return {status:409,body:{error:'Type the exact Odoo hostname to confirm.'}};
        project.retirement={phase:'retired',discarded:true};
        return {status:202,body:{retirement:project.retirement}};
      }
      if (action==='discard') return {status:409,body:{error:'Only subscriptions that failed during provisioning can be discarded.'}};
      if (action==='delete' && project.retirement?.phase!=='verified')
        return {status:409,body:{error:'Verify a final backup before deleting.'}};
      if (action==='purge') {
        if (project.retirement?.phase!=='retired') return {status:409,body:{error:'Only a retired subscription with a verified final backup can be deleted.'}};
        project.retirement={...project.retirement,purge:{phase:'done',kept:[{id:'final-verified',type:'final',createdAt:'2026-11-14T10:00:00Z'}],
          removed:3,repositoryArchived:true,expiresAt:'2027-11-14T10:00:00.000Z'}};
        return {status:202,body:{retirement:project.retirement}};
      }
      if (action) project.retirement={phase:action==='prepare'?'verified':'retired'};
      return {status:action?202:200,body:{retirement:project.retirement || null}};
    },
    restore:async (id,input) => {
      if (input?.action==='start') {
        assert.equal(input.customerEmail,'managed@example.test');
        assert.equal(input.backupId,projects.get(id).retirement?.phase==='retired'?'final-verified':'backup-verified');
        restores.set(input.id,{address:input.odooSubdomain,phase:'importing'});
        return {status:202,body:{id:'managed-'+input.id,status:'provisioning'}};
      }
      const restored=restores.get(id);
      if (input?.action==='activate') restored.phase='activated';
      return {status:200,body:{phase:restored.phase,report:{moduleCount:34,partnerCount:2,attachmentCount:7}}};
    },
    password:async id => {
      passwordResets.push(id);
      return projects.get(id)?.suspended ? {status:409,body:{error:'Wait for active builds or database operations to finish.'}} :
        {status:200,body:{login:'managed@example.test'}};
    },
    access:async () => ({status:200,body:{login:'managed@example.test',password:'p'.repeat(43)}}),
    retry:async (id,input) => { retried.push(input.mode); return {status:202,body:{id:'managed-'+id,status:'provisioning'}}; },
    steps:async () => ({status:200,body:{phase:'ready',sections:[{key:'provision',label:'Provisioning on HMLAB',steps:[
      {key:'reservation',label:'Reservation',status:'done',startedAt:'2026-11-19T15:55:00.000Z',finishedAt:'2026-11-19T15:55:00.000Z',password:'leak'},
      {key:'build',label:'First build',status:'failed',startedAt:'2026-11-19T15:56:00.000Z',finishedAt:'2026-11-19T15:58:00.000Z',
        error:'Module failed\nsecond line',steps:[{key:'checks',label:'Isolated checks',status:'bogus'}]}]}]}}),
    lifecycle:async (id,action) => {
      const project = projects.get(id);
      if (action) project.suspended = action === 'suspend';
      return {status:action ? 202 : 200,body:{suspended:Boolean(project.suspended),expired:false,ready:!project.suspended}};
    },
    status:async id => {
      const restored=restores.get(id);
      if (restored) return {status:200,body:{id:'managed-'+id,
        ...(restored.phase==='activated' ? {status:'ready',url:'https://'+restored.address+'.example.test/web/login'} : {status:'provisioning'})}};
      statusAttempts += 1;
      if (statusScript.length) return statusScript.shift();
      if (statusAttempts === 1) return {status:503,body:{}};
      return {status:200,body:{id:'managed-'+id,status:'ready',url:'https://'+projects.get(id).address+'.example.test/web/login'}};
    }
  });
  const api = createServer(async (req,res)=>{
    const send = (status,body) => res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(body));
    if (!await route(req,new URL(req.url,'http://127.0.0.1'),send)) send(404,{});
  }).listen(0,'127.0.0.1');
  t.after(()=>api.close());
  await once(api,'listening');
  const apiUrl = 'http://127.0.0.1:'+api.address().port;
  const env = {HMLAB_MANAGED_API_URL:apiUrl,HMLAB_MANAGED_API_TOKEN:token,
    STORE_MANAGED_TEST_EMAIL:'managed@example.test',STORE_TENANT_ACCESS_KEY:'managed-access-test',STORE_MFA_KEY:testMfaKey};
  const provider = hmlab(env);
  const app = storeApp({db,provider,env}).listen(0,'127.0.0.1');
  t.after(()=>app.close());
  await once(app,'listening');
  const origin = 'http://127.0.0.1:'+app.address().port;
  const post = async (path,body,cookie) => {
    const r = await fetch(origin+'/api'+path,{method:'POST',headers:{'Content-Type':'application/json',
      'X-Store-Request':'1',...(cookie&&{Cookie:cookie})},body:JSON.stringify(body)});
    return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const password = 'local-test-password-only';
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES('admin@example.test','Test Store',$1,'admin')",[await hashPassword(password)]);
  const company = 'طلبات للتجارة';
  const odooSubdomain = 'talabat-test';
  const availability = async name => (await fetch(origin+'/api/odoo-address?'+new URLSearchParams({name}))).json();
  assert.deepEqual(await availability('taken-name'),{available:false});
  assert.deepEqual(await availability(odooSubdomain),{available:true});
  const owner = await verifiedAccount(db,post,{email:'managed@example.test',company,password,odooSubdomain,fullName:'  أحمد منصور  '});
  const admin = await post('/session',{email:'admin@example.test',password});
  await enrollAdmin((path,body)=>post(path,body,admin.cookie));
  assert.equal(owner.status,201);
  assert.equal(owner.body.account.company,company);
  assert.equal(admin.status,200);
  const tenantCompany = 'عقارى';
  const order = await post('/subscriptions',{solution:'construction',term:12,seats:20,companyName:tenantCompany},owner.cookie);
  assert.equal(order.status,201);
  assert.equal(order.body.subscription.odoo_subdomain,odooSubdomain);
  assert.equal(order.body.subscription.company_name,tenantCompany);
  const {id} = order.body.subscription;
  assert.equal(projects.size,0);
  const approve = '/admin/requests/'+id+'/decision';
  assert.equal((await post(approve,{decision:'approve'},owner.cookie)).status,403);
  assert.equal((await post(approve,{decision:'approve'},admin.cookie)).body.subscription.status,'provisioning');
  assert.equal((await post(approve,{decision:'approve'},admin.cookie)).status,409);
  assert.deepEqual(await availability(odooSubdomain),{available:false});
  const work = {db,provider,origin,tenantAccessKey:env.STORE_TENANT_ACCESS_KEY};
  assert.equal(await workOnce(work),true);
  assert.deepEqual(requests,[id]);
  const template = await provider.resolveTemplate('construction');
  await provider.provision({id,template,company:tenantCompany,odooSubdomain,customerEmail:'managed@example.test',seats:20,term:12},true);
  await assert.rejects(provider.provision({id,template,company:'Different',customerEmail:'managed@example.test',seats:20,term:12},true),{status:409});
  assert.equal(projects.size,1);
  await db.query("UPDATE jobs SET available_at=now() WHERE kind='provision'");
  assert.equal(await workOnce(work),true);
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[id])).rows[0].status,'provisioning');
  assert.equal(await workOnce(work),false);
  await db.query("UPDATE jobs SET available_at=now() WHERE kind='provision'");
  assert.equal(await workOnce(work),true);
  assert.equal(statusAttempts,2);
  assert.equal(projects.size,1);
  const {rows:[row]} = await db.query('SELECT status,instance_id,instance_url FROM subscriptions WHERE id=$1',[id]);
  assert.deepEqual(row,{status:'ready',instance_id:'managed-'+id,instance_url:'https://'+odooSubdomain+'.example.test/web/login'});
  assert.equal((await fetch(apiUrl+'/api/internal/managed-saas/managed-'+id)).status,403);
  const get = async (path,cookie) => {
    const response = await fetch(origin+'/api'+path,{headers:{Cookie:cookie}});
    return {status:response.status,body:await response.json()};
  };
  // The administrator step log combines Store jobs with HMLAB's steps, keeping only known fields.
  assert.equal((await get('/admin/subscriptions/'+id+'/steps',owner.cookie)).status,403);
  const log = await get('/admin/subscriptions/'+id+'/steps',admin.cookie);
  assert.equal(log.status,200);
  assert.deepEqual(log.body.sections.map(section=>section.key),['store','hmlab:provision','delivery']);
  assert.deepEqual(log.body.sections[0].steps.map(step=>[step.key,step.status]),
    [['request','done'],['receipt-email','running'],['approval','done'],['provision-job','done'],['hmlab-call','done']]);
  assert.equal(log.body.sections[1].steps[1].error,'Module failed');
  assert.deepEqual(log.body.sections[1].steps[1].steps,[]);
  assert.doesNotMatch(JSON.stringify(log.body),/leak|second line/);
  assert.deepEqual(log.body.sections[2].steps.map(step=>[step.key,step.status]),[['store-ready','done'],['access-email','running']]);
  // Recovery: HMLAB retrying on its own keeps the order in Provisioning; a failure that needs a
  // person alerts every administrator, and an administrator's retry restarts the Store's job.
  const retryPath = '/admin/subscriptions/'+id+'/retry';
  assert.equal((await post(retryPath,{mode:'same'},admin.cookie)).status,409,'a ready subscription is not retried');
  await db.query("UPDATE subscriptions SET status='failed' WHERE id=$1",[id]);
  assert.equal((await post(retryPath,{mode:'same'},owner.cookie)).status,403);
  assert.equal((await post(retryPath,{mode:'everything'},admin.cookie)).status,422);
  assert.equal((await post(retryPath,{mode:'same'},admin.cookie)).status,202);
  assert.deepEqual((await db.query("SELECT s.status,j.completed_at,j.attempts FROM subscriptions s JOIN jobs j ON j.dedupe_key='provision:'||s.id WHERE s.id=$1",[id])).rows[0],
    {status:'provisioning',completed_at:null,attempts:0});
  const failure = {id:'managed-'+id,status:'failed',error:"odoo.tools.convert.ParseError: Field 'x' does not exist\nsecond line"};
  statusScript.push({status:200,body:{...failure,retrying:true,nextRetryAt:'2026-11-20T10:05:00.000Z'}},{status:200,body:failure});
  assert.equal(await workOnce(work),true);
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[id])).rows[0].status,'provisioning');
  await db.query("UPDATE jobs SET available_at=now() WHERE kind='provision'");
  assert.equal(await workOnce(work),true);
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[id])).rows[0].status,'failed');
  const alerts = (await db.query("SELECT payload FROM jobs WHERE kind='admin-alert' AND dedupe_key LIKE 'admin-alert:provisioning:%'")).rows;
  assert.deepEqual(alerts.map(row=>[row.payload.email,row.payload.action,row.payload.company,row.payload.reason]),
    [['admin@example.test','provisioning',tenantCompany,"odoo.tools.convert.ParseError: Field 'x' does not exist"]]);
  await db.query("DELETE FROM jobs WHERE dedupe_key LIKE 'admin-alert:provisioning:%'");
  assert.equal((await post(retryPath,{mode:'release'},admin.cookie)).status,202);
  assert.equal(await workOnce(work),true);
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[id])).rows[0].status,'ready');
  assert.deepEqual(retried,['same','release']);
  const customers = '/admin/customers';
  assert.equal((await get('/admin/resources',owner.cookie)).status,403);
  resourceRows=[{id,memoryBytes:1048576},{id:uid,memoryBytes:1234}];
  const summary=await get('/admin/resources',admin.cookie);
  assert.equal(summary.status,200);
  assert.deepEqual(summary.body.instances.map(row=>[row.id,row.company,row.memoryBytes]),[[id,tenantCompany,1048576]]);
  // Database placement and Move to own database; included users above 15 schedule the move as well.
  const databasePath='/admin/subscriptions/'+id+'/database';
  assert.equal((await get(databasePath,owner.cookie)).status,403);
  assert.deepEqual((await get(databasePath,admin.cookie)).body,{server:'saas-db-1',shared:true,move:null,seatLimit:15});
  assert.equal((await post(databasePath,{action:'other'},admin.cookie)).status,422);
  assert.equal((await post(databasePath,{action:'move-own'},admin.cookie)).status,202);
  const seatsPath='/admin/subscriptions/'+id+'/seats';
  assert.equal((await post(seatsPath,{seats:20},owner.cookie)).status,403);
  assert.equal((await post(seatsPath,{seats:0},admin.cookie)).status,422);
  assert.equal((await post(seatsPath,{seats:5},admin.cookie)).body.database,null,'15 or fewer users stay where they are');
  const raised=await post(seatsPath,{seats:20},admin.cookie);
  assert.equal(raised.status,200);
  assert.equal(raised.body.seats,20);
  assert.equal(raised.body.database.move.reason,'seats');
  assert.deepEqual(databaseCalls.map(([orderId,input])=>[orderId,input?.reason ?? null,input?.seats ?? null]),
    [[id,null,null],[id,'admin',null],[id,'seats',20]]);
  // Shared database servers: each client database is matched to its subscription by the portal's environment name.
  assert.equal((await get('/admin/shared-databases',owner.cookie)).status,403);
  const environment=managedProjectSlug(id);
  sharedReport={settings:{cap:25,connectionLimit:24},metrics:true,plans:[{kind:'production',free:24}],servers:[{name:'saas-db-1',kind:'production',clients:3,cap:25,
    databases:[{environment,database:environment.replaceAll('-','_'),sizeBytes:1048576,connections:2},
      {environment:environment+'-stg-0123456789ab',database:'x',sizeBytes:null,connections:null},
      {environment:'saas-'+'f'.repeat(25),database:'y',sizeBytes:null,connections:null}]}]};
  const shared=await get('/admin/shared-databases',admin.cookie);
  assert.equal(shared.status,200);
  assert.deepEqual(shared.body.servers[0].databases.map(row=>[row.subscriptionId ?? null,row.company ?? null,row.staging,row.sizeBytes]),
    [[id,tenantCompany,false,1048576],[id,tenantCompany,true,null],[null,null,false,null]]);
  assert.equal(shared.body.metrics,true);
  assert.equal((await get(customers,owner.cookie)).status,403);
  const listed = await get(customers+'?q=managed%40example.test',admin.cookie);
  assert.equal(listed.status,200);
  assert.equal(listed.body.customers.length,1);
  const customer = await get(customers+'/'+listed.body.customers[0].id,admin.cookie);
  assert.equal(customer.body.subscriptions[0].id,id);
  assert.equal(customer.body.customer.full_name,'أحمد منصور');
  const rename = async (cookie, fullName) => fetch(origin+'/api'+customers+'/'+listed.body.customers[0].id,{
    method:'PATCH',headers:{Cookie:cookie,'Content-Type':'application/json','X-Store-Request':'1'},
    body:JSON.stringify({fullName})
  });
  assert.equal((await rename(owner.cookie,'Another name')).status,403);
  assert.equal((await rename(admin.cookie,'x'.repeat(101))).status,422);
  assert.equal((await rename(admin.cookie,'  أحمد حسن  ')).status,200);
  // An administrator can email the customer a reset link; owners cannot, and nobody sees the token.
  const resetPath = customers+'/'+listed.body.customers[0].id+'/password-reset';
  assert.equal((await post(resetPath,{},owner.cookie)).status,403);
  assert.equal((await post(customers+'/'+crypto.randomUUID()+'/password-reset',{},admin.cookie)).status,404);
  const reset = await post(resetPath,{},admin.cookie);
  assert.equal(reset.status,200);
  assert.deepEqual(Object.keys(reset.body),['email']);
  const {rows:[resetJob]} = await db.query("SELECT payload FROM jobs WHERE kind='reset' AND payload->>'email'=$1",[reset.body.email]);
  assert.match(resetJob.payload.token,/^[\w-]{43}$/);
  const readyCustomer = await get(customers+'?'+new URLSearchParams({status:'ready',q:'أحمد حسن'}),admin.cookie);
  assert.equal(readyCustomer.body.customers[0].full_name,'أحمد حسن');
  assert.deepEqual(readyCustomer.body.customers[0].instances.map(({id,company,status})=>({id,company,status})),[{id,company:tenantCompany,status:'ready'}]);
  assert.deepEqual((await get(customers+'?status=retired',admin.cookie)).body.customers,[]);
  assert.equal((await get(customers+'?status=unknown',admin.cookie)).status,422);
  const customerPath = '/subscriptions/'+id+'/lifecycle';
  const adminPath = '/admin'+customerPath;
  assert.equal((await post(adminPath,{action:'suspend'},owner.cookie)).status,403);
  assert.equal((await post(adminPath,{action:'pause'},admin.cookie)).status,422);
  assert.equal((await post(adminPath,{action:'suspend'},admin.cookie)).status,202);
  assert.deepEqual((await get(customerPath,owner.cookie)).body.lifecycle,{suspended:true,expired:false,ready:false});
  const other = await verifiedAccount(db,post,{email:'separate@example.test',company:'Separate',password});
  assert.equal((await get(customerPath,other.cookie)).status,404);
  assert.equal((await post(adminPath,{action:'resume'},admin.cookie)).status,202);
  assert.equal((await get(adminPath,admin.cookie)).body.lifecycle.ready,true);

  // Odoo password reset: HMLAB sets the password; the customer gets a new 24-hour access link and old links stop working.
  const odooPassword='/admin/subscriptions/'+id+'/odoo-password', customerAccess='/subscriptions/'+id+'/access';
  const accessFor=order=>tenantAccessToken('managed-access-test',order);
  const {rows:[beforeReset]}=await db.query('SELECT id,account_id,ready_at,access_reset_at FROM subscriptions WHERE id=$1',[id]);
  const readyLink=accessFor(beforeReset);
  assert.ok(validTenantAccess('managed-access-test',beforeReset,readyLink));
  assert.equal((await post(odooPassword,{},owner.cookie)).status,403);
  assert.equal((await post('/admin/subscriptions/'+crypto.randomUUID()+'/odoo-password',{},admin.cookie)).status,404);
  const odooReset=await post(odooPassword,{},admin.cookie);
  assert.equal(odooReset.status,200);
  assert.deepEqual(odooReset.body,{email:'managed@example.test'});
  assert.deepEqual(passwordResets,[id]);
  const {rows:[afterReset]}=await db.query('SELECT id,account_id,ready_at,access_reset_at FROM subscriptions WHERE id=$1',[id]);
  assert.ok(afterReset.access_reset_at);
  // The access endpoint shares the sign-in rate limit, so the old link is checked directly.
  assert.equal(validTenantAccess('managed-access-test',afterReset,readyLink),false);
  const resetAccess=await post(customerAccess,{token:accessFor(afterReset)},owner.cookie);
  assert.equal(resetAccess.status,200);
  assert.equal(resetAccess.body.login,'managed@example.test');
  assert.equal((await db.query("SELECT count(*)::int n FROM jobs WHERE kind='odoo-access'")).rows[0].n,1);

  // Used verification links are skipped, not mailed; the request emails and the admin-sent reset link go out.
  while (await workOnce({...work,deliver:async (email,message)=>delivered.push([email,message])})) {}
  assert.equal(delivered.length,4);
  assert.equal(delivered.filter(([,message])=>JSON.stringify(message).includes('/reset-password#')).length,1);
  const odooMail=delivered.find(([,message])=>message.subject==='Your Odoo password was reset');
  assert.ok(JSON.stringify(odooMail[1]).includes('#access='+accessFor(afterReset)));
  assert.ok(delivered.every(([email])=>email==='managed@example.test'));
  assert.equal((await db.query("SELECT count(*)::int n FROM jobs WHERE kind='ready' AND completed_at IS NOT NULL")).rows[0].n,1);
  const backupList='/admin/subscriptions/'+id+'/backups';
  const logs='/admin/subscriptions/'+id+'/logs';
  const usage='/admin/subscriptions/'+id+'/usage';
  assert.equal((await get(backupList,owner.cookie)).status,403);
  assert.equal((await get(logs,owner.cookie)).status,403);
  assert.equal((await get(usage,owner.cookie)).status,403);
  const usageResponse=await get(usage,admin.cookie);
  assert.equal(usageResponse.status,200);
  assert.deepEqual(Object.keys(usageResponse.body.metrics.charts),['cpu','memory','database','filestore','http','transactions','logEvents']);
  assert.deepEqual(usageResponse.body.metrics.charts.cpu,[{name:'Odoo',points:[[100,.05]]}]);
  assert.equal((await get(logs,admin.cookie)).body.logs,'sample log');
  assert.equal((await get(backupList,admin.cookie)).body.backups[0].type,'manual');
  const restorePath=adminPath.replace('/lifecycle','/restores');
  async function verifyRestore(backupId,subdomain,sourceStatus) {
    const input={backupId,subdomain};
    assert.equal((await post(restorePath,input,owner.cookie)).status,403);
    assert.equal((await post(restorePath,{...input,backupId:'foreign-backup'},admin.cookie)).status,409);
    const reserved=await post(restorePath,input,admin.cookie);
    assert.equal(reserved.status,201);
    const target=reserved.body.id;
    assert.notEqual(target,id);
    assert.equal((await post(restorePath,input,admin.cookie)).body.id,target);
    assert.equal(await workOnce(work),true);
    const getTarget=async cookie=>(await get('/subscriptions',cookie)).body.subscriptions.find(item=>item.id===target);
    assert.equal(await getTarget(other.cookie),undefined);
    const pending=await getTarget(owner.cookie);
    assert.equal(pending.status,'provisioning');
    assert.equal(pending.instance_url,null);
    const activate=restorePath+'/'+target+'/activate';
    const confirmation=subdomain+'.dev.odootec.com';
    const quote={monthlyUsdCents:1900,confirmation};
    assert.equal((await post(activate,quote,admin.cookie)).status,409);
    restores.get(target).phase='review';
    const listed=(await get(restorePath,admin.cookie)).body.restores.find(item=>item.id===target);
    assert.equal(listed.phase,'review');
    assert.equal(listed.report.attachmentCount,7);
    assert.equal((await post(activate,{...quote,confirmation:'wrong.dev.odootec.com'},admin.cookie)).status,422);
    assert.equal((await post(activate,{...quote,monthlyUsdCents:0},admin.cookie)).status,422);
    assert.equal((await post(activate,quote,admin.cookie)).body.phase,'activated');
    assert.equal((await post(activate,{...quote,monthlyUsdCents:2900},admin.cookie)).status,409);
    await db.query("UPDATE jobs SET available_at=now() WHERE dedupe_key=$1",['provision:'+target]);
    assert.equal(await workOnce(work),true);
    const ready=await getTarget(owner.cookie);
    assert.equal(ready.status,'ready');
    assert.equal(ready.restore_monthly_usd_cents,1900);
    assert.equal(ready.instance_url,'https://'+subdomain+'.example.test/web/login');
    assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[id])).rows[0].status,sourceStatus);
  }
  await verifyRestore('backup-verified','disposable-active-restore','ready');
  const retirement='/admin/subscriptions/'+id+'/retirement';
  const hostname=odooSubdomain+'.example.test';
  assert.equal((await post(retirement,{action:'prepare',confirmation:hostname},owner.cookie)).status,403);
  assert.equal((await post(retirement,{action:'prepare',confirmation:'another.example.test'},admin.cookie)).status,422);
  assert.equal((await post(retirement,{action:'delete',confirmation:hostname},admin.cookie)).status,409);
  assert.equal((await post(retirement,{action:'prepare',confirmation:hostname},admin.cookie)).status,202);
  assert.equal((await get(retirement,admin.cookie)).body.retirement.phase,'verified');
  assert.equal((await post(retirement,{action:'delete',confirmation:hostname},admin.cookie)).status,202);
  await db.query("UPDATE jobs SET available_at=now() WHERE kind='retirement'");
  assert.equal(await workOnce(work),true);
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[id])).rows[0].status,'retired');
  assert.equal((await get(backupList,admin.cookie)).body.backups[0].type,'final');
  assert.equal((await get(logs,admin.cookie)).body.state,'retired');
  assert.deepEqual((await get(usage,admin.cookie)).body,{metrics:null,state:'retired',hours:24});
  await verifyRestore('final-verified','disposable-final-restore','retired');
  const readyRows=(await get(customers+'?status=ready',admin.cookie)).body.customers;
  assert.equal(readyRows.length,1);
  assert.equal(readyRows[0].subscriptions,2);
  assert.ok(readyRows[0].instances.every(instance=>instance.status==='ready' && instance.id!==id));
  const retiredRows=(await get(customers+'?status=retired',admin.cookie)).body.customers;
  assert.deepEqual(retiredRows[0].instances.map(({id,company,status})=>({id,company,status})),[{id,company:tenantCompany,status:'retired'}]);
  const allRows=(await get(customers+'?status=all',admin.cookie)).body.customers;
  assert.ok(allRows.some(row=>row.email==='separate@example.test' && row.full_name===null && row.subscriptions===0));

  // Subscriptions that failed during provisioning are discarded, not backed up.
  const failedId=crypto.randomUUID(), localId=crypto.randomUUID();
  await db.query(`INSERT INTO subscriptions(id,account_id,solution,term,seats,status,instance_id,odoo_subdomain)
    SELECT $1::uuid,account_id,solution,term,seats,'failed',$4,'failed-provisioning' FROM subscriptions WHERE id=$3
    UNION ALL SELECT $2::uuid,account_id,solution,term,seats,'failed',NULL,'never-reserved' FROM subscriptions WHERE id=$3`,[failedId,localId,id,'managed-'+failedId]);
  projects.set(failedId,{failed:'failed-provisioning.example.test'});
  const failedPath='/admin/subscriptions/'+failedId+'/retirement';
  const failedView=(await get(failedPath,admin.cookie)).body;
  assert.equal(failedView.discard,true);
  assert.equal(failedView.hostname,'failed-provisioning.example.test');
  assert.equal((await post(failedPath,{action:'discard',confirmation:'failed-provisioning.example.test'},owner.cookie)).status,403);
  assert.equal((await post(failedPath,{action:'prepare',confirmation:'failed-provisioning.example.test'},admin.cookie)).status,409);
  assert.equal((await post(failedPath,{action:'discard',confirmation:'wrong.example.test'},admin.cookie)).status,409);
  assert.equal((await post(failedPath,{action:'discard',confirmation:'failed-provisioning.example.test'},admin.cookie)).status,202);
  await db.query("UPDATE jobs SET available_at=now() WHERE dedupe_key=$1",['retirement:'+failedId]);
  assert.equal(await workOnce(work),true);
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[failedId])).rows[0].status,'retired');
  const localPath='/admin/subscriptions/'+localId+'/retirement';
  assert.equal((await get(localPath,admin.cookie)).body.hostname,localId);
  assert.equal((await post(localPath,{action:'discard',confirmation:'never-reserved'},admin.cookie)).status,422);
  assert.equal((await post(localPath,{action:'discard',confirmation:localId},admin.cookie)).status,202);
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[localId])).rows[0].status,'retired');
  // Ready subscriptions cannot be discarded.
  const readyId=readyRows[0].instances[0].id;
  assert.equal((await post('/admin/subscriptions/'+readyId+'/retirement',{action:'discard',confirmation:'x'},admin.cookie)).status,409);

  // Deleting retired subscriptions: managed ones wait for HMLAB to prune backups; legacy ones are hidden at once.
  assert.equal((await post('/admin/subscriptions/'+readyId+'/retirement',{action:'purge',confirmation:'x'},admin.cookie)).status,409);
  assert.equal((await post(retirement,{action:'purge',confirmation:hostname},owner.cookie)).status,403);
  assert.equal((await post(retirement,{action:'purge',confirmation:'wrong.example.test'},admin.cookie)).status,422);
  assert.equal((await post(retirement,{action:'purge',confirmation:hostname},admin.cookie)).status,202);
  await db.query("UPDATE jobs SET available_at=now() WHERE dedupe_key=$1",['deletion:'+id]);
  assert.equal(await workOnce(work),true);
  assert.equal((await db.query('SELECT completed_at IS NOT NULL AS done FROM jobs WHERE dedupe_key=$1',['deletion:'+id])).rows[0].done,true);
  assert.ok((await db.query('SELECT deleted_at FROM subscriptions WHERE id=$1',[id])).rows[0].deleted_at);
  assert.ok(!(await get('/subscriptions',owner.cookie)).body.subscriptions.some(item=>item.id===id));
  assert.ok(!(await get(customers+'?status=retired',admin.cookie)).body.customers.some(row=>row.instances?.some(item=>item.id===id)));
  const deletedRows=(await get(customers+'?status=deleted',admin.cookie)).body.customers;
  assert.ok(deletedRows.some(row=>row.instances.some(item=>item.id===id && item.status==='deleted')));
  assert.equal((await get(retirement,admin.cookie)).body.retirement.purge.phase,'done');
  const ownerId=(await db.query('SELECT account_id FROM subscriptions WHERE id=$1',[id])).rows[0].account_id;
  assert.ok(!(await get(customers+'/'+ownerId,admin.cookie)).body.subscriptions.some(item=>item.id===id));
  assert.ok((await get(customers+'/'+ownerId+'?deleted=1',admin.cookie)).body.subscriptions.some(item=>item.id===id && item.deleted_at));
  assert.equal((await get(localPath,admin.cookie)).body.legacy,true);
  assert.equal((await post(localPath,{action:'purge',confirmation:'wrong'},admin.cookie)).status,422);
  assert.equal((await post(localPath,{action:'purge',confirmation:localId},admin.cookie)).status,202);
  assert.ok((await db.query('SELECT deleted_at FROM subscriptions WHERE id=$1',[localId])).rows[0].deleted_at);

  // HMLAB refuses an order whose approved template no longer matches the release (422): the Store fails it at once,
  // alerts the administrators and lets them delete the request (provisioning drill, 2026-11-30).
  // Inserted directly: the order endpoint's per-account rate limit is already used up by this test.
  const refused=(await db.query(`INSERT INTO subscriptions(account_id,solution,term,seats,odoo_subdomain,company_name)
    SELECT id,'construction',1,1,'refused-order','Refused Co' FROM accounts WHERE email='managed@example.test' RETURNING id`)).rows[0].id;
  assert.equal((await post('/admin/requests/'+refused+'/decision',{decision:'approve'},admin.cookie)).body.subscription.status,'provisioning');
  const pinnedImage=release.image;
  release.image='registry.example.test/odoo@sha256:'+'d'.repeat(64);
  await db.query("UPDATE jobs SET available_at=now()+interval '1 hour' WHERE completed_at IS NULL AND dedupe_key<>$1",['provision:'+refused]);
  await db.query('UPDATE jobs SET available_at=now() WHERE dedupe_key=$1',['provision:'+refused]);
  assert.equal(await workOnce(work),true);
  release.image=pinnedImage;
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id=$1',[refused])).rows[0].status,'failed');
  assert.equal((await db.query('SELECT attempts,completed_at IS NOT NULL AS done FROM jobs WHERE dedupe_key=$1',['provision:'+refused])).rows[0].done,true);
  assert.ok((await db.query("SELECT 1 FROM jobs WHERE kind='admin-alert' AND dedupe_key LIKE $1",['admin-alert:provisioning:'+refused+':%'])).rowCount>0);
  const deleteRequest=cookie=>fetch(origin+'/api/admin/requests/'+refused,{method:'DELETE',headers:{'X-Store-Request':'1',Cookie:cookie}});
  assert.equal((await deleteRequest(owner.cookie)).status,403);
  assert.equal((await deleteRequest(admin.cookie)).status,204);
  assert.equal((await db.query('SELECT 1 FROM subscriptions WHERE id=$1',[refused])).rowCount,0);
  assert.equal((await db.query('SELECT 1 FROM jobs WHERE dedupe_key=$1',['provision:'+refused])).rowCount,0);


});
