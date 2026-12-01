import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BranchReleaseError, branchReleases, branchVersion, choosableReleases, developmentRelease, mergeVersionCheck, withBranchRelease } from '../chart/app/branch-releases.mjs';
import { developmentPilot } from '../chart/app/development-instances.mjs';
import { mergeBranchCode } from '../chart/app/project-merge.mjs';
import { productionBranchPreview } from '../chart/app/production-branch.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';

const enterprise = (version, extra = {}) => ({ id: version.slice(0, 2) + '-enterprise', version, edition: 'Enterprise',
  image: 'registry.example/odoo-enterprise@sha256:' + version.slice(0, 2).repeat(32), imagePullSecret: 'registry-pull',
  addonsPath: '/opt/odoo/enterprise,/mnt/extra-addons', sharedStateConfigMap: 'project-shared-state-' + version.slice(0, 2), ...extra });
const settings = { odooImage: 'community-image', baseDomain: 'example.test', buildsEnabled: true, databaseInstances: 1,
  odooReleases: [enterprise('18.0'), enterprise('19.0'), enterprise('20.0'),
    { ...enterprise('10.0'), accounts: ['OdooTec'], platformModulesInImage: true, image: 'registry.example/odoo-platform@sha256:' + 'a'.repeat(64) }] };
const project = (extra = {}) => ({ name: 'sample', branch: 'PRD', provisioned: 'true', odooRelease: '20-enterprise', odooVersion: '20.0', odooEdition: 'Enterprise', ...extra });

test('a Development branch follows Production unless it chose another version of the same edition', () => {
  assert.deepEqual(choosableReleases(settings, project()).map(r => r.version), ['20.0', '19.0', '18.0'], 'Odoo 10 and other editions are never offered');
  assert.equal(developmentRelease(settings, project(), 'feature').own, false);
  const data = project({ branchReleases: JSON.stringify({ feature: '19-enterprise', gone: 'nope-enterprise', same: '20-enterprise' }) });
  assert.deepEqual(developmentRelease(settings, data, 'feature').release.version, '19.0');
  assert.equal(developmentRelease(settings, data, 'feature').own, true);
  assert.equal(developmentRelease(settings, data, 'gone').own, false, 'an id the catalog no longer offers falls back to Production');
  assert.equal(developmentRelease(settings, data, 'same').own, false);
  assert.equal(branchVersion(settings, data, 'feature', 'development'), '19.0');
  assert.equal(branchVersion(settings, data, 'feature', 'staging'), '20.0', 'Staging and Production keep the version of their data');
  assert.deepEqual(branchReleases({ branchReleases: '[1]' }), {});
  assert.deepEqual(branchReleases({ branchReleases: '{"a":"../x"}' }), {});
});

test('choosing a version is validated against the catalog and can be undone', () => {
  const data = project();
  const next = withBranchRelease(settings, data, 'feature', '18-enterprise');
  assert.deepEqual(JSON.parse(next), { feature: '18-enterprise' });
  assert.deepEqual(JSON.parse(withBranchRelease(settings, { ...data, branchReleases: next }, 'feature', null)), {});
  assert.deepEqual(JSON.parse(withBranchRelease(settings, { ...data, branchReleases: next }, 'feature', '20-enterprise')), {}, "Production's own release is stored as no entry");
  for (const bad of ['10-enterprise', '20-community', 'arbitrary', '']) assert.throws(() => withBranchRelease(settings, data, 'feature', bad), BranchReleaseError);
});

