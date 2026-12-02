import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { upgradeBlocked, upgradeCandidates, upgradeReadiness, upgradeTargets } from '../chart/app/project-upgrade.mjs';

const rel = (version, edition = 'Enterprise', extra = {}) => ({ id: version.slice(0, 2) + '-' + edition.toLowerCase(), version, edition, image: 'registry.example/odoo@sha256:' + version.slice(0, 2).repeat(32), ...extra });
const settings = { odooImage: 'community-image', odooReleases: [rel('18.0'), rel('19.0'), rel('20.0'), { ...rel('10.0'), accounts: ['OdooTec'], platformModulesInImage: true, image: 'registry.example/p@sha256:' + 'a'.repeat(64) }] };
const data = (extra = {}) => ({ name: 'sample', branch: 'PRD', provisioned: 'true', odooRelease: '18-enterprise', odooVersion: '18.0', odooEdition: 'Enterprise', ...extra });
const sha = 'c'.repeat(40);

test('targets are newer releases of the same edition, nearest first, never Odoo 10', () => {
  assert.deepEqual(upgradeTargets(settings, data()).map(r => r.version), ['19.0', '20.0']);
  assert.deepEqual(upgradeTargets(settings, data({ odooRelease: '20-enterprise', odooVersion: '20.0' })), []);
  assert.deepEqual(upgradeTargets(settings, data({ odooEdition: 'Community', odooRelease: '20-community', odooVersion: '20.0' })), []);
});

test('SaaS, demo, unprovisioned and Odoo 10 projects have no upgrade path here', () => {
  for (const extra of [{ saasOrderId: 'o1' }, { saasDemo: 'true' }, { provisioned: '' }, { deleting: 'true' }, { odooVersion: '10.0' }])
    assert.ok(upgradeBlocked(data(extra)), JSON.stringify(extra));
  assert.equal(upgradeBlocked(data()), '');
  assert.equal(upgradeReadiness({ provisioning: settings, data: data({ saasOrderId: 'o1' }) }).eligible, false);
});

test('readiness lists the branches on a newer version with the state of their latest checks, and the newest backup', () => {
  const d = data({ branchReleases: JSON.stringify({ next: '19-enterprise', same: '18-enterprise', far: '20-enterprise' }) });
  assert.deepEqual(upgradeCandidates(settings, d).sort(), ['far', 'next']);
  const now = Date.parse('2026-12-01T12:00:00Z');
  const result = upgradeReadiness({ provisioning: settings, data: d, now,
    heads: { next: sha, far: 'd'.repeat(40) },
    builds: { next: [{ sha, branch: 'next', phase: 'succeeded', development: true, version: '19.0' }], far: [{ sha: 'e'.repeat(40), branch: 'far', phase: 'succeeded', development: true, version: '20.0' }] },
    backups: [{ id: 'old', status: 'completed', createdAt: '2026-11-30T12:00:00Z' }, { id: 'new', status: 'completed', createdAt: '2026-12-01T06:00:00Z', type: 'manual', size: 5 }, { id: 'bad', status: 'failed', createdAt: '2026-12-01T11:00:00Z' }] });
  assert.equal(result.eligible, true);
  assert.deepEqual(result.targets.map(t => t.version), ['19.0', '20.0']);
  assert.deepEqual(result.targets[0].branches, [{ branch: 'next', sha, checksPassed: true }]);
  assert.deepEqual(result.targets[1].branches, [{ branch: 'far', sha: 'd'.repeat(40), checksPassed: false }], 'checks passed on another commit do not count');
  assert.equal(result.backup.id, 'new');
  assert.equal(result.backup.ageHours, 6);
  assert.equal(result.communityNote, false);
  // A pass from before the branch moved to the newer version does not count (2026-12-02, DEV-UPGRADE 19.0 → 20.0).
  const before = upgradeReadiness({ provisioning: settings, data: d, now, heads: { next: sha },
    builds: { next: [{ sha, branch: 'next', phase: 'succeeded', development: true, version: '18.0' }] } });
  assert.equal(before.targets[0].branches[0].checksPassed, false);
});

test('the route is administrator-only, read-only and shipped with the portal', () => {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const github = read('../chart/app/github.mjs');
  assert.match(github, /path === '\/api\/project-upgrade' && req\.method === 'GET'/);
  assert.match(github, /Only project administrators can see the upgrade readiness/);
  assert.match(github, /'\/api\/project-production-branch', '\/api\/project-upgrade'/);
  assert.match(read('../chart/templates/setup.yaml'), /project-upgrade\.mjs/);
});

import { branchVersion, mergeVersionCheck, stageRelease } from '../chart/app/branch-releases.mjs';
import { rehearsalGate } from '../chart/app/project-upgrade.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';

const stageData = () => data({ stagingEnvironments: JSON.stringify([{ name: 'sample-stg-1', branch: 'upgrade-19-0', rehearsal: true, release: '19-enterprise', configured: true },
  { name: 'sample-stg-2', branch: 'STG', configured: true }]) , branchReleases: JSON.stringify({ next: '19-enterprise' }) });

