#!/usr/bin/env python3
"""Replace the Enterprise and design-themes layers of a published Odoo image, without Docker.

Takes an existing digest-pinned `odoo-enterprise` or `odoo-platform` image and swaps only its
`/opt/odoo/enterprise` and `/opt/odoo/themes` layers for new ones made from local Git checkouts
(`git archive HEAD`, so only committed files and never `.git`). Every other layer (the official
Odoo base, the addons_path layer, the platform modules and the Odoo 18 entrypoint fix) is reused
byte for byte, so the result differs from the input only in Enterprise and theme sources.

  python3 images/odoo-enterprise/refresh_sources.py \
      --image registry.dev.odootec.com/odoo-platform@sha256:<current> \
      --enterprise <checkout of odoo/enterprise> --themes <checkout of odoo/design-themes> \
      --tag 20-enterprise-ee<commit12>-th<commit12> --auth <dockerconfigjson file> \
      --work <scratch directory> --output <result.json>      # add --dry-run to skip the push

Checkouts must be clean and on the branch matching the image's Odoo version. Layers are
deterministic (owner odoo 100:101, commit time as mtime, normalized modes, gzip mtime 0), so the
same image and commits always give the same digest. The source never leaves the machine except
as image layers pushed to the private registry; nothing from it is printed.
"""
import argparse
import gzip
import hashlib
import json
import pathlib
import posixpath
import subprocess
import sys
import tarfile
import urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / 'odoo-entrypoint'))
from append_layer import LAYER_TYPES, MANIFESTS, Registry, sha  # noqa: E402

ODOO_UID, ODOO_GID = 100, 101
# The odoo user of each official base image (Odoo 10's Debian package created 105:109).
OWNERS = {'10.0': (105, 109), '18.0': (100, 101), '19.0': (100, 101), '20.0': (100, 101)}
TARGETS = {'enterprise': 'COPY --chown=odoo:odoo enterprise/ /opt/odoo/enterprise/',
           'themes': 'COPY --chown=odoo:odoo themes/ /opt/odoo/themes/'}
CHUNK = 1 << 20


def git(checkout, *args):
    return subprocess.run(['git', '-C', str(checkout), *args], check=True, text=True,
                          stdout=subprocess.PIPE).stdout.strip()


def check_checkout(checkout, version, marker):
    """Returns the HEAD commit of a clean checkout on the expected branch."""
    if git(checkout, 'rev-parse', '--show-toplevel') != str(pathlib.Path(checkout).resolve()):
        raise SystemExit(f'{checkout} is not the top of a Git checkout')
    if git(checkout, 'status', '--porcelain', '--untracked-files=no'):
        raise SystemExit(f'{checkout} has uncommitted changes')
    branch = git(checkout, 'rev-parse', '--abbrev-ref', 'HEAD')
    if branch != version:
        raise SystemExit(f'{checkout} is on {branch}, expected {version}')
    if not (pathlib.Path(checkout) / marker).is_file():
        raise SystemExit(f'{checkout} has no {marker}')
    return git(checkout, 'rev-parse', 'HEAD')


def normalize(member, prefix, owner=(ODOO_UID, ODOO_GID), links=None):
    """Rewrites one `git archive` member to the image's ownership and mode conventions."""
    relative = member.name.removeprefix('./').rstrip('/')
    member.name = prefix + relative
    if member.type == tarfile.DIRTYPE:
        member.mode = 0o755
    elif member.type == tarfile.REGTYPE:
        member.mode = 0o755 if member.mode & 0o111 else 0o644
    elif member.type == tarfile.SYMTYPE:
        # A link may point only inside the source tree (security audit run 8).
        target = posixpath.normpath(posixpath.join(posixpath.dirname(relative), member.linkname))
        if posixpath.isabs(member.linkname) or target == '..' or target.startswith('../'):
            raise SystemExit(f'Symlink leaves the source tree: {member.name} -> {member.linkname}')
        # The check above is lexical, so no link may be followed through another link: a chain could change
        # what '..' means and point outside the tree (security audit run 9). `links` maps every link seen in
        # this layer to the paths its target walks through, one component at a time.
        if links is not None:
            walk, current = [], posixpath.dirname(relative)
            for part in member.linkname.split('/'):
                current = posixpath.normpath(posixpath.join(current, part))
                walk.append(current)
            if any(step in links for step in walk) or any(relative in steps for steps in links.values()):
                raise SystemExit(f'Symlink resolves through another symlink: {member.name} -> {member.linkname}')
            links[relative] = walk
    else:
        raise SystemExit(f'Unsupported entry type in source: {member.name}')
    (member.uid, member.gid), member.uname, member.gname = owner, '', ''
    member.pax_headers = {}
    return member


