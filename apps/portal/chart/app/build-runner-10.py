"""Trusted build helper for the Odoo 10 image (Python 2.7; build-runner.py is the Odoo 18-20 runner).

Same protocol as build-runner.py (BUILD_MODULES:, BUILD_MODULE_PLAN:, BUILD_WARNING:, BUILD_CHECK_PASSED, ...).
Odoo 10 differences: Python 2.7 and psycopg2 2.5 in the image, __openerp__.py manifests, --no-xmlrpc,
no --test-tags or --with-demo, no neutralize_database, administrator base.user_root, attachments moved
with hmlab_shared_state's _hmlab_move_to_database(), and an addons folder must contain a module.
Written in the Python 2/3 common subset so the pure functions are tested by scripts/check.sh.
Repository code runs only in check/upgrade, never during extraction.
"""
from __future__ import print_function

import ast
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import xml.etree.ElementTree as ET

WORK = '/work'
RUNNER = '/runner'
BUNDLE = '/bundle'
# Odoo 10 refuses an addons folder without a module; /work/addons is on every addons path.
PLACEHOLDER = 'hmlab_addons_placeholder'
RESERVED = ('hmlab_shared_state', PLACEHOLDER)
MANIFESTS = ('__manifest__.py', '__openerp__.py')


def emit(line):
    print(line)
    sys.stdout.flush()


def write_file(path, data):
    directory = os.path.dirname(path)
    if directory and not os.path.isdir(directory):
        os.makedirs(directory)
    with io.open(path, 'wb') as output:
        output.write(data)


def dsn(timeout=5):
    value = os.environ['HMLAB_SESSION_DSN']
    # psycopg2 2.5 refuses keyword arguments next to a DSN; libpq reads the URI's.
    return value + ('&' if '?' in value else '?') + 'connect_timeout=%d' % timeout


def safe_parts(name):
    parts = [part for part in name.split('/') if part not in ('', '.')]
    if name.startswith('/') or '..' in parts or '\\' in name:
        raise ValueError('Unsafe archive path')
    return parts


def extract():
    metadata = json.loads(io.open(os.path.join(RUNNER, 'archive.json'), encoding='utf-8').read())
    archive = b''.join(io.open(os.path.join(BUNDLE, name), 'rb').read() for name in metadata['parts'])
    if hashlib.sha256(archive).hexdigest() != metadata['sha256']:
        raise ValueError('Source archive checksum mismatch')
    destination = os.path.join(WORK, 'addons')
    if not os.path.isdir(destination):
        os.makedirs(destination)
    total = count = 0
    requirements_seen = False
    entries = []
    root_modules = set()
    source = tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz')
    try:
        for member in source:
            total += member.size
            count += 1
            if total > 64 * 1024 * 1024 or count > 10000:
                raise ValueError('Repository exceeds the 64 MiB / 10000 entry build limit')
            relative = safe_parts(member.name)[1:]
            if not relative:
                continue
            entries.append((member, relative))
            if len(relative) == 2 and relative[0] != 'addons' and relative[1] in MANIFESTS and not member.isdir():
                root_modules.add(relative[0])
        for member, relative in entries:
            if relative == ['requirements.txt'] and member.isfile():
                requirements_seen = True
                if source.extractfile(member).read().strip():
                    emit('HMLAB_REQUIREMENTS:blocked')
                    raise ValueError('Python requirements need an administrator-built base image; automatic pip installation is not enabled')
            if member.isdir():
                continue
            if relative[0] == 'addons':
                addon_path = relative[1:]
                if len(addon_path) < 2:
                    raise ValueError('Place each addon in <module>/ or addons/<module>/')
                if addon_path[0] in root_modules:
                    raise ValueError('Addon appears at the repository root and under addons/: ' + addon_path[0])
            elif relative[0] in root_modules:
                addon_path = relative
            else:
                continue
            if not member.isfile() or member.size > 8 * 1024 * 1024:
                raise ValueError('Addon links, submodules and files over 8 MiB are unsupported')
            if addon_path[0] in RESERVED:
                raise ValueError(addon_path[0] + ' is reserved')
            content = source.extractfile(member).read()
            target = os.path.join(destination, *addon_path)
            if target.endswith('.py'):
                ast.parse(content, filename=target)
            if target.endswith('.xml'):
                try:
                    ET.fromstring(content)
                except ET.ParseError as error:
                    raise ValueError('Invalid XML in ' + '/'.join(addon_path) + ': ' + str(error))
            write_file(target, content)
    finally:
        source.close()
    emit('HMLAB_REQUIREMENTS:empty' if requirements_seen else 'HMLAB_REQUIREMENTS:absent')
    modules, versions = [], {}
    for name in sorted(os.listdir(destination)):
        manifest_path = next((os.path.join(destination, name, item) for item in MANIFESTS
                              if os.path.isfile(os.path.join(destination, name, item))), None)
        if not manifest_path:
            continue
        if not re.match(r'[A-Za-z_][A-Za-z0-9_]*\Z', name):
            raise ValueError('Invalid addon directory name')
        manifest = ast.literal_eval(io.open(manifest_path, encoding='utf-8').read())
        if not isinstance(manifest, dict):
            raise ValueError('Addon manifest must be a dictionary')
        if manifest.get('installable', True):
            modules.append(name)
            versions[name] = manifest.get('version', '1.0')
    if not modules:
        # Odoo 10 counts a folder as a module only with both __init__.py and a manifest.
        write_file(os.path.join(destination, PLACEHOLDER, '__init__.py'), b'')
        write_file(os.path.join(destination, PLACEHOLDER, '__manifest__.py'),
                   b"{'name': 'HMLAB empty addons placeholder', 'installable': False}\n")
    write_file(os.path.join(WORK, 'versions.json'), json.dumps(versions).encode('utf-8'))
    write_file(os.path.join(WORK, 'modules.json'), json.dumps(modules).encode('utf-8'))
    emit('BUILD_MODULES:' + json.dumps(modules))
    emit('Validated source syntax, XML and manifests: ' + (', '.join(modules) or 'no customer addons'))


