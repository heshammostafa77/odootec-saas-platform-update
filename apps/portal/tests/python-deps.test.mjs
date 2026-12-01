import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { buildPipeline } from '../chart/app/builds.mjs';
import { checkRequirements, dependencyJob, dependencyKey, dependencySettings, pipFailure, publishedResult, rootRequirements, unsupportedReason, cacheName } from '../chart/app/python-deps.mjs';

const sha = 'a'.repeat(40);
const base = 'registry.test/odoo-platform@sha256:' + 'b'.repeat(64);
const depsImage = 'registry.test/project-deps/sample@sha256:' + 'd'.repeat(64);
const depsConfig = { enabled: true, namespace: 'python-deps', indexUrl: 'http://pypi-proxy.python-deps.svc:8080/simple/',
  registry: { host: 'registry.test', url: 'http://registry.platform.svc', repository: 'project-deps', pushSecret: 'deps-push', pullSecret: 'registry-pull' } };

// A GitHub-style tarball: one top-level directory, a pax global header, files as ustar entries.
function tarball(files, { pax = false } = {}) {
  const blocks = [];
  const header = (name, size, type = '0') => {
    const block = Buffer.alloc(512);
    block.write(name.slice(0, 100), 0);
    block.write('0000644\0', 100); block.write('0000000\0', 108); block.write('0000000\0', 116);
    block.write(size.toString(8).padStart(11, '0') + '\0', 124); block.write('00000000000\0', 136);
    block.write(type, 156); block.write('ustar\0', 257); block.write('00', 263);
    block.fill(' ', 148, 156);
    let sum = 0; for (const byte of block) sum += byte;
    block.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    return block;
  };
  const add = (name, content, type) => {
    const data = Buffer.from(content);
    blocks.push(header(name, data.length, type), data, Buffer.alloc((512 - data.length % 512) % 512));
  };
  const comment = '52 comment=' + 'f'.repeat(40) + '\n';
  add('pax_global_header', comment, 'g');
  for (const [name, content] of Object.entries(files)) {
    const path = 'owner-sample-abc123/' + name;
    if (pax) { const record = ' path=' + path + '\n'; const length = String(record.length + 3).length + record.length; add('PaxHeader', String(length) + record, 'x'); }
    add(pax ? 'short' : path, content);
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

test('requirements.txt is read only from the repository root', () => {
  assert.equal(rootRequirements(tarball({ 'requirements.txt': 'pandas\n' })).toString(), 'pandas\n');
  assert.equal(rootRequirements(tarball({ 'requirements.txt': 'phonenumbers\n' }, { pax: true })).toString(), 'phonenumbers\n');
  assert.equal(rootRequirements(tarball({ 'addons/demo/requirements.txt': 'pandas\n', 'demo/__manifest__.py': '{}' })), null);
  assert.equal(rootRequirements(tarball({ 'README.md': 'x' })), null);
});

test('only PyPI package requirements are accepted', () => {
  const ok = checkRequirements(Buffer.from('# reports\npandas==2.2.3\nrequests>=2.31,<3 ; python_version >= "3.10"\n' +
    'phonenumbers[extra]~=8.13  # inline\nxlsxwriter \\\n  ==3.2.0\n--prefer-binary\nsix==1.16.0 --hash=sha256:' + 'a'.repeat(64) + '\n'));
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.packages, ['pandas==2.2.3', 'requests>=2.31,<3 ; python_version >= "3.10"', 'phonenumbers[extra]~=8.13', 'xlsxwriter    ==3.2.0', 'six==1.16.0']);
  assert.equal(ok.sha256.length, 64);
  assert.deepEqual(checkRequirements(Buffer.from('# nothing\n\n')).packages, []);
  for (const [line, reason] of [
    ['git+https://github.com/x/y.git', /only PyPI/], ['pkg @ https://example.com/pkg.whl', /only PyPI/], ['./local/pkg', /only PyPI/],
    ['/abs/path', /only PyPI/], ['-e .', /not supported/], ['-r other.txt', /not supported/], ['--index-url https://evil/simple', /not supported/],
    ['--extra-index-url https://evil/simple', /not supported/], ['-f https://evil/links', /not supported/], ['--trusted-host evil', /not supported/],
    ['pkg==${VERSION}', /environment variables/], ['odoo==18.0', /provided by the platform/], ['pip>=24', /provided by the platform/],
    ['pkg===', /not a valid/], ['http://x', /only PyPI/]
  ]) assert.match(checkRequirements(Buffer.from('pandas\n' + line + '\n')).error, reason, line);
  assert.match(checkRequirements(Buffer.from('a\n'.repeat(301))).error, /more than 300/);
  assert.match(checkRequirements(Buffer.alloc(70 * 1024, 'a')).error, /64 KiB/);
  assert.match(checkRequirements(Buffer.from([0xff, 0xfe, 0x00])).error, /UTF-8/);
});

test('settings are validated and projects that cannot get packages say why', () => {
  assert.equal(dependencySettings({}), null);
  const deps = dependencySettings({ pythonDependencies: depsConfig });
  assert.equal(deps.registryUrl, 'http://registry.platform.svc');
  assert.throws(() => dependencySettings({ pythonDependencies: { ...depsConfig, indexUrl: 'https://' + ['user', 'secret'].join(':') + '@pypi/simple/' } }), /without credentials/);
  assert.throws(() => dependencySettings({ pythonDependencies: { ...depsConfig, registry: { ...depsConfig.registry, pushSecret: '' } } }), /pushSecret/);
  assert.equal(unsupportedReason(deps, {}, '18.0', base), null);
  assert.match(unsupportedReason(null, {}, '18.0', base), /not enabled/);
  assert.match(unsupportedReason(deps, {}, '10.0', base), /Odoo 10/);
  assert.match(unsupportedReason(deps, { saasOrderId: 'o1' }, '18.0', base), /SaaS/);
  assert.match(unsupportedReason(deps, { saasDemo: 'true' }, '18.0', base), /SaaS/);
  assert.match(unsupportedReason(deps, {}, '18.0', 'docker.io/library/odoo@sha256:' + 'b'.repeat(64)), /not in the platform registry/);
  assert.match(unsupportedReason(deps, {}, '18.0', 'registry.test/odoo-platform:18'), /not in the platform registry/);
});

test('the builder pod runs pip without credentials and publishes in a separate step', () => {
  const deps = dependencySettings({ pythonDependencies: depsConfig });
  const job = dependencyJob(deps, { name: 'build-x-deps', labels: { 'hmlab.io/project': 'sample' }, baseImage: base, project: 'sample', key: 'k'.repeat(64), requirementsSha256: 'r'.repeat(64) });
  const pod = job.spec.template.spec;
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.enableServiceLinks, false);
  assert.equal(pod.securityContext.seccompProfile.type, 'RuntimeDefault');
  assert.deepEqual(pod.imagePullSecrets, [{ name: 'registry-pull' }]);
  const [install] = pod.initContainers, [publish] = pod.containers;
  for (const container of [install, publish]) {
    assert.equal(container.image, base);
    assert.equal(container.securityContext.runAsNonRoot, true);
    assert.equal(container.securityContext.runAsUser, 100);
    assert.equal(container.securityContext.readOnlyRootFilesystem, true);
    assert.equal(container.securityContext.allowPrivilegeEscalation, false);
    assert.deepEqual(container.securityContext.capabilities.drop, ['ALL']);
  }
  // The untrusted step never sees the push secret, in a volume or the environment.
  const secretVolumes = pod.volumes.filter(v => v.secret).map(v => v.name);
  assert.deepEqual(secretVolumes, ['push']);
  assert.ok(!install.volumeMounts.some(m => secretVolumes.includes(m.name) || m.name === 'publisher'));
  assert.ok(!install.env.some(e => e.valueFrom));
  assert.ok(publish.volumeMounts.some(m => m.name === 'push' && m.readOnly));
  assert.ok(publish.volumeMounts.some(m => m.name === 'deps' && m.readOnly), 'the publisher reads the install result read-only');
  const env = Object.fromEntries(install.env.map(e => [e.name, e.value]));
  assert.equal(env.PIP_INDEX_URL, 'http://pypi-proxy.python-deps.svc:8080/simple/');
  assert.equal(env.PIP_CONFIG_FILE, '/dev/null');
  assert.equal(env.PYTHONUSERBASE, '/deps/user');
  assert.match(install.command[2], /pip install --user .*-r \/requirements\/requirements\.txt/);
  assert.deepEqual(publish.command, ['python3', '-I', '/publisher/deps-publisher.py']);
  const penv = Object.fromEntries(publish.env.map(e => [e.name, e.value]));
  assert.equal(penv.TARGET_REPOSITORY, 'project-deps/sample');
  assert.equal(penv.REGISTRY_URL, 'http://registry.platform.svc');
  assert.equal(job.spec.backoffLimit, 0);
  assert.equal(job.spec.activeDeadlineSeconds, 900);
});

