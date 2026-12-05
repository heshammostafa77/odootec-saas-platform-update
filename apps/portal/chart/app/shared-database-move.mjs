// Moves a demo that still has its own CloudNativePG cluster (<project>-db, database and login odoo) onto the
// shared demo database (shared-database.mjs, docs/demos-portal/SHARED-DATABASE.md, "Moving existing demos").
// On with github.demos.sharedDatabase.moveExisting; the engine moves one demo at a time, one step per tick:
//
//   stopping   Odoo is scaled to 0 under the rollout lock, so nothing writes while the data is copied.
//   preparing  the demo's login, database and Secret exist in the shared cluster.
//   copying    a Job dumps <project>-db, restores it into demo_<project> in one transaction and compares
//              row counts of users, partners, attachments and installed modules.
//   switching  Odoo's container points at the shared cluster, a policy lets Odoo reach it, and the record
//              says sharedDatabase (builds, delete and password reset follow the record or the deployment).
//   starting   Odoo starts again with its old replica count.
//   verifying  once Odoo is available, the old cluster is hibernated: its volume stays as the way back
//              until the demo is deleted, which removes it with the rest.
//
// Managed SaaS clients (docs/SAAS-SHARED-DATABASE.md, PR 5) use the same steps: `placement` names the shared SaaS server
// with room when the move starts (kept in the move state), the client gets its per-client access rule
// <project>-shared-db-access on that server, and only the clients listed in github.saasSharedDatabase.moveClients move.
//
// A demo whose Odoo template the move cannot rewrite is marked failed before it is stopped (and, if its
// template changed meanwhile, put back at switching). Before switching, any failure or a 30-minute timeout puts Odoo back on its own cluster, untouched, and
// drops what was created in the shared cluster ("failing", then "failed"). A failed demo is not tried again.
import { buildLock, clearSchema } from './builds.mjs';
import { reportUrlStart, reportUrlStartFor } from './project-workload.mjs';
import { jobDatabasePolicyName } from './job-database-policy.mjs';
import { databaseClusterPath, databaseTarget, ensureSharedDatabase, removeSharedDatabase, saasSharedServer, sharedAccessPolicyName, sharedAccessPolicySpec,
  sharedDatabaseReady, sharedDatabaseSupports } from './shared-database.mjs';

export const moveStateKey = 'sharedDatabaseMove';
export const moveLock = 'shared-database-move';
export const moveName = project => project + '-db-move';
// Odoo's egress to the shared cluster. <project>-odoo keeps its rule to the old cluster (hibernated).
export const movedEgressPolicyName = project => project + '-shared-db-egress';
const moveLabel = 'hmlab.io/database-move';
const projectLabel = 'hmlab.io/project';
const timeoutMs = 30 * 60000;
const verifyTimeoutMs = 15 * 60000;
const cnpg = '/apis/postgresql.cnpg.io/v1/namespaces/';

export function moveState(data) {
  try { return data?.[moveStateKey] ? JSON.parse(data[moveStateKey]) : null; } catch { return { phase: 'failed', error: 'Unreadable move state.' }; }
}

// A ready demo on its own cluster, with nothing else running on it.
export function moveCandidate(data) {
  return Boolean(data?.saasOrderId && data.saasPhase === 'ready' && data.provisioned && !data.sharedDatabase && sharedDatabaseSupports(data.odooVersion) &&
    !data.deleting && !data.saasRetirement && !data.saasRestore && !moveState(data) &&
    // A client moved off a shared server (own-database-move.mjs) never moves back on its own.
    !data.ownDatabaseMove);
}
export const moveInProgress = data => ['stopping', 'preparing', 'copying', 'switching', 'starting', 'verifying', 'failing']
  .includes(moveState(data)?.phase);

// Row counts compared between the two copies (one line: users partners attachments modules).
const countSql = "SELECT concat_ws(' ', (SELECT count(*) FROM res_users), (SELECT count(*) FROM res_partner), " +
  "(SELECT count(*) FROM ir_attachment), (SELECT count(*) FROM ir_module_module WHERE state = 'installed'))";
