// Shared PostgreSQL servers for managed SaaS clients (docs/SAAS-SHARED-DATABASE.md, plan approved 2026-12-05).
// The servers are CloudNativePG Clusters in the projects namespace labelled hmlab.io/shared-database=saas, with
// hmlab.io/shared-database-kind production or staging (providers/hmlab/manifests/saas/shared-databases.yaml).
// The live cluster is the catalog: a server's clients are the CloudNativePG Database objects that name it, so the
// counts can never drift from what PostgreSQL holds. This module lists the servers, chooses one for a new client,
// and creates the next server (saas-db-2, ...) from the newest one when the open servers are nearly full.
// Provisioning a client on the chosen server is in project-workload.mjs; a Staging copy on a Staging server gets its
// Production data from the import Job below (stagingImportJob).

import { sharedDatabaseMemory } from './shared-database.mjs';

const api = '/apis/postgresql.cnpg.io/v1/namespaces/';
const sharedLabel = 'hmlab.io/shared-database';
const kindLabel = 'hmlab.io/shared-database-kind';
const capAnnotation = 'hmlab.io/client-cap';
const stateAnnotation = 'hmlab.io/client-state';
export const kinds = { production: 'saas-db', staging: 'saas-staging-db' };
const serverName = /^(saas-db|saas-staging-db)-([1-9][0-9]{0,2})$/;

// github.saasSharedDatabase → null (off) or the settings below.
//   cap / stagingCap: clients per server (Hesham 2026-12-05: 25, allowed 20 to 30; Staging 40).
//   reserve: when the open servers of a kind have this many places or fewer left, the next server is created.
//   maxServers: per kind, a guard against a loop creating servers.
//   maxDiskRatio: a server above this share of its data volume takes no new clients (needs prometheusUrl).
//   autoCreate: false leaves creating servers to an administrator (the list still shows it is needed).
//   provisionNew: new Odoo 20+ SaaS clients get their Production database on a shared server (off by default; the
//     test client goes first, docs/SAAS-SHARED-DATABASE.md). Restores, Odoo 18/19 and Dedicated keep their own.
//   maxMemoryMi: memory growth per instance (shared-database.mjs sharedDatabaseMemory): at 80% of the request for 15
//     minutes a server gets 512 MiB more per instance, up to this ceiling. Absent = no growth (the alert still fires).
const keys = ['enabled', 'cap', 'stagingCap', 'reserve', 'maxServers', 'maxDiskRatio', 'autoCreate', 'connectionLimit', 'provisionNew', 'moveClients',
  'maxMemoryMi'];
export function saasSharedDatabaseSettings(input) {
  if (input === undefined || input === null || input.enabled === false) return null;
  if (typeof input !== 'object' || Array.isArray(input) || input.enabled !== true || Object.keys(input).some(key => !keys.includes(key)))
    throw Error('github.saasSharedDatabase must be {' + keys.join(', ') + '}.');
  const value = (key, fallback, min, max) => {
    const v = input[key] ?? fallback;
    if (!Number.isInteger(v) || v < min || v > max) throw Error('github.saasSharedDatabase.' + key + ' must be between ' + min + ' and ' + max + '.');
    return v;
  };
  const maxDiskRatio = input.maxDiskRatio ?? 0.7;
  if (typeof maxDiskRatio !== 'number' || maxDiskRatio < 0.3 || maxDiskRatio > 0.9)
    throw Error('github.saasSharedDatabase.maxDiskRatio must be between 0.3 and 0.9.');
  for (const key of ['autoCreate', 'provisionNew'])
    if (![undefined, true, false].includes(input[key])) throw Error('github.saasSharedDatabase.' + key + ' must be true or false.');
  // Existing clients to move onto a shared server (PR 5), one at a time in this order: Production environment names
  // (saas-<id>). Hesham approves each move; listing a client is that approval.
  const moveClients = input.moveClients ?? [];
  if (!Array.isArray(moveClients) || moveClients.length > 25 || new Set(moveClients).size !== moveClients.length ||
      moveClients.some(name => typeof name !== 'string' || !/^saas-[a-z0-9](?:[a-z0-9-]{0,51}[a-z0-9])?$/.test(name)))
    throw Error('github.saasSharedDatabase.moveClients must list up to 25 distinct SaaS environment names (saas-<id>).');
  const maxMemoryMi = input.maxMemoryMi === undefined ? null : value('maxMemoryMi', null, 1024, 16384);
  return { moveClients, maxMemoryMi, cap: value('cap', 25, 20, 30), stagingCap: value('stagingCap', 40, 10, 60), reserve: value('reserve', 3, 1, 10),
    maxServers: value('maxServers', 10, 1, 50), connectionLimit: value('connectionLimit', 24, 5, 100), maxDiskRatio,
    autoCreate: input.autoCreate !== false, provisionNew: input.provisionNew === true };
}