test('publisher results and pip errors are read defensively', () => {
  assert.deepEqual(publishedResult('noise\nHMLAB_DEPS_IMAGE:{"image":"' + depsImage + '","layerBytes":5,"packages":["pandas 2.2.3",3]}\n'),
    { image: depsImage, layerBytes: 5, packages: ['pandas 2.2.3'] });
  assert.equal(publishedResult('HMLAB_DEPS_IMAGE:{broken'), null);
  assert.equal(publishedResult(''), null);
  assert.equal(pipFailure('Collecting nope\nERROR: Could not find a version that satisfies the requirement nope==9 (from versions: none)\nERROR: No matching distribution found for nope==9\n'),
    'No matching distribution found for nope==9');
});

// Pipeline: queued -> installing -> queued (cache) -> checking on the package image.
function pipeline({ phase = 'queued', state = {}, data = {}, version = '18.0', archive, cache, job, pods = [], logs = {} } = {}) {
  const writes = [], reads = [];
  const previous = { replicas: 1, template: { metadata: { annotations: {} }, spec: { containers: [
    { name: 'odoo', image: state.servingImage || base, args: ['odoo', '--addons-path=/mnt/extra-addons'], env: [] }], initContainers: [] } } };
  const record = { metadata: { name: 'build-' + 'b'.repeat(32), resourceVersion: '1' }, data: { state: JSON.stringify({
    id: 'build-' + 'b'.repeat(32), environment: 'sample', project: 'sample', branch: 'PRD', sha, fullName: 'owner/sample',
    parentStateName: 'project-sample', phase, version, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...state }) } };
  const k = async (path, body, method = body ? 'POST' : 'GET') => {
    if (body) { writes.push({ path, body, method }); return { status: method === 'POST' ? 201 : 200, data: path.endsWith('/jobs') ? { ...body, metadata: { ...body.metadata, uid: 'job-uid' } } : body }; }
    reads.push(path);
    if (path.includes('/deployments/')) return { status: 200, data: { metadata: { annotations: {} }, spec: { ...previous, template: { ...previous.template,
      metadata: { annotations: state.baseAnnotation ? { 'hmlab.io/base-image': state.baseAnnotation } : {} } } } } };
    if (path.includes('/clusters/')) return { status: 200, data: { status: { image: 'postgres' }, spec: {} } };
    if (path.includes('/configmaps/pydeps-')) return cache ? { status: 200, data: { data: cache } } : { status: 404, data: {} };
    if (path.includes('/python-deps/jobs/')) return job ? { status: 200, data: job } : { status: 404, data: {} };
    if (path.includes('/python-deps/pods?')) return { status: 200, data: { items: pods } };
    if (path.includes('/python-deps/pods/')) { const container = new URL('http://x' + path).searchParams.get('container'); return { status: 200, data: logs[container] || '' }; }
    throw Error('Unexpected read ' + path);
  };
  const saved = globalThis.fetch;
  globalThis.fetch = async () => new Response(archive || tarball({ 'requirements.txt': 'pandas==2.2.3\n' }));
  const p = buildPipeline({ kubernetes: k, config: { provisioning: { namespace: 'projects', postgresImage: 'postgres', pythonDependencies: depsConfig } },
    resolveEnvironment: async () => ({ record: { data: { name: 'sample', ...data } } }), installationToken: async () => 'token',
    apiRequest: async () => ({ commit: { sha } }) });
  return { writes, reads, record, step: async () => { try { return await p.step(record); } finally { globalThis.fetch = saved; } }, pipeline: p };
}
const last = writes => JSON.parse(writes.filter(w => w.path.endsWith('/configmaps/build-' + 'b'.repeat(32))).at(-1).body.data.state);
const requirementsSha = createHash('sha256').update('pandas==2.2.3\n').digest('hex');

