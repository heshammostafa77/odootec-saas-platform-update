"""Publishes a project's Python packages as one layer on its platform Odoo image (docs/PYTHON-REQUIREMENTS.md).

Runs as the trusted second step of a python-deps builder pod, after pip installed requirements.txt into
DEPS_ROOT (a PYTHONUSERBASE) in the untrusted first step. Everything under DEPS_ROOT is treated as hostile data:
links are never followed, only regular files and directories are copied, set-id bits and ownership are dropped,
and size and file count are capped. Standard library only; started with `python3 -I`.

Layer layout: <DEPS_ROOT>/lib/python3.N/site-packages -> /usr/local/lib/python3.N/dist-packages (before the system
packages on sys.path, as pip --user would be) and <DEPS_ROOT>/bin -> /usr/local/bin. Base layers are mounted
from the base repository (no download); the image is pushed to REGISTRY_URL/v2/TARGET_REPOSITORY with tag TARGET_TAG.
Prints one line `HMLAB_DEPS_IMAGE:{json}` on success.
"""
import base64
import gzip
import hashlib
import json
import os
import re
import stat
import sys
import tarfile
import urllib.error
import urllib.parse
import urllib.request

MANIFESTS = ('application/vnd.docker.distribution.manifest.v2+json', 'application/vnd.oci.image.manifest.v1+json')
LAYER_TYPES = {MANIFESTS[0]: 'application/vnd.docker.image.rootfs.diff.tar.gzip',
               MANIFESTS[1]: 'application/vnd.oci.image.layer.v1.tar+gzip'}
MAX_BYTES = int(os.environ.get('MAX_LAYER_BYTES', str(2 * 1024 ** 3)))
MAX_FILES = int(os.environ.get('MAX_LAYER_FILES', '200000'))
IMAGE = re.compile(r'^([a-z0-9.-]+(?::\d+)?)/([a-z0-9]+(?:[._/-][a-z0-9]+)*)@(sha256:[a-f0-9]{64})$')


class Refused(Exception):
    pass


def sha(data):
    return 'sha256:' + hashlib.sha256(data).hexdigest()


class HashingWriter:
    """File-like sink that hashes and counts what passes through it."""
    def __init__(self, target):
        self.target, self.digest, self.size = target, hashlib.sha256(), 0

    def write(self, data):
        self.digest.update(data)
        self.size += len(data)
        return self.target.write(data) if self.target else len(data)

    def flush(self):
        if self.target:
            self.target.flush()


def entries(root):
    """(source path, layer path) pairs, sorted, for the two trees that become the layer."""
    lib = os.path.join(root, 'lib')
    pythons = sorted(name for name in (os.listdir(lib) if os.path.isdir(lib) and not os.path.islink(lib) else [])
                     if re.fullmatch(r'python3\.\d+', name))
    trees = []
    for name in pythons:
        site = os.path.join(lib, name, 'site-packages')
        if os.path.isdir(site) and not os.path.islink(site):
            trees.append((site, 'usr/local/lib/' + name + '/dist-packages'))
    binary = os.path.join(root, 'bin')
    if os.path.isdir(binary) and not os.path.islink(binary):
        trees.append((binary, 'usr/local/bin'))
    return trees


def add_parents(tar, path, seen):
    parts = path.split('/')
    for depth in range(1, len(parts) + 1):
        name = '/'.join(parts[:depth])
        if name in seen:
            continue
        seen.add(name)
        info = tarfile.TarInfo(name)
        info.type, info.mode, info.mtime, info.uid, info.gid, info.uname, info.gname = tarfile.DIRTYPE, 0o755, 0, 0, 0, 'root', 'root'
        tar.addfile(info)


