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
    'private key': rb'-----BEGIN (?:OPENSSH |RSA |EC |DSA |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?-----',
    'GitHub token': rb'(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})',
    'AWS access key': rb'(?:AKIA|ASIA)[0-9A-Z]{16}',
    'AWS secret key': rb'(?i)aws_secret_access_key\s*[=:]\s*["\']?[A-Za-z0-9/+]{40}',
    # More token shapes (security audit run 8): DigitalOcean, Slack, Stripe live, npm, Anthropic, Google API.
    'DigitalOcean token': rb'do[opr]_v1_[a-f0-9]{64}',
    'Slack token': rb'xox[abposr]-[A-Za-z0-9-]{10,}',
    'Stripe live key': rb'(?:sk|rk)_live_[A-Za-z0-9]{20,}',
    'npm token': rb'npm_[A-Za-z0-9]{36}',
    'Anthropic key': rb'sk-ant-[A-Za-z0-9_-]{20,}',
    'Google API key': rb'AIza[0-9A-Za-z_-]{35}',
    'credential URL': rb'https?://[^\s/:]+:[^\s/@]+@',
    'kubeconfig credentials': rb'(?m)^\s*(?:client-key-data|client-certificate-data):\s*\S+',
}
store_artwork = {
    f'apps/store/public/images/{name}.webp'
    for name in ('hero', 'construction', 'property', 'fund')
} | {
    # The Demos portal reuses the template illustrations (apps/demos/tests/unit.test.mjs keeps them identical).
    f'apps/demos/public/images/{name}.webp'
    for name in ('construction', 'property', 'fund')
}
# Console brand assets shared by the Store admin and the portal: the OdooTec logo (no metadata
# chunks) and two SIL OFL fonts from Fontsource 5.3.0. Pinned by SHA-256 so any change is reviewed.
console_assets = {
    'odootec-logo.png': 'a2f7c5f6eef8894729e2636a044255f8a24c2f19e163e31d21e70dcdae7a3997',
    # 180px tab and home-screen icon (purple T and swoosh from the logo); IHDR, sRGB, IDAT, IEND only.
    'odootec-icon.png': '0083ae19dc4a19a8d8c30d1603b8d45c4b3f99998d3979d43d52f36fef2b2cfd',
    'fonts/cormorant-garamond-latin-600.woff2': 'ae062b6d5ae308e7edf61b28b07b9984bbb6e961b1f34d9b2c2f4389c33f21ea',
    'fonts/plus-jakarta-sans-latin-wght.woff2': '153fc85b70298beeb1d61a5f723331649e7f23bb77302a66e61cb3e2fbdb5e79',
}
console_assets = {
    f'apps/{app}/src/console/{asset}': digest
    for app in ('store', 'ui', 'demos') for asset, digest in console_assets.items()
} | {
    f'experiments/demos-dotnet/consultant-frontend/app/{asset}': digest
    for asset, digest in console_assets.items() if asset.startswith('fonts/')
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
                     'project-monitor.json', 'github.mjs', 'server.mjs',
                     'builds.mjs', 'project-workload.mjs', 'project-imports.mjs', 'project-backups.mjs', 'staging-capacity.mjs', 'infrastructure.mjs',
                     'saas-updates.mjs', 'managed-saas.mjs', 'development-instances.mjs'}
    portal_asset = path.parent == pathlib.PurePosixPath('apps/portal/chart/app') and path.stem in portal_assets
    terminal_dirs = {pathlib.PurePosixPath('apps/portal/chart/terminal')}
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
        # These reviewed PDFs (sample accounts; tenant names and secrets omitted) ship with the handover.
        # The customer security overview omits internal addresses, hosts, accounts and customer names.
        admin_guide = (name in {'docs/saas-admin-operations-guide.pdf', 'docs/reports/hmlab-infrastructure.pdf',
                                'docs/reports/OdooTec-Infrastructure-Security-Overview.pdf'}
                       and re.match(rb'^%PDF-[12]\.[0-9]\r?\n', blob)
                       and blob.rstrip().endswith(b'%%EOF'))
        # Operation guides (docs/guides): rendered PDFs and their reviewed, redacted screenshots.
        guide_dir = path.parts[:2] == ('docs', 'guides')
        guide_file = guide_dir and (
            (path.suffix == '.pdf' and re.match(rb'^%PDF-[12]\.[0-9]\r?\n', blob) and blob.rstrip().endswith(b'%%EOF'))
            or (path.suffix == '.jpg' and blob[:3] == b'\xff\xd8\xff')
            or (path.suffix == '.png' and blob[:8] == b'\x89PNG\r\n\x1a\n'))
        import hashlib
        console_asset = console_assets.get(name) == hashlib.sha256(blob).hexdigest()
        if not admin_guide and not guide_file and not console_asset and not (name in store_artwork and simple_webp):
            errors.append((name, 'unexpected binary file; review before publishing'))
            continue
    for label, pattern in patterns.items():
        if re.search(pattern, blob):
            errors.append((name, label))
    # Templates may construct Secrets, but committed literal Secret manifests are disallowed.
    if path.suffix in {'.yaml', '.yml', '.json'} and not name.startswith('apps/portal/chart/templates/'):
        if re.search(rb'(?m)^kind:\s*Secret\s*$', blob) or re.search(rb'"kind"\s*:\s*"Secret"', blob):
            errors.append((name, 'literal Kubernetes Secret resource'))
# Compressed twins (X.gz next to X, e.g. apps/portal/chart/app/github.mjs.gz): the chart ships the .gz,
# so a twin that no longer decompresses to its source silently deploys old code. Every pair is checked
# on every run (also with --staged), so editing only the source is caught too.
import gzip
tracked = set(git('ls-files', '-z').decode().split('\0')) - {''}
for name in sorted(n for n in tracked if n.endswith('.gz') and n[:-3] in tracked):
    try:
        twin = gzip.decompress(git('show', ':' + name))
    except (OSError, EOFError, subprocess.CalledProcessError):
        errors.append((name, 'compressed twin cannot be read'))
        continue
    if twin != git('show', ':' + name[:-3]):
        errors.append((name, 'stale compressed twin; regenerate with: gzip -n -9 -c ' + name[:-3] + ' > ' + name))
# The portal mounts the terminal-assets modules ConfigMap by digest (apps/portal/chart/app/modules.digest); a stale
# digest names a ConfigMap that does not exist and the new portal pod cannot start.
modules = sorted(n for n in tracked if n.startswith('apps/portal/terminal-chart/modules/') and n.endswith('.gz'))
if modules:
    import hashlib
    import posixpath
    def module_bytes(name):
        blob = git('show', ':' + name)
        # A symlink is stored as its target path: read the file it points to.
        if git('ls-files', '-s', name).split()[0] == b'120000':
            blob = git('show', ':' + posixpath.normpath(posixpath.join(posixpath.dirname(name), blob.decode())))
        return blob
    joined = ''.join(hashlib.sha256(module_bytes(n)).hexdigest() for n in modules)
    expected = hashlib.sha256(joined.encode()).hexdigest()[:12]
    recorded = git('show', ':apps/portal/chart/app/modules.digest').decode().strip()
    if recorded != expected:
        errors.append(('apps/portal/chart/app/modules.digest', 'stale modules digest; regenerate with: python3 scripts/portal-modules-digest.py --write'))
if errors:
    for name, reason in errors:
        print(f'BLOCKED {name}: {reason}', file=sys.stderr)
    sys.exit(1)
print('Repository guard passed: no excluded files or recognized credential patterns in the index.')
