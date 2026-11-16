import { createServer } from 'node:http';
import { request } from 'node:https';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const config = JSON.parse(readFileSync('/release/release.json', 'utf8'));
const ns = process.env.POD_NAMESPACE;
const bearer = process.env.PROVIDER_TOKEN;
if (!bearer || !ns || !config.pilotEmail) throw new Error('Missing pilot configuration');
const apiToken = readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/token', 'utf8');
const ca = readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt');
const core = '/api/v1/namespaces/' + ns;
const group = version => '/apis/' + version + '/namespaces/' + ns;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash = value => createHash('sha256').update(value).digest();
const labels = id => ({ 'saas.odootec.com/order': id });
const nameFor = id => 'kit-' + id;
const pilotSlots = ['construction-pilot-order','construction-live-test-order'];
const gateway = { name:'hmlab-gateway', namespace:'metallb-test', sectionName:'https-dev' };

function k8s(path, body) {
  return new Promise((resolve, reject) => {
    const req = request('https://kubernetes.default.svc' + path, {
      ca, method:body ? 'POST' : 'GET', headers:{
        Authorization:'Bearer ' + apiToken, 'Content-Type':'application/json'
      }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try { resolve({ status:res.statusCode, data:JSON.parse(data) }); }
        catch (error) { reject(error); }
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(4000, () => req.destroy(new Error('Kubernetes request timed out')));
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

const resources = {
  ConfigMap:[core,'v1','configmaps'], Secret:[core,'v1','secrets'], Service:[core,'v1','services'],
  NetworkPolicy:[group('networking.k8s.io/v1'),'networking.k8s.io/v1','networkpolicies'],
  Cluster:[group('postgresql.cnpg.io/v1'),'postgresql.cnpg.io/v1','clusters'],
  Job:[group('batch/v1'),'batch/v1','jobs'],
  Deployment:[group('apps/v1'),'apps/v1','deployments'],
  HTTPRoute:[group('gateway.networking.k8s.io/v1'),'gateway.networking.k8s.io/v1','httproutes']
};

async function get(kind, name) {
  const [prefix,, resource] = resources[kind];
  const result = await k8s(prefix + '/' + resource + '/' + name);
  if (result.status === 404) return null;
  if (result.status !== 200) throw new Error(kind + ' read failed: ' + result.status);
  return result.data;
}

async function create(kind, name, id, fields) {
  const [prefix, apiVersion, resource] = resources[kind];
  const result = await k8s(prefix + '/' + resource, {
    kind, apiVersion, metadata:{name, labels:labels(id)}, ...fields
  });
  if (result.status === 201) return result.data;
  if (result.status === 409) {
    const existing = await get(kind, name);
    if (existing?.metadata.labels?.['saas.odootec.com/order'] === id) return existing;
    throw Object.assign(new Error('The pilot slot is already allocated.'), {status:409});
  }
  throw new Error(kind + ' creation failed: ' + result.status);
}

const fromSecret = (name, secret, key) => ({name,valueFrom:{secretKeyRef:{name:secret,key}}});
const env = (name, value) => ({name, value:String(value)});
const port = value => ({port:value});
const nsMatch = name => ({namespaceSelector:{matchLabels:{'kubernetes.io/metadata.name':name}}});
const secure = {allowPrivilegeEscalation:false,capabilities:{drop:['ALL']}};
const addonMount = {name:'source',mountPath:'/mnt/project-addons',subPath:'addons',readOnly:true};

function podSpec(containers, extraVolumes = []) {
  return {
    automountServiceAccountToken:false,
    imagePullSecrets:[{name:'hmlab-registry-pull'}],
    securityContext:{seccompProfile:{type:'RuntimeDefault'}},
    initContainers:[{
      name:'source',image:config.odooImage,command:['python3','/runner/runner.py','extract'],
      securityContext:secure,
      volumeMounts:[{name:'runner',mountPath:'/runner',readOnly:true},
        {name:'bundle',mountPath:'/bundle',readOnly:true},{name:'source',mountPath:'/work'}]
    }],
    containers,
    volumes:[{name:'runner',configMap:{name:config.runner}},
      {name:'bundle',projected:{sources:config.addons.map(name => ({configMap:{name}}))}},
      {name:'source',emptyDir:{sizeLimit:'128Mi'}}, ...extraVolumes]
  };
}

async function reconcile(id, order) {
  const name = nameFor(id);
  const db = name + '-db';
  const secret = name + '-login';
  const hostname = name + '.' + config.domain;
  const dbEnv = [env('HOST',db + '-rw'),env('USER','odoo'),fromSecret('PASSWORD',db + '-app','password')];
  const slots = await Promise.all(pilotSlots.map(slot => get('ConfigMap',slot)));
  const slot = slots.find(item => item?.data.id === id);
  if (!slot || slot.data.id !== id) return null;
  if (order && slot.data.fingerprint !== order.fingerprint) {
    throw Object.assign(new Error('The order differs from the original submission.'), {status:409});
  }
  const deadline = Date.parse(slot.metadata.creationTimestamp) + 20 * 60_000;
  const existing = await get('Deployment',name);
  if (Date.now() > deadline && existing?.status?.availableReplicas !== 1) return {id,status:'failed'};
  const selector = labels(id);
  await create('NetworkPolicy', name, id, {spec:{
    podSelector:{matchLabels:selector},policyTypes:['Ingress','Egress'],
    ingress:[{from:[nsMatch('envoy-gateway-system')],ports:[port(8069)]}],
    egress:[{to:[{podSelector:{matchLabels:{'cnpg.io/cluster':db}}}],ports:[port(5432)]},
      {to:[nsMatch('kube-system')],ports:[port(53),{port:53,protocol:'UDP'}]}]
  }});
  // PostgreSQL accepts only this kit's pods, its own instances and the CloudNativePG operator.
  await create('NetworkPolicy', db, id, {spec:{
    podSelector:{matchLabels:{'cnpg.io/cluster':db}},policyTypes:['Ingress'],
    ingress:[{from:[{podSelector:{matchLabels:{'cnpg.io/cluster':db}}}]},
      {from:[{podSelector:{matchLabels:selector}}],ports:[port(5432)]},
      {from:[nsMatch('cnpg-system')],ports:[port(8000)]}]
  }});
  await create('Secret',secret,id,{stringData:{password:randomBytes(32).toString('base64url')}});
  const cluster = await create('Cluster',db,id,{spec:{
    instances:1,imageName:config.postgresImage,enableSuperuserAccess:false,
    bootstrap:{initdb:{database:'odoo',owner:'odoo'}},
    storage:{storageClass:config.storageClass,size:'10Gi'},
    resources:{requests:{cpu:'100m',memory:'256Mi'},limits:{cpu:'1',memory:'1Gi'}}
  }});
  if (cluster.status?.readyInstances !== 1) return {id,status:'provisioning'};
  const job = await create('Job',name + '-restore',id,{spec:{
    backoffLimit:0,activeDeadlineSeconds:300,
    template:{metadata:{labels:selector},spec:{...podSpec([{
      name:'restore',image:config.odooImage,command:['/bin/sh','/scripts/restore.sh'],
      env:[...dbEnv,env('TENANT_HOST',hostname),env('TENANT_EMAIL',slot.data.email),
        env('TENANT_COMPANY',slot.data.company),env('SEED_SHA256',config.seedSha256),
        fromSecret('TENANT_PASSWORD',secret,'password')],
      securityContext:secure,volumeMounts:[addonMount,{name:'seed',mountPath:'/seed',readOnly:true},
        {name:'scripts',mountPath:'/scripts',readOnly:true}],
      resources:{requests:{cpu:'100m',memory:'256Mi'},limits:{cpu:'1',memory:'1Gi'}}
    }], [{name:'seed',projected:{sources:config.seed.map(name => ({secret:{name}}))}},
      {name:'scripts',configMap:{name:'construction-provisioner-code'}}]),restartPolicy:'Never'}}
  }});
  if (job.status?.conditions?.some(condition => condition.type === 'Failed' && condition.status === 'True')) return {id,status:'failed'};
  if (!job.status?.succeeded) return {id,status:'provisioning'};
  const deployment = await create('Deployment',name,id,{spec:{
    replicas:1,selector:{matchLabels:selector},template:{metadata:{labels:{...selector,'saas.odootec.com/role':'odoo'}},
      spec:podSpec([{
        name:'odoo',image:config.odooImage,args:['odoo','-d','odoo','--no-database-list','--proxy-mode',
          '--max-cron-threads=0','--load=base,web,hmlab_shared_state','--addons-path='+config.addonsPath],
        env:[...dbEnv,env('HMLAB_SESSION_DSN','postgresql://odoo:$(PASSWORD)@'+db+'-rw:5432/odoo')],
        ports:[{name:'http',containerPort:8069}],volumeMounts:[addonMount],securityContext:secure,
        readinessProbe:{httpGet:{path:'/web/login',port:'http'},periodSeconds:5},
        resources:{requests:{cpu:'100m',memory:'256Mi'},limits:{cpu:'1',memory:'1Gi'}}
      }])}
  }});
  await create('Service',name,id,{spec:{selector:{...selector,'saas.odootec.com/role':'odoo'},
    ports:[{port:80,targetPort:'http'}]}});
  const route = await create('HTTPRoute',name,id,{spec:{hostnames:[hostname],parentRefs:[gateway],
    rules:[{backendRefs:[{name,port:80}]}]}});
  const accepted = route.status?.parents?.some(parent => ['Accepted','ResolvedRefs'].every(type =>
    parent.conditions?.some(condition => condition.type === type && condition.status === 'True')));
  if (deployment.status?.availableReplicas !== 1 || !accepted) return {id,status:'provisioning'};
  return {id,status:'ready',url:'https://' + hostname + '/web/login'};
}

async function body(req) {
  let value = '';
  for await (const chunk of req) {
    value += chunk;
    if (Buffer.byteLength(value) > 4096) throw Object.assign(new Error('Order is too large.'), {status:413});
  }
  try { return JSON.parse(value); }
  catch { throw Object.assign(new Error('Invalid order.'), {status:400}); }
}

const server = createServer(async (req,res) => {
  const send = (status,value) => {
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(value));
  };
  try {
    const url = new URL(req.url,'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') return send(200,{ok:true});
    if (!timingSafeEqual(hash(req.headers.authorization ?? ''),hash('Bearer ' + bearer))) {
      return send(403,{error:'Access denied.'});
    }
    if (req.method === 'GET' && url.pathname === '/api/saas-packages/source') {
      return url.searchParams.get('package') === 'construction'
        ? send(200,{template:config.template}) : send(404,{error:'Package is outside the pilot.'});
    }
    if (req.method === 'POST' && url.pathname === '/v1/instances') {
      const order = await body(req);
      if (!order || !uuid.test(order.id) || req.headers['idempotency-key'] !== order.id ||
          order.template !== config.template || ![config.pilotEmail,config.livePilotEmail].filter(Boolean).includes(order.customerEmail) ||
          typeof order.company !== 'string' || !order.company.trim() || order.company.length > 100 ||
          ![1,3,6,12,24].includes(order.term) || !Number.isInteger(order.seats) || order.seats < 1 || order.seats > 1000) {
        return send(422,{error:'Order does not match the registered pilot release.'});
      }
      const fingerprint = hash(JSON.stringify([order.template,order.company,order.customerEmail,order.term,order.seats])).toString('hex');
      const slot = order.customerEmail === config.livePilotEmail ? pilotSlots[1] : pilotSlots[0];
      await create('ConfigMap',slot,order.id,{immutable:true,
        data:{id:order.id,email:order.customerEmail,company:order.company,fingerprint}});
      return send(202,await reconcile(order.id,{fingerprint}));
    }
    const match = /^\/v1\/instances\/([^/]+)(\/details|\/access)?$/.exec(url.pathname);
    if (req.method === 'POST' && match?.[2] === '/access' && uuid.test(match[1])) {
      const slot = await get('ConfigMap',pilotSlots[1]);
      if (!config.livePilotEmail || slot?.data.id !== match[1] || slot.data.email !== config.livePilotEmail) {
        return send(404,{error:'Tenant access unavailable.'});
      }
      const instance = await reconcile(match[1]);
      if (instance?.status !== 'ready') return send(409,{error:'Tenant is not ready.'});
      const secret = await get('Secret',nameFor(match[1])+'-login');
      if (!secret?.data.password) return send(503,{error:'Tenant access unavailable.'});
      return send(200,{login:slot.data.email,password:Buffer.from(secret.data.password,'base64').toString('utf8')});
    }
    if (req.method === 'GET' && match && match[2] !== '/access' && uuid.test(match[1])) {
      const instance = await reconcile(match[1]);
      if (!instance) return send(404,{error:'Instance unavailable.'});
      return match[2]
        ? send(200,{monitoring:{status:instance.status,availability:null},backup:{completedAt:null},logs:[]})
        : send(200,instance);
    }
    return send(404,{error:'Endpoint unavailable.'});
  } catch (error) {
    if (!error.status) console.error('Provisioning error:',error.message);
    return send(error.status || 503,{error:error.status ? error.message : 'Provisioning is temporarily unavailable.'});
  }
});
server.requestTimeout = 12000;
server.listen(4173,'0.0.0.0');