test('a new requirements.txt starts the isolated package build before any check', async () => {
  const f = pipeline();
  await f.step();
  const state = last(f.writes);
  assert.equal(state.phase, 'installing');
  assert.equal(state.dependencyKey, dependencyKey(base, requirementsSha));
  const job = f.writes.find(w => w.path === '/apis/batch/v1/namespaces/python-deps/jobs');
  assert.equal(job.body.metadata.name, state.id + '-deps');
  assert.equal(job.body.spec.template.spec.initContainers[0].image, base);
  const map = f.writes.find(w => w.path === '/api/v1/namespaces/python-deps/configmaps');
  assert.equal(map.body.data['requirements.txt'], 'pandas==2.2.3\n');
  assert.deepEqual(map.body.metadata.ownerReferences, [{ apiVersion: 'batch/v1', kind: 'Job', name: state.id + '-deps', uid: 'job-uid' }]);
  assert.ok(!f.writes.some(w => w.path === '/apis/batch/v1/namespaces/projects/jobs'), 'no check Job yet');
});

test('a cached package image is reused and the checks run on it', async () => {
  const key = dependencyKey(base, requirementsSha);
  assert.equal(cacheName(key), 'pydeps-' + key.slice(0, 40));
  const f = pipeline({ cache: { key, image: depsImage, packages: '["pandas 2.2.3"]' } });
  await f.step();
  const state = last(f.writes);
  assert.equal(state.phase, 'checking');
  assert.equal(state.image, depsImage);
  assert.equal(state.baseImage, base);
  assert.equal(state.dependencyCheck.outcome, 'cached');
  const check = f.writes.find(w => w.path === '/apis/batch/v1/namespaces/projects/jobs').body.spec.template.spec;
  const source = check.initContainers.find(c => c.name === 'source');
  assert.equal(source.image, depsImage);
  assert.equal(source.env.find(e => e.name === 'BUILD_REQUIREMENTS_SHA256').value, requirementsSha);
  assert.equal(check.containers.find(c => c.name === 'odoo').image, depsImage);
  // The rollout uses the package image and records the platform image it was built on.
  const candidate = f.pipeline.candidate({ ...state, previous: { template: { metadata: { annotations: {} }, spec: { containers: [
    { name: 'odoo', image: base, args: ['odoo', '--addons-path=/mnt/extra-addons'] }] } } } });
  assert.equal(candidate.spec.containers[0].image, depsImage);
  assert.equal(candidate.metadata.annotations['hmlab.io/base-image'], base);
  // A cache entry for another key or another project's image is never used.
  for (const bad of [{ key: 'x', image: depsImage }, { key, image: 'registry.test/project-deps/other@sha256:' + 'd'.repeat(64) }]) {
    const g = pipeline({ cache: bad });
    await g.step();
    assert.equal(last(g.writes).phase, 'installing');
  }
});