def query(sql, params=None, fetch='all'):
    import psycopg2
    connection = psycopg2.connect(dsn())
    try:
        with connection:
            with connection.cursor() as cursor:
                cursor.execute(sql, params)
                return cursor.fetchall() if fetch == 'all' else cursor.fetchone() if fetch == 'one' else None
    finally:
        connection.close()


def table_exists(name):
    return bool(query('SELECT to_regclass(%s)', ('public.' + name,), 'one')[0])


def validate_storage():
    if not table_exists('ir_attachment'):
        return  # Brand-new database, initialized by this build.
    if query('SELECT count(*) FROM public.ir_attachment WHERE store_fname IS NOT NULL', fetch='one')[0]:
        raise ValueError('File-backed attachments are present. Migrate them to PostgreSQL using the original filestore before deploying; production is unchanged during checks.')
    row = query("SELECT value FROM public.ir_config_parameter WHERE key='ir_attachment.location'", fetch='one')
    if not row or row[0] != 'db':
        raise ValueError('Enable PostgreSQL attachment storage before deploying this project')


def neutralize():
    """Odoo 10 has no neutralize_database: stop the integrations a copy must never run."""
    statements = ['UPDATE ir_cron SET active = false', 'UPDATE ir_mail_server SET active = false']
    if table_exists('fetchmail_server'):
        statements.append('UPDATE fetchmail_server SET active = false')
    if table_exists('payment_acquirer'):
        statements.append("UPDATE payment_acquirer SET environment = 'test' WHERE environment = 'prod'")
    for statement in statements:
        query(statement, fetch=None)
    emit('Neutralized: crons, outgoing and incoming mail servers and payment acquirers (Odoo 10)')


def version_key(version):
    parts = [int(part) for part in version.split('.')]
    while parts and parts[-1] == 0:
        parts.pop()
    return tuple(parts)


def older_modules(versions, installed, normalize=lambda v: v):
    older = []
    for name in sorted(set(versions) & set(installed)):
        if installed[name] and version_key(normalize(versions[name])) < version_key(installed[name]):
            older.append((name, installed[name], normalize(versions[name])))
    return older