def write_layer(checkout, prefix, destination, owner=(ODOO_UID, ODOO_GID)):
    """Writes the gzip layer for a checkout and returns (layer digest, size, diff_id)."""
    mtime = int(git(checkout, 'show', '-s', '--format=%ct', 'HEAD'))
    raw_hash = hashlib.sha256()

    class Hashing:  # uncompressed tar stream -> diff_id hash and gzip
        def __init__(self, target):
            self.target = target

        def write(self, data):
            raw_hash.update(data)
            return self.target.write(data)

    archive = subprocess.Popen(['git', '-C', str(checkout), 'archive', '--format=tar', 'HEAD'],
                               stdout=subprocess.PIPE)
    with destination.open('wb') as file, gzip.GzipFile(filename='', fileobj=file, mode='wb', mtime=0) as stream:
        with tarfile.open(fileobj=Hashing(stream), mode='w|', format=tarfile.PAX_FORMAT) as out:
            parents = [('opt', 0, 0), ('opt/odoo', *owner)]
            for name, uid, gid in parents:
                info = tarfile.TarInfo(name)
                info.type, info.mode, info.mtime, info.uid, info.gid = tarfile.DIRTYPE, 0o755, mtime, uid, gid
                out.addfile(info)
            root = tarfile.TarInfo(prefix.rstrip('/'))
            root.type, root.mode, root.mtime, (root.uid, root.gid) = tarfile.DIRTYPE, 0o755, mtime, owner
            out.addfile(root)
            links = {}
            with tarfile.open(fileobj=archive.stdout, mode='r|') as source:
                for member in source:
                    if member.name in ('pax_global_header', '.', './'):
                        continue
                    relative = pathlib.PurePosixPath(member.name)
                    if relative.is_absolute() or '..' in relative.parts:
                        raise SystemExit('Unsafe path in source archive')
                    member.mtime = mtime
                    data = source.extractfile(member) if member.isreg() else None
                    out.addfile(normalize(member, prefix, owner, links), data)
    if archive.wait() != 0:
        raise SystemExit(f'git archive failed in {checkout}')
    digest = hashlib.sha256()
    with destination.open('rb') as file:
        while chunk := file.read(CHUNK):
            digest.update(chunk)
    return 'sha256:' + digest.hexdigest(), destination.stat().st_size, 'sha256:' + raw_hash.hexdigest()


def replace_layers(manifest, config, layers, labels, note):
    """Returns (manifest, config bytes) with the Enterprise and theme layers replaced."""
    if manifest.get('mediaType') not in MANIFESTS:
        raise SystemExit('Unsupported manifest type ' + str(manifest.get('mediaType')))
    manifest, config = json.loads(json.dumps(manifest)), json.loads(json.dumps(config))
    history = config.get('history', [])
    filled = [index for index, item in enumerate(history) if not item.get('empty_layer')]
    if len(filled) != len(manifest['layers']) or len(filled) != len(config['rootfs']['diff_ids']):
        raise SystemExit('Image history does not match its layers')
    for key, created_by in TARGETS.items():
        positions = [n for n, index in enumerate(filled) if history[index].get('created_by', '').startswith(created_by)]
        if len(positions) != 1:
            raise SystemExit(f'Expected exactly one {key} layer, found {len(positions)}')
        n = positions[0]
        digest, size, diff_id = layers[key]
        manifest['layers'][n] = {'mediaType': LAYER_TYPES[manifest['mediaType']], 'digest': digest, 'size': size}
        config['rootfs']['diff_ids'][n] = diff_id
        history[filled[n]] = {**history[filled[n]], 'created_by': f'{created_by} # {note}'}
    config['config']['Labels'] = {**(config['config'].get('Labels') or {}), **labels}
    config_bytes = json.dumps(config, separators=(',', ':'), sort_keys=True).encode()
    manifest['config'] = {**manifest['config'], 'digest': sha(config_bytes), 'size': len(config_bytes)}
    return manifest, config_bytes