test('later builds start from the platform image, and removing requirements.txt drops the packages', async () => {
  const key = dependencyKey(base, requirementsSha);
  const f = pipeline({ state: { servingImage: depsImage, baseAnnotation: base }, cache: { key, image: depsImage } });
  await f.step();
  assert.equal(last(f.writes).image, depsImage);
  const g = pipeline({ state: { servingImage: depsImage, baseAnnotation: base }, archive: tarball({ 'README.md': 'x' }) });
  await g.step();
  const state = last(g.writes);
  assert.equal(state.phase, 'checking');
  assert.equal(state.image, base);
  const candidate = g.pipeline.candidate({ ...state, previous: { template: { metadata: { annotations: {} }, spec: { containers: [
    { name: 'odoo', image: depsImage, args: ['odoo'] }] } } } });
  assert.equal(candidate.spec.containers[0].image, base);
});

test('a finished package build is cached and the build continues; a failed one explains pip\'s error', async () => {
  const key = dependencyKey(base, requirementsSha);
  const uid = 'job-uid';
  const pod = { metadata: { name: 'deps-pod', ownerReferences: [{ kind: 'Job', uid }] }, status: { initContainerStatuses: [{ name: 'install', state: { terminated: { exitCode: 0 } } }] } };
  const ok = pipeline({ phase: 'installing', state: { dependencyKey: key, requirementsSha256: requirementsSha, baseImage: base },
    job: { metadata: { uid }, status: { succeeded: 1 } }, pods: [pod],
    logs: { install: 'Successfully installed pandas-2.2.3\nHMLAB_PIP:done\n', publish: 'HMLAB_DEPS_IMAGE:{"image":"' + depsImage + '","layerBytes":1,"packages":["pandas 2.2.3"]}' } });
  await ok.step();
  const cache = ok.writes.find(w => w.path === '/api/v1/namespaces/projects/configmaps');
  assert.equal(cache.body.metadata.name, cacheName(key));
  assert.equal(cache.body.data.image, depsImage);
  const state = last(ok.writes);
  assert.equal(state.phase, 'queued');
  assert.equal(state.dependencyCheck.outcome, 'installed');
  assert.match(state.dependencyCheck.log, /Successfully installed pandas/);

  // An image outside the project's repository is refused.
  const foreign = pipeline({ phase: 'installing', state: { dependencyKey: key }, job: { metadata: { uid }, status: { succeeded: 1 } }, pods: [pod],
    logs: { publish: 'HMLAB_DEPS_IMAGE:{"image":"registry.test/odoo-platform@sha256:' + 'e'.repeat(64) + '"}' } });
  await foreign.step();
  assert.equal(last(foreign.writes).phase, 'failed');
  assert.ok(!foreign.writes.some(w => w.path === '/api/v1/namespaces/projects/configmaps'));

  const failedPod = { ...pod, status: { initContainerStatuses: [{ name: 'install', state: { terminated: { exitCode: 1 } } }] } };
  const bad = pipeline({ phase: 'installing', state: { dependencyKey: key }, job: { metadata: { uid }, status: { conditions: [{ type: 'Failed', status: 'True' }] } },
    pods: [failedPod], logs: { install: 'Collecting nope==9\nERROR: No matching distribution found for nope==9\n' } });
  await bad.step();
  const failed = last(bad.writes);
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.message, 'Python packages could not be installed: No matching distribution found for nope==9');
  assert.equal(failed.dependencyCheck.outcome, 'failed');
});

