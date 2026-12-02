import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');

// The request handler answers only the paths in its allowlist; any other path falls through to the
// portal's generic "Page not found." (PR 671 shipped /api/project-upgrade-contract without adding it).
test('every API path the request handler serves is in its allowlist', () => {
  const start = github.indexOf('const path = url.pathname;');
  assert.ok(start > 0);
  const gate = github.slice(start).match(/if \(!\[([^\]]*)\]\.includes\(path\)\)/);
  assert.ok(gate, 'allowlist not found');
  const allowed = new Set([...gate[1].matchAll(/'([^']+)'/g)].map(m => m[1]));
  const handled = new Set([...github.slice(start + gate.index).matchAll(/path\s*===\s*'(\/api\/[^']+)'/g)].map(m => m[1]));
  assert.ok(handled.has('/api/project-upgrade-contract'));
  const missing = [...handled].filter(path => !allowed.has(path));
  assert.deepEqual(missing, []);
});