def module_plan(versions, installed, previous=(), development=False, policy='all', selected=(), normalize=lambda v: v):
    missing = (set(previous) - set(versions)) & set(installed)
    if missing:
        raise ValueError('Uninstall removed addons before deleting their source: ' + ', '.join(sorted(missing)))
    if policy not in ('all', 'selected', 'none'):
        raise ValueError('Invalid Development module installation policy')
    install = []
    if development:
        install = sorted(set(versions) if policy == 'all' else set(selected) & set(versions) if policy == 'selected' else set())
        if policy == 'selected' and set(selected) - set(versions):
            raise ValueError('Selected Development modules are missing from the repository')
    upgrades = []
    for name in sorted(set(versions) & set(installed)):
        current = installed[name]
        if not current:
            raise ValueError('Cannot determine installed version for ' + name)
        if version_key(normalize(versions[name])) > version_key(current):
            upgrades.append(name)
    return {'install': sorted(set(install) - set(installed)), 'upgrade': upgrades,
            'available': sorted(set(versions) - set(installed) - set(install))}


def database_modules():
    if not table_exists('ir_module_module'):
        return {}
    return dict(query("SELECT name, latest_version FROM ir_module_module WHERE state IN ('installed', 'to upgrade', 'to remove')"))


def canonical_version(version):
    from odoo.modules.module import adapt_version
    return adapt_version(version)


def run(command, stdin=None):
    """Runs a command (Python 2 has no subprocess.run) and returns its combined output when captured."""
    if stdin is None:
        subprocess.check_call(command)
        return None
    process = subprocess.Popen(command, stdin=subprocess.PIPE, universal_newlines=True)
    process.communicate(stdin)
    if process.returncode:
        raise subprocess.CalledProcessError(process.returncode, command[:3])
    return None


INSTALL_WRAPPER = re.compile(r'^(subprocess\.)?CalledProcessError\b|^SystemExit\b')
INSTALL_EXCEPTION = re.compile(r'^[A-Za-z_][\w.]*(Error|Exception|Warning)\b(:|$)')


def install_failure_reason(output):
    lines = [line.rstrip() for line in output.splitlines() if not re.search(r'password|secret|token', line, re.I)]
    reason = next((line for line in reversed(lines) if INSTALL_EXCEPTION.match(line) and not INSTALL_WRAPPER.match(line)), '')
    if not reason:
        reason = next((line.split(': ', 1)[-1] for line in reversed(lines) if re.search(r'\s(ERROR|CRITICAL)\s', line)), 'Odoo exited with an error')
    loading = next((m.group(1) for line in reversed(lines) for m in [re.search(r'odoo\.modules\.loading: loading (\S+/\S+)', line)] if m), '')
    return (reason + (' while loading ' + loading if loading and 'loading' not in reason else ''))[:500]


def odoo_command(addons, *extra):
    return ['/entrypoint.sh', 'odoo', '-d', 'odoo', '--workers=0', '--max-cron-threads=0', '--stop-after-init',
            '--load=base,web,hmlab_shared_state', '--addons-path=' + addons, '--no-xmlrpc'] + list(extra)


def install_trial(modules, addons):
    process = subprocess.Popen(odoo_command(addons, '--without-demo=all', '-i', ','.join(sorted(modules))),
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT, universal_newlines=True)
    output = process.communicate()[0]
    sys.stdout.write(output)
    if process.returncode:
        emit('BUILD_INSTALL_WARNING:' + json.dumps({'modules': sorted(modules), 'reason': install_failure_reason(output)}))
    else:
        emit('BUILD_INSTALL_CHECKED:' + json.dumps(sorted(modules)))


def demo_options(fresh):
    """Odoo 10 loads demo data unless --without-demo=all (there is no --with-demo)."""
    if os.environ.get('BUILD_DEMO_DATA') != 'true':
        return ['--without-demo=all']
    if os.environ.get('BUILD_DEVELOPMENT') != 'true' or not fresh:
        raise ValueError('Demo data is only allowed on a new Development database')
    return []


SETUP = '''
import os
env['ir.module.module'].sudo().update_list()
p = env['ir.config_parameter'].sudo()
# Odoo 10's force_storage() skips field attachments; hmlab_shared_state moves every attachment.
env['ir.attachment']._hmlab_move_to_database()
if os.environ.get('HMLAB_CONNECT_PASSWORD') and not p.get_param('hmlab.connect_initialized'):
    admin = env.ref('base.user_root')
    if os.environ.get('HMLAB_ENVIRONMENT') != 'staging' or getattr(admin, '_hmlab_connect_version', 1) < 2:
        admin.write({'password': os.environ['HMLAB_CONNECT_PASSWORD']})
    p.set_param('hmlab.connect_initialized', '1')
if os.environ.get('HMLAB_CONNECT_HOST'):
    p.set_param('web.base.url', 'https://' + os.environ['HMLAB_CONNECT_HOST'])
p.set_param('report.url', 'http://127.0.0.1:8069')
if os.environ.get('BUILD_REVISION'):
    p.set_param('hmlab.deployed_revision', os.environ['BUILD_REVISION'])
env.cr.execute("CREATE OR REPLACE VIEW public.hmlab_filestore_metrics AS SELECT COALESCE(sum(octet_length(db_datas)),0) AS database_bytes FROM public.ir_attachment WHERE db_datas IS NOT NULL")
env.cr.execute("SELECT 1 FROM pg_roles WHERE rolname='cnpg_metrics_exporter'")
if env.cr.fetchone():
    env.cr.execute("GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter")
env.cr.commit()
'''


