import { openPostgresCatalog } from './project-catalog.mjs';
import { saasPackageRoutes } from './saas-packages.mjs';
import { projectCreatorRoutes, selfServiceSettings, trialRemovalDate } from './project-creators.mjs';
import { projectPricingRoutes } from './project-pricing.mjs';
import { logTail, saasSubscriptionRoutes } from './saas-subscriptions.mjs';
import { projectLimits, stagingEnvironments, subscriptionDefaults, subscriptions, termBounds } from './subscriptions.mjs';
import { managedSaasRoutes } from './managed-saas.mjs';
import { saasSharedDatabaseSettings, saasSharedDatabases } from './saas-shared-database.mjs';
import { withCurrentImage } from './odoo-releases.mjs';
import { registerHooks } from 'node:module';
import { infrastructureMonitor, runningProjectResources } from './infrastructure.mjs';
import { historyScope, infrastructureHistory } from './infrastructure-history.mjs';
import { proxmoxMonitor, proxmoxScope } from "./proxmox-monitor.mjs";
import { request } from 'node:https';
import { createServer as httpServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createCspReportReceiver, cspModes, inlineScriptHashes, portalPolicy, withPolicy } from './csp.mjs';

const asset = name => readFileSync(new URL(name, import.meta.url));
const defaults = JSON.parse(asset('defaults.json'));
const githubModule = new URL('./github.mjs', import.meta.url).href;
const githubLoader = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === githubModule) return {url:githubModule, shortCircuit:true};
    return next(specifier,context);
  },
  load(url, context, next) {
    if (url === githubModule) return {format:'module',source:gunzipSync(asset('github.mjs.gz')).toString('utf8'),shortCircuit:true};
    return next(url,context);
  }
});
const {githubRoutes} = await import(githubModule);
githubLoader.deregister();
const index = gunzipSync(asset('index.html.gz'));
const password = process.env.SETUP_PASSWORD;
if (!password) throw new Error('SETUP_PASSWORD is required');
const expected = Buffer.from('admin:' + password);
// Portal sessions use a dedicated random key (M4). Without one they fall back to the setup
// password, which cannot be rotated without changing the administrator password.
const sessionKey = process.env.PORTAL_SESSION_KEY || password;
if (process.env.PORTAL_SESSION_KEY && process.env.PORTAL_SESSION_KEY.length < 32) throw new Error('PORTAL_SESSION_KEY must be at least 32 characters');
if (!process.env.PORTAL_SESSION_KEY) console.warn('PORTAL_SESSION_KEY is not set; portal sessions are signed with SETUP_PASSWORD.');
const account = '/var/run/secrets/kubernetes.io/serviceaccount/';
const api = '/apis/postgresql.cnpg.io/v1';
const clusters = api + '/namespaces/' + process.env.NAMESPACE + '/clusters';
const cluster = clusters + '/' + defaults.clusterName;
const key = 'setup.hmlab.io/configuration';
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function kubernetes(path, body, method = body ? 'POST' : 'GET', { plainText = false, metadataOnly = false, maxResponseBytes = 16*1024*1024 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body && JSON.stringify(body);
    const req = request({
      hostname: 'kubernetes.default.svc', path,
      method,
      ca: readFileSync(account + 'ca.crt'),
      headers: {
        ...(metadataOnly && {Accept:'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1'}),
        Authorization: 'Bearer ' + readFileSync(account + 'token', 'utf8').trim(),
        ...(body && { 'Content-Type': method === 'PATCH' ? 'application/merge-patch+json' : 'application/json', 'Content-Length': Buffer.byteLength(payload) })
      }
    }, async response => {
      try {
        let data = '', bytes = 0;
        response.setEncoding('utf8');
        for await (const chunk of response) {
          bytes += Buffer.byteLength(chunk);
          if(bytes>maxResponseBytes){response.destroy();throw Error('Kubernetes response exceeded the bounded size limit.');}
          data += chunk;
          // Logs: keep only the newest 300,000 characters (whole lines) instead of failing. Odoo 10's 3,000-line
          // tail (mostly health checks) is larger than that.
          if (plainText && data.length > 600000) data = data.slice(-300000);
        }
        if (plainText) data = logTail(data);
        const status = response.statusCode;
        resolve({ status, data: status === 404 ? null : plainText && status === 200 ? data : JSON.parse(data) });
      } catch (error) { reject(error); }
    });
    req.setTimeout(8000, () => req.destroy(new Error('Kubernetes API timed out')));
    req.on('error', reject);
    req.end(payload);
  });
}

