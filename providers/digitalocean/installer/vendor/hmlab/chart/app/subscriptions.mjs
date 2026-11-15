import { createHash, randomBytes } from 'node:crypto';

export function extendMonth(timestamp, now = Date.now()) {
  const date = new Date(Math.max(Date.parse(timestamp) || 0, now));
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

const generateCode = () => 'SUB-' + randomBytes(12).toString('hex').toUpperCase();

export const newSubscription = () => ({
  subscriptionCode: generateCode(),
  expiresAt: extendMonth()
});

export const expired = data => Boolean(data?.expiresAt && Date.parse(data.expiresAt) <= Date.now());
export const pausedAnnotation = 'hmlab.io/subscription-paused';

export function stagingEnvironments(data) {
  const custom = JSON.parse(data.stagingEnvironments || '[]');
  if (!data.stagingName || !data.stagingBranch || !data.stagingHost) return custom;
  return [{ name: data.stagingName, branch: data.stagingBranch, host: data.stagingHost,
    configured: true, legacy: true }, ...custom];
}

export function subscriptions(config, kubernetes) {
  const namespace = config.provisioning?.namespace;
  if (!namespace) return null;
  const maps = '/api/v1/namespaces/' + namespace + '/configmaps';
  const deployments = '/apis/apps/v1/namespaces/' + namespace + '/deployments';
  const routes = '/apis/gateway.networking.k8s.io/v1/namespaces/' + namespace + '/httproutes';

  async function routeTo(name, suspended) {
    const path = routes + '/' + name;
    const route = await kubernetes(path);
    if (route.status !== 200) throw new Error('Could not read the project route.');
    const target = suspended ? 'subscription-expired' : name;
    const previous = suspended ? name : 'subscription-expired';
    let changed = false;
    const rules = route.data.spec.rules.map(rule => {
      if (!rule.backendRefs?.some(ref => ref.name === previous)) return rule;
      changed = true;
      return { ...rule, backendRefs: rule.backendRefs.map(ref =>
        ref.name === previous ? { ...ref, name: target } : ref) };
    });
    if (!changed) return true;
    const result = await kubernetes(path, {
      metadata: { resourceVersion: route.data.metadata.resourceVersion },
      spec: { rules }
    }, 'PATCH');
    if (![200, 409].includes(result.status)) throw new Error('Could not update the project route.');
    return false;
  }

  const registry = maps + '/subscription-activation-codes';
  const digest = code => 'code-' + createHash('sha256').update(code).digest('hex');

  async function updateCodes(change, initialize = false) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const current = await kubernetes(registry);
      if (current.status === 404 && initialize) {
        const created = await kubernetes(maps, {
          apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'subscription-activation-codes' }
        });
        if (![201, 409].includes(created.status)) throw new Error('Could not create the activation registry.');
        continue;
      }
      if (current.status === 404) return false;
      if (current.status !== 200) throw new Error('Could not read activation codes.');
      const update = change(current.data.data || {});
      if (!update || update === true) return Boolean(update);
      const result = await kubernetes(registry, {
        metadata: { resourceVersion: current.data.metadata.resourceVersion },
        data: update
      }, 'PATCH');
      if (result.status === 200) return true;
      if (result.status !== 409) throw new Error('Could not save the activation code.');
    }
    throw new Error('Activation codes are busy. Please retry.');
  }

  async function issue() {
    const code = generateCode();
    if (!await updateCodes(data => !data[digest(code)] && { [digest(code)]: 'unused' }, true)) {
      throw new Error('Could not generate a unique activation code. Please retry.');
    }
    return code;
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

  async function list() {
    const result = await kubernetes(maps + '?labelSelector=hmlab.io%2Fproject-record%3Dtrue');
    if (result.status !== 200) throw new Error('Could not read subscription records.');
    return result.data.items.filter(record => record.data.provisioned);
  }

  async function reconcile(record, environment) {
    const name = environment + '-odoo';
    const path = deployments + '/' + name;
    const live = await kubernetes(path);
    if (live.status !== 200) throw new Error('Could not read the subscription workload.');
    const current = await kubernetes(maps + '/' + record.metadata.name);
    if (current.status !== 200) throw new Error('Could not confirm the subscription expiry.');
    if (current.data.data.deleting) return;
    const workload = live.data;
    if (workload.metadata.annotations?.['hmlab.io/build-lock']) return;
    const paused = workload.metadata.annotations?.[pausedAnnotation] === 'true';
    const shouldPause = expired(current.data.data);
    if (shouldPause && !await routeTo(name, true)) return;
    if (!shouldPause && !paused) {
      if (workload.status?.availableReplicas || !workload.spec.template.metadata.annotations?.['hmlab.io/git-revision']) {
        await routeTo(name, false);
      }
      return;
    }
    if (paused === shouldPause || (shouldPause && !workload.spec.replicas)) return;
    const result = await kubernetes(path, {
      metadata: { resourceVersion: workload.metadata.resourceVersion,
        annotations: { [pausedAnnotation]: shouldPause ? 'true' : null } },
      spec: { replicas: shouldPause ? 0 : 1 }
    }, 'PATCH');
    if (![200, 409].includes(result.status)) throw new Error('Could not update the subscription workload.');
  }

  async function refresh() {
    for (const record of (await list()).filter(item => item.data.subscriptionCode && !item.data.deleting)) {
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
    const result = await kubernetes(path, {
      metadata: { resourceVersion: record.metadata.resourceVersion },
      data: update
    }, 'PATCH');
    if (result.status === 409) return { status: 409, body: { error: 'Expiry changed. Refresh before extending again.' } };
    if (result.status !== 200) throw new Error('Could not extend the subscription.');
    return { status: 200, body: update };
  }

  async function retire(project) {
    const key = 'project-' + project;
    await updateCodes(data => data[key] ? { [key]: null, [data[key]]: 'retired' } : true);
  }

  return { list, refresh, renew, issue, claim, retire };
}