def _execute(check):
    if os.environ.get('SAAS_SEED_SHA256') or os.environ.get('SAAS_BOOTSTRAP_MODULE'):
        raise ValueError('SaaS packages are not available for Odoo 10')
    validate_storage()
    fresh = os.environ.get('FRESH_DATABASE') == 'true'
    addons = os.environ['BUILD_ADDONS_PATH'] + ',/work/addons'
    neutralized = check or os.environ.get('HMLAB_NEUTRALIZE_DATABASE') == 'true'
    if neutralized and not fresh:
        neutralize()
    versions = json.loads(io.open(os.path.join(WORK, 'versions.json'), encoding='utf-8').read())
    installed = database_modules()
    plan = module_plan(versions, installed,
                       json.loads(os.environ.get('PREVIOUS_MODULES', '[]')),
                       os.environ.get('BUILD_DEVELOPMENT') == 'true',
                       os.environ.get('DEVELOPMENT_MODULE_POLICY', 'all'),
                       json.loads(os.environ.get('DEVELOPMENT_MODULES', '[]')), canonical_version)
    emit('BUILD_MODULE_PLAN:' + json.dumps(plan, sort_keys=True))
    if os.environ.get('BUILD_REQUIRE_NO_CHANGES') == 'true' and (plan['install'] or plan['upgrade']):
        raise ValueError('Modules changed since the check (install: ' + (', '.join(plan['install']) or 'none') +
                         '; upgrade: ' + (', '.join(plan['upgrade']) or 'none') + '); retry the build for a full upgrade with backups')
    install = plan['install'][:]
    if fresh:
        install += [name for name in ['base', 'hmlab_shared_state', os.environ.get('BUILD_WEB_MODULE', 'web')] if name not in installed]
    extra = demo_options(fresh)
    if install:
        extra += ['-i', ','.join(sorted(set(install)))]
    if plan['upgrade']:
        extra += ['-u', ','.join(plan['upgrade'])]
    if install or plan['upgrade']:
        run(odoo_command(addons, *extra))
    run(['/entrypoint.sh', 'odoo', 'shell', '-d', 'odoo', '--no-xmlrpc', '--addons-path=' + addons], SETUP)
    if neutralized:
        neutralize()
    if check and os.environ.get('BUILD_DEVELOPMENT') != 'true' and plan['available'] and os.environ.get('BUILD_INSTALL_CHECK', 'true') == 'true':
        install_trial(plan['available'], addons)
    if check:
        # Without --test-tags, --test-enable would also test every module installed on a fresh database.
        emit('BUILD_WARNING:' + json.dumps('Odoo 10: repository tests are not run by the platform checks.'))
    if check and os.environ.get('BUILD_DEVELOPMENT') != 'true':
        for name, database, branch in older_modules(versions, installed, canonical_version):
            emit('BUILD_WARNING:' + json.dumps(name + ': the database has ' + database + ' but this commit has ' + branch +
                 ' (older). Odoo does not downgrade modules; merge Production into this branch.'))
    emit('BUILD_CHECK_PASSED' if check else 'BUILD_UPGRADE_PASSED')


def execute(check):
    if check or os.environ.get('BACKUP_LOCK_ENABLED') != 'true':
        return _execute(check)
    import psycopg2
    connection = psycopg2.connect(dsn(15))
    connection.autocommit = True
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_advisory_lock(704821914241)')
        return _execute(check)
    finally:
        connection.close()


if __name__ == '__main__':
    {'extract': extract, 'check': lambda: execute(True), 'upgrade': lambda: execute(False)}[sys.argv[1]]()
