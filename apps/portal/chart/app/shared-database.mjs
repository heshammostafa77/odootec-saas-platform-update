// Shared PostgreSQL for demos (docs/demos-portal/SHARED-DATABASE.md). With github.demos.sharedDatabase on, a
// new demo gets no CloudNativePG cluster of its own: it gets one database and one login in the shared cluster
// (providers/hmlab/manifests/demos/shared-database.yaml), both named demo_<project>. The cluster's pg_hba
// lets a login open only the database with its own name ("sameuser") and rejects everything else, so one
// demo can never reach another's data. The login is a CloudNativePG managed role whose password lives only
// in the demo's own Secret <project>-shared-db (not <project>-db-app, which a demo moved from its own cluster still
// has until that cluster is deleted); the database is a CloudNativePG Database owned by that role.
// A demo record keeps the cluster it was created on (sharedDatabase), so turning the setting off only
// changes new demos; demos created before keep their own cluster until they are deleted or moved
// (shared-database-move.mjs).
import { newTenantCredential } from './tenant-secrets.mjs';

const projectLabel = 'hmlab.io/project';
const api = '/apis/postgresql.cnpg.io/v1/namespaces/';
const droppedRetentionMs = 86400000;
const namePattern = /^[a-z0-9]([a-z0-9-]{0,40}[a-z0-9])?$/;

// github.demos.sharedDatabase → null (off) or { cluster, connectionLimit, moveExisting }.
// moveExisting: move demos that still have their own cluster onto the shared one (shared-database-move.mjs).
export function sharedDatabaseSettings(input) {
  if (input === undefined || input === null || input.enabled === false) return null;
  if (typeof input !== 'object' || Array.isArray(input) || input.enabled !== true ||
      Object.keys(input).some(key => !['enabled', 'cluster', 'connectionLimit', 'moveExisting', 'maxMemoryMi'].includes(key)))
    throw Error('github.demos.sharedDatabase must be {enabled, cluster, connectionLimit, moveExisting, maxMemoryMi}.');
  if (input.maxMemoryMi !== undefined && (!Number.isInteger(input.maxMemoryMi) || input.maxMemoryMi < 1024 || input.maxMemoryMi > 16384))
    throw Error('github.demos.sharedDatabase.maxMemoryMi must be between 1024 and 16384.');
  if (![undefined, true, false].includes(input.moveExisting)) throw Error('github.demos.sharedDatabase.moveExisting must be true or false.');
  const cluster = input.cluster ?? 'demos-shared-db';
  const connectionLimit = input.connectionLimit ?? 20;
  if (!namePattern.test(cluster)) throw Error('github.demos.sharedDatabase.cluster must be a Kubernetes name.');
  if (!Number.isInteger(connectionLimit) || connectionLimit < 5 || connectionLimit > 100)
    throw Error('github.demos.sharedDatabase.connectionLimit must be between 5 and 100.');
  return { cluster, connectionLimit, moveExisting: input.moveExisting === true, ...(input.maxMemoryMi && { maxMemoryMi: input.maxMemoryMi }) };
}

// Odoo 20 and later take --db-system (PGDATABASE_SYSTEM): the database their bus and cron use for LISTEN/NOTIFY,
// "postgres" by default. On the shared cluster that is the demo's own database, so no demo hears another's
// notifications. Odoo 18 and 19 always use "postgres", which every demo would share: they keep their own cluster.
export function sharedDatabaseSupports(version) {
  const major = Number.parseInt(String(version ?? ''), 10);
  return Number.isInteger(major) && major >= 20;
}

// Shared SaaS servers (saas-shared-database.mjs, docs/SAAS-SHARED-DATABASE.md) are saas-db-N and saas-staging-db-N.
export const saasSharedServer = cluster => /^saas-(staging-)?db-[1-9][0-9]{0,2}$/.test(cluster ?? '');
export const saasStagingServer = cluster => /^saas-staging-db-[1-9][0-9]{0,2}$/.test(cluster ?? '');
// Where an environment's rollback snapshots and fresh Staging copies live between build Jobs: the backup bucket
// (<backups.prefix>/build-snapshots/<environment>/) with buildBackups.target objectStore, and always for a SaaS client
// on a shared server (no -build-backups volume of its own); otherwise its -build-backups volume.
export const objectStoreSnapshots = (provisioning, target) => provisioning?.buildBackups?.target === 'objectStore' ||
  Boolean(target?.shared && saasSharedServer(target.cluster) && provisioning?.backups?.enabled &&
    provisioning.backups.endpoint && provisioning.backups.bucket && provisioning.backups.existingSecret);
// SaaS environment names: saas-<id> (Production) and saas-<id>-stg-<12 hex> (Staging, up to 47 characters today).
// The login is the name with '_', at most 58 characters (PostgreSQL allows 63).
const saasNamePattern = /^saas-[a-z0-9](?:[a-z0-9-]{0,51}[a-z0-9])?$/;

