import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseAllowed, releaseCatalog, restrictedRelease, selectedRelease } from '../chart/app/odoo-releases.mjs';
import { odooRuntime } from '../chart/app/odoo-runtime.mjs';
import { hardenOdooPod } from '../chart/app/pod-hardening.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';
import { shellCommand } from '../chart/app/project-shell.mjs';
import { projectImports } from '../chart/app/project-imports.mjs';

const image = 'registry.example/odoo-platform@sha256:' + 'b'.repeat(64);
const odoo10 = { id: '10-enterprise', version: '10.0', edition: 'Enterprise', image, imagePullSecret: 'registry-pull',
  addonsPath: '/opt/odoo/enterprise,/opt/odoo/themes,/usr/lib/python2.7/dist-packages/odoo/addons',
  platformModulesInImage: true, accounts: ['OdooTec'] };
const settings = { odooImage: 'community-image', databaseInstances: 1, buildsEnabled: true, odooReleases: [odoo10] };

test('Odoo 10 must be restricted to accounts and carry its platform module in the image', () => {
  assert.equal(selectedRelease(settings, '10-enterprise').addonsPath.split(',')[0], '/opt/hmlab/addons');
  assert.throws(() => releaseCatalog({ odooReleases: [{ ...odoo10, accounts: undefined }] }), /restricted to accounts/);
  assert.throws(() => releaseCatalog({ odooReleases: [{ ...odoo10, accounts: [] }] }), /non-empty list/);
  assert.throws(() => releaseCatalog({ odooReleases: [{ ...odoo10, accounts: ['bad name!'] }] }), /non-empty list/);
  assert.throws(() => releaseCatalog({ odooReleases: [{ ...odoo10, platformModulesInImage: false }] }), /platform module in the image/);
});

test('a restricted release is allowed only to the owner for repositories on its accounts', () => {
  const release = selectedRelease(settings, '10-enterprise');
  assert.equal(restrictedRelease(release), true);
  assert.equal(releaseAllowed(release, { account: 'odootec' }), true);
  assert.equal(releaseAllowed(release, { account: 'OdooTec', creator: true }), false);
  assert.equal(releaseAllowed(release, { account: 'heshammostafa07' }), false);
  assert.equal(releaseAllowed(release, {}), false);
  const community = selectedRelease(settings, '20-community');
  assert.equal(restrictedRelease(community), false);
  assert.equal(releaseAllowed(community, { account: 'anyone', creator: true }), true);
});

test('the runtime profile maps Odoo 10 to Python 2, its own runners, user and command line', () => {
  assert.deepEqual({ ...odooRuntime('10.0') }, { legacy: true, python: 'python', buildRunner: 'runner10.py',
    importRunner: 'import10.py', uid: 105, gid: 109, noHttp: '--no-xmlrpc', httpInterface: '--xmlrpc-interface' });
  for (const version of ['18.0', '19.0', '20.0', undefined]) {
    const runtime = odooRuntime(version);
    assert.equal(runtime.legacy, false);
    assert.equal(runtime.python, 'python3');
    assert.equal(runtime.uid, 100);
  }
});

test('pod hardening pins the odoo user of the project version', () => {
  const spec = () => ({ containers: [{ name: 'odoo' }, { name: 'gateway' }], initContainers: [{ name: 'source' }] });
  const legacy = hardenOdooPod(spec(), '10.0');
  for (const container of [legacy.containers[0], legacy.initContainers[0]]) {
    assert.equal(container.securityContext.runAsUser, 105);
    assert.equal(container.securityContext.runAsGroup, 109);
  }
  assert.equal(legacy.containers[1].securityContext.runAsUser, 101);
  assert.equal(hardenOdooPod(spec()).containers[0].securityContext.runAsUser, 100);
  assert.equal(hardenOdooPod(spec(), '20.0').containers[0].securityContext.runAsUser, 100);
});