async function current() {
  const [operator, storage] = await Promise.all([
    kubernetes(api), kubernetes('/apis/storage.k8s.io/v1/storageclasses')
  ]);
  if (storage.status !== 200) throw new Error('Unable to list StorageClasses');
  if (![200, 404].includes(operator.status)) throw new Error('Unable to discover CloudNativePG');
  const installed = operator.status === 200 && operator.data.resources.some(resource => resource.name === 'clusters');
  const result = installed ? await kubernetes(cluster) : null;
  if (result && ![200, 404].includes(result.status)) throw new Error('Unable to read PostgreSQL cluster');
  const object = result?.status === 200 ? result.data : null;
  const storageClasses = storage.data.items.map(item => item.metadata.name).sort();
  return { installed, storageClasses, object };
}

function configuration(input, storageClasses) {
  const baseDomain = String(input.baseDomain ?? '').trim().toLowerCase();
  const storageClass = input.storageClass;
  const size = input.size;
  const instances = Number(input.instances);
  if (baseDomain.length > 246 || !baseDomain.includes('.') || !baseDomain.split('.').every(part => dnsLabel.test(part))) {
    throw new Error('Enter a valid base domain such as cloud.odootec.com.');
  }
  if (!storageClasses.includes(storageClass)) throw new Error('Select an available StorageClass.');
  if (typeof size !== 'string' || !/^[1-9][0-9]{0,4}Gi$/.test(size)) throw new Error('Enter a volume size in Gi, such as 10Gi.');
  if (![1, 2, 3].includes(instances)) throw new Error('Choose one, two, or three database instances.');
  return { baseDomain, storageClass, size, instances };
}

const githubConfig = JSON.parse(asset('github.json'));
const postgresCatalog = process.env.PORTAL_CATALOG_HOST
  ? openPostgresCatalog(githubConfig.provisioning?.namespace) : null;
const catalogRequest = postgresCatalog?.request ?? kubernetes;
const projectSubscriptions = subscriptions(githubConfig, kubernetes, catalogRequest);
const infrastructure = infrastructureMonitor(kubernetes, githubConfig, process.env.NAMESPACE, defaults.clusterName, catalogRequest);
const runningResources = runningProjectResources(kubernetes, githubConfig, catalogRequest);
if (projectSubscriptions) {
  async function reconcileSubscriptions() {
    try { await projectSubscriptions.refresh(); }
    catch (error) { console.error(error.message); }
    finally { setTimeout(reconcileSubscriptions, 15000).unref(); }
  }
  void reconcileSubscriptions();
}
const managedSaasEnabled = Boolean(process.env.MANAGED_SAAS_TOKEN && postgresCatalog);
// Demo engine (github.demos.enabled): templates and demo removal on the internal token API.
const demoEngine = managedSaasEnabled && githubConfig.demos?.enabled === true;
const projects = githubRoutes({
  managedSaasEnabled,
  // Running demos never receive template updates (new demos use the newly pinned commit).
  readKitRelease: postgresCatalog && !demoEngine && (async solution=>
    withCurrentImage(githubConfig.provisioning, (await postgresCatalog.saasPackages.resolveRepository(solution))?.source)),
  config: githubConfig,
  saasRuntimeEnabled: Boolean(process.env.SAAS_RUNTIME_NAMESPACE),
  resolveSaasShell: process.env.SAAS_RUNTIME_SHELL === 'true' ? (id, branch) => saasSubscriptions.resolveRuntime(id, branch) : undefined,
  canViewSaas: session => saasSubscriptions.canView(session).catch(() => false),
  projectCreators: postgresCatalog?.projectCreators,
  githubAccounts: postgresCatalog?.githubAccounts,
  auditLog: postgresCatalog?.auditLog,
  sessionRevocations: postgresCatalog?.sessionRevocations,
  projectSubscriptions,
  credentials: {
    clientId: process.env.GITHUB_LOGIN_CLIENT_ID || process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_LOGIN_CLIENT_SECRET || process.env.GITHUB_CLIENT_SECRET,
    appId: process.env.GITHUB_APP_ID,
    privateKey: process.env.GITHUB_PRIVATE_KEY,
    webhookSecret: process.env.GITHUB_WEBHOOK_SECRET,
    pilotConnectKey: process.env.PILOT_ODOO_CONNECT_KEY,
    cloudflareDnsToken: process.env.PROJECT_CLOUDFLARE_DNS_TOKEN,
    projectKey: process.env.PROJECT_CONNECT_KEY,

    connectKey: process.env.ODOO_CONNECT_KEY,
    sessionKey
  },
  kubernetes,
  catalogRequest,
  html: '<!doctype html><title>Projects</title><p>The Projects page is temporarily unavailable. Try again shortly.</p>'
});

