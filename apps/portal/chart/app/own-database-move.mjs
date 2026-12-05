// Moves a managed SaaS client's Production off its shared SaaS server (saas-db-N) onto a CloudNativePG cluster of its
// own (<environment>-db, database and login odoo), as if it had been provisioned there (docs/SAAS-SHARED-DATABASE.md,
// "Moving a client to its own database"). Hesham 2026-12-05: Store Admin "Move to own database", and a seat raise
// above 15 users, both run in the nightly window 00:00-02:00 Saudi time (21:00-23:00 UTC). Orders above 15 seats
// start on their own cluster (github.mjs reserveManaged).
//
//   scheduled  waiting for the window. In it: the own Cluster, its ingress policy and the rollback volume are created
//              while Odoo still runs.
//   creating   the own Cluster becomes healthy; then Odoo is scaled to 0 under the rollout lock.
//   stopping   once no Odoo pod is left, a Job copies the shared database into the own one (dump, restore in one
//              transaction, row counts of users, partners, attachments and installed modules must match).
//   copying    the Job finishes.
//   switching  Odoo's container points at <environment>-db-rw again, a policy lets Odoo reach it, and the record
//              drops sharedDatabase (builds, backups, Shell and Staging forks follow the record or the deployment).
//   starting   Odoo starts with its old replica count.
//   verifying  Odoo is available: done. Its database, login and Secret on the shared server stay as the way back
//              for 24 hours, then they and its access rule there are removed (phase done, cleanedAt).
//
// Before switching, any failure or 30 minutes after stopping puts Odoo back on the shared server, untouched, and
// deletes the new cluster, which never held anything else ("failing", then "failed"). A failed move is not retried;
// the Store button schedules a new one.
import { buildLock } from './builds.mjs';
import { reportUrlStart, reportUrlStartFor, ownProductionDatabase } from './project-workload.mjs';
import { jobDatabasePolicyName } from './job-database-policy.mjs';
import { databaseTarget, removeSharedDatabase, saasSharedServer, saasStagingServer, sharedAccessPolicyName } from './shared-database.mjs';
import { moveJob, movePolicy, movedEgressPolicyName, moveInProgress, olderReportUrlStart } from './shared-database-move.mjs';

export const ownMoveKey = 'ownDatabaseMove';
export const ownMoveLock = 'own-database-move';
export const ownMoveName = project => project + '-db-move-own';
export const ownEgressPolicyName = project => project + '-own-db-egress';
// Above this many included users a client gets its own database (Hesham 2026-12-05).
export const sharedSeatLimit = 15;
const projectLabel = 'hmlab.io/project';
const timeoutMs = 30 * 60000;
const createTimeoutMs = 30 * 60000;
const verifyTimeoutMs = 15 * 60000;
const keepSharedMs = 24 * 3600000;
const cnpg = '/apis/postgresql.cnpg.io/v1/namespaces/';

// The nightly window in UTC: 00:00 to 02:00 in Saudi Arabia (UTC+3, no daylight saving). A move starts only in its
// first 90 minutes, so it ends inside the window.
export function inMoveWindow(time) {
  const date = new Date(time);
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  return minutes >= 21 * 60 && minutes < 22 * 60 + 30;
}
// The next window start after `time`, for the Store.
export function nextMoveWindow(time) {
  const date = new Date(time);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 21);
  return new Date(inMoveWindow(time) ? time : start > time ? start : start + 86400000).toISOString();
}

export function ownMoveState(data) {
  try { return data?.[ownMoveKey] ? JSON.parse(data[ownMoveKey]) : null; } catch { return { phase: 'failed', error: 'Unreadable move state.' }; }
}
export const ownMoveActive = data => ['scheduled', 'creating', 'stopping', 'copying', 'switching', 'starting', 'verifying', 'failing']
  .includes(ownMoveState(data)?.phase);
// Waiting for the 24 hours after a move before the shared copy is removed.
export const ownMoveCleanupDue = (data, now) => {
  const state = ownMoveState(data);
  return state?.phase === 'done' && !state.cleanedAt && now >= Date.parse(state.movedAt) + keepSharedMs;
};

// Who may be moved: a ready Production client whose database is on a shared Production server, nothing else going on.
export function ownMoveEligible(data) {
  return Boolean(data?.saasOrderId && data.saasPhase === 'ready' && data.provisioned && saasSharedServer(data.sharedDatabase) &&
    !saasStagingServer(data.sharedDatabase) && !data.deleting && !data.saasRetirement && !data.saasRestore && !moveInProgress(data) &&
    !ownMoveActive(data));
}

