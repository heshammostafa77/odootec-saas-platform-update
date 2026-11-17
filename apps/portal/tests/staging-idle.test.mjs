import test from 'node:test';
import assert from 'node:assert/strict';
import { idleStatus, lastActivity, resumeStaging, stagingIdle, stoppedAnnotation } from '../chart/app/staging-idle.mjs';

const day = 86400000;
const now = Date.parse('2027-02-15T12:00:00Z');
const iso = ms => new Date(ms).toISOString();

function cluster({ created = now - 100 * day, annotations = {}, replicas = 1, ready = true, stage = {}, record = {} } = {}) {
  const writes = [];
  const deployment = { metadata: { name: 'shop-stg-odoo', resourceVersion: '7', generation: 2, creationTimestamp: iso(created), annotations },
    spec: { replicas }, status: ready ? { availableReplicas: replicas, updatedReplicas: replicas, observedGeneration: 2 } : {} };
  const route = name => ({ metadata: { name, resourceVersion: '1', labels: { 'hmlab.io/proxy-mode': 'nginx' } },
    spec: { rules: [{ backendRefs: [{ name: routeTarget.value, port: 80 }] }] } });
  const routeTarget = { value: annotations[stoppedAnnotation] ? 'staging-stopped' : 'shop-stg-odoo' };
  const projectRecord = { metadata: { name: 'project-shop' }, data: { name: 'shop', provisioned: 'true',
    stagingEnvironments: JSON.stringify([{ name: 'shop-stg', branch: 'STG', host: 'stg.example', configured: true, ...stage }]), ...record } };
  const kubernetes = async (path, body, method = body ? 'POST' : 'GET') => {
    if (body) {
      writes.push({ path, body, method });
      if (path.includes('/httproutes/')) routeTarget.value = body.spec.rules[0].backendRefs[0].name;
      return { status: 200, data: body };
    }
    if (path.endsWith('/deployments/shop-stg-odoo')) return { status: 200, data: deployment };
    if (path.includes('/httproutes/')) return { status: 200, data: route(path.split('/').pop()) };
    if (path.includes('labelSelector=hmlab.io%2Fproject-record')) return { status: 200, data: { items: [projectRecord] } };
    if (path.endsWith('/configmaps/project-shop')) return { status: 200, data: projectRecord };
    throw Error('Unexpected read ' + path);
  };
  return { kubernetes, writes, routeTarget };
}

const deploymentPatches = writes => writes.filter(w => w.path.endsWith('/deployments/shop-stg-odoo'));

test('activity is the newest of the fork, recorded activity and the latest build', () => {
  const deployment = { metadata: { creationTimestamp: iso(now - 200 * day), annotations: { 'hmlab.io/staging-activity': iso(now - 50 * day) } } };
  assert.equal(lastActivity(deployment, iso(now - 10 * day)), now - 10 * day);
  assert.equal(lastActivity(deployment, null), now - 50 * day);
  assert.equal(idleStatus(deployment, iso(now - 10 * day), 90).idleStopsAt, iso(now + 80 * day));
  assert.equal(idleStatus(deployment, null, 0).idleStopsAt, null);
});

test('Staging with no build for 90 days is routed to the stopped page, then scaled to zero keeping its data', async () => {
  const c = cluster();
  const idle = stagingIdle({ kubernetes: c.kubernetes, namespace: 'ns', days: 90, now: () => now,
    latestBuilds: async () => new Map([['shop-stg', iso(now - 91 * day)]]) });
  await idle.refresh();
  assert.equal(c.routeTarget.value, 'staging-stopped');
  assert.equal(deploymentPatches(c.writes).length, 0, 'scales only after the route has moved');
  await idle.refresh();
  const [stop] = deploymentPatches(c.writes);
  assert.equal(stop.body.spec.replicas, 0);
  assert.equal(stop.body.metadata.annotations[stoppedAnnotation], iso(now));
  assert.equal(stop.body.metadata.annotations['hmlab.io/staging-resume-replicas'], '1');
  assert.ok(!c.writes.some(w => w.method === 'DELETE'), 'nothing is deleted');
});

test('recent builds, builds in progress, paused subscriptions and a zero day setting keep Staging running', async () => {
  const cases = [
    [{}, iso(now - 30 * day), 90],
    [{ annotations: { 'hmlab.io/build-lock': 'build-x' } }, null, 90],
    [{ annotations: { 'hmlab.io/subscription-paused': 'true' } }, null, 90],
    [{ record: { saasSuspended: 'true' } }, null, 90],
    [{ stage: { deleting: 'true' } }, null, 90],
    [{}, null, 0]
  ];
  for (const [options, latest, days] of cases) {
    const c = cluster(options);
    const idle = stagingIdle({ kubernetes: c.kubernetes, namespace: 'ns', days, now: () => now,
      latestBuilds: async () => new Map(latest ? [['shop-stg', latest]] : []) });
    await idle.refresh(); await idle.refresh();
    assert.deepEqual(c.writes, [], JSON.stringify(options) + ' days ' + days);
  }
});

test('Resume scales back up, restarts the count and returns the route once Odoo is ready', async () => {
  const stopped = { [stoppedAnnotation]: iso(now - day), 'hmlab.io/staging-resume-replicas': '1' };
  let c = cluster({ annotations: stopped, replicas: 0 });
  assert.equal(await resumeStaging(c.kubernetes, 'ns', 'shop-stg', () => now), true);
  const [resume] = deploymentPatches(c.writes);
  assert.equal(resume.body.spec.replicas, 1);
  assert.equal(resume.body.metadata.annotations[stoppedAnnotation], null);
  assert.equal(resume.body.metadata.annotations['hmlab.io/staging-activity'], iso(now));
  assert.equal(resume.body.metadata.annotations['hmlab.io/staging-resuming'], 'true');

  c = cluster({ annotations: { 'hmlab.io/staging-resuming': 'true' }, ready: false });
  c.routeTarget.value = 'staging-stopped';
  const idle = stagingIdle({ kubernetes: c.kubernetes, namespace: 'ns', now: () => now });
  await idle.refresh();
  assert.equal(c.routeTarget.value, 'staging-stopped', 'waits for readiness');

  c = cluster({ annotations: { 'hmlab.io/staging-resuming': 'true' } });
  c.routeTarget.value = 'staging-stopped';
  const ready = stagingIdle({ kubernetes: c.kubernetes, namespace: 'ns', now: () => now });
  await ready.refresh(); await ready.refresh();
  assert.equal(c.routeTarget.value, 'shop-stg-odoo');
  assert.equal(deploymentPatches(c.writes).at(-1).body.metadata.annotations['hmlab.io/staging-resuming'], null);
});

test('Resume on a running Staging changes nothing', async () => {
  const c = cluster();
  assert.equal(await resumeStaging(c.kubernetes, 'ns', 'shop-stg', () => now), false);
  assert.deepEqual(c.writes, []);
});