const packages = saasPackageRoutes({
  catalog: postgresCatalog?.saasPackages,
  isOwner: projects.isOwner,
  resolveSource: projects.resolveSaasRepository,
  listCommits: projects.listSaasRepositoryCommits,
  listRepositories: projects.packageRepositories,
  odooReleases: projects.saasOdooReleases,
  origin: githubConfig.origin
});
const creators = projectCreatorRoutes({ store: postgresCatalog?.projectCreators, projects, origin: githubConfig.origin });
const pricing = projectPricingRoutes({ projects, origin: githubConfig.origin, url: process.env.BILLING_API_URL, token: process.env.BILLING_PORTAL_TOKEN });
const saasSubscriptions = saasSubscriptionRoutes({
  viewers: postgresCatalog?.saasViewers,
  managedProjects: postgresCatalog?.saasProjects,
  runtimeNamespace: process.env.SAAS_RUNTIME_NAMESPACE,
  prometheusUrl: githubConfig.prometheusUrl,
  kubernetes,
  projects,
  origin: githubConfig.origin,
  storeUrl: process.env.SAAS_STORE_REPORT_URL,
  token: process.env.SAAS_STORE_REPORT_TOKEN
});

// A pinned source ({ source }) with its release's current image (odoo-releases.mjs withCurrentImage).
// Shared PostgreSQL servers for managed SaaS clients (github.saasSharedDatabase, docs/SAAS-SHARED-DATABASE.md): the
// capacity controller creates the next server when the open ones are nearly full; the Store reads the list.
const saasDatabaseSettings = managedSaasEnabled && !demoEngine ? saasSharedDatabaseSettings(githubConfig.saasSharedDatabase) : null;
const saasDatabases = saasDatabaseSettings && saasSharedDatabases({ kubernetes, namespace: githubConfig.provisioning?.namespace || 'hmlab-projects',
  settings: saasDatabaseSettings, prometheusUrl: githubConfig.prometheusUrl });