const healthy = cluster => cluster.status?.phase === 'Cluster in healthy state' &&
  cluster.status?.readyInstances === cluster.spec?.instances;

// The cap of a server: its annotation when valid for its kind, else the setting.
function serverCap(cluster, kind, settings) {
  const fallback = kind === 'staging' ? settings.stagingCap : settings.cap;
  const annotated = Number(cluster.metadata?.annotations?.[capAnnotation]);
  const [min, max] = kind === 'staging' ? [10, 60] : [20, 30];
  return Number.isInteger(annotated) && annotated >= min && annotated <= max ? annotated : fallback;
}

// Every shared SaaS server with its clients and state. diskRatio(name) → used share of its fullest data volume, or
// null when unknown (no Prometheus); an unknown ratio never blocks placement.
export async function listSharedServers(kubernetes, namespace, settings, { diskRatio = async () => null } = {}) {
  const selector = '?labelSelector=' + encodeURIComponent(sharedLabel + '=saas');
  const [clusters, databases] = await Promise.all([kubernetes(api + namespace + '/clusters' + selector),
    kubernetes(api + namespace + '/databases?labelSelector=' + encodeURIComponent(sharedLabel))]);
  if (clusters.status !== 200 || databases.status !== 200) throw Error('Could not list the shared SaaS database servers.');
  const clients = new Map();
  for (const database of databases.data.items || []) {
    const server = database.spec?.cluster?.name;
    if (database.spec?.ensure === 'absent') continue;
    const environment = database.metadata?.labels?.['hmlab.io/project'] || String(database.metadata?.name || '').replace(/-db$/, '');
    clients.set(server, [...(clients.get(server) || []), { environment, database: database.spec?.name || null }]);
  }
  const servers = [];
  for (const cluster of clusters.data.items || []) {
    const name = cluster.metadata.name;
    const kind = cluster.metadata.labels?.[kindLabel];
    const match = serverName.exec(name);
    if (!['production', 'staging'].includes(kind) || !match || match[1] !== kinds[kind]) continue;
    const cap = serverCap(cluster, kind, settings);
    const databaseList = (clients.get(name) || []).sort((a, b) => a.environment.localeCompare(b.environment));
    const count = databaseList.length;
    const disk = await diskRatio(name).catch(() => null);
    const isHealthy = healthy(cluster);
    const state = cluster.metadata.annotations?.[stateAnnotation] === 'draining' ? 'draining'
      : count >= cap || (disk !== null && disk >= settings.maxDiskRatio) ? 'full' : 'open';
    servers.push({ name, kind, number: Number(match[2]), cap, clients: count, free: Math.max(0, cap - count),
      state, healthy: isHealthy, instances: cluster.spec?.instances ?? null,
      readyInstances: cluster.status?.readyInstances ?? 0, diskRatio: disk, created: cluster.metadata.creationTimestamp || null,
      memoryRequest: cluster.spec?.resources?.requests?.memory ?? null, databases: databaseList });
  }
  return servers.sort((a, b) => a.kind.localeCompare(b.kind) || a.number - b.number);
}

// The server a new client of this kind goes to: open, healthy, under its cap; the fewest clients first, then the
// oldest. null when none has room.
export function chooseServer(servers, kind) {
  return servers.filter(server => server.kind === kind && server.state === 'open' && server.healthy && server.free > 0)
    .sort((a, b) => a.clients - b.clients || a.number - b.number)[0] || null;
}