// Kubernetes expands $(NAME) in a container command, so command substitution uses backticks.
export const moveScript = `
export PGSSLMODE=require PGCONNECT_TIMEOUT=15
use_source() { export PGHOST="$SOURCE_HOST" PGUSER="$SOURCE_USER" PGDATABASE="$SOURCE_DATABASE" PGPASSWORD="$SOURCE_PASSWORD"; }
use_target() { export PGHOST="$TARGET_HOST" PGUSER="$TARGET_USER" PGDATABASE="$TARGET_DATABASE" PGPASSWORD="$TARGET_PASSWORD"; }
reset_target() { psql -X -v ON_ERROR_STOP=1 -c "$CLEAR_SQL"; }
use_source
pg_dump --format=custom --no-owner --no-acl --file=/work/odoo.dump
before=\`psql -XAt -v ON_ERROR_STOP=1 -c "$COUNT_SQL"\`
pg_restore --list /work/odoo.dump | sed -e '/ SCHEMA - public /d' -e '/ COMMENT - EXTENSION /d' -e '/ EXTENSION - pg_stat_statements/d' > /work/restore.list
use_target
reset_target
restore() { pg_restore --exit-on-error --no-owner --no-acl --use-list=/work/restore.list --dbname="$TARGET_DATABASE" "$@" /work/odoo.dump; }
restore --single-transaction || { echo "Single-transaction restore failed; retrying object by object" >&2; reset_target; restore; }
psql -X -v ON_ERROR_STOP=1 <<'HMLAB_MOVE_ACL'
SELECT 'GRANT USAGE ON SCHEMA public TO cnpg_metrics_exporter; GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter;'
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cnpg_metrics_exporter') AND to_regclass('public.hmlab_filestore_metrics') IS NOT NULL
\\gexec
HMLAB_MOVE_ACL
after=\`psql -XAt -v ON_ERROR_STOP=1 -c "$COUNT_SQL"\`
echo "Source (users partners attachments modules): $before"
echo "Copy (users partners attachments modules): $after"
test -n "$before" && test "$before" = "$after"
`;

// source: where the data is now (default the environment's own cluster); target: where it goes. The move off a
// shared server (own-database-move.mjs) passes the shared login as source and the own cluster as target.
export function moveJob(project, target, image, { source = ownSource(project), name = moveName(project) } = {}) {
  const secretEnv = (name, secret) => ({ name, valueFrom: { secretKeyRef: { name: secret, key: 'password' } } });
  return {
    apiVersion: 'batch/v1', kind: 'Job',
    metadata: { name, labels: { [projectLabel]: project, [moveLabel]: project } },
    spec: {
      backoffLimit: 0, activeDeadlineSeconds: 1500,
      template: {
        metadata: { labels: { [projectLabel]: project, 'hmlab.io/job-database': project, [moveLabel]: project } },
        spec: {
          restartPolicy: 'Never', automountServiceAccountToken: false, enableServiceLinks: false,
          securityContext: { seccompProfile: { type: 'RuntimeDefault' }, runAsNonRoot: true, runAsUser: 26, runAsGroup: 26, fsGroup: 26 },
          containers: [{
            name: 'move', image, command: ['sh', '-ec', moveScript],
            env: [
              { name: 'SOURCE_HOST', value: source.host }, { name: 'SOURCE_USER', value: source.user },
              { name: 'SOURCE_DATABASE', value: source.name }, secretEnv('SOURCE_PASSWORD', source.secret),
              { name: 'TARGET_HOST', value: target.host }, { name: 'TARGET_USER', value: target.user },
              { name: 'TARGET_DATABASE', value: target.name }, secretEnv('TARGET_PASSWORD', target.secret),
              { name: 'CLEAR_SQL', value: clearSchema }, { name: 'COUNT_SQL', value: countSql }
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

const ownSource = project => ({ host: project + '-db-rw', user: 'odoo', name: 'odoo', secret: project + '-db-app' });

// The move Job reaches DNS and port 5432 of both clusters, nothing else.
export function movePolicy(project, target, name = moveName(project)) {
  return {
    apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name, labels: { [projectLabel]: project } },
    spec: {
      podSelector: { matchLabels: { [moveLabel]: project } }, policyTypes: ['Egress'],
      egress: [
        { to: [{ podSelector: { matchLabels: { 'cnpg.io/cluster': project + '-db' } } },
          { podSelector: { matchLabels: { 'cnpg.io/cluster': target.cluster } } }], ports: [{ port: 5432, protocol: 'TCP' }] },
        { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } },
          podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } } }], ports: [{ port: 53, protocol: 'UDP' }, { port: 53, protocol: 'TCP' }] }
      ]
    }
  };
}

export function movedEgressPolicy(project, podLabels, target) {
  return {
    apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name: movedEgressPolicyName(project), labels: { [projectLabel]: project } },
    spec: { podSelector: { matchLabels: podLabels }, policyTypes: ['Egress'],
      egress: [{ to: [{ podSelector: { matchLabels: { 'cnpg.io/cluster': target.cluster } } }], ports: [{ port: 5432 }] }] }
  };
}

