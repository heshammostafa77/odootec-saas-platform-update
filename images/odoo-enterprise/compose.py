#!/usr/bin/env python3
"""Compose an Odoo Enterprise image from a digest-pinned official base, without Docker.

Used for Odoo 10, whose official image (2019) cannot be rebuilt from its Dockerfile any more. The
base layers are copied unchanged from Docker Hub into the private registry, then these layers are
added, in this order:

  enterprise  /opt/odoo/enterprise   git archive HEAD of the odoo/enterprise checkout
  themes      /opt/odoo/themes       git archive HEAD of the odoo/design-themes checkout
  config      /etc/odoo/odoo.conf (addons_path) and /entrypoint.sh (security review N3)
  platform    /opt/hmlab/addons/hmlab_shared_state     only with --module (the odoo-platform image)

The Enterprise and theme layers use the same history lines as Docker-built images, so
refresh_sources.py can update them later. Nothing from the source is printed.

  python3 images/odoo-enterprise/compose.py --version 10.0 \
      --base docker.io/library/odoo@sha256:<linux/amd64 manifest> \
      --enterprise <checkout> --themes <checkout> \
      --conf images/odoo-enterprise/odoo10/odoo.conf --entrypoint images/odoo-enterprise/odoo10/entrypoint.sh \
      [--module images/odoo-enterprise/odoo10/hmlab_shared_state] \
      --image registry.dev.odootec.com/odoo-enterprise --tag <tag> --auth <dockerconfigjson> --work <dir>
"""
import argparse
import gzip
import hashlib
import io
import json
import pathlib
import ssl
import tarfile
import urllib.request

from refresh_sources import OWNERS, TARGETS, check_checkout, push_file, write_layer
from append_layer import LAYER_TYPES, MANIFESTS, Registry, sha

CHUNK = 1 << 20


class DockerHub:
    """Anonymous pulls from Docker Hub (official images only)."""

    def __init__(self, repository):
        self.repository = repository
        url = f'https://auth.docker.io/token?service=registry.docker.io&scope=repository:{repository}:pull'
        with urllib.request.urlopen(url, timeout=60) as response:
            self.header = 'Bearer ' + json.load(response)['token']
        self.context = ssl.create_default_context()

    def open(self, path, accept=None):
        headers = {'Authorization': self.header, **({'Accept': accept} if accept else {})}
        request = urllib.request.Request(f'https://registry-1.docker.io/v2/{self.repository}/{path}', headers=headers)
        return urllib.request.urlopen(request, context=self.context, timeout=300)


def copy_blob(hub, registry, repository, layer, work):
    """Copies one base blob into the private registry, verifying its digest."""
    if registry.has_blob(repository, layer['digest']):
        return
    path = work / layer['digest'].replace(':', '-')
    digest = hashlib.sha256()
    with hub.open('blobs/' + layer['digest']) as source, path.open('wb') as target:
        while chunk := source.read(CHUNK):
            digest.update(chunk)
            target.write(chunk)
    if 'sha256:' + digest.hexdigest() != layer['digest'] or path.stat().st_size != layer['size']:
        raise SystemExit('Base layer digest mismatch')
    push_file(registry, repository, path, layer['digest'], layer['size'])
    path.unlink()


def files_layer(entries, destination):
    """entries: [(name, bytes or None for a directory, mode, uid, gid)] -> (digest, size, diff_id)."""
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w', format=tarfile.PAX_FORMAT) as tar:
        for name, data, mode, uid, gid in entries:
            info = tarfile.TarInfo(name)
            info.mode, info.uid, info.gid, info.mtime = mode, uid, gid, 0
            if data is None:
                info.type = tarfile.DIRTYPE
                tar.addfile(info)
            else:
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
    compressed = io.BytesIO()
    with gzip.GzipFile(filename='', fileobj=compressed, mode='wb', mtime=0) as stream:
        stream.write(raw.getvalue())
    destination.write_bytes(compressed.getvalue())
    return sha(compressed.getvalue()), len(compressed.getvalue()), sha(raw.getvalue())


def module_entries(module):
    """The platform module as root-owned read-only files under /opt/hmlab/addons/<name>."""
    name = module.name
    entries = [('opt', None, 0o755, 0, 0), ('opt/hmlab', None, 0o755, 0, 0), ('opt/hmlab/addons', None, 0o755, 0, 0),
               (f'opt/hmlab/addons/{name}', None, 0o755, 0, 0)]
    for path in sorted(module.rglob('*')):
        if '__pycache__' in path.parts or path.suffix == '.pyc':
            continue
        relative = path.relative_to(module).as_posix()
        entries.append((f'opt/hmlab/addons/{name}/{relative}', None if path.is_dir() else path.read_bytes(), 0o755 if path.is_dir() else 0o644, 0, 0))
    return entries