// What capacity needs: the places left on open servers, and whether the next server should be created now.
// A server still starting counts as coming capacity, so only one is created at a time.
export function capacityPlan(servers, kind, settings) {
  const own = servers.filter(server => server.kind === kind);
  const starting = own.filter(server => !server.healthy && server.state !== 'draining');
  const free = own.filter(server => server.state === 'open' && server.healthy).reduce((sum, server) => sum + server.free, 0);
  const next = kinds[kind] + '-' + (Math.max(0, ...own.map(server => server.number)) + 1);
  const template = own.filter(server => server.healthy).sort((a, b) => b.number - a.number)[0]?.name || null;
  const create = free <= settings.reserve && !starting.length && own.length < settings.maxServers && Boolean(template);
  return { kind, free, servers: own.length, starting: starting.map(server => server.name), next, template, create,
    blocked: free <= settings.reserve && !create ? (starting.length ? 'starting' : own.length >= settings.maxServers ? 'maxServers' : 'noTemplate') : null };
}

// The next server as a copy of a healthy one of the same kind: same settings, no client logins, no status.
// CloudNativePG gives it its own volumes, and the shared ObjectStore keeps its backups under its own name.
export function serverFromTemplate(template, name) {
  const { metadata, spec } = structuredClone(template);
  const annotations = Object.fromEntries(Object.entries(metadata.annotations || {})
    .filter(([key]) => key === capAnnotation || key.startsWith('hmlab.io/')).filter(([key]) => key !== stateAnnotation));
  return { apiVersion: 'postgresql.cnpg.io/v1', kind: 'Cluster',
    metadata: { name, namespace: metadata.namespace, labels: { ...metadata.labels }, annotations },
    spec: { ...spec, managed: { ...(spec.managed || {}), roles: [] } } };
}

// The ingress policy of the next server: the template's, with every mention of the template's name replaced
// (its own instances, and the pods the portal labels for it).
export function policyFromTemplate(policy, from, to) {
  const rename = value => value === from ? to : value;
  const walk = node => Array.isArray(node) ? node.map(walk)
    : node && typeof node === 'object' ? Object.fromEntries(Object.entries(node).map(([key, value]) => [key, walk(value)]))
      : rename(node);
  return { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name: to, namespace: policy.metadata.namespace, labels: { ...(policy.metadata.labels || {}), [sharedLabel]: 'saas' } },
    spec: walk(policy.spec) };
}

// The nightly base backup of a Production server, at the same time as the template's.
export function scheduledBackupFromTemplate(backup, name) {
  return { apiVersion: 'postgresql.cnpg.io/v1', kind: 'ScheduledBackup',
    metadata: { name: name + '-daily', namespace: backup.metadata.namespace, labels: { [sharedLabel]: 'saas' } },
    spec: { ...structuredClone(backup.spec), cluster: { name }, immediate: true } };
}

// Creates the next server of a kind from its template (policy first, so the instances are reachable when they
// start; the Cluster; then for Production the nightly backup). Safe to repeat: an object that already exists is kept.
export async function createServer(kubernetes, namespace, plan) {
  if (!plan.create) return null;
  const netpol = '/apis/networking.k8s.io/v1/namespaces/' + namespace + '/networkpolicies';
  const [template, policy] = await Promise.all([kubernetes(api + namespace + '/clusters/' + plan.template),
    kubernetes(netpol + '/' + plan.template)]);
  if (template.status !== 200 || policy.status !== 200) throw Error('Could not read the template server ' + plan.template + '.');
  const created = async (path, body) => {
    const result = await kubernetes(path, body);
    if (![201, 409].includes(result.status)) throw Error('Could not create ' + body.kind + ' ' + body.metadata.name + ' (' + result.status + ').');
  };
  await created(netpol, policyFromTemplate(policy.data, plan.template, plan.next));
  await created(api + namespace + '/clusters', serverFromTemplate(template.data, plan.next));
  if (plan.kind === 'production') {
    const backup = await kubernetes(api + namespace + '/scheduledbackups/' + plan.template + '-daily');
    if (backup.status !== 200) throw Error('Could not read the nightly backup of ' + plan.template + '.');
    await created(api + namespace + '/scheduledbackups', scheduledBackupFromTemplate(backup.data, plan.next));
  }
  return plan.next;
}