test('refused requirements fail before any Job, and unsupported projects keep the administrator-image rule', async () => {
  const invalid = pipeline({ archive: tarball({ 'requirements.txt': 'git+https://github.com/x/y.git\n' }) });
  await invalid.step();
  assert.equal(last(invalid.writes).phase, 'failed');
  assert.match(last(invalid.writes).message, /only PyPI packages/);
  assert.ok(!invalid.writes.some(w => w.path.endsWith('/jobs')));
  for (const options of [{ version: '10.0' }, { data: { saasDemo: 'true' } }]) {
    const f = pipeline(options);
    await f.step();
    const state = last(f.writes);
    assert.equal(state.phase, 'checking', 'the runner refuses the file as before');
    assert.equal(state.image, base);
    assert.equal(state.dependencyCheck.outcome, 'blocked');
    assert.ok(!f.writes.some(w => w.path.includes('/python-deps/')));
    const check = f.writes.find(w => w.path === '/apis/batch/v1/namespaces/projects/jobs').body.spec.template.spec;
    assert.ok(!check.initContainers.find(c => c.name === 'source').env.some(e => e.name === 'BUILD_REQUIREMENTS_SHA256'));
  }
});

test('the dependency log shows pip output and the packages added', async () => {
  const id = 'build-' + 'e'.repeat(32);
  const state = { id, project: 'sample', environment: 'sample', branch: 'PRD', phase: 'succeeded', createdAt: '2026-12-01T00:00:00Z',
    dependencyCheck: { outcome: 'installed', at: '2026-12-01T00:00:00Z', packages: ['pandas 2.2.3'], log: 'Successfully installed pandas-2.2.3' } };
  const k = async path => {
    if (path.includes('/configmaps?')) return { status: 200, data: { items: [{ data: { state: JSON.stringify(state) } }] } };
    throw Error('Unexpected ' + path);
  };
  const p = buildPipeline({ kubernetes: k, config: { provisioning: { namespace: 'projects', pythonDependencies: depsConfig } } });
  const output = await p.dependencyLog('sample', 'PRD', 'sample');
  assert.match(output.logs, /INFO requirements\.txt packages were installed/);
  assert.match(output.logs, /Packages added to the Odoo image: pandas 2\.2\.3/);
  assert.match(output.logs, /Successfully installed pandas-2\.2\.3/);
  state.dependencyCheck = { outcome: 'failed', at: '2026-12-01T00:00:00Z', detail: 'No matching distribution found for nope==9' };
  const failed = await p.dependencyLog('sample', 'PRD', 'sample');
  assert.match(failed.logs, /ERROR requirements\.txt packages could not be installed[\s\S]*No matching distribution/);
});

