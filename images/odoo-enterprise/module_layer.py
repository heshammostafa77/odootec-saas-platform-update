#!/usr/bin/env python3
"""Publish an odoo-platform image with an updated hmlab_shared_state module, as one added layer.

The base image (official Odoo, Enterprise, themes, config, entrypoint and the previous module layer)
is reused byte for byte; the new layer holds the module's files at /opt/hmlab/addons/hmlab_shared_state
and replaces them (later layers win). No Docker is needed (k8s-cp01 has none).

Which module goes into which image:
  20 Community, 20 Enterprise   apps/portal/chart/modules/hmlab_shared_state
  18, 19 Enterprise             apps/portal/chart/modules/hmlab_shared_state_legacy
  10 Enterprise                 images/odoo-enterprise/odoo10/hmlab_shared_state  (Python 2.7)

  python3 images/odoo-enterprise/module_layer.py \
      --image registry.dev.odootec.com/odoo-platform@sha256:<base> \
      --module apps/portal/chart/modules/hmlab_shared_state --tag <tag> \
      --auth <dockerconfigjson file>      # add --dry-run to build and print digests only

The layer is deterministic (fixed mtime, root:root, 0644 files, 0755 directories, sorted, no
__pycache__), so the same base and module always give the same digest. Credentials are read from a
dockerconfigjson file and never printed.
"""
import argparse
import gzip
import hashlib
import io
import json
import pathlib
import sys
import tarfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'odoo-entrypoint'))
from append_layer import LAYER_TYPES, MANIFESTS, Registry, sha  # noqa: E402

TARGET = 'opt/hmlab/addons/hmlab_shared_state'


def module_files(module: pathlib.Path):
    files = sorted(p for p in module.iterdir() if p.is_file() and p.suffix == '.py')
    names = {p.name for p in files}
    if not {'__init__.py', '__manifest__.py', 'connect.py', 'connect_users.py', 'ticket.py'} <= names:
        raise SystemExit('Not an hmlab_shared_state module: ' + str(module))
    return files


def module_layer(module: pathlib.Path):
    """Returns (gzip bytes, uncompressed tar bytes, module sha256) for the module directory."""
    raw, digest = io.BytesIO(), hashlib.sha256()
    with tarfile.open(fileobj=raw, mode='w', format=tarfile.PAX_FORMAT) as tar:
        parts = TARGET.split('/')
        for depth in range(1, len(parts) + 1):
            info = tarfile.TarInfo('/'.join(parts[:depth]))
            info.type, info.mode, info.mtime, info.uid, info.gid = tarfile.DIRTYPE, 0o755, 0, 0, 0
            tar.addfile(info)
        for path in module_files(module):
            data = path.read_bytes()
            digest.update(path.name.encode() + b'\0' + data + b'\0')
            info = tarfile.TarInfo(TARGET + '/' + path.name)
            info.size, info.mode, info.mtime, info.uid, info.gid = len(data), 0o644, 0, 0, 0
            tar.addfile(info, io.BytesIO(data))
    compressed = io.BytesIO()
    with gzip.GzipFile(fileobj=compressed, mode='wb', mtime=0) as stream:
        stream.write(raw.getvalue())
    return compressed.getvalue(), raw.getvalue(), digest.hexdigest()


def new_image(manifest: dict, config: dict, module: pathlib.Path, base_digest: str):
    if manifest.get('mediaType') not in MANIFESTS:
        raise ValueError('Unsupported manifest type ' + str(manifest.get('mediaType')))
    layer, tar, module_sha = module_layer(module)
    config = json.loads(json.dumps(config))
    config['rootfs']['diff_ids'].append(sha(tar))
    config.setdefault('history', []).append({'created': '1970-01-01T00:00:00Z',
        'created_by': 'module_layer.py: /' + TARGET + ' (' + module_sha[:12] + ')'})
    config['config']['Labels'] = {**(config['config'].get('Labels') or {}),
        'io.hmlab.platform-module.sha256': module_sha, 'io.hmlab.platform-module.base': base_digest}
    config_bytes = json.dumps(config, separators=(',', ':'), sort_keys=True).encode()
    manifest = json.loads(json.dumps(manifest))
    manifest['config'] = {**manifest['config'], 'digest': sha(config_bytes), 'size': len(config_bytes)}
    manifest['layers'].append({'mediaType': LAYER_TYPES[manifest['mediaType']], 'digest': sha(layer), 'size': len(layer)})
    return manifest, config_bytes, layer, module_sha


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--image', required=True, help='base image, host/repository@sha256:digest')
    parser.add_argument('--module', required=True, type=pathlib.Path)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--auth', required=True, help='dockerconfigjson file with registry credentials')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    host, _, rest = args.image.partition('/')
    repository, _, base_digest = rest.partition('@')
    if not base_digest.startswith('sha256:'):
        raise SystemExit('--image must be pinned by digest')
    registry = Registry(host, args.auth)
    _, body = registry.get(f'/v2/{repository}/manifests/{base_digest}', accept=','.join(MANIFESTS))
    if sha(body) != base_digest:
        raise SystemExit('Base manifest digest mismatch')
    manifest = json.loads(body)
    _, config = registry.get(f'/v2/{repository}/blobs/{manifest["config"]["digest"]}')
    config = json.loads(config)
    manifest, config_bytes, layer, module_sha = new_image(manifest, config, args.module, base_digest)
    manifest_bytes = json.dumps(manifest, separators=(',', ':')).encode()
    print('module', module_sha[:12], 'layer', sha(layer), 'config', sha(config_bytes), 'manifest', sha(manifest_bytes))
    if args.dry_run:
        return
    for blob in (layer, config_bytes):
        registry.push_blob(repository, blob)
    status, headers, _ = registry.call('PUT', f'/v2/{repository}/manifests/{args.tag}', data=manifest_bytes,
                                       headers={'Content-Type': manifest['mediaType']})
    if status != 201:
        raise SystemExit(f'Manifest upload returned {status}')
    published = headers.get('docker-content-digest')
    if published != sha(manifest_bytes):
        raise SystemExit(f'Registry reported {published}, expected {sha(manifest_bytes)}')
    print(f'published {host}/{repository}@{published} (tag {args.tag})')


if __name__ == '__main__':
    main()
