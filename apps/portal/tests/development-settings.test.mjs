import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SettingsError, branchDevelopmentSettings, effectiveDevelopmentSettings, parseTestTags, projectDevelopmentDefaults,
  validateDevelopmentSettings, withBranchSettings } from '../chart/app/development-settings.mjs';

test('defaults match today: build on push, all repository modules, tests of the installed modules', () => {
  assert.deepEqual(validateDevelopmentSettings(), { onCommit: 'build', modulePolicy: 'all', modules: [], tests: 'modules', testTags: '' });
  // Older project records carry only the module fields from PR 642.
  assert.deepEqual(projectDevelopmentDefaults({ developmentModulePolicy: 'selected', developmentModules: '["a","b"]' }),
    { onCommit: 'build', modulePolicy: 'selected', modules: ['a', 'b'], tests: 'modules', testTags: '' });
  assert.deepEqual(projectDevelopmentDefaults({ developmentModulePolicy: 'selected', developmentModules: 'oops' }), validateDevelopmentSettings());
});

test('settings are validated: standard modules turn tests off, a list needs modules, tags need Odoo syntax', () => {
  assert.equal(validateDevelopmentSettings({ modulePolicy: 'standard', tests: 'tags', testTags: '/x' }).tests, 'off');
  assert.deepEqual(validateDevelopmentSettings({ modulePolicy: 'selected', modules: ' a, b ,a' }).modules, ['a', 'b']);
  assert.deepEqual(validateDevelopmentSettings({ modulePolicy: 'all', modules: 'a' }).modules, [], 'modules only for a list');
  assert.equal(validateDevelopmentSettings({ onCommit: 'update' }).onCommit, 'update');
  for (const bad of [{ onCommit: 'later' }, { modulePolicy: 'everything' }, { modulePolicy: 'selected' },
    { modulePolicy: 'selected', modules: 'bad name' }, { tests: 'some' }, { tests: 'tags', testTags: '' }])
    assert.throws(() => validateDevelopmentSettings(bad), SettingsError, JSON.stringify(bad));
  assert.equal(parseTestTags(' /sale:TestSale.test_a , -slow ,post_install[a,b] , at_install/web'),
    '/sale:TestSale.test_a,-slow,post_install[a,b],at_install/web');
  for (const bad of ['a b', '$(id)', '/x;rm -rf /', '-', '`x`', '/x|y', 'x\ny'])
    assert.throws(() => parseTestTags(bad), /not a valid test tag/, bad);
  assert.throws(() => parseTestTags(Array.from({ length: 51 }, (_, i) => 't' + i).join(',')), /at most 50/);
});

test('a branch keeps its own copy until it returns to the defaults; invalid stored entries fall back', () => {
  const project = { developmentModulePolicy: 'none', developmentTests: 'off' };
  assert.deepEqual(effectiveDevelopmentSettings(project, 'feature/x'),
    { onCommit: 'build', modulePolicy: 'none', modules: [], tests: 'off', testTags: '', useDefaults: true });
  const saved = { ...project, developmentBranchSettings: withBranchSettings(project, 'feature/x', { onCommit: 'none', tests: 'tags', testTags: '/x' }) };
  assert.deepEqual(effectiveDevelopmentSettings(saved, 'feature/x'),
    { onCommit: 'none', modulePolicy: 'all', modules: [], tests: 'tags', testTags: '/x', useDefaults: false });
  assert.equal(effectiveDevelopmentSettings(saved, 'other').useDefaults, true);
  assert.equal(withBranchSettings(saved, 'feature/x', null), '{}');
  assert.deepEqual(branchDevelopmentSettings({ developmentBranchSettings: '{"a":{"onCommit":"bad"},"b":{"onCommit":"none"}}' }),
    { b: { onCommit: 'none', modulePolicy: 'all', modules: [], tests: 'modules', testTags: '' } });
  assert.deepEqual(branchDevelopmentSettings({ developmentBranchSettings: '[1]' }), {});
  assert.throws(() => withBranchSettings(project, 'x', { onCommit: 'later' }), SettingsError);
});

test('the portal honours Do nothing, saves branch copies and passes the test choice to builds', () => {
  const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  assert.match(github, /effectiveDevelopmentSettings\(state\.data, event\.ref\.slice\('refs\/heads\/'\.length\)\)\.onCommit === 'none'/);
  assert.match(github, /developmentBranchSettings: withBranchSettings\(pilot\.record\.data, branch, settings\)/);
  assert.match(github, /Branch Settings apply to Development branches only/);
  assert.match(github, /developmentBranchSettings:withBranchSettings\(latest\.data\.data,branch,null\)/, 'deleted branches lose their copy');
  const builds = readFileSync(new URL('../chart/app/builds.mjs', import.meta.url), 'utf8');
  assert.match(builds, /effectiveDevelopmentSettings\(environment\.record\.data, state\.branch\)/);
  assert.match(builds, /name: 'BUILD_TESTS', value: state\.developmentTests/);
  // "All standard modules": the check Job gets the longer limit and more memory (owner decision 2026-12-01).
  assert.match(builds, /activeDeadlineSeconds: standardBuild\(state\) && type === 'check' \? developmentInstances\.standardSeconds : \(settings\.buildTimeoutSeconds \|\| 900\)/);
  assert.match(builds, /memory: standardBuild\(state\) \? developmentInstances\.standardMemory : '2Gi'/);
});
