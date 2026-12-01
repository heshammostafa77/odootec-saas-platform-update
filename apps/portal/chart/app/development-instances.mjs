// Live Development instances (Odoo.sh style, docs/ENVIRONMENT-LIFECYCLE.md): after a Development build's checks
// pass, the branch gets its own Odoo at <project>-dev-<hash>.<baseDomain> on a new database with demo data and the
// branch's modules installed. PostgreSQL runs inside the Odoo pod on scratch space (no cluster, volume or backup),
// so every push, Rebuild or pod restart starts again from a new database. The 3-day expiry and capacity
// admission build on the labels and annotations below.
import { createHash } from 'node:crypto';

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
  return { enabled: settings.enabled === true && provisioning.buildsEnabled === true,
    databaseSize: settings.databaseSize || '2Gi', startupSeconds };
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
  return {
    ...parent, project: name, stateName: parent.stateName + '-' + name, parentStateName: parent.stateName,
    development: true, developmentBranch: branch, stagingPending: false,
    host: name + '.' + provisioning.baseDomain, workloadDeployment: name + '-odoo',
    record: { ...parent.record, data: { ...parent.record.data, branch, proxyMode: provisioning.proxy?.mode || 'nginx', provisioned: 'true' } }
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

// What the branch list shows for an instance.
export function developmentView(instance, host) {
  const { deployment } = instance, status = deployment.status || {}, template = deployment.spec?.template?.metadata?.annotations || {};
  return {
    branch: instance.branch, name: instance.name, host,
    revision: template['hmlab.io/git-revision'] || '', message: template['hmlab.io/git-message'] || '',
    builtAt: deployment.metadata.annotations?.[DEVELOPMENT_BUILT_AT] || null,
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