test('a rehearsal Staging runs its own newer release; other Staging environments keep Production\'s', () => {
  const d = stageData();
  assert.equal(stageRelease(settings, d, JSON.parse(d.stagingEnvironments)[0]).version, '19.0');
  assert.equal(stageRelease(settings, d, JSON.parse(d.stagingEnvironments)[1]), null);
  assert.equal(stageRelease(settings, d, { rehearsal: true, release: '18-enterprise' }), null, 'not newer than Production');
  assert.equal(stageRelease(settings, d, { rehearsal: true, release: '10-enterprise' }), null);
  assert.equal(branchVersion(settings, d, 'upgrade-19-0', 'staging'), '19.0');
  assert.equal(branchVersion(settings, d, 'STG', 'staging'), '18.0');
  assert.match(mergeVersionCheck(settings, d, { source: 'upgrade-19-0', sourceType: 'staging', target: 'PRD', targetType: 'production' }).error, /upgrade-19-0 runs Odoo 19\.0 but Production runs Odoo 18\.0/);
});

test('the rehearsal gate needs a newer-version branch with passed checks and allows one rehearsal', () => {
  const d = data({ branchReleases: JSON.stringify({ next: '19-enterprise', same: '18-enterprise' }) });
  const ok = [{ sha, branch: 'next', phase: 'succeeded', development: true, version: '19.0' }];
  assert.equal(rehearsalGate({ provisioning: settings, data: d, source: 'next', head: sha, builds: ok }).release.version, '19.0');
  assert.match(rehearsalGate({ provisioning: settings, data: d, source: 'same', head: sha, builds: ok }).error, /newer Odoo version/);
  assert.match(rehearsalGate({ provisioning: settings, data: d, source: 'next', head: 'd'.repeat(40), builds: ok }).error, /checks must pass/);
  assert.match(rehearsalGate({ provisioning: settings, data: d, source: 'next', head: sha, builds: [{ ...ok[0], version: '18.0' }] }).error, /checks must pass on Odoo 19\.0.*Rebuild/);
  assert.match(rehearsalGate({ provisioning: settings, data: d, source: 'next', head: sha, builds: ok, stages: [{ rehearsal: true }] }).error, /already has an upgrade rehearsal/);
  assert.match(rehearsalGate({ provisioning: settings, data: { ...d, saasOrderId: 'o' }, source: 'next', head: sha, builds: ok }).error, /SaaS/);
});

test('a rehearsal Staging is created empty on the target release: no Production import, no Production policy, no Production Deployment read', async () => {
  const objects = [], reads = [];
  const d = stageData();
  const parent = { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', workloadDeployment: 'sample-odoo', record: { data: d } };
  const run = async stagingRehearsal => {
    objects.length = 0; reads.length = 0;
    await provisionProject(async (path, object) => { if (!object) { reads.push(path); return stagingRehearsal ? { status: 404 } : { status: 200, data: { spec: { template: { metadata: { annotations: {} }, spec: { containers: [{ name: 'odoo', image: 'prod-image', args: ['--addons-path=/mnt/extra-addons'] }], volumes: [{ name: 'module', configMap: { name: 'project-shared-state-18-v2' } }] } } } } }; } objects.push(object); return { status: 201 }; },
      { owner: 'admin', provisioning: { ...settings, baseDomain: 'example.test', buildsEnabled: true, databaseInstances: 1 } },
      { ...parent, project: 'sample-stg-1', stateName: 'project-sample-stg-1', parentStateName: 'project-sample', workloadDeployment: 'sample-stg-1-odoo',
        ...(stagingRehearsal && { stagingRehearsal: '19-enterprise' }),
        record: { data: { ...d, odooRelease: stagingRehearsal ? '19-enterprise' : '18-enterprise', odooVersion: stagingRehearsal ? '19.0' : '18.0' } } }, 'key', 'sample');
  };
  await run(true);
  const cluster = objects.find(o => o.kind === 'Cluster');
  assert.equal(cluster.spec.bootstrap.initdb.import, undefined);
  assert.equal(cluster.spec.externalClusters, undefined);
  assert.deepEqual(reads, [], 'Production\'s Deployment is not read');
  assert.ok(!objects.some(o => o.kind === 'NetworkPolicy' && /import/.test(o.metadata?.name || '')), 'no policy to reach Production\'s database');
  assert.match(objects.find(o => o.kind === 'Deployment').spec.template.spec.containers[0].image, /odoo@sha256:1919/);
  await run(false);
  assert.ok(objects.find(o => o.kind === 'Cluster').spec.bootstrap.initdb.import, 'an ordinary Staging still clones Production');
});

test('the rehearsal route, fork and build wiring never copy Production data', () => {
  const read = name => readFileSync(new URL('../chart/app/' + name, import.meta.url), 'utf8');
  const github = read('github.mjs'), builds = read('builds.mjs');
  assert.match(github, /path === '\/api\/project-upgrade-rehearsal' && req\.method === 'POST'/);
  assert.match(github, /'\/api\/project-upgrade', '\/api\/project-upgrade-rehearsal'/);
  assert.match(github, /forkStaging\(current, source, branch, \{ rehearsal: \{ release: gate\.release\.id \} \}\)/);
  assert.match(github, /if \(!rehearsal && \(deployment\.data\?\.metadata/);
  assert.match(builds, /!state\.development && state\.environment !== state\.project && !environment\.stagingRehearsal/);
  assert.match(builds, /environment\.stagingRehearsal\)\) delete state\.freshData/);
  assert.match(builds, /!pilot\.stagingRehearsal && \(options\.freshData/);
});
