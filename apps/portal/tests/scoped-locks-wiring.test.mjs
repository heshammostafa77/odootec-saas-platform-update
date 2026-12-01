import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../chart/app/' + name, import.meta.url), 'utf8');
const github = read('github.mjs');

test('the portal-wide provisioning flag is gone', () => {
  assert.doesNotMatch(github, /let provisioning\b/);
  assert.doesNotMatch(github, /Another environment is being provisioned/);
  assert.doesNotMatch(github, /whenFree/);
  assert.doesNotMatch(github, /\bprovisionOne\(/);
});

test('user actions lock only their own project or environments and name who is acting', () => {
  const route = (marker, scopes) => {
    const start = github.indexOf(marker);
    assert.ok(start > 0, marker);
    const body = github.slice(start, start + 4000);
    assert.match(body, scopes, marker);
    assert.match(body, /by:session\.login/, marker);
  };
  route("path === '/api/project-merge'", /locked\(\[envScope\(pilot\.project, target\), envScope\(pilot\.project, source\)\]/);
  route("path === '/api/staging-environment' && req.method === 'DELETE'", /locked\(\[envScope\(url\.searchParams\.get\('project'\),stagingBranch\)\]/);
  route("path === '/api/staging-fork'", /locked\(\[envScope\(pilot\.project, branch\), envScope\(pilot\.project, pilot\.record\.data\.branch\), CAPACITY\]/);
  route("path === '/api/development-branch'", /locked\(\[envScope\(pilot\.project, branch\)\]/);
  route("url.searchParams.has('rename')", /locked\(\[projectScope\(url\.searchParams\.get\('project'\)\)\]/);
  route("const [status, body] = await locked([CAPACITY], {by:session.login, label:'creating project '", /CAPACITY/);
});

test('background jobs skip busy projects instead of holding a portal-wide lock', () => {
  assert.match(github, /locks\.tryRun\(\[projectScope\(chosen\.data\.name\), CAPACITY\]/);
  assert.match(github, /locks\.tryRun\(\[projectScope\(candidate\.data\.name\)\]/);
  assert.match(github, /locks\.tryRun\(\[projectScope\(pilot\.project\)\]/);
  assert.match(github, /locks\.tryRun\(\[keyScope\('kit-rollout:'\+solution\)\]/);
  assert.match(github, /locked\(\[projectScope\(name\)\], \{label:'deleting the project'\}/);
  assert.match(github, /guard: async \(state, step\) =>/);
  assert.match(read('builds.mjs'), /guard \? await guard\(JSON\.parse\(record\.data\.state\), \(\) => step\(record\)\)/);
  assert.match(read('branch-delete.mjs'), /\},pilot\.project\);/);
  assert.match(read('saas-retirement.mjs'), /provisionOne\(operation,id\)/);
  assert.match(read('saas-updates.mjs'), /lockTarget\(target\.id,/);
});

test('the lock module is packaged with the portal', () => {
  const setup = readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8');
  assert.match(setup, /project-locks\.mjs: \|\n\{\{ \.Files\.Get "app\/project-locks\.mjs" \| indent 4 \}\}/);
});
