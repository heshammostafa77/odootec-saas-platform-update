#!/usr/bin/env python3
"""Scan Git's index (not just the working tree) without printing secret values.
This is a conservative guard, not a guarantee that arbitrary secrets are detectable.
"""
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]

def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args])

if '--staged' in sys.argv:
    names = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
else:
    names = git('ls-files', '-z')
errors = []
patterns = {
    'private key': rb'-----BEGIN (?:OPENSSH |RSA |EC |DSA )?PRIVATE KEY-----',
    'GitHub token': rb'(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})',
    'AWS access key': rb'AKIA[0-9A-Z]{16}',
    'credential URL': rb'https?://[^\s/:]+:[^\s/@]+@',
    'kubeconfig credentials': rb'(?m)^\s*(?:client-key-data|client-certificate-data):\s*\S+',
}
store_artwork = {
    f'apps/store/public/images/{name}.webp'
    for name in ('hero', 'construction', 'property', 'fund')
}
for raw in names.split(b'\0'):
    if not raw:
        continue
    name = raw.decode('utf-8')
    path = pathlib.PurePosixPath(name)
    if (path.parts[0] in {'artifacts', 'worktrees', '.local', '.ssh', '.aws', '.codex', 'backups', 'sources', 'enterprise', 'design-themes'}
        or path.suffix.lower() in {'.pem', '.key', '.p12', '.pfx', '.zip', '.dump', '.backup', '.sql', '.mp4', '.mov'}
        or path.name in {'admin.conf', 'kubeconfig', '.env'}
        or path.name.startswith(('.env.', 'id_rsa', 'id_ed25519', 'kubeconfig.'))
        or name.endswith(('.tar', '.tgz', '.tar.gz', '.local.yaml', '.local.yml', '.local.json'))):
        errors.append((name, 'excluded file type or local directory'))
        continue
    # Read the exact indexed blob that a commit/push would publish.
    blob = git('show', ':' + name)
    if len(blob) > 5 * 1024 * 1024:
        errors.append((name, 'file exceeds the source repository size limit'))
    portal_assets = {'projects.html', 'infrastructure.html', 'infrastructure-ui.js', 'index.html',
                     'login.html', 'subscriptions.html', 'project-monitor.json', 'github.mjs', 'server.mjs',
                     'builds.mjs', 'project-workload.mjs', 'project-imports.mjs', 'infrastructure.mjs', 'saas-updates.mjs', 'managed-saas.mjs'}
    portal_asset = path.parent == pathlib.PurePosixPath('apps/portal/chart/app') and path.stem in portal_assets
    terminal_dirs = {pathlib.PurePosixPath('apps/portal/chart/terminal'),
                     pathlib.PurePosixPath('providers/digitalocean/installer/vendor/hmlab/chart/terminal')}
    if path.suffix == '.gz' and (portal_asset or path.parent in terminal_dirs):
        import gzip
        blob = gzip.decompress(blob)
        if portal_asset and blob != git('show', ':' + str(path.with_suffix(''))):
            errors.append((name, 'regenerate with gzip -n -9 -c ' + str(path.with_suffix('')) + ' > ' + name))
    elif b'\0' in blob:
        # Only the four reviewed storefront illustrations, without metadata chunks.
        simple_webp = (blob[:4] == b'RIFF' and blob[8:16] == b'WEBPVP8 '
                       and int.from_bytes(blob[4:8], 'little') + 8 == len(blob)
                       and (int.from_bytes(blob[16:20], 'little') + 1) // 2 * 2 + 20 == len(blob))
        # This reviewed guide uses sample accounts and is distributed with the handover.
        admin_guide = (name == 'docs/saas-admin-operations-guide.pdf'
                       and re.match(rb'^%PDF-[12]\.[0-9]\r?\n', blob)
                       and blob.rstrip().endswith(b'%%EOF'))
        if not admin_guide and not (name in store_artwork and simple_webp):
            errors.append((name, 'unexpected binary file; review before publishing'))
            continue
    for label, pattern in patterns.items():
        if re.search(pattern, blob):
            errors.append((name, label))
    # Templates may construct Secrets, but committed literal Secret manifests are disallowed.
    if path.suffix in {'.yaml', '.yml', '.json'} and not name.startswith('apps/portal/chart/templates/'):
        if re.search(rb'(?m)^kind:\s*Secret\s*$', blob) or re.search(rb'"kind"\s*:\s*"Secret"', blob):
            errors.append((name, 'literal Kubernetes Secret resource'))
if errors:
    for name, reason in errors:
        print(f'BLOCKED {name}: {reason}', file=sys.stderr)
    sys.exit(1)
print('Repository guard passed: no excluded files or recognized credential patterns in the index.')