// Schedules the move ({reason: 'admin' | 'seats', seats?}). Returns {status, body} for the internal API.
export function scheduleOwnMove(data, { reason, seats }, now = Date.now()) {
  const current = ownMoveState(data);
  if (ownMoveActive(data)) return { status: 200, state: current, changed: false };
  if (!['admin', 'seats'].includes(reason)) return { status: 422, error: 'Choose a valid reason.' };
  if (reason === 'seats' && !(Number.isInteger(seats) && seats > sharedSeatLimit))
    return { status: 200, state: current, changed: false };
  if (!ownMoveEligible(data)) return { status: 409, error: saasSharedServer(data?.sharedDatabase)
    ? 'The subscription is busy (provisioning, a restore, retirement or another database move). Try again later.'
    : 'This subscription already has its own database.' };
  return { status: 202, changed: true, state: { phase: 'scheduled', reason, ...(seats && { seats }), from: data.sharedDatabase,
    requestedAt: new Date(now).toISOString(), windowAt: nextMoveWindow(now) } };
}

// Odoo's pod template on its own cluster: what provisionProject renders for a client on its own database, applied to
// the live template. Safe to apply twice.
export function ownPodSpec(spec, project, sharedSecret) {
  const next = structuredClone(spec);
  const odoo = next.containers?.find(container => container.name === 'odoo');
  if (!odoo?.args) throw Error('The client has no Odoo container to move.');
  const database = odoo.args.indexOf('-d');
  if (database < 0 || !odoo.args.includes('--no-database-list') || !odoo.args.includes('--proxy-mode'))
    throw Error('The client runs Odoo options this move does not know.');
  const name = odoo.args[database + 1];
  const command = JSON.stringify(odoo.command);
  if (command !== JSON.stringify(reportUrlStartFor(name)) && command !== JSON.stringify(reportUrlStart) && !olderReportUrlStart(odoo.command))
    throw Error('The client runs an Odoo command this move does not know.');
  odoo.command = reportUrlStart;
  const args = odoo.args.filter(arg => !arg.startsWith('--db_maxconn='));
  args[args.indexOf('-d') + 1] = 'odoo';
  odoo.args = args;
  if (odoo.startupProbe?.httpGet?.path?.startsWith('/web/login?db=')) odoo.startupProbe.httpGet.path = '/web/login?db=odoo';
  const host = project + '-db-rw';
  const values = { HOST: host, USER: 'odoo', HMLAB_SESSION_DSN: 'postgresql://odoo:$(PASSWORD)@' + host + ':5432/odoo' };
  for (const container of [...next.containers, ...(next.initContainers || [])]) {
    if (!container.env?.some(item => item.name === 'HOST')) continue;
    container.env = container.env.filter(item => !['HMLAB_DATABASE', 'PGDATABASE_SYSTEM'].includes(item.name)).map(item =>
      item.valueFrom?.secretKeyRef?.name === sharedSecret ? { name: item.name, valueFrom: { secretKeyRef: { name: project + '-db-app', key: item.valueFrom.secretKeyRef.key } } }
        : item.name in values ? { name: item.name, value: values[item.name] } : item);
  }
  return next;
}

export function ownEgressPolicy(project, podLabels) {
  return { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name: ownEgressPolicyName(project), labels: { [projectLabel]: project } },
    spec: { podSelector: { matchLabels: podLabels }, policyTypes: ['Egress'],
      egress: [{ to: [{ podSelector: { matchLabels: { 'cnpg.io/cluster': project + '-db' } } }], ports: [{ port: 5432 }] }] } };
}

