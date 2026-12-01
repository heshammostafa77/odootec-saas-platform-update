// Odoo.sh-style Python packages (docs/PYTHON-REQUIREMENTS.md): a non-empty requirements.txt at the repository root
// becomes one image layer on top of the project's platform Odoo image, built once per (base image, file) and reused
// by every build of the project (checks, Development instances, Staging and Production).
//
// The packages are installed by pip in an isolated pod of the builder namespace: the install step runs repository
// input (requirements.txt and package build scripts) with no credentials, no service account token and network
// access only to the PyPI proxy. A second step that runs no repository code (deps-publisher.py) turns the result
// into a layer and pushes the image to <registry>/<repository>/<project> with a push account limited to that path.
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

// Part of the cache key: raise it when the install or the layer layout changes, so images are rebuilt.
export const builderVersion = '1';
export const maxRequirementsBytes = 64 * 1024;
const maxRequirementLines = 300;
const sha256 = value => createHash('sha256').update(value).digest('hex');

// requirements.txt at the root of a GitHub tarball (one top-level directory), or null. Same rule as the build
// runner: only a regular file counts.
export function rootRequirements(archive) {
  const tar = gunzipSync(archive, { maxOutputLength: 80 * 1024 * 1024 });
  let pax = {}, longName = null;
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) break;
    const field = (start, length) => header.subarray(start, start + length).toString('utf8').replace(/\0[\s\S]*$/, '');
    const size = parseInt(field(124, 12).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw Error('Unreadable repository archive');
    const type = field(156, 1) || '0';
    const body = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') { pax = parsePax(body); continue; }
    if (type === 'g') continue;
    if (type === 'L') { longName = body.toString('utf8').replace(/\0[\s\S]*$/, ''); continue; }
    const prefix = field(345, 155);
    const name = pax.path || longName || (prefix ? prefix + '/' + field(0, 100) : field(0, 100));
    pax = {}; longName = null;
    const parts = name.split('/').filter(Boolean);
    if (parts.length === 2 && parts[1] === 'requirements.txt' && ['0', '7'].includes(type)) return Buffer.from(body);
  }
  return null;
}
function parsePax(body) {
  const fields = {};
  let text = body.toString('utf8');
  while (text) {
    const match = /^(\d+) /.exec(text);
    if (!match) break;
    const length = Number(match[1]);
    const record = text.slice(match[0].length, length - 1);
    const at = record.indexOf('=');
    if (at > 0) fields[record.slice(0, at)] = record.slice(at + 1);
    text = text.slice(length);
  }
  return fields;
}