// An older platform start command (before the --no-xmlrpc case and the current warning text, e.g. zara and kfc,
// provisioned before 2026-12-02): the same report.url sync for database odoo, then Odoo's own entrypoint. The move
// replaces it with the current one, so only its shape is checked.
export function olderReportUrlStart(command) {
  if (!Array.isArray(command) || command.length !== 4 || command[0] !== '/bin/sh' || command[1] !== '-c' || command[3] !== 'hmlab-odoo') return false;
  const lines = String(command[2]).split('\n');
  return lines[0] === 'w=0; g=8072; serve=1' && lines.at(-1) === 'exec /entrypoint.sh "$@"' &&
    lines.some(line => line.includes("key='report.url'") && line.includes(' -d odoo ')) &&
    !lines.some(line => /\b(curl|wget|rm|dropdb|DROP|DELETE)\b/.test(line));
}

// Odoo's pod template on the shared cluster: what provisionProject renders for a new shared demo, applied to
// the live template (builds changed its image and addons). Safe to apply twice.
export function movedPodSpec(spec, target, connectionLimit) {
  const next = structuredClone(spec);
  const odoo = next.containers?.find(container => container.name === 'odoo');
  if (!odoo?.args) throw Error('The demo has no Odoo container to move.');
  const command = JSON.stringify(odoo.command);
  if (command !== JSON.stringify(reportUrlStart) && command !== JSON.stringify(reportUrlStartFor(target.name)) && !olderReportUrlStart(odoo.command))
    throw Error('The demo runs an Odoo command this move does not know.');
  odoo.command = reportUrlStartFor(target.name);
  const args = odoo.args.filter(arg => !arg.startsWith('--db_maxconn='));
  const database = args.indexOf('-d'), proxy = args.indexOf('--proxy-mode');
  if (database < 0 || proxy < 0 || !args.includes('--no-database-list')) throw Error('The demo runs Odoo options this move does not know.');
  args[database + 1] = target.name;
  args.splice(proxy + 1, 0, '--db_maxconn=' + Math.max(2, connectionLimit - 6));
  odoo.args = args;
  if (odoo.startupProbe?.httpGet?.path?.startsWith('/web/login?db=')) odoo.startupProbe.httpGet.path = '/web/login?db=' + target.name;
  const values = { HOST: target.host, USER: target.user, HMLAB_DATABASE: target.name, PGDATABASE_SYSTEM: target.name,
    HMLAB_SESSION_DSN: 'postgresql://' + target.user + ':$(PASSWORD)@' + target.host + ':5432/' + target.name };
  for (const container of [...next.containers, ...(next.initContainers || [])]) {
    if (!container.env?.some(item => item.name === 'HOST')) continue;
    // PASSWORD, and PGPASSWORD (pod-hardening.mjs), come from the old cluster's Secret <project>-db-app.
    const env = container.env.filter(item => !['HMLAB_DATABASE', 'PGDATABASE_SYSTEM'].includes(item.name)).map(item =>
      item.valueFrom?.secretKeyRef?.name === target.resource + '-app' ? { name: item.name, valueFrom: { secretKeyRef: { name: target.secret, key: item.valueFrom.secretKeyRef.key } } }
        : item.name in values ? { name: item.name, value: values[item.name] } : item);
    env.splice(env.findIndex(item => item.name === 'USER') + 1 || env.length, 0, { name: 'HMLAB_DATABASE', value: target.name },
      { name: 'PGDATABASE_SYSTEM', value: target.name });
    container.env = env;
  }
  return next;
}

