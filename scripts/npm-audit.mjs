#!/usr/bin/env node
// Fail on high or critical npm advisories, except those listed in
// scripts/npm-audit-allowlist.json. Run from an app directory, as CI does.
// Each allowlist entry needs a reason and a review date; remove it once a fix ships.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const allowlist = JSON.parse(readFileSync(new URL('./npm-audit-allowlist.json', import.meta.url), 'utf8'));
const allowed = new Set(allowlist.map(entry => entry.advisory));
// A stalled connection to the registry must not hang the CI job until its own timeout (seen on
// the Proxmox runners): each attempt is capped, and a timeout or network error is retried
// (worst case 3 x 120 s + 90 s of pauses, inside the job's 10 minutes).
const attempts = 3;
const attemptMs = Number(process.env.NPM_AUDIT_ATTEMPT_MS) || 120_000;
// Pauses between attempts (30 s, then 60 s) so the retries outlast a short network outage.
const pauseMs = Number(process.env.NPM_AUDIT_PAUSE_MS ?? 30_000);
function audit() {
  try {
    return execFileSync('npm', ['audit', '--json', '--fetch-timeout=60000', '--fetch-retries=1'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: attemptMs, killSignal: 'SIGKILL' });
  } catch (error) {
    if (error.code === 'ETIMEDOUT' || error.signal) throw Object.assign(Error('npm audit timed out after ' + attemptMs + ' ms'), { retry: true });
    // npm audit exits non-zero when it finds anything; the JSON is still on stdout.
    if (!error.stdout) throw error;
    return error.stdout;
  }
}
let vulnerabilities;
for (let attempt = 1; ; attempt++) {
  try {
    const parsed = JSON.parse(audit());
    if (parsed.error) throw Object.assign(Error('npm audit failed: ' + (parsed.error.summary || parsed.error.code)), { retry: true });
    vulnerabilities = parsed.vulnerabilities || {};
    break;
  } catch (error) {
    if (!error.retry || attempt === attempts) throw error;
    console.log(`Attempt ${attempt} of ${attempts}: ${error.message}; retrying in ${pauseMs * attempt / 1000} s.`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pauseMs * attempt);
  }
}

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
