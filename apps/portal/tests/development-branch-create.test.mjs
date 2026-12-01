import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
const builds = readFileSync(new URL('../chart/app/builds.mjs', import.meta.url), 'utf8');

test('Development branches stop counting toward the limit after the retention window (Odoo.sh style, 3 days)', () => {
  assert.match(github, /developmentRetentionDays \?\? 3\) \* 86400000/);
  assert.match(github, /builtDevelopmentBranches\(data\.name, developmentRetentionMs\(\)\)/);
  assert.match(builds, /builtDevelopmentBranches=async\(project,sinceMs=0,now=Date\.now\(\)\)/);
  assert.match(builds, /!sinceMs\|\|now-at<=sinceMs/);
});

test('the Development "+" endpoint is administrator-only, same-origin, limit-checked and creates the ref from the chosen source', () => {
  const route = github.slice(github.indexOf("path === '/api/development-branch'"));
  assert.match(route.slice(0, 400), /projectAdministrator/);
  assert.match(route.slice(0, 400), /x-hmlab-project/);
  const create = github.slice(github.indexOf('async function createDevelopmentBranch'), github.indexOf('async function forkStaging'));
  assert.match(create, /developmentLimitMessage\(pilot, branch\)/);
  assert.match(create, /\/git\/refs/);
  assert.match(create, /already exists/);
  assert.match(create, /deployPush\(/);
});
