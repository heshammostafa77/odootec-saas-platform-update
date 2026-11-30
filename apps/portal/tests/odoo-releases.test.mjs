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
    // Short smart-shutdown wait so restarts take ~30 s instead of ~3.5 min (production and staging).
    assert.equal(cluster.spec.smartShutdownTimeout, 15);
  }
});

test('Connect module selection is versioned with explicit legacy rollback and custom mapping preservation',()=>{
 assert.equal(selectedRelease(settings,'18-enterprise').sharedStateConfigMap,'project-shared-state-18-v2');
 assert.equal(selectedRelease({...settings,connectTicketVersion:1},'18-enterprise').sharedStateConfigMap,'project-shared-state-18');
 assert.equal(selectedRelease({...settings,odooReleases:[{...settings.odooReleases[0],sharedStateConfigMap:'custom-admin-module'}]},'18-enterprise').sharedStateConfigMap,'custom-admin-module');
});

test('build-worker projects can boot from a pinned bundled image without a starter addon or module mount', async () => {
  const image = 'registry.example/odoo@sha256:' + 'a'.repeat(64);
  const release = { id: '20-community', version: '20.0', edition: 'Community',
    image, platformModulesInImage: true };
  const provisioning = { ...settings, buildsEnabled: true, odooReleases: [release] };
  const objects = [];
  await provisionProject(async (_path, object) => { objects.push(object); return { status: 201 }; },
    { owner: 'admin', provisioning },
    { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', workloadDeployment: 'sample-odoo' },
    'test-key');
  const deployment = objects.find(item => item.kind === 'Deployment');
  const pod = deployment.spec.template.spec;
  assert.equal(deployment.spec.replicas, 0);
  assert.equal(pod.initContainers, undefined);
  assert.equal(pod.containers[0].image, image);
  assert.ok(pod.containers[0].args.includes('--addons-path=/opt/hmlab/addons,/mnt/extra-addons'));
  assert.ok(!pod.volumes.some(volume => ['module', 'custom-addon'].includes(volume.name)));
  assert.throws(() => selectedRelease({ odooReleases: [{ ...release, image: 'registry.example/odoo:latest' }] }),
    /pinned by digest/);
});

test('Staging forks keep the running Production runtime when catalog defaults change', async () => {
  const liveImage = 'registry.example/odoo@sha256:' + 'b'.repeat(64);
  const sourcePod = {
    containers: [{ name: 'odoo', image: liveImage, args: ['--addons-path=/mnt/extra-addons,/mnt/project-addons'] }],
    volumes: [{ name: 'module', configMap: { name: 'project-shared-state-v2' } }],
    imagePullSecrets: [{ name: 'existing-pull' }]
  };
  const objects = [];
  await provisionProject(async (path, object) => {
    if (path.endsWith('/deployments/source-odoo')) return { status: 200, data: { spec: { template: { spec: sourcePod } } } };
    objects.push(object);
    return { status: 201 };
  }, { owner: 'admin', provisioning: { ...settings, buildsEnabled: true } },
  { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', workloadDeployment: 'sample-odoo' },
  'test-key', 'source');
  const pod = objects.find(item => item.kind === 'Deployment').spec.template.spec;
  assert.equal(pod.containers[0].image, liveImage);
  assert.ok(pod.containers[0].args.includes('--addons-path=/mnt/extra-addons'));
  assert.equal(pod.volumes.find(volume => volume.name === 'module').configMap.name, 'project-shared-state-v2');
  assert.deepEqual(pod.imagePullSecrets, sourcePod.imagePullSecrets);
});

test('a SaaS package pin follows its release image; unknown and restricted releases keep the stored one', async () => {
  const { withCurrentImage } = await import('../chart/app/odoo-releases.mjs');
  const image = c => 'registry.example/odoo-platform@sha256:' + c.repeat(64);
  const settings = { odooImage: image('a'), odooReleases: [
    { id: '20-enterprise', version: '20.0', edition: 'Enterprise', image: image('b') },
    { id: '10-enterprise', version: '10.0', edition: 'Enterprise', image: image('e'), platformModulesInImage: true, accounts: ['OdooTec'] }] };
  const pin = { repository: 'owner/kit', revision: 'f'.repeat(40), odooRelease: '20-enterprise', image: image('c') };
  assert.deepEqual(withCurrentImage(settings, pin), { ...pin, image: image('b') });
  assert.equal(pin.image, image('c'));
  const current = { ...pin, image: image('b') };
  assert.equal(withCurrentImage(settings, current), current);
  for (const odooRelease of ['18-enterprise', '10-enterprise']) {
    const other = { ...pin, odooRelease };
    assert.equal(withCurrentImage(settings, other), other);
  }
  assert.equal(withCurrentImage(settings, undefined), undefined);
  assert.equal(withCurrentImage(settings, null), null);
});