// Prometheus: the used share of a server's fullest data or WAL volume.
export function prometheusDiskRatio({ prometheusUrl, namespace, fetcher = fetch }) {
  return async name => {
    const pvc = name + '-[0-9]+(-wal)?';
    const query = 'max(kubelet_volume_stats_used_bytes{namespace="' + namespace + '",persistentvolumeclaim=~"' + pvc + '"} / ' +
      'kubelet_volume_stats_capacity_bytes{namespace="' + namespace + '",persistentvolumeclaim=~"' + pvc + '"})';
    const url = new URL('/api/v1/query', prometheusUrl);
    url.searchParams.set('query', query);
    const response = await fetcher(url, { signal: AbortSignal.timeout(6500) });
    if (!response.ok) return null;
    const value = (await response.json())?.data?.result?.[0]?.value?.[1];
    return value === undefined ? null : Number(value);
  };
}

// Prometheus: per client database (datname saas_...), its size and open connections on the shared servers. A
// standby reports the same size, so the largest value counts; only the primary has client connections.
export function prometheusClientStats({ prometheusUrl, namespace, fetcher = fetch }) {
  const selector = '{namespace="' + namespace + '",pod=~"saas-(staging-)?db-[0-9]+-[0-9]+",datname=~"saas_.+"}';
  const query = async expression => {
    const url = new URL('/api/v1/query', prometheusUrl);
    url.searchParams.set('query', expression);
    const response = await fetcher(url, { signal: AbortSignal.timeout(6500) });
    if (!response.ok) return null;
    const result = (await response.json())?.data?.result;
    return Array.isArray(result) ? new Map(result.map(item => [item.metric?.datname, Number(item.value?.[1])])) : null;
  };
  return async () => {
    const [sizes, connections] = await Promise.all([query('max by (datname) (cnpg_pg_database_size_bytes' + selector + ')'),
      query('sum by (datname) (cnpg_backends_total' + selector + ')')]);
    return { sizes, connections };
  };
}

// The capacity controller: every 5 minutes, list the servers and create the next one of a kind when needed.
// report() serves the same list to the Store (GET /api/internal/managed-saas/shared-databases).
export function saasSharedDatabases({ kubernetes, namespace, settings, prometheusUrl, fetcher, log = console, memory = sharedDatabaseMemory }) {
  const diskRatio = prometheusUrl ? prometheusDiskRatio({ prometheusUrl, namespace, fetcher }) : undefined;
  const clientStats = prometheusUrl ? prometheusClientStats({ prometheusUrl, namespace, fetcher }) : null;
  const list = () => listSharedServers(kubernetes, namespace, settings, { diskRatio });
  async function report() {
    const [servers, stats] = await Promise.all([list(), clientStats ? clientStats().catch(() => null) : null]);
    const value = (map, key) => map?.has(key) && Number.isFinite(map.get(key)) ? map.get(key) : null;
    for (const server of servers) server.databases = server.databases.map(item => ({ ...item,
      sizeBytes: value(stats?.sizes, item.database), connections: value(stats?.connections, item.database) }));
    return { settings: { cap: settings.cap, stagingCap: settings.stagingCap, reserve: settings.reserve, autoCreate: settings.autoCreate,
      provisionNew: settings.provisionNew, connectionLimit: settings.connectionLimit, maxMemoryMi: settings.maxMemoryMi },
      metrics: Boolean(stats?.sizes), servers, plans: Object.keys(kinds).map(kind => capacityPlan(servers, kind, settings)) };
  }
  // Memory growth per server (only with maxMemoryMi and Prometheus); each server keeps its own cooldown.
  const growers = new Map();
  async function grow(servers) {
    if (!settings.maxMemoryMi || !prometheusUrl) return;
    for (const server of servers) {
      if (!growers.has(server.name)) growers.set(server.name, memory({ kubernetes, namespace, prometheusUrl, fetcher,
        settings: { cluster: server.name, maxMemoryMi: settings.maxMemoryMi }, label: 'Shared SaaS database ' + server.name }));
      try { await growers.get(server.name).check(); } catch (error) {
        log.error('Shared SaaS database: memory check of', server.name, 'will retry:', String(error?.message || error).slice(0, 200));
      }
    }
  }
  async function check() {
    const servers = await list();
    await grow(servers);
    const created = [];
    for (const kind of Object.keys(kinds)) {
      const plan = capacityPlan(servers, kind, settings);
      if (plan.blocked && plan.blocked !== 'starting')
        log.error('Shared SaaS database: ' + plan.free + ' ' + kind + ' places left and no new server (' + plan.blocked + ').');
      if (!plan.create || !settings.autoCreate) continue;
      log.log('Shared SaaS database: ' + plan.free + ' ' + kind + ' places left; creating ' + plan.next + ' from ' + plan.template + '.');
      created.push(await createServer(kubernetes, namespace, plan));
    }
    return created;
  }
  function start(intervalMs = 5 * 60000) {
    const tick = async () => {
      try { await check(); } catch (error) { log.error('Shared SaaS database: capacity check will retry:', String(error?.message || error).slice(0, 300)); }
      finally { setTimeout(tick, intervalMs).unref(); }
    };
    void tick();
  }
  // placement(kind) → the chosen server's name, or an error saying a new server is on its way.
  async function placement(kind) {
    const servers = await list();
    const server = chooseServer(servers, kind);
    if (server) return server.name;
    const plan = capacityPlan(servers, kind, settings);
    if (plan.create && settings.autoCreate) await createServer(kubernetes, namespace, plan);
    throw Error('No shared ' + kind + ' database server has room' + (plan.starting.length || plan.create ? '; a new one is starting. Retry in a few minutes.' : '.'));
  }
  return { list, report, check, start, placement };
}