test('a development environment carries the branch release; one that follows Production is unchanged', () => {
  const parent = { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', record: { data: project({ branchReleases: '{"feature":"18-enterprise"}' }) } };
  const own = developmentPilot(parent, 'feature', settings);
  assert.equal(own.developmentRelease, '18-enterprise');
  assert.equal(own.record.data.odooVersion, '18.0');
  const same = developmentPilot(parent, 'other', settings);
  assert.equal(same.developmentRelease, undefined);
  assert.equal(same.record.data.odooVersion, '20.0');
});

test('a Development instance of another version uses that release image, pull secret and shared state, not Production\'s Deployment', async () => {
  const objects = [], reads = [];
  const parent = { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', record: { data: project({ branchReleases: '{"feature":"18-enterprise"}' }) } };
  const target = developmentPilot(parent, 'feature', settings);
  await provisionProject(async (path, object) => { if (!object) { reads.push(path); return { status: 404 }; } objects.push(object); return { status: 201 }; },
    { owner: 'admin', provisioning: settings }, target, 'key', 'sample', null, { development: true });
  assert.deepEqual(reads, [], 'Production\'s Deployment is not read');
  const pod = objects.find(item => item.kind === 'Deployment').spec.template.spec;
  assert.match(pod.containers[0].image, /odoo-enterprise@sha256:1818/);
  assert.equal(pod.imagePullSecrets[0].name, 'registry-pull');
  assert.equal(pod.volumes.find(v => v.name === 'module').configMap.name, 'project-shared-state-18-v2');
});

test('merges into Staging or Production need one Odoo version; Development to Development only warns', () => {
  const data = project({ branchReleases: '{"feature":"19.0-x","old":"18-enterprise","other":"19-enterprise"}' });
  assert.deepEqual(mergeVersionCheck(settings, data, { source: 'plain', sourceType: 'development', target: 'PRD', targetType: 'production' }), {});
  assert.match(mergeVersionCheck(settings, data, { source: 'old', sourceType: 'development', target: 'PRD', targetType: 'production' }).error,
    /old runs Odoo 18\.0 but Production runs Odoo 20\.0\. Set old to Odoo 20\.0/);
  assert.match(mergeVersionCheck(settings, data, { source: 'old', sourceType: 'development', target: 'STG', targetType: 'staging' }).error, /Staging STG runs Odoo 20\.0/);
  assert.match(mergeVersionCheck(settings, data, { source: 'old', sourceType: 'development', target: 'other', targetType: 'development' }).warning, /18\.0.*19\.0/);
  assert.deepEqual(mergeVersionCheck(settings, data, { source: 'STG', sourceType: 'staging', target: 'PRD', targetType: 'production' }), {});
});

test('the merge and Make Production gates refuse another version before reading GitHub', async () => {
  const data = project({ branchReleases: '{"old":"18-enterprise"}', fullName: 'owner/sample', repositoryId: '1' });
  const pilot = { project: 'sample', workloadDeployment: 'sample-odoo', workloadNamespace: 'test', record: { data } };
  const never = async () => { throw new Error('must not be reached'); };
  await assert.rejects(mergeBranchCode({ provisioning: settings, pilot, source: 'old', target: 'PRD', stages: [], expired: () => false,
    kubernetes: never, apiRequest: never, installationToken: never }), /old runs Odoo 18\.0 but Production runs Odoo 20\.0/);
  await assert.rejects(productionBranchPreview({ provisioning: settings, pilot, target: 'old', stages: [], expired: () => false,
    kubernetes: never, apiRequest: never, installationToken: never }), /old runs Odoo 18\.0 but Production runs Odoo 20\.0.*upgrade, not a branch change/);
});

test('the portal wires the version into builds, settings, branch creation and deletion cleanup', () => {
  const read = name => readFileSync(new URL('../chart/app/' + name, import.meta.url), 'utf8');
  const builds = read('builds.mjs'), github = read('github.mjs');
  assert.match(builds, /version: branchVersion\(settings, pilot\.record\.data, branch, development \? 'development' : 'production'\)/);
  assert.match(builds, /developmentRelease\(settings, environment\.record\.data, state\.branch\)/);
  assert.match(github, /url\.searchParams\.has\('branchRelease'\)/);
  assert.match(github, /Only Development branches can choose another Odoo version/);
  assert.match(github, /createDevelopmentBranch\(pilot, url\.searchParams\.get\('source'\) \|\| '', branch, url\.searchParams\.get\('release'\) \|\| 'inherit'\)/);
  assert.match(github, /branchReleases:withBranchRelease\(config\.provisioning,latest\.data\.data,branch,null\)/, 'deleted branches lose their version');
});