// File-wide pip options that only change how packages are chosen from PyPI. Index, link, constraint and include
// options are refused: packages come from the platform's PyPI proxy only.
const globalOptions = /^(--pre|--prefer-binary|--require-hashes|--only-binary[= ]\S+|--no-binary[= ]\S+)$/;
// PEP 508 name, optional extras, then version specifiers and markers. No direct references ("name @ url").
const requirementLine = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?(?:\s*\[\s*[A-Za-z0-9._,\s-]*\])?(?:\s*(?:===|~=|==|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+(?:\s*,\s*(?:===|~=|==|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+)*)?(?:\s*;\s*[^@]+)?$/;
const hashOption = /\s+--hash[= ]sha(256|384|512):[a-f0-9]{64,128}/g;
const reserved = new Set(['odoo', 'odoo-bin', 'pip']);

// Checks a requirements.txt. Returns { packages, sha256 } or { error } with a readable reason (line numbers are the
// file's own). An empty file (only comments and blank lines) gives { packages: [] }.
export function checkRequirements(content) {
  if (content.length > maxRequirementsBytes) return { error: 'requirements.txt is larger than 64 KiB.' };
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(content); }
  catch { return { error: 'requirements.txt is not valid UTF-8 text.' }; }
  const raw = text.replace(/^﻿/, '').split(/\r?\n/);
  const packages = [];
  for (let index = 0; index < raw.length; index++) {
    const number = index + 1;
    let line = raw[index];
    while (/\\$/.test(line) && index + 1 < raw.length) line = line.slice(0, -1) + ' ' + raw[++index];
    line = line.replace(/(^|\s)#.*$/, '').trim();
    if (!line) continue;
    if (/\$\{|\$\(/.test(line)) return { error: 'requirements.txt line ' + number + ': environment variables are not supported.' };
    if (line.startsWith('-')) {
      if (globalOptions.test(line)) continue;
      return { error: 'requirements.txt line ' + number + ': the option "' + line.split(/[\s=]/)[0] + '" is not supported. ' +
        'Packages are installed from PyPI only; list each package by name (for example "phonenumbers==8.13.0").' };
    }
    if (/:\/\/|^git\+|\s@\s|@\s*(git|https?|file):|^[./~]|[\\/]/.test(line))
      return { error: 'requirements.txt line ' + number + ': only PyPI packages are supported, not Git, URL or local path requirements.' };
    const requirement = line.replace(hashOption, '').trim();
    if (!requirementLine.test(requirement))
      return { error: 'requirements.txt line ' + number + ': "' + line.slice(0, 80) + '" is not a valid package requirement.' };
    const name = /^[A-Za-z0-9._-]+/.exec(requirement)[0].toLowerCase().replace(/[._-]+/g, '-');
    if (reserved.has(name)) return { error: 'requirements.txt line ' + number + ': "' + name + '" is provided by the platform and cannot be installed.' };
    packages.push(requirement);
    if (packages.length > maxRequirementLines) return { error: 'requirements.txt lists more than ' + maxRequirementLines + ' packages.' };
  }
  return { packages, sha256: sha256(content) };
}

const digestImage = /^([a-z0-9.-]+(?::\d+)?)\/([a-z0-9]+(?:[._\/-][a-z0-9]+)*)@sha256:[a-f0-9]{64}$/;

// Validates pythonDependencies settings once at startup. Returns null when the feature is off.
export function dependencySettings(settings) {
  const deps = settings?.pythonDependencies;
  if (!deps?.enabled) return null;
  const registry = deps.registry || {};
  for (const [key, value] of Object.entries({ namespace: deps.namespace, indexUrl: deps.indexUrl, 'registry.host': registry.host,
    'registry.repository': registry.repository, 'registry.pushSecret': registry.pushSecret, 'registry.pullSecret': registry.pullSecret }))
    if (typeof value !== 'string' || !value) throw Error('pythonDependencies.' + key + ' is required');
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(deps.namespace)) throw Error('pythonDependencies.namespace is invalid');
  if (!/^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/.test(registry.repository)) throw Error('pythonDependencies.registry.repository is invalid');
  const index = new URL(deps.indexUrl);
  if (!['http:', 'https:'].includes(index.protocol) || index.username || index.password) throw Error('pythonDependencies.indexUrl must be an http(s) URL without credentials');
  const timeoutSeconds = deps.timeoutSeconds ?? 900;
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 60 || timeoutSeconds > 3600) throw Error('pythonDependencies.timeoutSeconds must be 60-3600');
  return { namespace: deps.namespace, indexUrl: index.href, timeoutSeconds, host: registry.host, repository: registry.repository,
    registryUrl: registry.url ? new URL(registry.url).href.replace(/\/$/, '') : 'https://' + registry.host,
    pushSecret: registry.pushSecret, pullSecret: registry.pullSecret, workSize: deps.workSize || '4Gi',
    publisherConfigMap: deps.publisherConfigMap || 'python-deps-publisher',
    resources: deps.resources || { requests: { cpu: '100m', memory: '256Mi' }, limits: { cpu: '1', memory: '1Gi' } } };
}

// Why this project cannot get automatic packages, or null. SaaS and Demo kits keep the administrator-built image
// (their release pins compare the image), and the Odoo 10 image has no Python 3 and no supported pip.
export function unsupportedReason(deps, data, version, baseImage) {
  if (!deps) return 'Automatic pip installation is not enabled on this platform. Use an administrator-built Odoo image.';
  if (String(version) === '10.0') return 'Automatic pip installation is not available for Odoo 10. Use an administrator-built Odoo image.';
  if (data?.saasOrderId || data?.saasDemo === 'true' || data?.saasPackage) return 'SaaS and Demo projects use the approved release image; requirements.txt packages are not installed automatically.';
  const match = digestImage.exec(baseImage || '');
  if (!match || match[1] !== deps.host) return 'This project\'s Odoo image is not in the platform registry, so packages cannot be added to it. Contact support.';
  return null;
}

export const dependencyKey = (baseImage, requirementsSha256) => sha256(JSON.stringify([builderVersion, baseImage, requirementsSha256]));
export const cacheName = key => 'pydeps-' + key.slice(0, 40);
export const targetRepository = (deps, project) => deps.repository + '/' + project;
export function validImage(deps, project, image) {
  const prefix = deps.host + '/' + targetRepository(deps, project) + '@sha256:';
  return typeof image === 'string' && image.startsWith(prefix) && /^[a-f0-9]{64}$/.test(image.slice(prefix.length));
}

// pip installs into a user base (PYTHONUSERBASE): requirements already met by the image are kept, others are
// installed beside the system packages without uninstalling them (same as Odoo.sh's pip install --user).
const installScript = [
  'set -eu',
  'mkdir -p "$HOME"',
  'echo "Installing Python packages from requirements.txt (sha256 $REQUIREMENTS_SHA256)"',
  'python3 -m pip install --user --no-warn-script-location -r /requirements/requirements.txt',
  'echo "HMLAB_PIP:done"'
].join('\n');

// The builder Job. `name` is <build id>-deps; the requirements ConfigMap has the same name.
export function dependencyJob(deps, { name, labels, baseImage, project, key, requirementsSha256 }) {
  const container = { runAsNonRoot: true, runAsUser: 100, runAsGroup: 101, readOnlyRootFilesystem: true,
    allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } };
  const index = new URL(deps.indexUrl);
  return { apiVersion: 'batch/v1', kind: 'Job', metadata: { name, labels },
    spec: { backoffLimit: 0, activeDeadlineSeconds: deps.timeoutSeconds, ttlSecondsAfterFinished: 86400,
      template: { metadata: { labels: { ...labels, 'hmlab.io/python-deps-builder': 'true' } }, spec: {
        restartPolicy: 'Never', automountServiceAccountToken: false, enableServiceLinks: false,
        securityContext: { runAsNonRoot: true, fsGroup: 101, seccompProfile: { type: 'RuntimeDefault' } },
        imagePullSecrets: [{ name: deps.pullSecret }],
        volumes: [
          { name: 'requirements', configMap: { name } },
          { name: 'deps', emptyDir: { sizeLimit: deps.workSize } },
          { name: 'tmp', emptyDir: { sizeLimit: deps.workSize } },
          { name: 'out', emptyDir: { sizeLimit: deps.workSize } },
          { name: 'publisher', configMap: { name: deps.publisherConfigMap } },
          { name: 'push', secret: { secretName: deps.pushSecret, items: [{ key: 'username', path: 'username' }, { key: 'password', path: 'password' }] } }
        ],
        // Untrusted: runs pip (and package build scripts) on the repository's requirements. No secret is mounted here.
        initContainers: [{ name: 'install', image: baseImage, command: ['/bin/sh', '-ec', installScript],
          env: [['HOME', '/tmp/home'], ['TMPDIR', '/tmp'], ['PYTHONUSERBASE', '/deps/user'], ['REQUIREMENTS_SHA256', requirementsSha256],
            ['PIP_CONFIG_FILE', '/dev/null'], ['PIP_INDEX_URL', index.href], ['PIP_TRUSTED_HOST', index.hostname],
            ['PIP_NO_CACHE_DIR', '1'], ['PIP_DISABLE_PIP_VERSION_CHECK', '1'], ['PIP_PROGRESS_BAR', 'off'], ['PIP_NO_INPUT', '1'],
            ['PIP_BREAK_SYSTEM_PACKAGES', '1'], ['PIP_ROOT_USER_ACTION', 'ignore'], ['PIP_DEFAULT_TIMEOUT', '60']].map(([name, value]) => ({ name, value })),
          volumeMounts: [{ name: 'requirements', mountPath: '/requirements', readOnly: true },
            { name: 'deps', mountPath: '/deps' }, { name: 'tmp', mountPath: '/tmp' }],
          resources: deps.resources, securityContext: container }],
        // Trusted: platform code only (python -I, standard library), reading the install result as data.
        containers: [{ name: 'publish', image: baseImage, command: ['python3', '-I', '/publisher/deps-publisher.py'],
          env: [['BASE_IMAGE', baseImage], ['TARGET_REPOSITORY', targetRepository(deps, project)], ['TARGET_TAG', 'r' + key.slice(0, 48)],
            ['REGISTRY_HOST', deps.host], ['REGISTRY_URL', deps.registryUrl], ['REQUIREMENTS_SHA256', requirementsSha256],
            ['DEPS_ROOT', '/deps/user'], ['OUT_DIR', '/out'], ['CREDENTIALS_DIR', '/push']].map(([name, value]) => ({ name, value })),
          volumeMounts: [{ name: 'deps', mountPath: '/deps', readOnly: true }, { name: 'out', mountPath: '/out' },
            { name: 'publisher', mountPath: '/publisher', readOnly: true }, { name: 'push', mountPath: '/push', readOnly: true }],
          resources: { requests: { cpu: '100m', memory: '128Mi' }, limits: { cpu: '1', memory: '512Mi' } }, securityContext: container }]
      } } } };
}

// The publisher's result line: HMLAB_DEPS_IMAGE:{"image":...,"packages":[...],"layerBytes":n}
export function publishedResult(log) {
  const line = String(log || '').split('\n').reverse().find(entry => entry.startsWith('HMLAB_DEPS_IMAGE:'));
  if (!line) return null;
  try {
    const result = JSON.parse(line.slice(17));
    return { image: result.image, layerBytes: Number(result.layerBytes) || 0,
      packages: Array.isArray(result.packages) ? result.packages.filter(p => typeof p === 'string').slice(0, 200).map(p => p.slice(0, 120)) : [] };
  } catch { return null; }
}

// One readable line for a failed install: pip's own ERROR line, else the last line.
export function pipFailure(log) {
  const lines = String(log || '').split('\n').map(line => line.trim()).filter(Boolean);
  const error = lines.filter(line => /^ERROR:/.test(line) && !/^ERROR: \[/.test(line));
  const reason = (error.find(line => /No matching distribution|ResolutionImpossible|conflict/i.test(line)) ||
    error[0] || lines.findLast(line => /error/i.test(line)) || lines.at(-1) || '').replace(/^ERROR:\s*/, '');
  return reason.slice(0, 500);
}