// kubernetes(path, body?, method?) as everywhere in the portal; save(record, data) saves record data and returns the
// saved record; busy(project) is true while a build or import runs; config is the portal's github config.
export function ownDatabaseMover({ kubernetes, config, save, busy, postgresImage, now = Date.now, log = console }) {
  const core = namespace => '/api/v1/namespaces/' + namespace;
  const group = (namespace, api, resource) => '/apis/' + api + '/namespaces/' + namespace + '/' + resource;
  const deploymentPath = pilot => group(pilot.workloadNamespace, 'apps/v1', 'deployments') + '/' + pilot.workloadDeployment;
  const policies = pilot => group(pilot.workloadNamespace, 'networking.k8s.io/v1', 'networkpolicies');
  const jobs = pilot => group(pilot.workloadNamespace, 'batch/v1', 'jobs');
  const clusterPath = pilot => cnpg + pilot.workloadNamespace + '/clusters/' + pilot.project + '-db';
  const write = (record, state, extra = {}) => save(record, { ...extra, [ownMoveKey]: JSON.stringify(state) });
  const iso = () => new Date(now()).toISOString();
  const checked = async (path, body, method, allowed = [200]) => {
    const result = await kubernetes(path, body, method);
    if (!allowed.includes(result.status)) throw Error('Moving the client database could not use ' + path.split('?')[0] + ' (' + result.status + ').');
    return result;
  };
  // Creates an object, or accepts the one this client already has.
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
  async function scale(pilot, replicas, lock) {
    const live = (await checked(deploymentPath(pilot))).data;
    const current = live.metadata.annotations?.[buildLock];
    if (lock && current && current !== ownMoveLock) throw Error('Another operation owns the rollout lock.');
    if (!lock && current !== ownMoveLock) return live;
    return (await checked(deploymentPath(pilot), { metadata: { resourceVersion: live.metadata.resourceVersion,
      annotations: { [buildLock]: lock ? ownMoveLock : null } }, spec: { replicas } }, 'PATCH')).data;
  }
  const sharedTarget = (pilot, state) => databaseTarget(pilot.project, { sharedDatabase: state.from });

  async function fail(record, pilot, state, error) {
    log.error('Own database move: moving', pilot.project, 'failed:', error);
    if (state.replicas !== undefined) await scale(pilot, state.replicas, false);
    return write(record, { ...state, phase: 'failing', error: String(error).slice(0, 300), failedAt: iso() });
  }

  // One step of the move of this record. Returns the saved record.
  async function step(record, pilot) {
    const state = ownMoveState(record.data);
    if (!state) return record;
    const namespace = pilot.workloadNamespace;
    if (state.phase === 'done') {
      if (!ownMoveCleanupDue(record.data, now())) return record;
      // The client's database, login and Secret on the shared server, and its access rule and egress there.
      if (!await removeSharedDatabase(kubernetes, namespace, sharedTarget(pilot, state), pilot.project)) return record;
      await remove(policies(pilot) + '/' + sharedAccessPolicyName(pilot.project));
      await remove(policies(pilot) + '/' + movedEgressPolicyName(pilot.project));
      log.log('Own database move: removed the shared copy of', pilot.project, 'from', state.from);
      return write(record, { ...state, cleanedAt: iso() });
    }
    if (state.phase === 'failing') {
      const job = await kubernetes(jobs(pilot) + '/' + ownMoveName(pilot.project));
      if (job.status === 200 && job.data.status?.active) await remove(jobs(pilot) + '/' + ownMoveName(pilot.project));
      await remove(policies(pilot) + '/' + ownMoveName(pilot.project));
      // The new cluster only ever held the copy; Odoo is back on the shared server.
      const cluster = await kubernetes(clusterPath(pilot));
      if (cluster.status === 200 && cluster.data.metadata.labels?.[projectLabel] === pilot.project) await remove(clusterPath(pilot));
      return write(record, { ...state, phase: 'failed' });
    }
    if (state.phase === 'scheduled') {
      if (!inMoveWindow(now())) return record;
      if (!ownMoveEligibleWhileScheduled(record.data)) return write(record, { ...state, phase: 'failed', error: 'The subscription changed before the move started.', failedAt: iso() });
      const live = (await checked(deploymentPath(pilot))).data;
      if (live.metadata.annotations?.[buildLock] || await busy(pilot.project)) return record;
      try { ownPodSpec(live.spec.template.spec, pilot.project, sharedTarget(pilot, state).secret); } catch (error) {
        return write(record, { ...state, phase: 'failed', error: String(error.message).slice(0, 300), failedAt: iso() });
      }
      const own = ownProductionDatabase(config, pilot);
      const existing = await kubernetes(clusterPath(pilot));
      if (existing.status !== 404) return write(record, { ...state, phase: 'failed', error: 'A cluster named ' + pilot.project + '-db already exists.', failedAt: iso() });
      await ensure(policies(pilot), own.policy);
      if (own.backups) await ensure(core(namespace) + '/persistentvolumeclaims', own.backups);
      await ensure(cnpg + namespace + '/clusters', own.cluster);
      log.log('Own database move: creating', pilot.project + '-db for', pilot.project);
      return write(record, { ...state, phase: 'creating', startedAt: iso() });
    }
    const late = now() - Date.parse(state.stoppedAt || state.startedAt) > (state.stoppedAt ? timeoutMs : createTimeoutMs);
    const early = ['creating', 'stopping', 'copying'].includes(state.phase);
    if (early && late) return fail(record, pilot, state, state.stoppedAt ? 'The move did not finish within 30 minutes.' : 'The new cluster did not become ready within 30 minutes.');
    try {
      if (state.phase === 'creating') {
        const cluster = (await checked(clusterPath(pilot))).data;
        if (cluster.status?.phase !== 'Cluster in healthy state' || cluster.status?.readyInstances !== cluster.spec?.instances) return record;
        const live = (await checked(deploymentPath(pilot))).data;
        if (live.metadata.annotations?.[buildLock] || await busy(pilot.project)) return record;
        const replicas = live.spec.replicas ?? 0;
        // Saved first: a restart after the scale-down still knows how many replicas to give back.
        const saved = await write(record, { ...state, phase: 'stopping', replicas, stoppedAt: iso() });
        await scale(pilot, 0, true);
        log.log('Own database move: stopped Odoo of', pilot.project);
        return saved;
      }
      if (state.phase === 'stopping') {
        const live = (await checked(deploymentPath(pilot))).data;
        if (live.metadata.annotations?.[buildLock] !== ownMoveLock) throw Error('The rollout lock was taken away.');
        const selector = Object.entries(live.spec.selector.matchLabels).map(([key, value]) => key + '=' + value).join(',');
        const pods = await checked(core(namespace) + '/pods?labelSelector=' + encodeURIComponent(selector));
        if (pods.data.items.length) return record;
        const own = (await checked(clusterPath(pilot))).data;
        const image = own.spec?.imageName || own.status?.image || postgresImage;
        if (!image) throw Error('The new cluster has no PostgreSQL image.');
        const target = { host: pilot.project + '-db-rw', user: 'odoo', name: 'odoo', secret: pilot.project + '-db-app', cluster: pilot.project + '-db' };
        const source = sharedTarget(pilot, state);
        // The Job reaches both clusters; the shared server admits it through the client's access rule
        // (hmlab.io/job-database), the own cluster through its own policy.
        await ensure(policies(pilot), movePolicyBetween(pilot.project, source.cluster));
        await remove(jobs(pilot) + '/' + ownMoveName(pilot.project));
        await ensure(jobs(pilot), moveJob(pilot.project, target, image, { source, name: ownMoveName(pilot.project) }));
        return write(record, { ...state, phase: 'copying' });
      }
      if (state.phase === 'copying') {
        const job = (await checked(jobs(pilot) + '/' + ownMoveName(pilot.project))).data;
        if (job.status?.failed) return fail(record, pilot, state, 'The copy failed or its row counts differ (Job ' + ownMoveName(pilot.project) + ').');
        if (!job.status?.succeeded) return record;
        if (await busy(pilot.project)) return fail(record, pilot, state, 'A build or import ran during the move.');
        return write(record, { ...state, phase: 'switching' });
      }
    } catch (error) {
      if (early) log.error('Own database move: moving', pilot.project, 'will retry:', String(error.message || error).slice(0, 300));
      else throw error;
      return record;
    }
    if (state.phase === 'switching') {
      const live = (await checked(deploymentPath(pilot))).data;
      if (live.metadata.annotations?.[buildLock] !== ownMoveLock) throw Error('The rollout lock was taken away.');
      let spec;
      try { spec = ownPodSpec(live.spec.template.spec, pilot.project, sharedTarget(pilot, state).secret); } catch (error) { return fail(record, pilot, state, error.message); }
      await checked(deploymentPath(pilot), { metadata: { resourceVersion: live.metadata.resourceVersion },
        spec: { template: { spec: { containers: spec.containers, ...(spec.initContainers && { initContainers: spec.initContainers }) } } } }, 'PATCH');
      await ensure(policies(pilot), ownEgressPolicy(pilot.project, live.spec.template.metadata.labels));
      // Build jobs recreate it for the own cluster (ensureJobDatabasePolicy refuses a different spec).
      await remove(policies(pilot) + '/' + jobDatabasePolicyName(pilot.project));
      return write(record, { ...state, phase: 'starting' }, { sharedDatabase: '' });
    }
    if (state.phase === 'starting') {
      await scale(pilot, state.replicas ?? 0, false);
      await remove(jobs(pilot) + '/' + ownMoveName(pilot.project));
      await remove(policies(pilot) + '/' + ownMoveName(pilot.project));
      return write(record, { ...state, phase: 'verifying', switchedAt: iso() });
    }
    if (state.phase === 'verifying') {
      const live = (await checked(deploymentPath(pilot))).data;
      const wanted = live.spec.replicas ?? 0;
      const available = live.status?.observedGeneration === live.metadata.generation && (live.status?.availableReplicas ?? 0) >= wanted;
      if (!available) {
        if (now() - Date.parse(state.switchedAt) < verifyTimeoutMs) return record;
        log.error('Own database move: moved', pilot.project, 'but Odoo is not available; its shared copy stays.');
        return write(record, { ...state, phase: 'unavailable', checkedAt: iso() });
      }
      log.log('Own database move: moved', pilot.project, 'to', pilot.project + '-db');
      return write(record, { phase: 'done', reason: state.reason, from: state.from, requestedAt: state.requestedAt, startedAt: state.startedAt,
        movedAt: iso() });
    }
    return record;
  }
  return { step };
}

// While scheduled the client must still be on its shared server and otherwise quiet.
function ownMoveEligibleWhileScheduled(data) {
  return ownMoveEligible({ ...data, [ownMoveKey]: '' });
}

// The copy Job's egress: the own cluster and the shared server on 5432, and DNS.
function movePolicyBetween(project, sharedCluster) {
  return movePolicy(project, { cluster: sharedCluster }, ownMoveName(project));
}