// kubernetes(path, body?, method?) as everywhere in the portal. `save(record, data)` saves record data and
// returns the saved record. `busy(project)` is true while a build or import runs.
// A client's Staging copy moves with the same engine; its move state and server live on its entry in the client's
// stagingEnvironments. stageMoveRecord is the record the mover sees for it (the client's metadata, so saves stay
// optimistic); stageMoveUpdate writes the mover's data back onto that entry.
export function stageMoveRecord(record, stage) {
  const data = record.data;
  return { metadata: record.metadata, data: { name: stage.name, saasOrderId: data.saasOrderId, saasPhase: data.saasPhase,
    provisioned: stage.configured ? 'true' : '', odooVersion: data.odooVersion,
    ...((stage.deleting || data.deleting) && { deleting: 'true' }), ...(data.saasRetirement && { saasRetirement: data.saasRetirement }),
    ...(data.saasRestore && { saasRestore: data.saasRestore }),
    ...(stage.sharedDatabase && { sharedDatabase: stage.sharedDatabase }), ...(stage.sharedDatabaseMove && { sharedDatabaseMove: stage.sharedDatabaseMove }) } };
}
export function stageMoveUpdate(stages, name, data) {
  let stage = null;
  const updated = stages.filter(item => !item.legacy).map(item => item.name !== name ? item :
    (stage = { ...item, ...(moveStateKey in data && { [moveStateKey]: data[moveStateKey] }), ...(data.sharedDatabase && { sharedDatabase: data.sharedDatabase }) }));
  if (!stage) throw Error('The Staging environment is gone.');
  return { stages: updated, stage };
}

