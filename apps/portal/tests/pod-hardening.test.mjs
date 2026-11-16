import test from 'node:test';
import assert from 'node:assert/strict';
import { hardenOdooPod, nginxContainerSecurity, odooContainerSecurity } from '../chart/app/pod-hardening.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';

const hardened = security => security.runAsNonRoot === true && security.allowPrivilegeEscalation === false &&
  JSON.stringify(security.capabilities.drop) === '["ALL"]';

test('Odoo-image containers run as uid 100 and nginx as 101, non-root, without capabilities', () => {
  const spec = hardenOdooPod({
    securityContext: { fsGroup: 26 },
    initContainers: [{ name: 'source', securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'], add: ['CHOWN'] } } }],
    containers: [{ name: 'odoo', securityContext: { allowPrivilegeEscalation: false } }, { name: 'gateway' }, { name: 'unknown' }]
  });
  assert.deepEqual(spec.securityContext, { fsGroup: 26, seccompProfile: { type: 'RuntimeDefault' } });
  for (const container of [spec.initContainers[0], spec.containers[0]]) {
    assert.ok(hardened(container.securityContext), container.name);
    assert.equal(container.securityContext.runAsUser, 100);
    assert.equal(container.securityContext.runAsGroup, 101);
  }
  assert.deepEqual(spec.initContainers[0].securityContext.capabilities, { drop: ['ALL'] });
  assert.equal(spec.containers[1].securityContext.runAsUser, 101);
  assert.ok(hardened(spec.containers[1].securityContext));
  assert.equal(spec.containers[2].securityContext, undefined);
  assert.ok(Object.isFrozen(odooContainerSecurity) && Object.isFrozen(nginxContainerSecurity));
});

test('new project Deployments are hardened in both proxy modes, including the legacy init container', async () => {
  for (const proxyMode of ['nginx', 'envoy-only']) {
    const objects = [];
    await provisionProject(async (_path, object) => { objects.push(object); return { status: 201 }; },
      { owner: 'admin', provisioning: { odooImage: 'odoo:20', nginxImage: 'nginx-unprivileged', databaseInstances: 1 } },
      { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', workloadDeployment: 'sample-odoo',
        record: { data: { odooRelease: '20-community', proxyMode } } }, 'key');
    const pod = objects.find(object => object.kind === 'Deployment').spec.template.spec;
    assert.equal(pod.securityContext.seccompProfile.type, 'RuntimeDefault');
    for (const container of [...(pod.initContainers || []), ...pod.containers]) assert.ok(hardened(container.securityContext), proxyMode + ' ' + container.name);
    assert.equal(pod.containers.find(c => c.name === 'odoo').securityContext.runAsUser, 100);
    const gateway = pod.containers.find(c => c.name === 'gateway');
    assert.equal(gateway ? gateway.securityContext.runAsUser : 'none', proxyMode === 'nginx' ? 101 : 'none');
  }
});
