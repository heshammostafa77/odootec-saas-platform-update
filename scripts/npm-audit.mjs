#!/usr/bin/env node
// Fail on high or critical npm advisories, except those listed in
// scripts/npm-audit-allowlist.json. Run from an app directory, as CI does.
// Each allowlist entry needs a reason and a review date; remove it once a fix ships.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const allowlist = JSON.parse(readFileSync(new URL('./npm-audit-allowlist.json', import.meta.url), 'utf8'));
const allowed = new Set(allowlist.map(entry => entry.advisory));
let report;
try {
  report = execFileSync('npm', ['audit', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
} catch (error) {
  // npm audit exits non-zero when it finds anything; the JSON is still on stdout.
  if (!error.stdout) throw error;
  report = error.stdout;
}
const { vulnerabilities = {}, error } = JSON.parse(report);
if (error) throw Error('npm audit failed: ' + (error.summary || error.code));

const blocking = new Map();
const ignored = new Set();
for (const vulnerability of Object.values(vulnerabilities)) {
  for (const via of vulnerability.via) {
    // String entries point at another vulnerable package; its own advisories are checked there.
    if (typeof via !== 'object' || !['high', 'critical'].includes(via.severity)) continue;
    const id = via.url?.split('/').pop();
    if (allowed.has(id)) ignored.add(id + ' (' + via.name + ')');
    else blocking.set(id || via.title, via.name + ': ' + via.title + ' ' + (via.url || ''));
  }
}
for (const entry of ignored) console.log('Allowlisted advisory: ' + entry);
if (blocking.size) {
  console.error('High or critical advisories:\n' + [...blocking.values()].map(line => '  ' + line).join('\n'));
  process.exit(1);
}
console.log('No high or critical advisories outside the allowlist.');