test('a Development branch reads the pip log of its own builds only', async () => {
  const record = (id, branch, development, at) => ({ data: { state: JSON.stringify({ id: 'build-' + id.repeat(32), project: 'sample', environment: 'sample', branch,
    phase: 'succeeded', createdAt: at, ...(development && { development: true }),
    dependencyCheck: { outcome: 'installed', at, packages: [id === 'f' ? 'tabulate 0.9.0' : 'pandas 2.2.3'], log: 'pip ' + id } }) } });
  const items = [record('e', 'PRD', false, '2026-12-01T00:00:00Z'), record('f', 'dev-one', true, '2026-12-01T01:00:00Z')];
  const k = async path => {
    if (path.includes('/configmaps?')) return { status: 200, data: { items } };
    throw Error('Unexpected ' + path);
  };
  const p = buildPipeline({ kubernetes: k, config: { provisioning: { namespace: 'projects', pythonDependencies: depsConfig } } });
  const development = await p.dependencyLog('sample', 'dev-one', null, true);
  assert.equal(development.context, 'Build build-' + 'f'.repeat(32));
  assert.match(development.logs, /tabulate 0\.9\.0/);
  // The Production log never shows a Development build of the same environment name, and the reverse.
  assert.match((await p.dependencyLog('sample', 'PRD', 'sample')).logs, /pandas 2\.2\.3/);
  assert.match((await p.dependencyLog('sample', 'PRD', null, true)).message, /No dependency checks/);
  assert.match((await p.dependencyLog('sample', 'dev-one', 'sample')).message, /No dependency checks/);
});
