import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const chart = new URL('../chart/', import.meta.url);

async function portal(t, env) {
  const root = await mkdtemp(join(tmpdir(), 'portal-internal-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('app/', chart), join(root, 'app'), { recursive: true });
  await cp(new URL('terminal/', chart), join(root, 'terminal'), { recursive: true });
  await writeFile(join(root, 'app/defaults.json'), JSON.stringify({ clusterName: 'platform-db', baseDomain: 'example.test' }));
  await writeFile(join(root, 'app/github.json'), JSON.stringify({ enabled: false, allowedUsers: [], origin: 'https://portal.example.test' }));
  const ports = { PORT: String(20000 + Math.floor(Math.random() * 20000)) };
  if (env.INTERNAL_PORT) ports.INTERNAL_PORT = String(Number(ports.PORT) + 1);
  const child = spawn(process.execPath, [join(root, 'app/server.mjs')], {
    env: { PATH: process.env.PATH, SETUP_PASSWORD: 'local-test-password', NAMESPACE: 'test', ...env, ...ports },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(() => child.kill());
  const get = async (port, path) => {
    for (let attempt = 0; ; attempt++) {
      try { return await fetch('http://127.0.0.1:' + port + path, { headers: { Authorization: 'Bearer wrong' } }); }
      catch (error) { if (attempt > 100 || child.exitCode !== null) throw Error(stderr || error.message); await new Promise(r => setTimeout(r, 50)); }
    }
  };
  return { publicGet: path => get(ports.PORT, path), internalGet: path => get(ports.INTERNAL_PORT, path) };
}

const paths = ['/api/internal/managed-saas', '/api/internal/managed-saas/resources'];
const retired = '/api/saas-packages/source?package=construction';

test('internal APIs leave the public port when INTERNAL_PORT is set', async t => {
  const { publicGet, internalGet } = await portal(t, { INTERNAL_PORT: '1' });
  for (const path of paths) {
    assert.equal((await publicGet(path)).status, 404, 'public ' + path);
    assert.equal((await internalGet(path)).status, 403, 'internal ' + path);
  }
  assert.equal((await internalGet(retired)).status, 404);
  assert.notEqual((await publicGet(retired)).status, 200);
  assert.equal((await internalGet('/api/setup')).status, 404);
  assert.equal((await internalGet('/healthz')).status, 404);
  assert.equal((await publicGet('/healthz')).status, 200);
});

test('MANAGED_SAAS_PUBLIC keeps internal APIs on the public port during the transition', async t => {
  const { publicGet, internalGet } = await portal(t, { INTERNAL_PORT: '1', MANAGED_SAAS_PUBLIC: 'true' });
  for (const path of paths) {
    assert.equal((await publicGet(path)).status, 403, 'public ' + path);
    assert.equal((await internalGet(path)).status, 403, 'internal ' + path);
  }
});

test('without INTERNAL_PORT the portal keeps serving internal APIs on its only port', async t => {
  const { publicGet } = await portal(t, {});
  for (const path of paths) assert.equal((await publicGet(path)).status, 403, path);
});
