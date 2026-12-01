// Live Development instances (Odoo.sh style, docs/ENVIRONMENT-LIFECYCLE.md): after a Development build's checks
// pass, the branch gets its own Odoo at <project>-dev-<hash>.<baseDomain> on a new database with demo data and the
// branch's modules installed. PostgreSQL runs inside the Odoo pod on scratch space (no cluster, volume or backup),
// so every push, Rebuild or pod restart starts again from a new database. An instance is removed lifetimeDays
// (3) after its last build, and starts only when the platform has room for it (developmentAdmission).
import { createHash } from 'node:crypto';
import { developmentRelease } from './branch-releases.mjs';

export const DEVELOPMENT_OF = 'hmlab.io/development-of';
export const DEVELOPMENT_BRANCH = 'hmlab.io/development-branch';
export const DEVELOPMENT_BUILT_AT = 'hmlab.io/development-built-at';
export const developmentResourceName = /-dev-[a-f0-9]{12}$/;

export const developmentName = (project, branch) =>
  project + '-dev-' + createHash('sha256').update(String(branch)).digest('hex').slice(0, 12);

// github.provisioning.developmentInstances: off unless enabled (builds must be enabled too).
export function developmentSettings(provisioning = {}) {
  const settings = provisioning.developmentInstances || {};
  const startupSeconds = settings.startupSeconds ?? 1200;
  if (!Number.isSafeInteger(startupSeconds) || startupSeconds < 60)
    throw Error('github.provisioning.developmentInstances.startupSeconds must be a whole number of 60 or more.');
  const lifetimeDays = settings.lifetimeDays ?? 3, maxInstances = settings.maxInstances ?? 10;
  if (!(Number.isFinite(lifetimeDays) && lifetimeDays > 0))
    throw Error('github.provisioning.developmentInstances.lifetimeDays must be a number above 0.');
  if (!Number.isSafeInteger(maxInstances) || maxInstances < 1)
    throw Error('github.provisioning.developmentInstances.maxInstances must be a whole number of 1 or more.');
  // Branch Settings "All standard Odoo and repository modules" installs about 800 to 950 addons: its check and the
  // instance's install get their own, longer limit and more memory (owner decision 2026-12-01: up to 60 minutes).
  const standardSeconds = settings.standardTimeoutSeconds ?? 3600, standardMemory = settings.standardMemory || '4Gi';
  if (!Number.isSafeInteger(standardSeconds) || standardSeconds < 900)
    throw Error('github.provisioning.developmentInstances.standardTimeoutSeconds must be a whole number of 900 or more.');
  if (!/^[1-9][0-9]*(Mi|Gi)$/.test(standardMemory))
    throw Error('github.provisioning.developmentInstances.standardMemory must be a size such as 4Gi.');
  return { enabled: settings.enabled === true && provisioning.buildsEnabled === true,
    databaseSize: settings.databaseSize || '2Gi', startupSeconds, lifetimeDays, maxInstances, standardSeconds, standardMemory };
}

// Small fixed budgets: an instance serves one developer's tests, not production traffic. The install step needs the
// same memory as a build check; Kubernetes reserves the largest of it and the running containers, not their sum.
export function developmentResources(provisioning = {}) {
  const custom = provisioning.developmentInstances?.resources || {};
  return {
    odoo: custom.odoo || { requests: { cpu: '50m', memory: '384Mi' }, limits: { cpu: '1', memory: '1536Mi' } },
    gateway: custom.gateway || { requests: { cpu: '10m', memory: '16Mi' }, limits: { cpu: '250m', memory: '64Mi' } },
    postgres: custom.postgres || { requests: { cpu: '25m', memory: '96Mi' }, limits: { cpu: '1', memory: '512Mi' } },
    install: custom.install || { requests: { cpu: '100m', memory: '384Mi' }, limits: { cpu: '1', memory: '2Gi' } }
  };
}

// Ordinary portal projects only: SaaS subscriptions, their workspaces and demos keep check-only Development builds.
export const developmentEligible = data => Boolean(data?.provisioned && !data.deleting && !data.saasOrderId &&
  !data.saasWorkspaceOrderId && data.saasDemo !== 'true' && !data.saasRetirement);