// A Staging copy on a shared SaaS Staging server: one Job dumps Production's database with Production's login and
// restores it into the Staging login's database, with the same clean-up as the CloudNativePG fork import of an own
// cluster (no Production sessions, Connect tickets or host). Builds wait for it (builds.mjs). Odoo neutralizes the
// copy when Staging starts, as for every Staging. It reaches only the two servers on 5432 and DNS.
export const stagingImportName = environment => environment + '-db-import';
export const stagingImportEgressName = environment => environment + '-db-import-egress';
export const stagingImportLabel = 'hmlab.io/staging-import';
export const stagingImportSql = "DO $hmlab$ BEGIN IF to_regclass('public.hmlab_http_session') IS NOT NULL THEN TRUNCATE hmlab_http_session; END IF; " +
  "IF to_regclass('public.hmlab_connect_ticket') IS NOT NULL THEN TRUNCATE hmlab_connect_ticket; END IF; END $hmlab$; " +
  "DELETE FROM ir_config_parameter WHERE key IN ('hmlab.connect_initialized', 'web.base.url');";
// pg_stat_statements: CloudNativePG adds it to every database of a server that loads it (saas-db-N); only a superuser
// may create it, and the Staging server does not load it, so the restore skips it (as the builds' restores do).
// Kubernetes expands $(NAME) in a container command, so command substitution uses backticks.
export const stagingImportScript = `
export PGSSLMODE=require PGCONNECT_TIMEOUT=15
use_source() { export PGHOST="$SOURCE_HOST" PGUSER="$SOURCE_USER" PGDATABASE="$SOURCE_DATABASE" PGPASSWORD="$SOURCE_PASSWORD"; }
use_target() { export PGHOST="$TARGET_HOST" PGUSER="$TARGET_USER" PGDATABASE="$TARGET_DATABASE" PGPASSWORD="$TARGET_PASSWORD"; }
reset_target() { psql -X -v ON_ERROR_STOP=1 -c "$CLEAR_SQL"; }
use_target
n=0
until psql -XAt -c "SELECT 1" >/dev/null 2>&1; do
  n=\`expr $n + 1\`; [ "$n" -lt 60 ] || { echo "The Staging database did not become available within 5 minutes." >&2; exit 1; }; sleep 5
done
use_source
pg_dump --format=custom --no-owner --no-acl --file=/work/odoo.dump
pg_restore --list /work/odoo.dump | sed -e '/ SCHEMA - public /d' -e '/ COMMENT - EXTENSION /d' -e '/ EXTENSION - pg_stat_statements/d' > /work/restore.list
use_target
reset_target
restore() { pg_restore --exit-on-error --no-owner --no-acl --use-list=/work/restore.list --dbname="$TARGET_DATABASE" "$@" /work/odoo.dump; }
restore --single-transaction || { echo "Single-transaction restore failed; retrying object by object" >&2; reset_target; restore; }
rm -f /work/odoo.dump
psql -X -v ON_ERROR_STOP=1 -c "$POST_SQL"
psql -X -v ON_ERROR_STOP=1 <<'HMLAB_IMPORT_ACL'
SELECT 'GRANT USAGE ON SCHEMA public TO cnpg_metrics_exporter; GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter;'
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cnpg_metrics_exporter') AND to_regclass('public.hmlab_filestore_metrics') IS NOT NULL
\\gexec
HMLAB_IMPORT_ACL
echo "Production data copied into the Staging database."
`;

