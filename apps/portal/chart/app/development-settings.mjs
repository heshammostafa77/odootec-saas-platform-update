// Development build settings (Odoo.sh "Settings" tab of a branch). Project Settings hold the defaults for every
// Development branch; a branch that clears "Use default development branch settings" keeps its own copy in the
// project record's developmentBranchSettings (JSON, keyed by branch name).
//
//   onCommit      what a push does: 'build' (checks, then a new instance on a new database), 'update' (checks, then the
//                 running instance keeps its database on its own volume and is upgraded in place) or 'none' (no build;
//                 Rebuild still works)
//   modulePolicy  'all' repository modules, 'standard' (every standard Odoo addon and the repository; tests off),
//                 'selected' (modules), or 'none'
//   tests         'modules' (tests of the installed and upgraded modules), 'off', or 'tags' (testTags)
//   testTags      Odoo --test-tags: comma-separated [-][tag][/module][:class][.method][[params]]

export const ON_COMMIT = ['build', 'update', 'none'];
export const MODULE_POLICIES = ['all', 'standard', 'selected', 'none'];
export const TEST_MODES = ['modules', 'off', 'tags'];
const MODULE = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
const NAME = '[A-Za-z_][A-Za-z0-9_]*';
const TAG = new RegExp('^-?(?:' + NAME + ')?(?:/' + NAME + ')?(?::' + NAME + ')?(?:\\.' + NAME + ')?(?:\\[[A-Za-z0-9_.,:=/-]*\\])?$');

export class SettingsError extends Error {}

// Normalizes test tags: trims each tag, refuses anything outside Odoo's syntax (no spaces or shell characters).
export function parseTestTags(text) {
  const raw = String(text ?? '').trim();
  if (raw.length > 1000) throw new SettingsError('Test tags are limited to 1000 characters.');
  // Commas inside [params] belong to that tag.
  const tags = (raw.match(/(?:[^,\[]|\[[^\]]*\])+/g) || []).map(tag => tag.trim()).filter(Boolean);
  if (!tags.length) throw new SettingsError('Enter at least one test tag, for example /my_module or :TestSales.');
  if (tags.length > 50) throw new SettingsError('Use at most 50 test tags.');
  const bad = tags.find(tag => tag === '-' || !TAG.test(tag));
  if (bad) throw new SettingsError('"' + bad.slice(0, 60) + '" is not a valid test tag. Syntax: [-][tag][/module][:class][.method]');
  return tags.join(',');
}

// Validates one set of settings (a project default or a branch's own copy) into its stored shape.
export function validateDevelopmentSettings(input = {}) {
  const onCommit = input.onCommit ?? 'build', modulePolicy = input.modulePolicy ?? 'all';
  if (!ON_COMMIT.includes(onCommit)) throw new SettingsError('Choose what happens on new commits.');
  if (!MODULE_POLICIES.includes(modulePolicy)) throw new SettingsError('Choose a valid module installation.');
  const modules = [...new Set((Array.isArray(input.modules) ? input.modules : String(input.modules ?? '').split(','))
    .map(name => String(name).trim()).filter(Boolean))];
  if (modules.length > 100 || modules.some(name => !MODULE.test(name)))
    throw new SettingsError('Module names must be technical names (letters, digits and _), at most 100.');
  if (modulePolicy === 'selected' && !modules.length) throw new SettingsError('List at least one module to install.');
  // Odoo.sh: installing every standard addon disables the test suite.
  const tests = modulePolicy === 'standard' ? 'off' : input.tests ?? 'modules';
  if (!TEST_MODES.includes(tests)) throw new SettingsError('Choose a valid test suite option.');
  return { onCommit, modulePolicy, modules: modulePolicy === 'selected' ? modules : [],
    tests, testTags: tests === 'tags' ? parseTestTags(input.testTags) : '' };
}

// The project defaults, from the project record's data (older records have only the module fields).
export function projectDevelopmentDefaults(data = {}) {
  let modules = [];
  try { modules = JSON.parse(data.developmentModules || '[]'); } catch { /* invalid: none */ }
  const settings = { onCommit: data.developmentOnCommit, modulePolicy: data.developmentModulePolicy, modules,
    tests: data.developmentTests, testTags: data.developmentTestTags };
  try { return validateDevelopmentSettings(settings); } catch { return validateDevelopmentSettings({}); }
}

// Branches with their own settings. Invalid entries are dropped (they fall back to the defaults).
export function branchDevelopmentSettings(data = {}) {
  let stored = {};
  try { stored = JSON.parse(data.developmentBranchSettings || '{}'); } catch { /* invalid: none */ }
  const result = {};
  for (const [branch, settings] of Object.entries(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {})) {
    try { result[branch] = validateDevelopmentSettings(settings); } catch { /* dropped */ }
  }
  return result;
}

// What a Development build of this branch uses, and whether it follows the project defaults.
export function effectiveDevelopmentSettings(data = {}, branch) {
  const own = branchDevelopmentSettings(data)[branch];
  return { ...(own || projectDevelopmentDefaults(data)), useDefaults: !own };
}

// The record's new developmentBranchSettings after a branch saves its own copy (settings) or returns to the
// defaults (null). Removing a deleted branch is the same as returning to the defaults.
export function withBranchSettings(data = {}, branch, settings) {
  const all = branchDevelopmentSettings(data);
  if (settings) all[branch] = validateDevelopmentSettings(settings);
  else delete all[branch];
  const text = JSON.stringify(all);
  if (text.length > 200000) throw new SettingsError('Too many branches with their own settings. Return some to the defaults first.');
  return text;
}