if (saasDatabases) saasDatabases.start();
const followImage = mapping => mapping?.source ? { ...mapping, source: withCurrentImage(githubConfig.provisioning, mapping.source) } : mapping;
const managedSaas = managedSaasRoutes({
  addressAvailable: projects.saasAddressAvailable,
  token: managedSaasEnabled ? process.env.MANAGED_SAAS_TOKEN : null,
  releases: JSON.parse(process.env.MANAGED_SAAS_RELEASES || '{}'),
  mappedTemplate: id => demoEngine ? null : postgresCatalog?.saasPackages.resolve(id),
  mappedRepository: async id => followImage(await postgresCatalog?.saasPackages.resolveRepository(id)),
  demo: demoEngine && {
    // Demo template pins follow the release image too (same 422 on 2026-11-30 after the image moved on).
    templates: Object.assign(Object.create(postgresCatalog.demoTemplates), {
      resolveRepository: async id => followImage(await postgresCatalog.demoTemplates.resolveRepository(id))
    }),
    remove: projects.removeDemo,
    resolveSource: projects.resolveSaasRepository, listCommits: projects.listSaasRepositoryCommits,
    odooReleases: projects.saasOdooReleases, repositories: projects.demoRepositories, branches: projects.demoBranches
  },
  reserve: projects.reserveManaged, status: projects.statusManaged, access: projects.accessManaged, password: projects.resetManagedPassword,
  lifecycle: projects.managedLifecycle, users: projects.managedUsers, retirement: projects.managedRetirement, restore: projects.managedRestore, operations: projects.managedOperations,
  updates: projects.managedUpdates, rollout: projects.managedRollout, resources: projects.managedResources,
  sizing: projects.managedSizing, database: projects.managedDatabase, sizingDefaults: projects.managedSizingDefaults, steps: projects.managedSteps, retry: projects.retryManaged,
  sharedDatabases: saasDatabases ? () => saasDatabases.report() : null
});
// Machine-to-machine APIs called with a bearer token (the Store). With INTERNAL_PORT set they
// are served only on that port, whose Service is never attached to a Gateway route.
// MANAGED_SAAS_PUBLIC=true keeps them on the public port too while callers move over.
const internalPort = Number(process.env.INTERNAL_PORT || 0);
const internalOnPublic = !internalPort || process.env.MANAGED_SAAS_PUBLIC === 'true';
const internalApiPath = pathname => pathname === '/api/internal' || pathname.startsWith('/api/internal/');
const headers = res => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  return (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
};
async function internalApi(req, url, send) {
  return managedSaas(req, url, send);
}
if (internalPort) {
  httpServer({requestTimeout:120000}, async (req, res) => {
    const send = headers(res);
    try {
      const url = new URL(req.url, 'http://localhost');
      if (!internalApiPath(url.pathname) || !await internalApi(req, url, send)) send(404, { error: 'Page not found.' });
    } catch (error) {
      console.error(error.message);
      if (!res.headersSent) send(503, { error: 'Internal API unavailable.' });
    }
  }).listen(internalPort);
}
// L1: enforced CSP on the portal's HTML; inline scripts allowed only by hash.
const cspMode = process.env.PORTAL_CSP || 'enforce';
if (!cspModes.has(cspMode)) throw new Error('PORTAL_CSP must be enforce, report-only or off');
// /projects is the platform-ui-preview release; its fallback page here has no inline script.
const csp = portalPolicy(inlineScriptHashes(index, ...['infrastructure']
  .map(page => gunzipSync(asset(page + '.html.gz')).toString('utf8'))));
