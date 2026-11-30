// Odoo.sh-style idle stop for Staging: after `days` without a push or build, Staging's Odoo is scaled
// to zero and its address shows the "staging-stopped" page. The database and volumes are kept.
// A push to the branch or Resume in the portal starts it again and restarts the count.
import { setEnvironmentBackend } from './project-envoy.mjs';
import { pausedAnnotation, stagingEnvironments, subscriptionPaused } from './subscriptions.mjs';

export const activityAnnotation = 'hmlab.io/staging-activity';
export const stoppedAnnotation = 'hmlab.io/staging-idle-stopped';
const resumingAnnotation = 'hmlab.io/staging-resuming';
const replicasAnnotation = 'hmlab.io/staging-resume-replicas';
const buildLock = 'hmlab.io/build-lock';
const day = 86400000;

// Latest of: the Deployment's creation (the fork), the recorded activity and the newest build.
export function lastActivity(deployment, latestBuild) {
  const times = [deployment?.metadata?.creationTimestamp, deployment?.metadata?.annotations?.[activityAnnotation], latestBuild]
    .map(value => Date.parse(value || '')).filter(Number.isFinite);
  return times.length ? Math.max(...times) : null;
}

export function idleStatus(deployment, latestBuild, days) {
  const annotations = deployment?.metadata?.annotations || {};
  const stoppedAt = annotations[stoppedAnnotation] || null;
  const activity = lastActivity(deployment, latestBuild);
  return {
    idleStopped: Boolean(stoppedAt),
    idleStoppedAt: stoppedAt,
    idleResuming: annotations[resumingAnnotation] === 'true',
    idleDays: days,
    idleStopsAt: !stoppedAt && days > 0 && activity ? new Date(activity + days * day).toISOString() : null
  };
}

const ready = workload => workload.spec.replicas > 0 && workload.status?.availableReplicas === workload.spec.replicas &&
  workload.status?.updatedReplicas === workload.spec.replicas && workload.status?.observedGeneration === workload.metadata.generation;

// Resume and a build queued for a stopped Staging both call this. Routing returns once Odoo is ready.
export async function resumeStaging(kubernetes, namespace, environment, now = Date.now) {
  const path = '/apis/apps/v1/namespaces/' + namespace + '/deployments/' + environment + '-odoo';
  const live = await kubernetes(path);
  if (live.status !== 200) throw Error('Staging workload unavailable.');
  const annotations = live.data.metadata.annotations || {};
  if (!annotations[stoppedAnnotation]) return false;
  const result = await kubernetes(path, {
    metadata: { resourceVersion: live.data.metadata.resourceVersion, annotations: {
      [stoppedAnnotation]: null, [replicasAnnotation]: null, [resumingAnnotation]: 'true',
      [activityAnnotation]: new Date(now()).toISOString() } },
    spec: { replicas: Number(annotations[replicasAnnotation] || 1) }
  }, 'PATCH');
  if (result.status !== 200) throw Error('Staging changed while resuming. Retry.');
  return true;
}

// Stop on request (the post-deploy smoke test puts its test Staging back the way it found it). Same end
// state as the idle stop: routed to the stopped page first, then scaled to zero, keeping the database and
// volumes. Refused while a build, a subscription pause or a Resume owns the workload.
export async function stopStaging(kubernetes, namespace, environment, now = Date.now) {
  const path = '/apis/apps/v1/namespaces/' + namespace + '/deployments/' + environment + '-odoo';
  const live = await kubernetes(path);
  if (live.status !== 200) throw Error('Staging workload unavailable.');
  const annotations = live.data.metadata.annotations || {};
  if (annotations[stoppedAnnotation]) return false;
  if (annotations[buildLock]) throw Error('A build is running on this Staging. Try again when it finishes.');
  if (annotations[pausedAnnotation] === 'true') throw Error('The project subscription is paused.');
  if (annotations[resumingAnnotation] === 'true') throw Error('Staging is still starting. Try again when it is ready.');
  if (!live.data.spec?.replicas) throw Error('Staging is not running.');
  await setEnvironmentBackend(kubernetes, namespace, environment, 'staging-stopped');
  const result = await kubernetes(path, {
    metadata: { resourceVersion: live.data.metadata.resourceVersion, annotations: {
      [stoppedAnnotation]: new Date(now()).toISOString(), [replicasAnnotation]: String(live.data.spec.replicas) } },
    spec: { replicas: 0 }
  }, 'PATCH');
  if (result.status !== 200) {
    // Put the route back so a refused stop never leaves a running Staging behind the stopped page.
    await setEnvironmentBackend(kubernetes, namespace, environment, environment + '-odoo').catch(() => {});
    throw Error('Staging changed while stopping. Retry.');
  }
  return true;
}

export function stagingIdle({ kubernetes, catalogRequest = kubernetes, namespace, days = 90, latestBuilds = async () => new Map(), now = Date.now }) {
  if (!namespace) return null;
  const deployments = '/apis/apps/v1/namespaces/' + namespace + '/deployments';
  const maps = '/api/v1/namespaces/' + namespace + '/configmaps';

  const patch = async (workload, annotations, spec) => {
    const result = await kubernetes(deployments + '/' + workload.metadata.name, {
      metadata: { resourceVersion: workload.metadata.resourceVersion, annotations }, ...(spec && { spec })
    }, 'PATCH');
    if (![200, 409].includes(result.status)) throw Error('Could not update the Staging workload.');
    return result.status === 200;
  };

  async function reconcile(record, stage, latest) {
    const name = stage.name + '-odoo';
    const live = await kubernetes(deployments + '/' + name);
    if (live.status !== 200) return;
    const workload = live.data;
    const annotations = workload.metadata.annotations || {};
    // Subscription pauses and builds own the workload while they apply.
    if (annotations[pausedAnnotation] === 'true' || annotations[buildLock] || subscriptionPaused(record.data)) return;
    if (annotations[resumingAnnotation] === 'true') {
      if (ready(workload) && await setEnvironmentBackend(kubernetes, namespace, stage.name, name)) {
        await patch(workload, { [resumingAnnotation]: null });
      }
      return;
    }
    if (annotations[stoppedAnnotation] || !days) return;
    const activity = lastActivity(workload, latest);
    if (!activity || now() - activity < days * day || !workload.spec.replicas) return;
    const current = await catalogRequest(maps + '/' + record.metadata.name);
    if (current.status !== 200 || current.data.data.deleting) return;
    if (!await setEnvironmentBackend(kubernetes, namespace, stage.name, 'staging-stopped')) return;
    await patch(workload, {
      [stoppedAnnotation]: new Date(now()).toISOString(), [replicasAnnotation]: String(workload.spec.replicas)
    }, { replicas: 0 });
  }

  async function refresh() {
    const result = await catalogRequest(maps + '?labelSelector=hmlab.io%2Fproject-record%3Dtrue');
    if (result.status !== 200) throw Error('Could not read project records.');
    const latest = await latestBuilds();
    for (const record of result.data.items.filter(item => item.data.provisioned && !item.data.deleting)) {
      for (const stage of stagingEnvironments(record.data).filter(item => item.configured && !item.deleting)) {
        try { await reconcile(record, stage, latest.get(stage.name)); }
        catch (error) { console.error('Staging idle stop:', error.message, stage.name); }
      }
    }
  }

  return { refresh, resume: environment => resumeStaging(kubernetes, namespace, environment, now),
    stop: environment => stopStaging(kubernetes, namespace, environment, now), days };
}