def build(args):
    host, _, rest = args.image.partition('/')
    hub_repository, _, base_digest = args.base.removeprefix('docker.io/').partition('@')
    if not base_digest.startswith('sha256:'):
        raise SystemExit('--base must be pinned by digest')
    hub = DockerHub(hub_repository)
    with hub.open('manifests/' + base_digest, accept=','.join(MANIFESTS)) as response:
        body = response.read()
    if sha(body) != base_digest:
        raise SystemExit('Base manifest digest mismatch')
    manifest = json.loads(body)
    if manifest.get('mediaType') not in MANIFESTS:
        raise SystemExit('--base must name a single-platform manifest, not an index')
    with hub.open('blobs/' + manifest['config']['digest']) as response:
        config = json.loads(response.read())
    if config.get('architecture') != 'amd64' or config.get('os') != 'linux':
        raise SystemExit('Base image must be linux/amd64')
    owner = OWNERS[args.version]
    commits = {'enterprise': check_checkout(args.enterprise, args.version, 'web_enterprise/__manifest__.py'),
               'themes': check_checkout(args.themes, args.version, 'theme_anelusia/__manifest__.py')}
    args.work.mkdir(parents=True, exist_ok=True)
    added = []  # (created_by, (digest, size, diff_id), path)
    for key, checkout in (('enterprise', args.enterprise), ('themes', args.themes)):
        path = args.work / f'{args.version}-{key}-{commits[key]}.tar.gz'
        added.append((TARGETS[key] + ' # compose.py', write_layer(checkout, f'opt/odoo/{key}/', path, owner), path))
    path = args.work / f'{args.version}-config.tar.gz'
    added.append(('compose.py: /etc/odoo/odoo.conf (addons_path) and /entrypoint.sh (security review N3)',
                  files_layer([('etc', None, 0o755, 0, 0), ('etc/odoo', None, 0o755, 0, 0),
                               # Root-owned, like the module layer: code running as odoo cannot change its own
                               # addons path or settings for the next start (security audit run 9).
                               ('etc/odoo/odoo.conf', args.conf.read_bytes(), 0o644, 0, 0),
                               ('entrypoint.sh', args.entrypoint.read_bytes(), 0o755, 0, 0)], path), path))
    labels = {'org.opencontainers.image.title': 'HMLAB Odoo Enterprise', 'org.opencontainers.image.version': args.version,
              'io.hmlab.enterprise.commit': commits['enterprise'], 'io.hmlab.themes.commit': commits['themes'],
              'io.hmlab.base': args.base, 'io.hmlab.entrypoint.sha256': hashlib.sha256(args.entrypoint.read_bytes()).hexdigest()}
    if args.module:
        path = args.work / f'{args.version}-module.tar.gz'
        added.append((f'compose.py: /opt/hmlab/addons/{args.module.name}', files_layer(module_entries(args.module), path), path))
        labels['io.hmlab.platform-module.sha256'] = added[-1][1][2].split(':')[1]
    config = json.loads(json.dumps(config))
    config['config']['Labels'] = {**(config['config'].get('Labels') or {}), **labels}
    for created_by, (digest, size, diff_id), _ in added:
        config['rootfs']['diff_ids'].append(diff_id)
        config.setdefault('history', []).append({'created': '1970-01-01T00:00:00Z', 'created_by': created_by})
        manifest['layers'].append({'mediaType': LAYER_TYPES[manifest['mediaType']], 'digest': digest, 'size': size})
    config_bytes = json.dumps(config, separators=(',', ':'), sort_keys=True).encode()
    manifest['config'] = {**manifest['config'], 'digest': sha(config_bytes), 'size': len(config_bytes)}
    manifest_bytes = json.dumps(manifest, separators=(',', ':')).encode()
    result = {'version': args.version, 'repository': args.image, 'tag': args.tag, 'digest': sha(manifest_bytes),
              'base': args.base, 'enterprise_commit': commits['enterprise'], 'themes_commit': commits['themes'],
              'module': bool(args.module)}
    print(json.dumps({k: result[k] for k in ('version', 'tag', 'digest', 'enterprise_commit', 'themes_commit')}))
    if not args.dry_run:
        registry = Registry(host, args.auth)
        base_layers = manifest['layers'][:len(manifest['layers']) - len(added)]
        for layer in base_layers:
            copy_blob(hub, registry, rest, layer, args.work)
        for _, (digest, size, _), path in added:
            push_file(registry, rest, path, digest, size)
        registry.push_blob(rest, config_bytes)
        status, headers, _ = registry.call('PUT', f'/v2/{rest}/manifests/{args.tag}', data=manifest_bytes,
                                           headers={'Content-Type': manifest['mediaType']})
        if status != 201 or headers.get('docker-content-digest') != result['digest']:
            raise SystemExit(f'Manifest upload returned {status} {headers.get("docker-content-digest")}')
        print(f'published {args.image}@{result["digest"]} (tag {args.tag})')
    if args.output:
        args.output.write_text(json.dumps(result, indent=2) + '\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--version', required=True, choices=sorted(OWNERS))
    parser.add_argument('--base', required=True, help='docker.io/library/odoo@sha256:<linux/amd64 manifest>')
    parser.add_argument('--enterprise', required=True, type=pathlib.Path)
    parser.add_argument('--themes', required=True, type=pathlib.Path)
    parser.add_argument('--conf', required=True, type=pathlib.Path)
    parser.add_argument('--entrypoint', required=True, type=pathlib.Path)
    parser.add_argument('--module', type=pathlib.Path, help='platform module directory (odoo-platform image)')
    parser.add_argument('--image', required=True, help='host/repository to publish to')
    parser.add_argument('--tag', required=True)
    parser.add_argument('--auth', required=True, help='dockerconfigjson file with registry credentials')
    parser.add_argument('--work', required=True, type=pathlib.Path, help='directory for layer files (outside Git)')
    parser.add_argument('--output', type=pathlib.Path)
    parser.add_argument('--dry-run', action='store_true')
    build(parser.parse_args())


if __name__ == '__main__':
    main()