def build_layer(root, out_path):
    """Writes the gzip layer to out_path. Returns (diff_id, digest, size, packages)."""
    trees = entries(root)
    if not trees:
        raise Refused('pip installed no packages (every requirement is already provided by the Odoo image).')
    files = total = 0
    packages = []
    with open(out_path, 'wb') as raw:
        compressed = HashingWriter(raw)
        with gzip.GzipFile(fileobj=compressed, mode='wb', mtime=0, compresslevel=6) as zipped:
            plain = HashingWriter(zipped)
            with tarfile.open(fileobj=plain, mode='w|', format=tarfile.PAX_FORMAT) as tar:
                seen = set()
                for source, target in trees:
                    add_parents(tar, target, seen)
                    for directory, dirs, names in os.walk(source, followlinks=False):
                        dirs.sort()
                        relative = os.path.relpath(directory, source)
                        base = target if relative == '.' else target + '/' + relative.replace(os.sep, '/')
                        for name in sorted(dirs + names):
                            path = os.path.join(directory, name)
                            member = base + '/' + name
                            if '\n' in member or len(member) > 4096:
                                raise Refused('Unsupported file name in the installed packages.')
                            info = os.lstat(path)
                            files += 1
                            if files > MAX_FILES:
                                raise Refused('The installed packages have more than %d files.' % MAX_FILES)
                            entry = tarfile.TarInfo(member)
                            entry.mtime, entry.uid, entry.gid, entry.uname, entry.gname = 0, 0, 0, 'root', 'root'
                            if stat.S_ISDIR(info.st_mode):
                                entry.type, entry.mode = tarfile.DIRTYPE, 0o755
                                seen.add(member)
                                tar.addfile(entry)
                            elif stat.S_ISREG(info.st_mode):
                                total += info.st_size
                                if total > MAX_BYTES:
                                    raise Refused('The installed packages are larger than %d MiB.' % (MAX_BYTES // 1024 ** 2))
                                entry.size = info.st_size
                                entry.mode = 0o755 if info.st_mode & 0o111 else 0o644
                                with open(path, 'rb', opener=lambda p, f: os.open(p, f | os.O_NOFOLLOW)) as handle:
                                    tar.addfile(entry, handle)
                                if name == 'METADATA' and directory.endswith('.dist-info') and target.endswith('dist-packages'):
                                    packages.append(package_name(path))
                            elif stat.S_ISLNK(info.st_mode):
                                link = os.readlink(path)
                                resolved = os.path.normpath(os.path.join(os.path.dirname(member), link))
                                if os.path.isabs(link) or not resolved.startswith(target + '/'):
                                    raise Refused('A package installed a link outside its own folder: ' + member)
                                entry.type, entry.linkname, entry.mode = tarfile.SYMTYPE, link, 0o777
                                tar.addfile(entry)
                            # Sockets, FIFOs and devices are not copied.
    return 'sha256:' + plain.digest.hexdigest(), 'sha256:' + compressed.digest.hexdigest(), compressed.size, sorted(filter(None, packages))


def package_name(path):
    name = version = ''
    with open(path, 'rb', opener=lambda p, f: os.open(p, f | os.O_NOFOLLOW)) as handle:
        for line in handle.read(65536).decode('utf-8', 'replace').splitlines():
            if not line.strip():
                break
            if line.startswith('Name: '):
                name = line[6:].strip()
            elif line.startswith('Version: '):
                version = line[9:].strip()
    return (name + ' ' + version)[:120] if name else ''


class Registry:
    def __init__(self, url, host, username, password):
        self.base, self.host = url.rstrip('/'), host
        self.header = 'Basic ' + base64.b64encode((username + ':' + password).encode()).decode()

    def absolute(self, location):
        """Upload locations name the public host; keep only path and query and use REGISTRY_URL."""
        parts = urllib.parse.urlsplit(location)
        return self.base + parts.path + ('?' + parts.query if parts.query else '')

    def call(self, method, path, data=None, headers=None):
        url = path if path.startswith(self.base) else self.base + path
        request = urllib.request.Request(url, data=data, method=method, headers={'Authorization': self.header, **(headers or {})})
        try:
            with urllib.request.urlopen(request, timeout=300) as response:
                return response.status, {k.lower(): v for k, v in response.headers.items()}, response.read()
        except urllib.error.HTTPError as error:
            return error.code, {k.lower(): v for k, v in error.headers.items()}, error.read()

    def get(self, path, accept=None, limit=4 * 1024 ** 2):
        status, _, body = self.call('GET', path, headers={'Accept': accept} if accept else None)
        if status != 200:
            raise Refused('Registry GET %s returned %d' % (path.split('?')[0], status))
        if len(body) > limit:
            raise Refused('Registry response too large')
        return body

    def has_blob(self, repository, digest):
        return self.call('HEAD', '/v2/%s/blobs/%s' % (repository, digest))[0] == 200

    def mount(self, repository, digest, source):
        if self.has_blob(repository, digest):
            return
        query = urllib.parse.urlencode({'mount': digest, 'from': source})
        status, headers, _ = self.call('POST', '/v2/%s/blobs/uploads/?%s' % (repository, query), data=b'')
        if status == 201:
            return
        if status != 202:
            raise Refused('Could not reuse base layer %s (%d)' % (digest[:19], status))
        # The registry started an upload instead: cancel it and copy the blob through this pod.
        self.call('DELETE', self.absolute(headers['location']))
        status, _, body = self.call('GET', '/v2/%s/blobs/%s' % (source, digest))
        if status != 200 or sha(body) != digest:
            raise Refused('Could not copy base layer %s' % digest[:19])
        self.push(repository, body, digest)

    def push(self, repository, data, digest, length=None):
        if self.has_blob(repository, digest):
            return
        status, headers, _ = self.call('POST', '/v2/%s/blobs/uploads/' % repository, data=b'')
        if status != 202:
            raise Refused('Blob upload start returned %d' % status)
        location = self.absolute(headers['location'])
        location += ('&' if '?' in location else '?') + 'digest=' + urllib.parse.quote(digest)
        size = length if length is not None else len(data)
        status, _, _ = self.call('PUT', location, data=data,
                                 headers={'Content-Type': 'application/octet-stream', 'Content-Length': str(size)})
        if status != 201:
            raise Refused('Blob upload returned %d' % status)


def main():
    env = os.environ
    match = IMAGE.match(env['BASE_IMAGE'])
    if not match or match.group(1) != env['REGISTRY_HOST']:
        raise Refused('The base image is not a digest-pinned image of the platform registry.')
    host, source, base_digest = match.groups()
    target, tag = env['TARGET_REPOSITORY'], env['TARGET_TAG']
    if not re.fullmatch(r'[a-z0-9]+(?:[._/-][a-z0-9]+)*', target) or not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}', tag):
        raise Refused('Invalid target repository or tag')
    credentials = env.get('CREDENTIALS_DIR', '/push')
    with open(os.path.join(credentials, 'username')) as user, open(os.path.join(credentials, 'password')) as password:
        registry = Registry(env['REGISTRY_URL'], host, user.read().strip(), password.read().strip())

    layer_path = os.path.join(env.get('OUT_DIR', '/out'), 'layer.tar.gz')
    diff_id, layer_digest, layer_size, packages = build_layer(env.get('DEPS_ROOT', '/deps/user'), layer_path)
    print('Packages added to the image: ' + (', '.join(packages) or 'none'), flush=True)
    print('Layer %s, %.1f MiB compressed' % (layer_digest[:19], layer_size / 1024 ** 2), flush=True)

    body = registry.get('/v2/%s/manifests/%s' % (source, base_digest), accept=','.join(MANIFESTS))
    if sha(body) != base_digest:
        raise Refused('Base manifest digest mismatch')
    manifest = json.loads(body)
    if manifest.get('mediaType') not in MANIFESTS:
        raise Refused('Unsupported base manifest type ' + str(manifest.get('mediaType')))
    config = json.loads(registry.get('/v2/%s/blobs/%s' % (source, manifest['config']['digest'])))
    for layer in manifest['layers']:
        registry.mount(target, layer['digest'], source)
    with open(layer_path, 'rb') as handle:
        registry.push(target, handle, layer_digest, layer_size)

    config['rootfs']['diff_ids'].append(diff_id)
    config.setdefault('history', []).append({'created': '1970-01-01T00:00:00Z',
        'created_by': 'deps-publisher.py: requirements.txt ' + env.get('REQUIREMENTS_SHA256', '')[:12]})
    config['config']['Labels'] = {**(config['config'].get('Labels') or {}),
        'io.hmlab.python-deps.base': base_digest, 'io.hmlab.python-deps.requirements-sha256': env.get('REQUIREMENTS_SHA256', '')}
    config_bytes = json.dumps(config, separators=(',', ':'), sort_keys=True).encode()
    registry.push(target, config_bytes, sha(config_bytes))
    manifest['config'] = {**manifest['config'], 'digest': sha(config_bytes), 'size': len(config_bytes)}
    manifest['layers'] = manifest['layers'] + [{'mediaType': LAYER_TYPES[manifest['mediaType']], 'digest': layer_digest, 'size': layer_size}]
    manifest_bytes = json.dumps(manifest, separators=(',', ':')).encode()
    status, headers, _ = registry.call('PUT', '/v2/%s/manifests/%s' % (target, tag), data=manifest_bytes,
                                       headers={'Content-Type': manifest['mediaType']})
    if status != 201:
        raise Refused('Manifest upload returned %d' % status)
    if headers.get('docker-content-digest') != sha(manifest_bytes):
        raise Refused('Registry reported another manifest digest')
    print('HMLAB_DEPS_IMAGE:' + json.dumps({'image': '%s/%s@%s' % (host, target, sha(manifest_bytes)),
                                            'layerBytes': layer_size, 'packages': packages[:200]}), flush=True)


if __name__ == '__main__':
    try:
        main()
    except Refused as error:
        print('ERROR: ' + str(error), file=sys.stderr, flush=True)
        sys.exit(2)