// The environment of a Development branch, shaped like a Staging pilot (github.mjs stagingPilot) so Connect, Logs,
// Shell and cleanup work on it. `development: true` tells it apart from Staging, which also has parentStateName.
export function developmentPilot(parent, branch, provisioning = {}) {
  const name = developmentName(parent.project, branch);
  // A branch that chose its own Odoo version (branch-releases.mjs) carries that release, so provisioning, Connect
  // and the runtime follow it; a branch that follows Production keeps Production's data unchanged.
  const { release, own } = developmentRelease(provisioning, parent.record.data, branch);
  return {
    ...parent, project: name, stateName: parent.stateName + '-' + name, parentStateName: parent.stateName,
    development: true, developmentBranch: branch, stagingPending: false, ...(own && { developmentRelease: release.id }),
    host: name + '.' + provisioning.baseDomain, workloadDeployment: name + '-odoo',
    record: { ...parent.record, data: { ...parent.record.data, ...(own && { odooRelease: release.id, odooVersion: release.version }), branch, proxyMode: provisioning.proxy?.mode || 'nginx', provisioned: 'true' } }
  };
}

// The project's running Development instances, from their Deployments (the label and annotation the build sets).
export async function listDevelopmentInstances(kubernetes, namespace, project) {
  const result = await kubernetes('/apis/apps/v1/namespaces/' + namespace + '/deployments?' +
    new URLSearchParams({ labelSelector: DEVELOPMENT_OF + '=' + project }));
  if (result.status !== 200) throw Error('Could not list Development instances.');
  return (result.data.items || []).map(deployment => {
    const branch = deployment.metadata.annotations?.[DEVELOPMENT_BRANCH] || '';
    const name = developmentName(project, branch);
    return branch && deployment.metadata.name === name + '-odoo' && deployment.metadata.labels?.['hmlab.io/project'] === name
      ? { name, branch, deployment } : null;
  }).filter(Boolean);
}

// When an instance is removed (Odoo.sh: about 3 days): lifetimeDays after its last build. Null without a build time.
export function developmentExpiry(deployment, lifetimeDays = 3) {
  const built = Date.parse(deployment?.metadata?.annotations?.[DEVELOPMENT_BUILT_AT] || '');
  return Number.isFinite(built) ? new Date(built + lifetimeDays * 86400000).toISOString() : null;
}

// Why an instance must go now, or null: its lifetime ended, or its branch became Production or Staging (that
// environment serves the branch from then on). A missing build time counts from the Deployment's creation.
export function developmentRemoval(instance, parent, { now = Date.now(), lifetimeDays = 3, stagingBranches = [] } = {}) {
  if (instance.branch === parent?.record?.data?.branch) return 'its branch is now the Production branch';
  if (stagingBranches.includes(instance.branch)) return 'its branch is now a Staging branch';
  const started = Date.parse(instance.deployment?.metadata?.annotations?.[DEVELOPMENT_BUILT_AT] || '') ||
    Date.parse(instance.deployment?.metadata?.creationTimestamp || '');
  return Number.isFinite(started) && now >= started + lifetimeDays * 86400000
    ? 'it had no new build for ' + lifetimeDays + (lifetimeDays === 1 ? ' day' : ' days') : null;
}

// Every running instance in the namespace (all projects), for the removal loop and the platform ceiling.
export async function listAllDevelopmentInstances(kubernetes, namespace) {
  const result = await kubernetes('/apis/apps/v1/namespaces/' + namespace + '/deployments?' +
    new URLSearchParams({ labelSelector: DEVELOPMENT_OF }));
  if (result.status !== 200) throw Error('Could not list Development instances.');
  return (result.data.items || []).map(deployment => {
    const project = deployment.metadata.labels?.[DEVELOPMENT_OF] || '', branch = deployment.metadata.annotations?.[DEVELOPMENT_BRANCH] || '';
    const name = project && branch ? developmentName(project, branch) : '';
    return name && deployment.metadata.name === name + '-odoo' ? { project, name, branch, deployment } : null;
  }).filter(Boolean);
}

