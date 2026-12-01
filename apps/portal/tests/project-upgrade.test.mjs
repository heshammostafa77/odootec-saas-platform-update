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
    builds: { next: [{ sha, branch: 'next', phase: 'succeeded', development: true }], far: [{ sha: 'e'.repeat(40), branch: 'far', phase: 'succeeded', development: true }] },
    backups: [{ id: 'old', status: 'completed', createdAt: '2026-11-30T12:00:00Z' }, { id: 'new', status: 'completed', createdAt: '2026-12-01T06:00:00Z', type: 'manual', size: 5 }, { id: 'bad', status: 'failed', createdAt: '2026-12-01T11:00:00Z' }] });
  assert.equal(result.eligible, true);
  assert.deepEqual(result.targets.map(t => t.version), ['19.0', '20.0']);
  assert.deepEqual(result.targets[0].branches, [{ branch: 'next', sha, checksPassed: true }]);
  assert.deepEqual(result.targets[1].branches, [{ branch: 'far', sha: 'd'.repeat(40), checksPassed: false }], 'checks passed on another commit do not count');
  assert.equal(result.backup.id, 'new');
  assert.equal(result.backup.ageHours, 6);
  assert.equal(result.communityNote, false);
});

test('the route is administrator-only, read-only and shipped with the portal', () => {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const github = read('../chart/app/github.mjs');
  assert.match(github, /path === '\/api\/project-upgrade' && req\.method === 'GET'/);
  assert.match(github, /Only project administrators can see the upgrade readiness/);
  assert.match(github, /'\/api\/project-production-branch', '\/api\/project-upgrade'/);
  assert.match(read('../chart/templates/setup.yaml'), /project-upgrade\.mjs/);
});