test('Odoo 10 projects are provisioned for push builds with the Odoo 10 user and command line', async () => {
  for (const proxy of ['nginx', 'envoy-only']) {
    const objects = [];
    await provisionProject(async (_path, object) => { objects.push(object); return { status: 201 }; },
      { owner: 'admin', provisioning: { ...settings, proxy: { mode: proxy } } },
      { project: 'legacy', stateName: 'project-legacy', workloadNamespace: 'test', workloadDeployment: 'legacy-odoo',
        record: { data: { odooRelease: '10-enterprise', odooVersion: '10.0', proxyMode: proxy } } }, 'test-key');
    const deployment = objects.find(item => item.kind === 'Deployment');
    const odoo = deployment.spec.template.spec.containers.find(c => c.name === 'odoo');
    assert.equal(odoo.image, image);
    assert.equal(odoo.securityContext.runAsUser, 105);
    assert.ok(odoo.args.includes('--load=base,web,hmlab_shared_state'));
    assert.ok(odoo.args.some(arg => arg.startsWith('--addons-path=/opt/hmlab/addons,')));
    assert.equal(odoo.args.includes('--xmlrpc-interface=0.0.0.0'), proxy === 'envoy-only');
    assert.equal(odoo.args.some(arg => arg.startsWith('--http-interface')), false);
    // Security review N3 (audit run 10 note): the entrypoint leaves --db_password out only when PGPASSWORD is set.
    const password = odoo.env.find(entry => entry.name === 'PASSWORD');
    const pgpassword = odoo.env.find(entry => entry.name === 'PGPASSWORD');
    assert.ok(password?.valueFrom?.secretKeyRef, 'PASSWORD comes from the database Secret');
    assert.deepEqual(pgpassword?.valueFrom, password.valueFrom);
    assert.equal(odoo.args.some(arg => arg.startsWith('--db_password') || arg === '-w'), false);
  }
  await assert.rejects(provisionProject(async () => ({ status: 201 }),
    { owner: 'admin', provisioning: { ...settings, buildsEnabled: false } },
    { project: 'legacy', stateName: 'project-legacy', workloadNamespace: 'test', workloadDeployment: 'legacy-odoo',
      record: { data: { odooRelease: '10-enterprise', odooVersion: '10.0' } } }, 'test-key'), /need push builds/);
});

test('the Shell uses the Odoo 10 command line for odoo-bin shell', () => {
  const legacy = shellCommand({ project: 'legacy', branch: 'PRD', production: true, version: '10.0', addons: '/mnt/project-addons' })[2];
  assert.ok(legacy.includes('odoo shell -d "${HMLAB_DATABASE:-odoo}" --no-xmlrpc'));
  const current = shellCommand({ project: 'p', branch: 'PRD', production: true, version: '20.0', addons: '/mnt/project-addons' })[2];
  assert.ok(current.includes('odoo shell -d "${HMLAB_DATABASE:-odoo}" --no-http'));
});

test('Odoo 10 imports run validate and connect with the Python 2 runner and every other step unchanged', async () => {
  for (const [phase, type] of [['queued', 'validate'], ['applying', 'apply']]) {
    for (const version of ['10.0', '20.0']) {
      const state = { id: 'import-odoo10-test', project: 'legacy', environment: 'legacy', branch: 'PRD', phase, version,
        prefix: 'imports/legacy/test', report: { sha256: 'a'.repeat(64) }, previous: { replicas: 1, template: { spec: { volumes: [], containers: [
          { name: 'odoo', image, env: [], volumeMounts: [], args: [] }] } } } };
      const writes = [];
      const kubernetes = async (path, body, method) => {
        if (body) { writes.push(body); return { status: method === 'POST' ? 201 : 200, data: body }; }
        if (path.includes('/configmaps?')) return { status: 200, data: { items: [{ metadata: { resourceVersion: '1' }, data: { state: JSON.stringify(state) } }] } };
        if (path.includes('/deployments/')) return { status: 200, data: { metadata: {} } };
        if (path.includes('/clusters/')) return { status: 200, data: { spec: { imageName: 'synthetic-postgres' } } };
        if (path.includes('/pods?')) return { status: 200, data: { items: [] } };
        if (path.includes('/jobs/')) return { status: 200, data: { status: { active: 1 } } };
        throw Error('Unexpected request ' + path);
      };
      const api = projectImports({ kubernetes, config: { provisioning: { namespace: 'projects', backups: { enabled: true, prefix: 'backups' } } },
        store: {}, resolve: async () => ({ project: 'legacy', record: { data: { provisioned: 'true', odooVersion: version } } }), hasBuild: async () => false });
      await api.reconcile();
      const pod = writes.find(write => write.kind === 'Job').spec.template.spec;
      const containers = [...(pod.initContainers || []), ...pod.containers];
      for (const container of containers.filter(c => c.command?.[1]?.startsWith('/import-runner/'))) {
        const odooStep = ['validate', 'connect'].includes(container.command[2]);
        const legacy = odooStep && version === '10.0';
        assert.deepEqual(container.command.slice(0, 2), legacy ? ['python', '/import-runner/import10.py'] : ['python3', '/import-runner/import.py'],
          version + ' ' + container.command[2]);
      }
      assert.ok(containers.some(c => c.command?.[2] === (type === 'validate' ? 'validate' : 'connect')));
    }
  }
});