// The login and database name in a shared cluster, '-' → '_': demo_ + the project name on the demo cluster; on a
// shared SaaS server the environment name itself, which already starts with saas- (saas_<id>, saas_<id>_stg_<hash>).
export function sharedDatabaseRole(project, cluster) {
  if (saasSharedServer(cluster)) {
    if (!saasNamePattern.test(project ?? '')) throw Error('Invalid SaaS environment name for a shared database.');
    return project.replaceAll('-', '_');
  }
  if (!namePattern.test(project)) throw Error('Invalid project name for a shared database.');
  return 'demo_' + project.replaceAll('-', '_');
}

// Where an environment's PostgreSQL lives. `data` is the project record's data: Production of a record created on a
// shared cluster uses it. A Staging pilot's data (github.mjs stagingPilot) names its own server instead, a SaaS
// Staging server, and only such a server counts for an environment other than Production. Development instances
// carry Production's data and never use it.
export function databaseTarget(environment, data, project = environment) {
  const cluster = (environment === project || saasStagingServer(data?.sharedDatabase)) && data?.sharedDatabase;
  if (!cluster) return { shared: false, cluster: environment + '-db', host: environment + '-db-rw', name: 'odoo', user: 'odoo', secret: environment + '-db-app' };
  const role = sharedDatabaseRole(environment, cluster);
  return { shared: true, cluster, host: cluster + '-rw', name: role, user: role, secret: environment + '-shared-db', resource: environment + '-db' };
}
// The target of a portal pilot: Production, a Staging copy (on its SaaS Staging server, or its own cluster), or a
// Development instance (its own database).
export function environmentTarget(pilot) {
  const data = pilot.record?.data;
  if (!pilot.parentStateName) return databaseTarget(pilot.project, data);
  return databaseTarget(pilot.project, saasStagingServer(data?.sharedDatabase) ? data : null);
}
export const databaseClusterPath = (namespace, target) => api + namespace + '/clusters/' + target.cluster;

// The Odoo container's connection settings, as provisionProject renders them (the build reads them back).
export function deploymentDatabase(env = []) {
  const value = name => env.find(item => item.name === name)?.value;
  const name = value('HMLAB_DATABASE') || 'odoo';
  const secret = env.find(item => item.name === 'PASSWORD')?.valueFrom?.secretKeyRef?.name;
  return { host: value('HOST'), user: value('USER') || 'odoo', name, secret, shared: name !== 'odoo' };
}

const roleSpec = (target, settings) => ({
  name: target.user, ensure: 'present', login: true, inherit: true, connectionLimit: settings.connectionLimit,
  superuser: false, createdb: false, createrole: false, replication: false, bypassrls: false,
  comment: (saasSharedServer(target.cluster) ? 'SaaS client ' : 'Demo ') + target.resource.slice(0, -3) + ' (shared database)',
  passwordSecret: { name: target.secret }
});

// Rewrites the cluster's managed roles with `change` applied, retrying when another demo changed them first.
async function updateRoles(kubernetes, path, change) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const cluster = await kubernetes(path);
    if (cluster.status !== 200) throw Error('The shared demo database is unavailable.');
    const roles = cluster.data.spec?.managed?.roles || [];
    const next = change(roles);
    if (!next) return cluster.data;
    const saved = await kubernetes(path, { metadata: { resourceVersion: cluster.data.metadata.resourceVersion },
      spec: { managed: { roles: next } } }, 'PATCH');
    if (saved.status === 200) return saved.data;
    if (saved.status !== 409) throw Error('Could not update the shared demo database logins (' + saved.status + ').');
  }
  throw Error('The shared demo database kept changing. Retry.');
}