def push_file(registry, repository, path, digest, size):
    """Uploads a layer file in one streamed PUT unless the registry already has it."""
    if registry.has_blob(repository, digest):
        return
    status, headers, _ = registry.call('POST', f'/v2/{repository}/blobs/uploads/', data=b'')
    if status != 202:
        raise SystemExit(f'Blob upload start returned {status}')
    location = urllib.parse.urljoin(registry.base, headers['location'])
    location += ('&' if '?' in location else '?') + 'digest=' + urllib.parse.quote(digest)
    with path.open('rb') as file:
        status, _, _ = registry.call('PUT', location, data=file, absolute=True,
                                     headers={'Content-Type': 'application/octet-stream', 'Content-Length': str(size)})
    if status != 201:
        raise SystemExit(f'Blob upload returned {status}')


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--image', required=True, help='image to refresh, host/repository@sha256:digest')
    parser.add_argument('--enterprise', required=True, type=pathlib.Path)
    parser.add_argument('--themes', required=True, type=pathlib.Path)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--auth', required=True, help='dockerconfigjson file with registry credentials')
    parser.add_argument('--work', required=True, type=pathlib.Path, help='directory for layer files (outside Git)')
    parser.add_argument('--output', type=pathlib.Path, help='write the result as JSON here')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    host, _, rest = args.image.partition('/')
    repository, _, base_digest = rest.partition('@')
    if not base_digest.startswith('sha256:'):
        raise SystemExit('--image must be pinned by digest')
    registry = Registry(host, args.auth)
    _, body = registry.get(f'/v2/{repository}/manifests/{base_digest}', accept=','.join(MANIFESTS))
    if sha(body) != base_digest:
        raise SystemExit('Image manifest digest mismatch')
    manifest = json.loads(body)
    _, config = registry.get(f'/v2/{repository}/blobs/{manifest["config"]["digest"]}')
    config = json.loads(config)
    version = (config['config'].get('Labels') or {}).get('org.opencontainers.image.version', '')
    if version not in OWNERS:
        raise SystemExit(f'Image is not an HMLAB Enterprise image (version label {version!r})')
    commits = {'enterprise': check_checkout(args.enterprise, version, 'web_enterprise/__manifest__.py'),
               'themes': check_checkout(args.themes, version, 'theme_anelusia/__manifest__.py')}
    args.work.mkdir(parents=True, exist_ok=True)
    layers = {}
    for key, checkout in (('enterprise', args.enterprise), ('themes', args.themes)):
        path = args.work / f'{version}-{key}-{commits[key]}.tar.gz'
        layers[key] = write_layer(checkout, f'opt/odoo/{key}/', path, OWNERS[version]) + (path,)
    labels = {'io.hmlab.enterprise.commit': commits['enterprise'], 'io.hmlab.themes.commit': commits['themes'],
              'io.hmlab.sources.refreshed-from': base_digest}
    manifest, config_bytes = replace_layers(manifest, config, {k: v[:3] for k, v in layers.items()}, labels,
                                            'refresh_sources.py')
    manifest_bytes = json.dumps(manifest, separators=(',', ':')).encode()
    result = {'version': version, 'source_image': args.image, 'repository': f'{host}/{repository}', 'tag': args.tag,
              'digest': sha(manifest_bytes), 'enterprise_commit': commits['enterprise'],
              'themes_commit': commits['themes'],
              'layers': {k: {'digest': v[0], 'size': v[1], 'diff_id': v[2]} for k, v in layers.items()}}
    print(json.dumps({k: result[k] for k in ('version', 'tag', 'digest', 'enterprise_commit', 'themes_commit')}))
    if not args.dry_run:
        for digest, size, _, path in layers.values():
            push_file(registry, repository, path, digest, size)
        registry.push_blob(repository, config_bytes)
        status, headers, _ = registry.call('PUT', f'/v2/{repository}/manifests/{args.tag}', data=manifest_bytes,
                                           headers={'Content-Type': manifest['mediaType']})
        if status != 201:
            raise SystemExit(f'Manifest upload returned {status}')
        if headers.get('docker-content-digest') != result['digest']:
            raise SystemExit(f'Registry reported {headers.get("docker-content-digest")}, expected {result["digest"]}')
        print(f'published {host}/{repository}@{result["digest"]} (tag {args.tag})')
    if args.output:
        args.output.write_text(json.dumps(result, indent=2) + '\n')


if __name__ == '__main__':
    main()