const cspReports = createCspReportReceiver();
setInterval(cspReports.flush, 300000).unref();
const server=httpServer({requestTimeout:1800000},async (req, res) => {
  const send = headers(res);
  withPolicy(res, csp, cspMode);
  if (req.url === '/__csp-report' && req.method === 'POST' && cspMode !== 'off') return cspReports.receive(req, res);
  if (req.url === '/healthz' && req.method === 'GET') {
    const ok = !postgresCatalog || await postgresCatalog.ready().catch(() => false);
    return send(ok ? 200 : 503, { ok });
  }
  const url = new URL(req.url, 'http://localhost');
  if (internalApiPath(url.pathname)) {
    if (internalOnPublic && await internalApi(req, url, send)) return;
    return send(404, { error: 'Page not found.' });
  }
  if (await packages(req, url, send)) return;
  if (await saasSubscriptions.route(req, url, send)) return;
  if (await creators.route(req, url, send)) return;
  if (await pricing.route(req, url, send)) return;
  // The old plain sign-in page is retired: everyone lands on /projects, where the platform UI shows
  // the landing page with Sign in with GitHub to signed-out visitors.
  if (projects.configured && ['/', '/login'].includes(url.pathname) && req.method === 'GET') {
    res.writeHead(303, { Location: '/projects' });
    return res.end();
  }
  if(url.pathname.startsWith('/terminal-assets/')){
    const name=url.pathname.slice('/terminal-assets/'.length),types={'xterm.js':'text/javascript','addon-fit.js':'text/javascript','xterm.css':'text/css'};
    if(req.method!=='GET'||!types[name]||!await projects.canUseShellAssets(req))return send(403,{error:'Terminal assets are restricted to the administrator.'});
    res.writeHead(200,{'Content-Type':types[name],'Content-Encoding':'gzip'});return res.end(readFileSync('/terminal/'+name+'.gz'));
  }
  if (await projects(req, res, send)) return;
  const header = req.headers.authorization ?? '';
  const supplied = header.startsWith('Basic ') ? Buffer.from(header.slice(6), 'base64') : Buffer.alloc(0);
  if (projects.configured && !projects.isOwner(req)) {
    if (req.method === 'GET' && ['/setup', '/subscriptions', '/infrastructure'].includes(url.pathname) && !projects.isSignedIn(req)) {
      res.writeHead(303, { Location: '/login' });
      return res.end();
    }
    return send(projects.isSignedIn(req) ? 403 : 401, { error: 'Sign in with the platform owner GitHub account.' });
  }
  if (!projects.configured && (supplied.length !== expected.length || !timingSafeEqual(supplied, expected))) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Platform setup", charset="UTF-8"');
    return send(401, { error: 'Sign in as admin with the setup password.' });
  }
  if (url.pathname === '/infrastructure' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(gunzipSync(asset('infrastructure.html.gz')));
  }
  if (url.pathname === '/infrastructure.js' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
    return res.end(gunzipSync(asset('infrastructure-ui.js.gz')));
  }
  if (url.pathname === '/api/infrastructure') {
    if (req.method !== 'GET') return send(405, { error: 'Read-only monitoring endpoint.' });
    try {
      if (url.searchParams.get('view') === 'proxmox') {
        const scope = proxmoxScope(url.searchParams);
        if (!scope) return send(400, {error: 'Choose a Proxmox host and time range.'});
        return send(200, await proxmoxMonitor({prometheusUrl:githubConfig.prometheusUrl, scope}));
      }
      if (url.searchParams.get('view') === 'running') return send(200, await runningResources());
      const snapshot = await infrastructure();
      if (url.searchParams.get('view') !== 'history') return send(200, snapshot);
      const scope = historyScope(url.searchParams, snapshot.projectResources);
      if (!scope) return send(400, {error: 'Choose an available resource and time range.'});
      return send(200, await infrastructureHistory({prometheusUrl: githubConfig.prometheusUrl,
        namespace: githubConfig.provisioning?.namespace || 'hmlab-projects', scope}));
    }
    catch (error) {
      console.error(error.message);
      return send(503, { error: 'Infrastructure monitoring is temporarily unavailable.' });
    }
  }
  if (['/', '/setup'].includes(url.pathname) && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(index);
  }
  if (req.url === '/subscriptions' && req.method === 'GET') {
    // The page moved to the React portal (Settings → Subscriptions).
    res.writeHead(303, { Location: '/projects?screen=subscriptions' });
    return res.end();
  }
  const subscriptionUrl = new URL(req.url, 'http://localhost');
  if (subscriptionUrl.pathname === '/api/subscriptions' && projectSubscriptions) {
    try {
      if (req.method === 'GET') {
        const records = await projectSubscriptions.list();
        return send(200, { bounds: termBounds, defaults: subscriptionDefaults,
          projects: records.filter(({ data }) => !data.deleting).map(({ data, metadata }) => ({
            name: data.name, code: data.subscriptionCode || null, expiresAt: data.expiresAt || null,
            saas: Boolean(data.saasOrderId), order: data.saasOrderId || null, version: metadata.resourceVersion,
            limits: projectLimits(data), staging: stagingEnvironments(data).filter(stage => !stage.deleting).length,
            trial: data.trial === 'true', removesAt: trialRemovalDate(data, selfServiceSettings(githubConfig.selfService))
          })) });
      }
      if (req.method !== 'POST') return send(405, { error: 'Method not allowed.' });
      if (req.headers.origin !== githubConfig.origin || req.headers['x-hmlab-subscription'] !== '1') {
        return send(403, { error: 'Invalid subscription request.' });
      }
      const params = subscriptionUrl.searchParams;
      if (params.get('action') === 'issue') {
        const issued = await projectSubscriptions.issue({ months: params.get('months'), staging: params.get('staging'), development: params.get('development') });
        return issued ? send(201, issued) : send(400, { error: 'Choose 1–24 months, 0–5 Staging and 0–10 Development branches.' });
      }
      if (params.get('action') === 'limits') {
        const result = await projectSubscriptions.setLimits(params.get('project'), params.get('version'),
          { staging: params.get('staging') ?? undefined, development: params.get('development') ?? undefined });
        return send(result.status, result.body);
      }
      const result = await projectSubscriptions.renew(subscriptionUrl.searchParams.get('project'),
        subscriptionUrl.searchParams.get('expiresAt') || null,
        subscriptionUrl.searchParams.get('newExpiry'));
      return send(result.status, result.body);
    } catch (error) {
      console.error(error.message);
      return send(503, { error: 'Could not manage subscriptions. Try again.' });
    }
  }
  if (req.url !== '/api/setup') return send(404, { error: 'Page not found.' });
  try {
    if (req.method === 'GET') {
      const { installed, storageClasses, object } = await current();
      const config = object?.metadata.annotations?.[key];
      const ready = object?.status?.conditions?.some(condition => condition.type === 'Ready' && condition.status === 'True') ?? false;
      return send(200, {
        installed, storageClasses, defaults,
        database: object && { config: config ? JSON.parse(config) : null, ready, phase: object.status?.phase ?? 'Pending' }
      });
    }
    if (req.method !== 'POST') return send(405, { error: 'Method not allowed.' });
    if (req.headers['content-type'] !== 'application/json' || req.headers['x-platform-setup'] !== '1') {
      return send(415, { error: 'Unsupported request.' });
    }
    if (projects.configured && req.headers.origin !== githubConfig.origin) {
      return send(403, { error: 'Invalid setup request.' });
    }
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (Buffer.byteLength(raw) > 4096) return send(413, { error: 'Request is too large.' });
    }
    const { installed, storageClasses, object } = await current();
    if (!installed) return send(409, { error: 'Install a compatible CloudNativePG operator before initializing.' });
    let config;
    try { config = configuration(JSON.parse(raw), storageClasses); }
    catch (error) { return send(400, { error: error.message }); }
    const serialized = JSON.stringify(config);
    const existing = found => found.metadata.annotations?.[key] === serialized
      ? send(200, { message: 'Initialization already requested.' })
      : send(409, { error: 'The cluster already exists with different settings. Review it in Kubernetes.' });
    if (object) return existing(object);
    const result = await kubernetes(clusters, {
      apiVersion: 'postgresql.cnpg.io/v1', kind: 'Cluster',
      metadata: { name: defaults.clusterName, annotations: { [key]: serialized } },
      spec: {
        instances: config.instances,
        ...(defaults.image && { imageName: defaults.image }),
        ...(defaults.resources && Object.keys(defaults.resources).length && { resources: defaults.resources }),
        ...(defaults.stopDelay && { stopDelay: defaults.stopDelay }),
        ...(defaults.smartShutdownTimeout && { smartShutdownTimeout: defaults.smartShutdownTimeout }),
        enableSuperuserAccess: false,
        affinity: { topologyKey: defaults.topologyKey, podAntiAffinityType: 'required' },
        bootstrap: { initdb: { database: 'platform', owner: 'platform' } },
        storage: { storageClass: config.storageClass, size: config.size }
      }
    });
    if (result.status === 201) return send(201, { message: 'PostgreSQL provisioning started.' });
    if (result.status === 409) {
      const found = await kubernetes(cluster);
      if (found.status === 200) return existing(found.data);
    }
    return send(502, { error: result.data.message ?? 'Kubernetes rejected the cluster request.' });
  } catch (error) {
    console.error(error.message);
    return send(503, { error: 'Could not check Kubernetes prerequisites. See portal logs.' });
  }
});
server.on('upgrade',(req,socket,head)=>{void projects.upgrade(req,socket,head).catch(()=>socket.destroy());});
server.listen(Number(process.env.PORT || 8080));