// Creates (or completes) the demo's Secret, login and database. Safe to repeat.
export async function ensureSharedDatabase(kubernetes, namespace, target, settings, { credential = newTenantCredential } = {}) {
  const labels = { [projectLabel]: target.resource.slice(0, -3) };
  const core = '/api/v1/namespaces/' + namespace;
  const secret = await kubernetes(core + '/secrets', { apiVersion: 'v1', kind: 'Secret', type: 'kubernetes.io/basic-auth',
    metadata: { name: target.secret, labels: { ...labels, 'cnpg.io/reload': 'true' } },
    stringData: { username: target.user, password: credential() } });
  if (secret.status === 409) {
    const existing = await kubernetes(core + '/secrets/' + target.secret);
    if (existing.data?.metadata?.labels?.[projectLabel] !== labels[projectLabel] ||
        Buffer.from(existing.data.data?.username || '', 'base64').toString() !== target.user)
      throw Error('The demo database Secret belongs to something else.');
  } else if (secret.status !== 201) throw Error('Could not create the demo database Secret.');
  const clusterPath = databaseClusterPath(namespace, target);
  await updateRoles(kubernetes, clusterPath, roles => {
    const current = roles.find(role => role.name === target.user);
    if (current?.ensure === 'present' && current.passwordSecret?.name === target.secret) return null;
    return [...roles.filter(role => role.name !== target.user), roleSpec(target, settings)];
  });
  // hmlab.io/shared-database names the server: the shared SaaS servers count their clients by it (saas-shared-database.mjs).
  const database = await kubernetes(api + namespace + '/databases', { apiVersion: 'postgresql.cnpg.io/v1', kind: 'Database',
    metadata: { name: target.resource, labels: { ...labels, 'hmlab.io/shared-database': target.cluster } },
    spec: { name: target.name, owner: target.user, cluster: { name: target.cluster }, ensure: 'present',
      databaseReclaimPolicy: 'delete', connectionLimit: settings.connectionLimit } });
  if (database.status === 409) {
    const existing = await kubernetes(api + namespace + '/databases/' + target.resource);
    if (existing.data?.metadata?.labels?.[projectLabel] !== labels[projectLabel] || existing.data.spec?.name !== target.name ||
        existing.data.spec?.cluster?.name !== target.cluster)
      throw Error('The demo database object belongs to something else.');
  } else if (database.status !== 201) throw Error('Could not create the demo database.');
}

// Ready when the cluster serves and the database exists (CloudNativePG creates it only once its owner, the
// demo's login, exists).
export async function sharedDatabaseReady(kubernetes, namespace, target) {
  const [cluster, database] = await Promise.all([kubernetes(databaseClusterPath(namespace, target)),
    kubernetes(api + namespace + '/databases/' + target.resource)]);
  if (cluster.status !== 200 || database.status !== 200) return false;
  return cluster.data.status?.readyInstances >= 1 &&
    database.data.status?.applied === true && database.data.status?.observedGeneration === database.data.metadata.generation;
}

// Drops the demo's database, then its login, then its Secret. Odoo and every job must already be stopped.
// Returns false while PostgreSQL is still dropping; call again until it returns true.
export async function removeSharedDatabase(kubernetes, namespace, target, project) {
  const databasePath = api + namespace + '/databases/' + target.resource;
  const database = await kubernetes(databasePath);
  if (database.status === 200) {
    if (database.data.metadata.labels?.[projectLabel] !== project || database.data.spec?.cluster?.name !== target.cluster)
      throw Error('Cleanup stopped because ' + target.resource + ' is not owned by this demo.');
    if (!database.data.metadata.deletionTimestamp) {
      const removed = await kubernetes(databasePath, { preconditions: { uid: database.data.metadata.uid } }, 'DELETE');
      if (![200, 202, 404].includes(removed.status)) throw Error('Could not delete the demo database.');
    }
    return false;
  }
  if (database.status !== 404) throw Error('Could not read the demo database.');
  // The database is gone, so the login owns nothing: mark it absent so CloudNativePG drops it. Logins marked
  // absent more than a day ago have long been dropped; forget them so the list does not grow.
  const now = Date.now();
  await updateRoles(kubernetes, databaseClusterPath(namespace, target), roles => {
    const kept = roles.filter(role => !(role.ensure === 'absent' && role.name !== target.user &&
      now - Date.parse(String(role.comment || '').replace(/^dropped:/, '')) > droppedRetentionMs));
    const mine = kept.find(role => role.name === target.user);
    if ((!mine || mine.ensure === 'absent') && kept.length === roles.length) return null;
    return kept.map(role => role.name === target.user ? { name: role.name, ensure: 'absent', comment: 'dropped:' + new Date(now).toISOString() } : role);
  });
  const secretPath = '/api/v1/namespaces/' + namespace + '/secrets/' + target.secret;
  const secret = await kubernetes(secretPath);
  if (secret.status === 200) {
    if (secret.data.metadata.labels?.[projectLabel] !== project) throw Error('Cleanup stopped because ' + target.secret + ' is not owned by this demo.');
    const removed = await kubernetes(secretPath, { preconditions: { uid: secret.data.metadata.uid } }, 'DELETE');
    if (![200, 202, 404].includes(removed.status)) throw Error('Could not delete the demo database Secret.');
  } else if (secret.status !== 404) throw Error('Could not read the demo database Secret.');
  return true;
}

