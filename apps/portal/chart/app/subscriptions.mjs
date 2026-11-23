import { setEnvironmentBackend } from './project-envoy.mjs';
import { createHash, randomBytes } from 'node:crypto';

export function extendMonth(timestamp, now = Date.now(), months = 1) {
  const date = new Date(Math.max(Date.parse(timestamp) || 0, now));
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

const generateCode = () => 'SUB-' + randomBytes(12).toString('hex').toUpperCase();

export const newSubscription = () => ({
  subscriptionCode: generateCode(),
  expiresAt: extendMonth()
});

// Terms carried by a subscription code, and per-project environment limits.
export const subscriptionDefaults = { months: 1, staging: 2, development: 2 };
export const termBounds = { months: [1, 24], staging: [0, 5], development: [0, 10] };

export function validTerms(input) {
  const terms = { ...subscriptionDefaults, ...Object.fromEntries(Object.entries(input || {})
    .filter(([key, value]) => key in termBounds && value !== undefined && value !== null && value !== '')
    .map(([key, value]) => [key, Number(value)])) };
  return Object.entries(termBounds).every(([key, [min, max]]) => Number.isInteger(terms[key]) && terms[key] >= min && terms[key] <= max)
    ? terms : null;
}

export function projectLimits(data) {
  const read = (value, fallback, [min, max]) => {
    const number = Number(value);
    return value !== undefined && value !== '' && Number.isInteger(number) && number >= min && number <= max ? number : fallback;
  };
  return { staging: read(data?.stagingLimit, subscriptionDefaults.staging, termBounds.staging),
    development: read(data?.developmentLimit, subscriptionDefaults.development, termBounds.development) };
}

export const expired = data => Boolean(data?.expiresAt && Date.parse(data.expiresAt) <= Date.now());
export const subscriptionPaused = data => data?.saasSuspended === 'true' || expired(data);
export const pausedAnnotation = 'hmlab.io/subscription-paused';
const resumeReplicasAnnotation = 'hmlab.io/subscription-resume-replicas';

export function stagingEnvironments(data) {
  const custom = JSON.parse(data.stagingEnvironments || '[]');
  if (!data.stagingName || !data.stagingBranch || !data.stagingHost) return custom;
  return [{ name: data.stagingName, branch: data.stagingBranch, host: data.stagingHost,
    configured: true, legacy: true }, ...custom];
}

export function subscriptions(config, kubernetes, catalogRequest = kubernetes) {
  const namespace = config.provisioning?.namespace;
  if (!namespace) return null;
  const maps = '/api/v1/namespaces/' + namespace + '/configmaps';
  const deployments = '/apis/apps/v1/namespaces/' + namespace + '/deployments';
  const routes = '/apis/gateway.networking.k8s.io/v1/namespaces/' + namespace + '/httproutes';

  async function routeTo(name, backend) {
    return setEnvironmentBackend(kubernetes,namespace,name.slice(0,-5),backend);
  }

  const registry = maps + '/subscription-activation-codes';
  const digest = code => 'code-' + createHash('sha256').update(code).digest('hex');

  async function updateCodes(change, initialize = false) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const current = await catalogRequest(registry);
      if (current.status === 404 && initialize) {
        const created = await catalogRequest(maps, {
          apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'subscription-activation-codes' }
        });
        if (![201, 409].includes(created.status)) throw new Error('Could not create the activation registry.');
        continue;
      }
      if (current.status === 404) return false;
      if (current.status !== 200) throw new Error('Could not read activation codes.');
      const update = change(current.data.data || {});
      if (!update || update === true) return Boolean(update);
      const result = await catalogRequest(registry, {
        metadata: { resourceVersion: current.data.metadata.resourceVersion },
        data: update
      }, 'PATCH');
      if (result.status === 200) return true;
      if (result.status !== 409) throw new Error('Could not save the activation code.');
    }
    throw new Error('Activation codes are busy. Please retry.');
  }

  async function issue(input = {}) {
    const terms = validTerms(input);
    if (!terms) return null;
    const code = generateCode();
    const key = digest(code);
    if (!await updateCodes(data => !data[key] && { [key]: 'unused', ['terms-' + key]: JSON.stringify(terms) }, true)) {
      throw new Error('Could not generate a unique activation code. Please retry.');
    }
    return { code, ...terms };
  }

  // Terms of a claimed or unused code; codes issued before terms existed get the defaults.
  async function terms(code) {
    if (!/^SUB-[A-F0-9]{24}$/.test(code)) return { ...subscriptionDefaults };
    const current = await catalogRequest(registry);
    const stored = current.status === 200 ? current.data.data?.['terms-' + digest(code)] : null;
    try {
      const parsed = stored ? JSON.parse(stored) : {};
      const base = validTerms(parsed) || { ...subscriptionDefaults };
      // Trial codes (reserveTrial) carry a period in days, at most one week.
      return Number.isInteger(parsed.trialDays) && parsed.trialDays >= 1 && parsed.trialDays <= 7 ? { ...base, trialDays: parsed.trialDays } : base;
    } catch { return { ...subscriptionDefaults }; }
  }

  // A self-service trial: the portal derives the code from its key, the user and the project name,
  // so a retry reuses it. Each GitHub account gets `limit` trial names ever; a name whose trial was
  // retired (project deleted) is never reopened. Returns false when the trials are used up.
  async function reserveTrial(code, project, userId, limit, { days, staging, development }) {
    if (!/^SUB-[A-F0-9]{24}$/.test(code) || !Number.isSafeInteger(userId)) return false;
    const key = digest(code), userKey = 'trials-' + userId;
    return updateCodes(data => {
      let names;
      try { names = JSON.parse(data[userKey] || '[]'); } catch { return false; }
      if (!Array.isArray(names)) return false;
      if (names.includes(project)) return data[key] ? true : false;
      if (names.length >= limit || data[key]) return false;
      return { [userKey]: JSON.stringify([...names, project]), [key]: 'unused',
        ['terms-' + key]: JSON.stringify({ months: 1, staging, development, trialDays: days }) };
    }, true);
  }

  async function setLimits(project, expectedVersion, input) {
    const limits = validTerms({ staging: input?.staging, development: input?.development });
    if (!limits || input?.staging === undefined || input?.development === undefined)
      return { status: 400, body: { error: 'Enter 0–5 Staging and 0–10 Development branches.' } };
    const record = (await list()).find(item => item.data.name === project);
    if (!record || record.data.deleting) return { status: 404, body: { error: 'Project not found.' } };
    if (record.metadata.resourceVersion !== expectedVersion)
      return { status: 409, body: { error: 'Project changed. Refresh before saving limits.' } };
    const result = await catalogRequest(maps + '/' + record.metadata.name, {
      metadata: { resourceVersion: record.metadata.resourceVersion },
      data: { stagingLimit: String(limits.staging), developmentLimit: String(limits.development) }
    }, 'PATCH');
    if (result.status === 409) return { status: 409, body: { error: 'Project changed. Refresh before saving limits.' } };
    if (result.status !== 200) throw new Error('Could not save the environment limits.');
    return { status: 200, body: { staging: limits.staging, development: limits.development } };
  }

  async function claim(code, project, repositoryId, created = false) {
    if (!/^SUB-[A-F0-9]{24}$/.test(code)) return false;
    const key = digest(code);
    const projectKey = 'project-' + project;
    const target = project + ':' + repositoryId;
    return updateCodes(data => {
      if (data[key] === target && data[projectKey] === key) return true;
      if (created && data[key] === project + ':new' && data[projectKey] === key) {
        return { [key]: target };
      }
      if (data[key] !== 'unused' || data[projectKey] || created) return false;
      return { [key]: target, [projectKey]: key };
    });
  }

  // A trial project takes a sold code: the code is claimed for the project and the trial code retired.
  async function upgradeTrial(project, trialCode, code, repositoryId) {
    if (!/^SUB-[A-F0-9]{24}$/.test(code) || !/^SUB-[A-F0-9]{24}$/.test(trialCode || '') || code === trialCode) return false;
    const trialKey = digest(trialCode), key = digest(code), projectKey = 'project-' + project, target = project + ':' + repositoryId;
    return updateCodes(data => {
      if (data[projectKey] === key && data[key] === target && !data[trialKey]) return true;
      if (data[projectKey] !== trialKey || data[key] !== 'unused') return false;
      return { [key]: target, [projectKey]: key, [trialKey]: null, ['terms-' + trialKey]: null };
    });
  }

  async function list() {
    const result = await catalogRequest(maps + '?labelSelector=hmlab.io%2Fproject-record%3Dtrue');
    if (result.status !== 200) throw new Error('Could not read subscription records.');
    return result.data.items.filter(record => record.data.provisioned);
  }

  async function reconcile(record, environment) {
    const name = environment + '-odoo';
    const path = deployments + '/' + name;
    const live = await kubernetes(path);
    if (live.status !== 200) throw new Error('Could not read the subscription workload.');
    const current = await catalogRequest(maps + '/' + record.metadata.name);
    if (current.status !== 200) throw new Error('Could not confirm the subscription expiry.');
    if (current.data.data.deleting) return;
    const workload = live.data;
    if (workload.metadata.annotations?.['hmlab.io/build-lock']) return;
    const annotations = workload.metadata.annotations || {};
    const paused = annotations[pausedAnnotation] === 'true';
    const data = current.data.data;
    const shouldPause = subscriptionPaused(data);
    if (shouldPause && !await routeTo(name, data.saasSuspended === 'true' ? 'subscription-suspended' : 'subscription-expired')) return;
    if (!shouldPause && !paused) {
      if ((workload.spec.replicas > 0 && workload.status?.availableReplicas === workload.spec.replicas &&
          workload.status?.updatedReplicas === workload.spec.replicas && workload.status?.observedGeneration === workload.metadata.generation) ||
          !workload.spec.template.metadata.annotations?.['hmlab.io/git-revision']) {
        await routeTo(name, name);
      }
      return;
    }
    if (paused === shouldPause || (shouldPause && !workload.spec.replicas)) return;
    const result = await kubernetes(path, {
      metadata: { resourceVersion: workload.metadata.resourceVersion,
      annotations: { [pausedAnnotation]: shouldPause ? 'true' : null,
        [resumeReplicasAnnotation]: shouldPause ? String(workload.spec.replicas) : null } },
      spec: { replicas: shouldPause ? 0 : Number(annotations[resumeReplicasAnnotation] || 1) }
    }, 'PATCH');
    if (![200, 409].includes(result.status)) throw new Error('Could not update the subscription workload.');
  }

  async function refresh() {
    for (const record of (await list()).filter(item => (item.data.subscriptionCode || item.data.saasPhase === 'ready') && !item.data.deleting)) {
      for (const environment of [record.data.name, ...stagingEnvironments(record.data).filter(stage => stage.configured).map(stage => stage.name)]) {
        try { await reconcile(record, environment); }
        catch (error) { console.error(error.message, environment); }
      }
    }
  }

  async function renew(project, expectedExpiry, requestedExpiry = null) {
    const record = (await list()).find(item => item.data.name === project);
    if (!record || record.data.deleting) return { status: 404, body: { error: 'Project not found.' } };
    const path = maps + '/' + record.metadata.name;
    const current = record.data.expiresAt || null;
    if (current !== expectedExpiry) return { status: 409, body: { error: 'Expiry changed. Refresh before extending again.' } };
    const selectedExpiry = Date.parse(requestedExpiry);
    if (requestedExpiry !== null &&
        (!current || !Number.isFinite(selectedExpiry) ||
          selectedExpiry <= Math.max(Date.now(), Date.parse(current)))) {
      return { status: 400, body: { error: 'Choose a future date that extends the existing expiry.' } };
    }
    const update = current
      ? { expiresAt: requestedExpiry === null ? extendMonth(current) : new Date(selectedExpiry).toISOString() }
      : newSubscription();
    const result = await catalogRequest(path, {
      metadata: { resourceVersion: record.metadata.resourceVersion },
      data: update
    }, 'PATCH');
    if (result.status === 409) return { status: 409, body: { error: 'Expiry changed. Refresh before extending again.' } };
    if (result.status !== 200) throw new Error('Could not extend the subscription.');
    return { status: 200, body: update };
  }

  async function retire(project) {
    const key = 'project-' + project;
    // Retired codes can never be claimed again, so their entries are removed outright.
    await updateCodes(data => data[key] ? { [key]: null, [data[key]]: null, ['terms-' + data[key]]: null } : true);
  }

  // Settings → Trials: every GitHub account that has used a free trial, as {userId, projects}.
  async function trialUsers() {
    const current = await catalogRequest(registry);
    if (current.status === 404) return [];
    if (current.status !== 200) throw new Error('Could not read activation codes.');
    return Object.entries(current.data.data || {}).filter(([key]) => /^trials-[1-9][0-9]{0,15}$/.test(key)).flatMap(([key, value]) => {
      try { const projects = JSON.parse(value); return Array.isArray(projects) ? [{ userId: key.slice(7), projects: projects.filter(n => typeof n === 'string') }] : []; }
      catch { return []; }
    });
  }

  // Gives a GitHub account its free trial back. `expected` is the project list the owner saw, so a
  // trial started meanwhile is never wiped. `codes` are the derived trial codes of those projects;
  // one no project holds any more (its project is gone) is removed so the same name can start again.
  async function resetTrial(userId, expected, codes = []) {
    const userKey = 'trials-' + userId;
    return updateCodes(data => {
      if (!data[userKey]) return false;
      let names; try { names = JSON.parse(data[userKey]); } catch { return false; }
      if (JSON.stringify(names) !== JSON.stringify(expected)) return false;
      const update = { [userKey]: null };
      for (const code of codes) {
        if (!/^SUB-[A-F0-9]{24}$/.test(code)) continue;
        const key = digest(code);
        if (data[key] !== undefined && !Object.entries(data).some(([k, v]) => k.startsWith('project-') && v === key))
          Object.assign(update, { [key]: null, ['terms-' + key]: null });
      }
      return update;
    });
  }

  return { list, refresh, renew, issue, terms, reserveTrial, upgradeTrial, setLimits, claim, retire, trialUsers, resetTrial };
}
