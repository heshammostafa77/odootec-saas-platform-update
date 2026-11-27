import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Browser test 12.2: a plain 1fr grid column grows to its widest child (the 760 px audit table, the 650 px status
// table), so Audit Logs and Status scrolled sideways at 390 px. The workspace columns must be allowed to shrink.
test('workspace grid columns can shrink below their content on phones', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const rules = [...css.matchAll(/\.workspace-body[^{]*\{[^}]*grid-template-columns:([^;}]+)/g)].map(m => m[1].trim());
  assert.ok(rules.length >= 3);
  for (const columns of rules) assert.doesNotMatch(columns.replace(/minmax\([^)]*\)/g, ''), /\b1fr\b/, 'use minmax(0,1fr), not 1fr: ' + columns);
});