// Capacity admission before an instance starts (no volumes: CPU and memory only). Refuses when the platform runs
// maxInstances instances already, or when no schedulable worker has the instance's requests free beside the pods
// it already runs. The instance being replaced (same name) is left out of both counts, since it stops first.
export function developmentAdmission({ nodes, pods, instances, name, resources, maxInstances }) {
  if (instances.filter(item => item.name !== name).length >= maxInstances)
    throw Error('The platform already runs its maximum of ' + maxInstances + ' Development instances. Try again after one is removed.');
  const cpu = value => { const text = String(value ?? 0); return text.endsWith('m') ? Number(text.slice(0, -1)) / 1000 : Number(text); };
  const bytes = value => {
    const match = String(value ?? 0).match(/^([0-9.]+)([KMGTP]i?|[kmgtp])?$/);
    if (!match) return 0;
    const units = { Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15 };
    return Number(match[1]) * (units[match[2]] || 1);
  };
  // Kubernetes reserves the larger of the install step and the running containers (the database is a sidecar, so
  // it runs during the install too).
  const sum = (list, key, parse) => list.reduce((total, item) => total + parse(item?.requests?.[key]), 0);
  const need = {
    cpu: Math.max(sum([resources.install, resources.postgres], 'cpu', cpu), sum([resources.odoo, resources.gateway, resources.postgres], 'cpu', cpu)),
    memory: Math.max(sum([resources.install, resources.postgres], 'memory', bytes), sum([resources.odoo, resources.gateway, resources.postgres], 'memory', bytes))
  };
  const podRequest = (pod, key, parse) => {
    const spec = pod.spec || {}, sidecars = (spec.initContainers || []).filter(c => c.restartPolicy === 'Always');
    const running = [...(spec.containers || []), ...sidecars].reduce((total, c) => total + parse(c.resources?.requests?.[key]), 0);
    const init = (spec.initContainers || []).filter(c => c.restartPolicy !== 'Always')
      .reduce((most, c) => Math.max(most, parse(c.resources?.requests?.[key]) + sidecars.reduce((t, s) => t + parse(s.resources?.requests?.[key]), 0)), 0);
    return Math.max(running, init);
  };
  const live = pods.filter(pod => !['Succeeded', 'Failed'].includes(pod.status?.phase) && pod.spec?.nodeName &&
    pod.metadata?.labels?.['hmlab.io/project'] !== name);
  const fits = nodes.some(node => {
    if (node.spec?.unschedulable || (node.spec?.taints || []).some(t => ['NoSchedule', 'NoExecute'].includes(t.effect))) return false;
    if (!node.status?.conditions?.some(c => c.type === 'Ready' && c.status === 'True')) return false;
    const here = live.filter(pod => pod.spec.nodeName === node.metadata.name);
    return cpu(node.status?.allocatable?.cpu) - here.reduce((t, pod) => t + podRequest(pod, 'cpu', cpu), 0) >= need.cpu &&
      bytes(node.status?.allocatable?.memory) - here.reduce((t, pod) => t + podRequest(pod, 'memory', bytes), 0) >= need.memory;
  });
  if (!fits) throw Error('The platform has no room for a Development instance right now. Rebuild the branch later to try again.');
}

// What the branch list shows for an instance.
export function developmentView(instance, host, lifetimeDays = 3) {
  const { deployment } = instance, status = deployment.status || {}, template = deployment.spec?.template?.metadata?.annotations || {};
  return {
    branch: instance.branch, name: instance.name, host,
    revision: template['hmlab.io/git-revision'] || '', message: template['hmlab.io/git-message'] || '',
    builtAt: deployment.metadata.annotations?.[DEVELOPMENT_BUILT_AT] || null,
    expiresAt: developmentExpiry(deployment, lifetimeDays),
    ready: Boolean(deployment.spec?.replicas && status.availableReplicas === deployment.spec.replicas &&
      status.updatedReplicas === deployment.spec.replicas && status.observedGeneration === deployment.metadata.generation),
    stopped: !deployment.spec?.replicas
  };
}

// Why a starting instance failed: its install step (or the database) stopped with an error. Null while it still runs.
export function developmentFailure(pod) {
  const statuses = [...(pod?.status?.initContainerStatuses || []), ...(pod?.status?.containerStatuses || [])];
  for (const status of statuses) {
    const ended = status.state?.terminated?.exitCode ? status.state.terminated : status.lastState?.terminated?.exitCode ? status.lastState.terminated : null;
    if (ended) return { container: status.name, reason: ended.reason === 'OOMKilled' ? 'it ran out of memory' : 'exit code ' + ended.exitCode };
  }
  if (pod?.status?.conditions?.some(c => c.type === 'PodScheduled' && c.status === 'False' && c.reason === 'Unschedulable'))
    return { container: null, reason: 'the platform has no room for it right now', unschedulable: true };
  return null;
}