// Memory growth (github.demos.sharedDatabase.maxMemoryMi, per instance). When the busiest instance has used at
// least 80% of its memory request for 15 minutes, the request and the limit rise by 512 MiB per instance (1 GiB
// for the two instances), up to maxMemoryMi. CloudNativePG then restarts the standby, switches over and restarts
// the old primary (a few seconds of reconnects for the demos). Only resources.*.memory is patched: never the
// whole Cluster, whose managed roles the engine owns. Nothing ever lowers it; do that by hand.
export const memoryGrowthRatio = 0.8;
export const memoryStepMi = 512;
const memoryCooldownMs = 60 * 60000;
const units = { Ki: 1 / 1024, Mi: 1, Gi: 1024, k: 1000 / 1048576, M: 1e6 / 1048576, G: 1e9 / 1048576 };
export function memoryMi(text) {
  const match = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|k|M|G)?$/.exec(String(text ?? ''));
  return match ? Math.round(Number(match[1]) * (match[2] ? units[match[2]] : 1 / 1048576)) : null;
}

// usageMi: memory in use by the busiest instance. Returns null (nothing to do), {ceiling: true} or the new sizes.
export function memoryGrowth({ usageMi, requestMi, limitMi, maxMi }) {
  if (!(usageMi >= memoryGrowthRatio * requestMi)) return null;
  if (requestMi >= maxMi) return { ceiling: true };
  const request = Math.min(maxMi, requestMi + memoryStepMi);
  return { requestMi: request, limitMi: Math.max(limitMi ?? 0, request + Math.max(0, (limitMi ?? request) - requestMi)) };
}

export function sharedDatabaseMemory({ kubernetes, settings, namespace, prometheusUrl, fetcher = fetch, now = Date.now, label = 'Shared demo database' }) {
  let checkedAt = 0, grownAt = 0, warned = false;
  const query = 'min_over_time(max(container_memory_working_set_bytes{namespace="' + namespace + '",container="postgres",pod=~"' +
    settings.cluster + '-[0-9]+"})[15m:1m])';
  async function usageMi() {
    const url = new URL('/api/v1/query', prometheusUrl);
    url.searchParams.set('query', query);
    const response = await fetcher(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw Error('Prometheus answered ' + response.status + '.');
    const value = (await response.json())?.data?.result?.[0]?.value?.[1];
    return value === undefined ? null : Number(value) / 1048576;
  }
  // Called on every engine tick; works at most every 5 minutes, and an hour after a change.
  async function check() {
    if (now() - checkedAt < 5 * 60000 || now() - grownAt < memoryCooldownMs) return null;
    checkedAt = now();
    const path = api + namespace + '/clusters/' + settings.cluster;
    const cluster = await kubernetes(path);
    if (cluster.status !== 200) throw Error('Could not read ' + settings.cluster + ' (' + cluster.status + ').');
    const status = cluster.data.status || {};
    // Not while it is restarting, failing over or missing an instance.
    if (status.readyInstances !== cluster.data.spec.instances || status.phase !== 'Cluster in healthy state') return null;
    const requestMi = memoryMi(cluster.data.spec.resources?.requests?.memory);
    const limitMi = memoryMi(cluster.data.spec.resources?.limits?.memory);
    const used = await usageMi();
    if (!requestMi || used === null) return null;
    const next = memoryGrowth({ usageMi: used, requestMi, limitMi, maxMi: settings.maxMemoryMi });
    if (!next) { warned = false; return null; }
    if (next.ceiling) {
      if (!warned) console.error(label + ': memory use', Math.round(used) + 'Mi', 'is at least 80% of', requestMi + 'Mi',
        'and already at the ceiling (maxMemoryMi); raise maxMemoryMi or add capacity.');
      warned = true;
      return next;
    }
    const patched = await kubernetes(path, { spec: { resources: { requests: { memory: next.requestMi + 'Mi' },
      limits: { memory: next.limitMi + 'Mi' } } } }, 'PATCH');
    if (patched.status !== 200) throw Error('Could not resize ' + settings.cluster + ' (' + patched.status + ').');
    grownAt = now();
    console.log(label + ': memory use', Math.round(used) + 'Mi', 'reached 80% of', requestMi + 'Mi;',
      'raised to', next.requestMi + 'Mi', '(limit', next.limitMi + 'Mi) per instance.');
    return next;
  }
  return { check };
}

// A shared SaaS server admits a client's pods on 5432 through one policy per client (NetworkPolicies add up): its
// Odoo pods (hmlab.io/project) and its build, backup and import Jobs (hmlab.io/job-database), nothing else. The
// demo cluster's own policy admits every demo pod instead (providers/hmlab/manifests/demos/shared-database.yaml).
export const sharedAccessPolicyName = environment => environment + '-shared-db-access';
export function sharedAccessPolicySpec(environment, cluster) {
  return { podSelector: { matchLabels: { 'cnpg.io/cluster': cluster } }, policyTypes: ['Ingress'],
    ingress: [{ from: [{ podSelector: { matchLabels: { [projectLabel]: environment } } },
      { podSelector: { matchLabels: { 'hmlab.io/job-database': environment } } }],
    ports: [{ port: 5432, protocol: 'TCP' }] }] };
}