// source / target: { host, user, name, secret, cluster } (shared-database.mjs databaseTarget, or Production's own).
// clearSql: builds.mjs clearSchema (passed in, so this module does not import builds.mjs, which imports it).
export function stagingImportJob(environment, source, target, image, clearSql) {
  const secretEnv = (name, secret) => ({ name, valueFrom: { secretKeyRef: { name: secret, key: 'password' } } });
  return {
    spec: {
      backoffLimit: 1, activeDeadlineSeconds: 3600,
      template: {
        metadata: { labels: { 'hmlab.io/job-database': environment, [stagingImportLabel]: environment } },
        spec: {
          restartPolicy: 'Never', automountServiceAccountToken: false, enableServiceLinks: false,
          securityContext: { seccompProfile: { type: 'RuntimeDefault' }, runAsNonRoot: true, runAsUser: 26, runAsGroup: 26, fsGroup: 26 },
          containers: [{
            name: 'import', image, command: ['sh', '-ec', stagingImportScript],
            env: [
              { name: 'SOURCE_HOST', value: source.host }, { name: 'SOURCE_USER', value: source.user },
              { name: 'SOURCE_DATABASE', value: source.name }, secretEnv('SOURCE_PASSWORD', source.secret),
              { name: 'TARGET_HOST', value: target.host }, { name: 'TARGET_USER', value: target.user },
              { name: 'TARGET_DATABASE', value: target.name }, secretEnv('TARGET_PASSWORD', target.secret),
              { name: 'CLEAR_SQL', value: clearSql }, { name: 'POST_SQL', value: stagingImportSql }
            ],
            securityContext: { runAsNonRoot: true, runAsUser: 26, runAsGroup: 26, allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } },
            resources: { requests: { cpu: '50m', memory: '128Mi' }, limits: { cpu: '1', memory: '512Mi' } },
            volumeMounts: [{ name: 'work', mountPath: '/work' }]
          }],
          volumes: [{ name: 'work', emptyDir: { sizeLimit: '4Gi' } }]
        }
      }
    }
  };
}

// Production's server admits the import Job (ingress); the Job may reach both servers and DNS (egress). The Staging
// server admits it through the Staging copy's access policy (label hmlab.io/job-database).
export const stagingImportSourceSpec = (environment, sourceCluster) => ({
  podSelector: { matchLabels: { 'cnpg.io/cluster': sourceCluster } }, policyTypes: ['Ingress'],
  ingress: [{ from: [{ podSelector: { matchLabels: { [stagingImportLabel]: environment } } }], ports: [{ port: 5432, protocol: 'TCP' }] }]
});
export const stagingImportEgressSpec = (environment, sourceCluster, targetCluster) => ({
  podSelector: { matchLabels: { [stagingImportLabel]: environment } }, policyTypes: ['Egress'],
  egress: [
    { to: [{ podSelector: { matchLabels: { 'cnpg.io/cluster': sourceCluster } } }, { podSelector: { matchLabels: { 'cnpg.io/cluster': targetCluster } } }],
      ports: [{ port: 5432, protocol: 'TCP' }] },
    { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } }, podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } } }],
      ports: [{ port: 53, protocol: 'UDP' }, { port: 53, protocol: 'TCP' }] }
  ]
});

// The import Job's state for builds: 'none' (no Job: an own cluster, or long finished), 'running', 'passed' or 'failed'.
export async function stagingImportState(kubernetes, namespace, environment) {
  const job = await kubernetes('/apis/batch/v1/namespaces/' + namespace + '/jobs/' + stagingImportName(environment));
  if (job.status === 404) return 'none';
  if (job.status !== 200) throw Error('Could not read the Staging import (' + job.status + ').');
  if (job.data.status?.succeeded) return 'passed';
  return job.data.status?.conditions?.some(c => c.type === 'Failed' && c.status === 'True') ? 'failed' : 'running';
}
