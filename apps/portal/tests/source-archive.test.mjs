import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildPipeline } from '../chart/app/builds.mjs';
import { trimArchive } from '../chart/app/source-archive.mjs';

const top = 'owner-sample-abc123';
const long = 'demo/static/description/' + 'nested-folder-name/'.repeat(8) + 'screen.gif';
function repository(files) {
  const dir = mkdtempSync(join(tmpdir(), 'source-archive-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, top, name)), { recursive: true });
      writeFileSync(join(dir, top, name), content);
    }
    return execFileSync('tar', ['--format=pax', '-czf', '-', top], { cwd: dir, maxBuffer: 2 ** 28, env: { ...process.env, COPYFILE_DISABLE: '1' } });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const names = archive => execFileSync('tar', ['-tzf', '-'], { input: archive }).toString().split('\n').filter(n => n && !n.endsWith('/')).sort();
async function* pieces(buffer, size = 7001) { for (let i = 0; i < buffer.length; i += size) yield buffer.subarray(i, i + size); }
const big = () => randomBytes(300 * 1024);
const sample = () => ({ 'demo/__manifest__.py': '{}', 'demo/models/a.py': 'x = 1\n', 'demo/static/src/big.js': big(),
  'demo/static/description/icon.png': big(), 'demo/static/description/index.html': '<p>', 'demo/static/description/video.mp4': big(), [long]: big() });

test('only large files in static/description are left out, and the archive stays valid', async () => {
  const result = await trimArchive(pieces(repository(sample())), 32 * 1024 ** 2);
  assert.equal(result.files, 2);
  assert.equal(result.bytes, 600 * 1024);
  assert.deepEqual(names(result.archive), ['demo/__manifest__.py', 'demo/models/a.py', 'demo/static/description/icon.png',
    'demo/static/description/index.html', 'demo/static/src/big.js'].map(n => top + '/' + n).sort());
});

test('a repository still over the limit returns no archive; a broken download fails', async () => {
  assert.equal((await trimArchive(pieces(repository(sample())), 100 * 1024)).archive, null);
  await assert.rejects(trimArchive(pieces(repository(sample()).subarray(0, 400000)), 2 ** 25));
  await assert.rejects(trimArchive((async function* () { yield repository(sample()).subarray(0, 1000); throw Error('connection lost'); })(), 2 ** 25), /connection lost/);
});

async function queued(archive) {
  const sha = 'a'.repeat(40), id = 'build-' + 'b'.repeat(32), writes = [];
  const k = async (path, body, method = body ? 'POST' : 'GET') => {
    if (body) { writes.push({ path, body }); return { status: method === 'POST' ? 201 : 200, data: body }; }
    if (path.includes('/deployments/')) return { status: 200, data: { metadata: {}, spec: { replicas: 0, template: { metadata: {}, spec: {
      containers: [{ name: 'odoo', image: 'odoo:test', args: ['odoo'], env: [] }] } } } } };
    if (path.includes('/clusters/')) return { status: 200, data: { status: { image: 'postgres' }, spec: {} } };
    throw Error('Unexpected read ' + path);
  };
  const saved = globalThis.fetch; let downloads = 0;
  globalThis.fetch = async () => { downloads++; return new Response(archive); };
  try {
    const p = buildPipeline({ kubernetes: k, config: { provisioning: { namespace: 'projects', postgresImage: 'postgres', buildSourceArchiveMaxMiB: 1 } },
      resolveEnvironment: async () => ({ record: { data: { name: 'sample' } } }), installationToken: async () => 'token', apiRequest: async () => ({ commit: { sha } }) });
    const state = { id, environment: 'sample', project: 'sample', branch: 'PRD', sha, fullName: 'owner/sample', parentStateName: 'project-sample',
      phase: 'queued', version: '19.0', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    let error;
    try { await p.step({ metadata: { name: id, resourceVersion: '1' }, data: { state: JSON.stringify(state) } }); } catch (e) { error = e; }
    return { writes, downloads, error };
  } finally { globalThis.fetch = saved; }
}

test('a build over the archive limit is packaged without store media; other builds keep their exact archive', async () => {
  const parts = f => Buffer.concat(f.writes.filter(w => /^build-b+-src-/.test(w.body.metadata?.name || '')).map(w => Buffer.from(Object.values(w.body.binaryData)[0], 'base64')));
  const large = await queued(repository({ 'demo/__manifest__.py': '{}', 'demo/static/description/video.mp4': randomBytes(2 * 1024 ** 2) }));
  assert.equal(large.error, undefined);
  assert.equal(large.downloads, 2);
  assert.deepEqual(names(parts(large)), [top + '/demo/__manifest__.py']);
  const kept = await queued(repository({ 'demo/__manifest__.py': '{}', 'demo/static/description/video.mp4': big() }));
  assert.equal(kept.downloads, 1);
  assert.equal(names(parts(kept)).length, 2);
  const code = await queued(repository({ 'demo/__manifest__.py': '{}', 'demo/data.bin': randomBytes(2 * 1024 ** 2) }));
  assert.match(code.error.message, /exceeds the 1 MiB build limit, even without/);
});
