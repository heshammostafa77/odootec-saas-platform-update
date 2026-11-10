import test from 'node:test';
import assert from 'node:assert/strict';
import { selectedRelease } from '../chart/app/odoo-releases.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';

const settings = { odooImage: 'community-image', databaseInstances: 1, odooReleases: [
  { id: '18-enterprise', version: '18.0', edition: 'Enterprise', image: 'private-image',
    imagePullSecret: 'registry-pull', addonsPath: '/opt/odoo/enterprise,/opt/odoo/themes,/mnt/extra-addons',
    sharedStateConfigMap: 'project-shared-state-18' }
] };

test('legacy projects retain their Community image and unknown selections fail closed', () => {
  assert.equal(selectedRelease(settings).image, 'community-image');
  assert.throws(() => selectedRelease(settings, 'arbitrary-image'), /Choose an available/);
});

test('Enterprise production and staging use the selected image, private pull secret and compatible shared state', async () => {
  for (const source of [undefined, 'production-project']) {
    const objects = [];
    await provisionProject(async (path, object) => { objects.push(object); return { status: 201 }; },
      { owner: 'admin', provisioning: settings },
      { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', workloadDeployment: 'sample-odoo',
        record: { data: { odooRelease: '18-enterprise' } } }, 'test-key', source);
    const pod = objects.find(item => item.kind === 'Deployment').spec.template.spec;
    assert.equal(pod.containers[0].image, 'private-image');
    assert.equal(pod.initContainers[0].image, 'private-image');
    assert.equal(pod.imagePullSecrets[0].name, 'registry-pull');
    assert.equal(pod.volumes.find(v => v.name === 'module').configMap.name, 'project-shared-state-18-v2');
    assert.match(pod.initContainers[0].args[0], /-i web_enterprise,hmlab_shared_state/);
    assert.match(pod.initContainers[0].args[0], /force_storage\(\)/);
    assert.equal(pod.containers[0].env.find(e => e.name === 'HMLAB_ENVIRONMENT').value, source ? 'staging' : 'production');
    assert.equal(pod.initContainers[0].args[0].includes('neutralize_database(env.cr)'), !!source);
    const cluster = objects.find(item => item.kind === 'Cluster');
    assert.equal(cluster.spec.bootstrap.initdb.import?.source.externalCluster, source ? 'production' : undefined);
  }
});

test('Connect module selection is versioned with explicit legacy rollback and custom mapping preservation',()=>{
 assert.equal(selectedRelease(settings,'18-enterprise').sharedStateConfigMap,'project-shared-state-18-v2');
 assert.equal(selectedRelease({...settings,connectTicketVersion:1},'18-enterprise').sharedStateConfigMap,'project-shared-state-18');
 assert.equal(selectedRelease({...settings,odooReleases:[{...settings.odooReleases[0],sharedStateConfigMap:'custom-admin-module'}]},'18-enterprise').sharedStateConfigMap,'custom-admin-module');
});