// `placement(kind)`, for SaaS clients: the shared server with room, or an error while none has room.
// `placementKind`: 'production', or 'staging' for a client's Staging copy (it goes to a saas-staging-db-N server).
export function sharedDatabaseMover({ kubernetes, settings, save, busy, postgresImage, placement, placementKind = 'production', now = Date.now }) {
  const core = namespace => '/api/v1/namespaces/' + namespace;
  const group = (namespace, api, resource) => '/apis/' + api + '/namespaces/' + namespace + '/' + resource;
  const deploymentPath = pilot => group(pilot.workloadNamespace, 'apps/v1', 'deployments') + '/' + pilot.workloadDeployment;
  const policies = pilot => group(pilot.workloadNamespace, 'networking.k8s.io/v1', 'networkpolicies');
  const jobs = pilot => group(pilot.workloadNamespace, 'batch/v1', 'jobs');
  const targetFor = (pilot, state) => databaseTarget(pilot.project, { sharedDatabase: state?.cluster || settings.cluster });
  const accessPolicy = (project, target) => ({ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name: sharedAccessPolicyName(project), labels: { [projectLabel]: project } }, spec: sharedAccessPolicySpec(project, target.cluster) });
  const write = (record, state, extra = {}) => save(record, { ...extra, [moveStateKey]: JSON.stringify(state) });
  const checked = async (path, body, method, allowed = [200]) => {
    const result = await kubernetes(path, body, method);
    if (!allowed.includes(result.status)) throw Error('Moving the demo database could not use ' + path.split('?')[0] + ' (' + result.status + ').');
    return result;
  };
  // Creates an object, or accepts the one this demo already has.
  const ensure = async (path, object) => {
    const created = await kubernetes(path, object);
    if (created.status === 201) return;
    if (created.status === 409) {
      const existing = await kubernetes(path + '/' + object.metadata.name);
      if (existing.data?.metadata?.labels?.[projectLabel] === object.metadata.labels[projectLabel]) return;
    }
    throw Error('Could not create ' + object.kind + ' ' + object.metadata.name + ' (' + created.status + ').');
  };
  const remove = async path => {
    const current = await kubernetes(path);
    if (current.status === 404) return;
    await checked(path, { propagationPolicy: 'Background', preconditions: { uid: current.data.metadata.uid } }, 'DELETE', [200, 202, 404]);
  };
  // Takes or gives back the rollout lock; only ever changes a deployment this move locked.
  async function scale(pilot, replicas, lock) {
    const live = (await checked(deploymentPath(pilot))).data;
    const current = live.metadata.annotations?.[buildLock];
    if (lock && current && current !== moveLock) throw Error('Another operation owns the rollout lock.');
    if (!lock && current !== moveLock) return live;
    return (await checked(deploymentPath(pilot), { metadata: { resourceVersion: live.metadata.resourceVersion,
      annotations: { [buildLock]: lock ? moveLock : null } }, spec: { replicas } }, 'PATCH')).data;
  }

  async function start(record, pilot) {
    const cluster = await kubernetes(cnpg + pilot.workloadNamespace + '/clusters/' + pilot.project + '-db');
    if (cluster.status !== 200 || cluster.data.metadata.labels?.[projectLabel] !== pilot.project ||
        !(cluster.data.status?.readyInstances >= 1) || cluster.data.metadata.annotations?.['cnpg.io/hibernation'] === 'on') return record;
    const live = (await checked(deploymentPath(pilot))).data;
    if (live.metadata.annotations?.[buildLock] || await busy(pilot.project)) return record;
    // A SaaS client goes to the shared server with room; with none yet (a new one is starting) it waits a tick.
    let server = settings.cluster;
    if (placement) {
      try { server = await placement(placementKind); } catch (error) {
        console.error('Shared database move: waiting for a server with room for', pilot.project + ':', String(error.message || error).slice(0, 200));
        return record;
      }
      if (!saasSharedServer(server)) return record;
    }
    // A demo whose Odoo command or options the move does not know is skipped before it is stopped.
    try { movedPodSpec(live.spec.template.spec, targetFor(pilot, { cluster: server }), settings.connectionLimit); } catch (error) {
      console.error('Shared demo database: not moving', pilot.project + ':', error.message);
      return write(record, { phase: 'failed', cluster: server, error: String(error.message).slice(0, 300), failedAt: new Date(now()).toISOString() });
    }
    const replicas = live.spec.replicas ?? 0;
    // Saved first: a restart after the scale-down still knows how many replicas to give back.
    const saved = await write(record, { phase: 'stopping', cluster: server, replicas, startedAt: new Date(now()).toISOString() });
    await scale(pilot, 0, true);
    console.log('Shared demo database: moving', pilot.project);
    return saved;
  }

  async function fail(record, pilot, state, error) {
    console.error('Shared demo database: moving', pilot.project, 'failed:', error);
    await scale(pilot, state.replicas ?? 0, false);
    return write(record, { ...state, phase: 'failing', error: String(error).slice(0, 300), failedAt: new Date(now()).toISOString() });
  }

  // One step of the move of this record. Returns the saved record.
  async function step(record, pilot) {
    const state = moveState(record.data);
    if (!state) return moveCandidate(record.data) ? start(record, pilot) : record;
    const target = targetFor(pilot, state);
    const namespace = pilot.workloadNamespace;
    const saas = saasSharedServer(target.cluster);
    if (state.phase === 'failing') {
      // A copy still running holds connections to the database about to be dropped; a finished Job stays for its log.
      const job = await kubernetes(jobs(pilot) + '/' + moveName(pilot.project));
      if (job.status === 200 && job.data.status?.active) await remove(jobs(pilot) + '/' + moveName(pilot.project));
      await remove(policies(pilot) + '/' + moveName(pilot.project));
      if (!await removeSharedDatabase(kubernetes, namespace, target, pilot.project)) return record;
      if (saas) await remove(policies(pilot) + '/' + sharedAccessPolicyName(pilot.project));
      return write(record, { ...state, phase: 'failed' });
    }
    const late = now() - Date.parse(state.startedAt) > timeoutMs;
    const early = ['stopping', 'preparing', 'copying'].includes(state.phase);
    if (early && late) return fail(record, pilot, state, 'The move did not finish within 30 minutes.');
    try {
      if (state.phase === 'stopping') {
        const live = (await checked(deploymentPath(pilot))).data;
        if (live.metadata.annotations?.[buildLock] !== moveLock) throw Error('The rollout lock was taken away.');
        const selector = Object.entries(live.spec.selector.matchLabels).map(([key, value]) => key + '=' + value).join(',');
        const pods = await checked(core(namespace) + '/pods?labelSelector=' + encodeURIComponent(selector));
        if (pods.data.items.length) return record;
        await ensureSharedDatabase(kubernetes, namespace, target, settings);
        // A SaaS server admits each client's own pods and jobs only (the move Job carries hmlab.io/job-database).
        if (saas) await ensure(policies(pilot), accessPolicy(pilot.project, target));
        return write(record, { ...state, phase: 'preparing' });
      }
      if (state.phase === 'preparing') {
        if (!await sharedDatabaseReady(kubernetes, namespace, target)) return record;
        const shared = (await checked(databaseClusterPath(namespace, target))).data;
        const image = shared.spec?.imageName || postgresImage;
        if (!image) throw Error('The shared demo database has no PostgreSQL image.');
        await ensure(policies(pilot), movePolicy(pilot.project, target));
        await remove(jobs(pilot) + '/' + moveName(pilot.project));
        await ensure(jobs(pilot), moveJob(pilot.project, target, image));
        return write(record, { ...state, phase: 'copying' });
      }
      if (state.phase === 'copying') {
        const job = (await checked(jobs(pilot) + '/' + moveName(pilot.project))).data;
        if (job.status?.failed) return fail(record, pilot, state, 'The copy failed or its row counts differ (Job ' + moveName(pilot.project) + ').');
        if (!job.status?.succeeded) return record;
        // A build or import that ran meanwhile may have changed the old database after the dump.
        if (await busy(pilot.project)) return fail(record, pilot, state, 'A build or import ran during the move.');
        return write(record, { ...state, phase: 'switching' });
      }
    } catch (error) {
      if (early) console.error('Shared demo database: moving', pilot.project, 'will retry:', String(error.message || error).slice(0, 300));
      else throw error;
      return record;
    }
    if (state.phase === 'switching') {
      const live = (await checked(deploymentPath(pilot))).data;
      if (live.metadata.annotations?.[buildLock] !== moveLock) throw Error('The rollout lock was taken away.');
      let spec;
      // Nothing has changed on Odoo yet: a template the move cannot rewrite puts the demo back instead of retrying forever.
      try { spec = movedPodSpec(live.spec.template.spec, target, settings.connectionLimit); } catch (error) { return fail(record, pilot, state, error.message); }
      await checked(deploymentPath(pilot), { metadata: { resourceVersion: live.metadata.resourceVersion },
        spec: { template: { spec: { containers: spec.containers, ...(spec.initContainers && { initContainers: spec.initContainers }) } } } }, 'PATCH');
      await ensure(policies(pilot), movedEgressPolicy(pilot.project, live.spec.template.metadata.labels, target));
      // Build jobs recreate it for the shared cluster (ensureJobDatabasePolicy refuses a different spec).
      await remove(policies(pilot) + '/' + jobDatabasePolicyName(pilot.project));
      return write(record, { ...state, phase: 'starting' }, { sharedDatabase: target.cluster });
    }
    if (state.phase === 'starting') {
      await scale(pilot, state.replicas ?? 0, false);
      await remove(jobs(pilot) + '/' + moveName(pilot.project));
      await remove(policies(pilot) + '/' + moveName(pilot.project));
      return write(record, { ...state, phase: 'verifying', switchedAt: new Date(now()).toISOString() });
    }
    if (state.phase === 'verifying') {
      const live = (await checked(deploymentPath(pilot))).data;
      const wanted = live.spec.replicas ?? 0;
      const available = live.status?.observedGeneration === live.metadata.generation && (live.status?.availableReplicas ?? 0) >= wanted;
      if (!available) {
        if (now() - Date.parse(state.switchedAt) < verifyTimeoutMs) return record;
        // The data is on the shared cluster now; the old cluster keeps running for a manual look.
        console.error('Shared demo database: moved', pilot.project, 'but Odoo is not available; its old cluster stays running.');
        return write(record, { ...state, phase: 'unavailable', checkedAt: new Date(now()).toISOString() });
      }
      const old = cnpg + namespace + '/clusters/' + pilot.project + '-db';
      const cluster = await kubernetes(old);
      if (cluster.status === 200 && cluster.data.metadata.labels?.[projectLabel] === pilot.project)
        await checked(old, { metadata: { annotations: { 'cnpg.io/hibernation': 'on' } } }, 'PATCH');
      console.log('Shared demo database: moved', pilot.project);
      return write(record, { phase: 'done', cluster: state.cluster, startedAt: state.startedAt, movedAt: new Date(now()).toISOString() });
    }
    return record;
  }
  return { step };
}
