"""Trusted build helper. Repository code runs only in check/upgrade, never during extraction."""
import ast
import base64
import hashlib
import io
import json
import os
import re
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile
from tempfile import NamedTemporaryFile, mkdtemp
import xml.etree.ElementTree as ET

WORK = Path('/work')
RUNNER = Path('/runner')
BUNDLE = Path('/bundle')
# The Odoo database: 'odoo', or a demo's own database on the shared demo database (shared-database.mjs).
DATABASE = os.environ.get('HMLAB_DATABASE') or 'odoo'


def requirement_lines(content):
    """Lines of requirements.txt that name packages (not blank, comments or pip options)."""
    lines = [line.strip() for line in content.decode('utf-8', 'replace').splitlines()]
    return [line for line in lines if line and not line.startswith(('#', '-'))]


def extract():
    metadata = json.loads((RUNNER / 'archive.json').read_text())
    archive = b''.join((BUNDLE / name).read_bytes() for name in metadata['parts'])
    if hashlib.sha256(archive).hexdigest() != metadata['sha256']:
        raise ValueError('Source archive checksum mismatch')
    destination = WORK / 'addons'
    destination.mkdir(parents=True, exist_ok=True)
    total = count = 0
    requirements_seen = requirements_installed = False
    entries = []
    root_modules = set()
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as source:
        # Discover root addons before copying files, regardless of archive order.
        for member in source:
            total += member.size
            count += 1
            if total > 64 * 1024 * 1024 or count > 10000:
                raise ValueError('Repository exceeds the 64 MiB / 10000 entry build limit')
            path = PurePosixPath(member.name)
            if path.is_absolute() or '..' in path.parts:
                raise ValueError('Unsafe archive path')
            relative = path.parts[1:]
            if not relative:
                continue
            entries.append((member, relative))
            if (len(relative) == 2 and relative[0] != 'addons'
                    and relative[1] == '__manifest__.py' and not member.isdir()):
                root_modules.add(relative[0])

        for member, relative in entries:
            if relative == ('requirements.txt',) and member.isfile():
                requirements_seen = True
                content = source.extractfile(member).read()
                if requirement_lines(content):
                    # Installed packages (python-deps.mjs): the portal built this image for exactly this file.
                    if hashlib.sha256(content).hexdigest() == os.environ.get('BUILD_REQUIREMENTS_SHA256'):
                        requirements_installed = True
                    else:
                        print('HMLAB_REQUIREMENTS:blocked', flush=True)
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
            if addon_path[0] == 'hmlab_shared_state':
                raise ValueError('hmlab_shared_state is reserved')
            target = destination.joinpath(*addon_path)
            target.parent.mkdir(parents=True, exist_ok=True)
            content = source.extractfile(member).read()
            if target.suffix == '.py':
                ast.parse(content, filename=str(target))
            if target.suffix == '.xml':
                try:
                    ET.fromstring(content)
                except ET.ParseError as error:
                    raise ValueError('Invalid XML in ' + '/'.join(addon_path) + ': ' + str(error)) from None
            target.write_bytes(content)
    print('HMLAB_REQUIREMENTS:' + ('installed' if requirements_installed else 'empty' if requirements_seen else 'absent'), flush=True)
    modules = []
    versions = {}
    for path in sorted(destination.glob('*/__manifest__.py')):
        name = path.parent.name
        if not name.isidentifier():
            raise ValueError('Invalid addon directory name')
        manifest = ast.literal_eval(path.read_text())
        if not isinstance(manifest, dict):
            raise ValueError('Addon manifest must be a dictionary')
        if manifest.get('installable', True):
            modules.append(name)
            versions[name] = manifest.get('version', '1.0')
    (WORK / 'versions.json').write_text(json.dumps(versions))
    (WORK / 'modules.json').write_text(json.dumps(modules))
    print('BUILD_MODULES:' + json.dumps(modules), flush=True)
    print('Validated source syntax, XML and manifests: ' + (', '.join(modules) or 'no customer addons'), flush=True)


def validate_storage():
    import psycopg2
    with psycopg2.connect(os.environ['HMLAB_SESSION_DSN'], connect_timeout=5) as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT to_regclass('public.ir_attachment')")
            if not cursor.fetchone()[0]:
                return  # Brand-new database, initialized by this build.
            cursor.execute("SELECT count(*) FROM public.ir_attachment WHERE store_fname IS NOT NULL")
            if cursor.fetchone()[0]:
                raise ValueError('File-backed attachments are present. Migrate them to PostgreSQL using the original filestore before deploying; production is unchanged during checks.')
            cursor.execute("SELECT value FROM public.ir_config_parameter WHERE key='ir_attachment.location'")
            row = cursor.fetchone()
            if not row or row[0] != 'db':
                raise ValueError('Enable PostgreSQL attachment storage before deploying this project')


NEUTRALIZE = """
from odoo.modules.neutralize import neutralize_database
env.cr.execute("DELETE FROM ir_mail_server WHERE name = 'neutralization - disable emails' AND smtp_host = 'invalid'")
neutralize_database(env.cr)
env.invalidate_all()
env.cr.commit()
"""


def neutralize(addons):
    subprocess.run(['/entrypoint.sh', 'odoo', 'shell', '-d', DATABASE, '--no-http',
                    '--workers=0', '--max-cron-threads=0', '--addons-path=' + addons],
                   input=NEUTRALIZE, text=True, check=True)


def version_key(version):
    parts = [int(part) for part in version.split('.')]
    while parts and parts[-1] == 0:
        parts.pop()
    return tuple(parts)


def older_modules(versions, installed, normalize=lambda v: v):
    """Installed modules whose version in this commit is lower than in the database (Odoo cannot downgrade)."""
    older = []
    for name in sorted(set(versions) & set(installed)):
        if installed[name] and version_key(normalize(versions[name])) < version_key(installed[name]):
            older.append((name, installed[name], normalize(versions[name])))
    return older


def module_plan(versions, installed, previous=(), development=False, policy='all', selected=(), normalize=lambda v: v):
    """Plan from the target database, never from the staging database's activation state."""
    missing = (set(previous) - set(versions)) & set(installed)
    if missing:
        raise ValueError('Uninstall removed addons before deleting their source: ' + ', '.join(sorted(missing)))
    if policy not in ('all', 'standard', 'selected', 'none'):
        raise ValueError('Invalid Development module installation policy')
    install = []
    if development:
        # 'standard' installs the repository like 'all'; _execute adds the standard Odoo addons.
        install = sorted(set(versions) if policy in ('all', 'standard') else set(selected) & set(versions) if policy == 'selected' else set())
        if policy == 'selected' and set(selected) - set(versions):
            raise ValueError('Selected Development modules are missing from the repository')
    upgrades = []
    for name in sorted(set(versions) & set(installed)):
        current = installed[name]
        if not current:
            raise ValueError('Cannot determine installed version for ' + name)
        incoming = normalize(versions[name])
        if version_key(incoming) > version_key(current):
            upgrades.append(name)
    return {'install': sorted(set(install) - set(installed)), 'upgrade': upgrades,
            'available': sorted(set(versions) - set(installed) - set(install))}


def database_modules():
    import psycopg2
    with psycopg2.connect(os.environ['HMLAB_SESSION_DSN'], connect_timeout=5) as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT to_regclass('public.ir_module_module')")
            if not cursor.fetchone()[0]:
                return {}
            cursor.execute("SELECT name, latest_version FROM ir_module_module WHERE state IN ('installed', 'to upgrade', 'to remove')")
            return dict(cursor.fetchall())


def canonical_version(version):
    from odoo.modules.module import adapt_version
    return adapt_version(version)


def require_empty_saas_database():
    import psycopg2
    with psycopg2.connect(os.environ['HMLAB_SESSION_DSN'], connect_timeout=5) as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public')")
            if cursor.fetchone()[0]:
                raise ValueError('SaaS initialization requires an empty PostgreSQL database')


def restore_saas_seed():
    require_empty_saas_database()
    checksum = hashlib.sha256()
    with NamedTemporaryFile(dir=WORK, prefix='seed-', suffix='.dump') as dump:
        parts = sorted(Path('/seed').glob('part-*'))
        if not parts:
            raise ValueError('No SaaS seed shards were mounted')
        for part in parts:
            chunk = part.read_bytes()
            checksum.update(chunk)
            dump.write(chunk)
        dump.flush()
        if checksum.hexdigest() != os.environ['SAAS_SEED_SHA256']:
            raise ValueError('SaaS database seed checksum mismatch')
        pg = dict(os.environ, PGHOST=os.environ['HOST'], PGUSER=os.environ['USER'], PGPASSWORD=os.environ['PASSWORD'])
        subprocess.run(['pg_restore', '--single-transaction', '--no-owner', '--no-acl',
                        '--dbname=' + DATABASE, dump.name], env=pg, check=True)
    if 'base' not in database_modules():
        raise ValueError('The SaaS seed does not contain an initialized Odoo database')


INSTALL_WRAPPER = re.compile(r'^(subprocess\.)?CalledProcessError\b|^SystemExit\b')
INSTALL_EXCEPTION = re.compile(r'^[A-Za-z_][\w.]*(Error|Exception|Warning)\b(:|$)')


def install_failure_reason(output):
    """The real exception (not the runner's wrapper) and the data file being loaded, for a warning line."""
    lines = [line.rstrip() for line in output.splitlines() if not re.search(r'password|secret|token', line, re.I)]
    reason = next((line for line in reversed(lines) if INSTALL_EXCEPTION.match(line) and not INSTALL_WRAPPER.match(line)), '')
    if not reason:
        reason = next((line.split(': ', 1)[-1] for line in reversed(lines) if re.search(r'\s(ERROR|CRITICAL)\s', line)), 'Odoo exited with an error')
    loading = next((m.group(1) for line in reversed(lines) for m in [re.search(r'odoo\.modules\.loading: loading (\S+/\S+)', line)] if m), '')
    return (reason + (' while loading ' + loading if loading and 'loading' not in reason else ''))[:500]


def install_trial(modules, addons):
    """Odoo.sh-style warning: try installing repository addons that are not installed yet on the check copy.
    The check database is thrown away; a failure never fails the build, it is reported as a warning."""
    command = ['/entrypoint.sh', 'odoo', '-d', DATABASE, '--workers=0', '--max-cron-threads=0', '--stop-after-init',
               '--without-demo=all', '--load=base,web,hmlab_shared_state', '--addons-path=' + addons,
               '-i', ','.join(sorted(modules)), '--http-interface=127.0.0.1']
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    print(result.stdout, end='', flush=True)
    if result.returncode:
        print('BUILD_INSTALL_WARNING:' + json.dumps({'modules': sorted(modules), 'reason': install_failure_reason(result.stdout)}), flush=True)
    else:
        print('BUILD_INSTALL_CHECKED:' + json.dumps(sorted(modules)), flush=True)


def retest_modules(changed, versions, installed, plan):
    """Installed repository modules whose files changed and that the plan does not already install or upgrade."""
    if '*' in changed:
        changed = list(versions)
    skip = set(plan['install']) | set(plan['upgrade'])
    return sorted(name for name in set(changed) if name in versions and name in installed and name not in skip)


TEST_TAG = re.compile(r'^-?(?:[A-Za-z_]\w*)?(?:/[A-Za-z_]\w*)?(?::[A-Za-z_]\w*)?(?:\.[A-Za-z_]\w*)?(?:\[[A-Za-z0-9_.,:=/-]*\])?$')


def standard_modules(addons, repository):
    """Branch Settings 'All standard Odoo and repository modules' (Odoo.sh): every installable standard addon on the
    addons path besides the repository. Test, hardware and localization addons are left out (hundreds of
    localizations would make every build install for an hour); platform addons under /mnt come in on their own."""
    return standard_plan(addons, repository)[0]


def standard_plan(addons, repository):
    """The standard addons to install, and the addons that cannot install in this image (missing external
    dependencies). An addon that depends on one of those, directly or not, is left out too. The blocked addons must
    also be hidden from Odoo (shadow_addons), or an auto_install one is pulled in once its dependencies are installed
    (social_push_notifications needs google_auth and installs itself with social and website)."""
    import odoo
    # Odoo 19 and later ship odoo as a namespace package (no __init__.py, so odoo.__file__ is None).
    core = [Path(path) / 'addons' for path in getattr(odoo, '__path__', None) or [Path(odoo.__file__).parent]]
    paths = [Path(path) for path in addons.split(',') if path]
    manifests = {}
    for root in core + paths:
        for manifest in sorted(root.glob('*/__manifest__.py')) if root.is_dir() else []:
            if manifest.parent.name in manifests:
                continue  # the first one on the addons path wins, as in Odoo
            try:
                manifests[manifest.parent.name] = (root, ast.literal_eval(manifest.read_text()))
            except (ValueError, SyntaxError, OSError):
                manifests[manifest.parent.name] = (root, None)
    blocked = {name for name, (_, data) in manifests.items()
               if data is not None and data.get('installable', True) and not external_dependencies_met(data)}
    unusable = blocked | {name for name, (_, data) in manifests.items() if data is None or not data.get('installable', True)}
    changed = True
    while changed:
        changed = False
        for name, (_, data) in manifests.items():
            if name not in unusable and any(dep not in manifests or dep in unusable for dep in data.get('depends') or []):
                unusable.add(name)
                changed = True
    standard_roots = set(core) | {path for path in paths if not str(path).startswith(('/mnt/', '/work/'))}
    names = {name for name, (root, data) in manifests.items()
             if root in standard_roots and name not in unusable and name not in repository
             and not name.startswith(('test_', 'hw_', 'l10n_')) and not name.endswith('_test')
             and not str(data.get('category', '')).startswith(('Hidden/Tests', 'Tests'))}
    return sorted(names), sorted(blocked)


def shadow_addons(names, directory):
    """An addons directory, placed first on the addons path, where each named addon is a stub marked not installable,
    so Odoo neither installs nor auto-installs it. Returns the directory."""
    for name in names:
        Path(directory, name).mkdir(parents=True, exist_ok=True)
        Path(directory, name, '__init__.py').write_text('')
        Path(directory, name, '__manifest__.py').write_text(repr({'name': name, 'installable': False, 'license': 'LGPL-3'}) + '\n')
    return directory


def external_dependencies_met(manifest):
    """Whether an addon's external dependencies are present in the image, as Odoo checks them before installing it
    (for example account_winbooks_import needs the dbfread package). Addons that cannot install are left out."""
    import importlib.metadata
    import importlib.util
    import shutil
    dependencies = manifest.get('external_dependencies') or {}
    for package in dependencies.get('python') or []:
        try:
            importlib.metadata.distribution(package)
        except (importlib.metadata.PackageNotFoundError, ValueError):
            try:
                if importlib.util.find_spec(package) is None:
                    return False
            except (ImportError, ValueError):
                return False
    return all(shutil.which(binary) for binary in dependencies.get('bin') or [])


def test_options(check, development, tested):
    """Odoo test flags for a check. Development branches choose (Branch Settings): tests of the installed and upgraded
    modules, none, or their own test tags."""
    mode = os.environ.get('BUILD_TESTS', 'modules') if development else 'modules'
    if not check or mode == 'off':
        return ['--no-http']
    if mode == 'tags':
        tags = [tag.strip() for tag in re.findall(r'(?:[^,\[]|\[[^\]]*\])+', os.environ.get('BUILD_TEST_TAGS', ''))]
        tags = [tag for tag in tags if tag]
        if not tags or len(tags) > 50 or any(tag == '-' or not TEST_TAG.match(tag) for tag in tags):
            raise ValueError('Invalid test tags in the branch settings')
        return ['--test-enable', '--test-tags=' + ','.join(tags), '--http-interface=127.0.0.1']
    if mode != 'modules':
        raise ValueError('Invalid test suite option in the branch settings')
    return ['--test-enable', '--test-tags=' + (','.join('/' + name for name in tested) or '/__hmlab_no_module_tests__'),
            '--http-interface=127.0.0.1']


def demo_option(fresh):
    """Odoo.sh-style demo data, only for a Development build's new database.
    Odoo decides demo data when base is installed, so it never reaches existing Production or Staging data."""
    if os.environ.get('BUILD_DEMO_DATA') != 'true':
        return '--without-demo=all'
    if os.environ.get('BUILD_DEVELOPMENT') != 'true' or not fresh:
        raise ValueError('Demo data is only allowed on a new Development database')
    # --with-demo exists from Odoo 19; Odoo 18 and older load demo data unless --without-demo is given.
    return '--with-demo' if odoo_major() >= 19 else None


def odoo_major():
    import odoo.release
    return int(re.sub(r'\D', '', str(odoo.release.version_info[0])) or 0)


def _execute(check):
    validate_storage()
    seeded = bool(os.environ.get('SAAS_SEED_SHA256'))
    bootstrap = os.environ.get('SAAS_BOOTSTRAP_MODULE')
    fresh = os.environ.get('FRESH_DATABASE') == 'true'
    if bootstrap:
        if seeded or not fresh or bootstrap != 'initial_database' or os.environ.get('BUILD_DEVELOPMENT') == 'true':
            raise ValueError('The SaaS bootstrap module is only allowed on a fresh database')
        require_empty_saas_database()
    if seeded:
        restore_saas_seed()
    addons = os.environ['BUILD_ADDONS_PATH'] + ',/work/addons'
    neutralized = check or os.environ.get('HMLAB_NEUTRALIZE_DATABASE') == 'true'
    # Existing test copies must be scrubbed before executing repository tests.
    if neutralized and (seeded or not fresh):
        neutralize(addons)
    versions = json.loads((WORK / 'versions.json').read_text())
    installed = database_modules()
    plan = module_plan(versions, installed,
                       json.loads(os.environ.get('PREVIOUS_MODULES', '[]')),
                       os.environ.get('BUILD_DEVELOPMENT') == 'true',
                       os.environ.get('DEVELOPMENT_MODULE_POLICY', 'all'),
                       json.loads(os.environ.get('DEVELOPMENT_MODULES', '[]')), canonical_version)
    if bootstrap:
        if bootstrap not in versions:
            raise ValueError('An installable initial_database addon is required at the repository root or under addons/')
        plan['install'].append(bootstrap)
        plan['available'] = [name for name in plan['available'] if name != bootstrap]
    print('BUILD_MODULE_PLAN:' + json.dumps(plan, sort_keys=True), flush=True)
    # A no-downtime rollout runs this while Odoo keeps serving: it must not install or upgrade anything.
    if os.environ.get('BUILD_REQUIRE_NO_CHANGES') == 'true' and (plan['install'] or plan['upgrade']):
        raise ValueError('Modules changed since the check (install: ' + (', '.join(plan['install']) or 'none') +
                         '; upgrade: ' + (', '.join(plan['upgrade']) or 'none') + '); retry the build for a full upgrade with backups')
    command = ['/entrypoint.sh', 'odoo', '-d', DATABASE, '--workers=0', '--max-cron-threads=0',
               '--stop-after-init', demo_option(fresh), '--load=base,web,hmlab_shared_state',
               '--addons-path=' + addons]
    command = [arg for arg in command if arg is not None]
    install = plan['install'][:]
    if fresh:
        install += [name for name in ['base', 'hmlab_shared_state', os.environ.get('BUILD_WEB_MODULE', 'web')] if name not in installed]
    development = os.environ.get('BUILD_DEVELOPMENT') == 'true'
    if development and fresh and os.environ.get('DEVELOPMENT_MODULE_POLICY') == 'standard':
        names, blocked = standard_plan(addons, versions)
        standard = [name for name in names if name not in installed]
        print('BUILD_STANDARD_MODULES:' + str(len(standard)), flush=True)
        if blocked:
            print('BUILD_STANDARD_SKIPPED (missing external dependencies):' + json.dumps(blocked), flush=True)
            shadow = shadow_addons(blocked, mkdtemp(prefix='hmlab-unavailable-'))
            command = [arg if not arg.startswith('--addons-path=') else '--addons-path=' + shadow + ',' + arg.split('=', 1)[1]
                       for arg in command]
        install += standard
    if install:
        command += ['-i', ','.join(sorted(set(install)))]
    # Check only (a throwaway database): installed modules whose files changed are upgraded here too, so their tests run
    # even without a version bump. The real upgrade still follows the module plan above.
    # A Development instance updated in place (Branch Settings "Update the existing build") upgrades every installed
    # repository module, as the code may have changed without a version bump.
    updating = os.environ.get('BUILD_DEVELOPMENT_UPDATE') == 'true' and not check and not fresh
    retest = retest_modules(['*'], versions, installed, plan) if updating else \
        retest_modules(json.loads(os.environ.get('BUILD_TEST_MODULES', '[]')), versions, installed, plan) \
        if check and os.environ.get('BUILD_DEVELOPMENT') != 'true' and not fresh else []
    if retest:
        print('BUILD_TESTED_MODULES:' + json.dumps(retest), flush=True)
    if plan['upgrade'] or retest:
        command += ['-u', ','.join(sorted(set(plan['upgrade'] + retest)))]
    command += test_options(check, development, sorted(set(plan['install'] + plan['upgrade'] + retest)))
    subprocess.run(command, check=True)
    if bootstrap and bootstrap not in database_modules():
        raise ValueError('The SaaS bootstrap module did not install')
    # Preserve icons/assets made while upgrading; initialize forked databases' Connect identity.
    setup = '''
import os
env['ir.module.module'].sudo().update_list()
p = env['ir.config_parameter'].sudo()
get = getattr(p, 'get_str', None) or p.get_param
set = getattr(p, 'set_str', None) or p.set_param
set('ir_attachment.location', 'db')
env['ir.attachment'].sudo().force_storage()
if os.environ.get('SAAS_LOGIN'):
    from uuid import uuid4
    admin = env.ref('base.user_admin').sudo()
    # Keep service/public users usable by Odoo but disable cloned human logins.
    service_users = [env.ref(x, raise_if_not_found=False) for x in
                     ('base.user_root', 'base.public_user', 'base.default_user', 'base.template_portal_user')]
    excluded = [admin.id] + [user.id for user in service_users if user]
    env['res.users'].sudo().search([('id', 'not in', excluded)]).write({'active': False})
    admin.write({'name': os.environ['SAAS_COMPANY'], 'login': os.environ['SAAS_LOGIN'],
                 'email': os.environ['SAAS_LOGIN'], 'password': os.environ['SAAS_PASSWORD']})
    if os.environ.get('SAAS_RENAME_COMPANY') == 'true':
        env.ref('base.main_company').sudo().write({'name': os.environ['SAAS_COMPANY']})
    set('database.uuid', str(uuid4()))
    set('database.secret', uuid4().hex + uuid4().hex)
    set('web.base.url.freeze', 'True')
    set('hmlab.connect_initialized', '1')
    for table in ('hmlab_http_session', 'hmlab_connect_ticket'):
        env.cr.execute("SELECT to_regclass(%s)", (table,))
        if env.cr.fetchone()[0]:
            env.cr.execute('TRUNCATE ' + table)
    env['ir.mail_server'].sudo().search([]).write({'active': False})
if os.environ.get('HMLAB_CONNECT_PASSWORD') and not get('hmlab.connect_initialized'):
    admin=env.ref('base.user_admin')
    if os.environ.get('HMLAB_ENVIRONMENT') != 'staging' or getattr(admin, '_hmlab_connect_version', 1) < 2:
        admin.write({'password': os.environ['HMLAB_CONNECT_PASSWORD']})
    set('hmlab.connect_initialized', '1')
if os.environ.get('HMLAB_CONNECT_HOST'):
    set('web.base.url', 'https://' + os.environ['HMLAB_CONNECT_HOST'])
set('report.url', 'http://127.0.0.1:8069')
if os.environ.get('BUILD_REVISION'):
    set('hmlab.deployed_revision', os.environ['BUILD_REVISION'])
env.cr.execute("CREATE OR REPLACE VIEW public.hmlab_filestore_metrics AS SELECT COALESCE(sum(octet_length(db_datas)),0) AS database_bytes FROM public.ir_attachment WHERE db_datas IS NOT NULL")
env.cr.execute("SELECT 1 FROM pg_roles WHERE rolname='cnpg_metrics_exporter'")
if env.cr.fetchone():
    env.cr.execute("GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter")
env.cr.commit()
'''
    subprocess.run(['/entrypoint.sh', 'odoo', 'shell', '-d', DATABASE, '--no-http', '--addons-path=' + addons], input=setup, text=True, check=True)
    # New/updated modules can introduce integrations: reapply their native SQL.
    if neutralized:
        neutralize(addons)
    if check and os.environ.get('BUILD_DEVELOPMENT') != 'true' and plan['available'] and os.environ.get('BUILD_INSTALL_CHECK', 'true') == 'true':
        install_trial(plan['available'], addons)
    if check and os.environ.get('BUILD_DEVELOPMENT') != 'true':
        # Printed last so the portal reads it with the install warnings (e.g. a Staging branch behind Production).
        older = older_modules(versions, installed, canonical_version)
        # A Production branch change refuses them: the new branch would run older code on the Production database.
        if older and os.environ.get('BUILD_REFUSE_OLDER_MODULES') == 'true':
            raise ValueError('The new Production branch has older module versions than the Production database (' +
                             ', '.join(name + ' ' + database + ' > ' + branch for name, database, branch in older) +
                             '). Odoo does not downgrade modules; merge the current Production branch into it first.')
        for name, database, branch in older:
            print('BUILD_WARNING:' + json.dumps(name + ': the database has ' + database + ' but this commit has ' + branch +
                  ' (older). Odoo does not downgrade modules; merge Production into this branch.'), flush=True)
    print('BUILD_CHECK_PASSED' if check else 'BUILD_UPGRADE_PASSED', flush=True)


def execute(check):
    if check or os.environ.get('BACKUP_LOCK_ENABLED') != 'true':
        return _execute(check)
    import psycopg2
    connection = psycopg2.connect(os.environ['HMLAB_SESSION_DSN'], connect_timeout=15)
    connection.autocommit = True
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_advisory_lock(704821914241)')
        return _execute(check)
    finally:
        connection.close()


# Demo data creates users with well-known passwords (demo/demo, portal/portal). A Development instance is reachable
# on the internet, so every login except the administrator (opened through Connect) gets an unknown password.
LOCK_DEMO_LOGINS = '''
import secrets
keep = [env.ref('base.user_admin').id] + [user.id for user in (env.ref('base.user_root', raise_if_not_found=False),) if user]
for user in env['res.users'].sudo().with_context(active_test=False).search([('id', 'not in', keep)]):
    user.write({'password': secrets.token_urlsafe(32)})
env.cr.commit()
'''


DEVELOPMENT_REVISION = 'hmlab.development_revision'


def development_revision(value=None):
    """The commit a Development instance's database was last built or updated for (ir_config_parameter)."""
    import psycopg2
    with psycopg2.connect(os.environ['HMLAB_SESSION_DSN'], connect_timeout=5) as connection:
        with connection.cursor() as cursor:
            if value is None:
                cursor.execute('SELECT value FROM ir_config_parameter WHERE key = %s', (DEVELOPMENT_REVISION,))
                row = cursor.fetchone()
                return row[0] if row else None
            cursor.execute('UPDATE ir_config_parameter SET value = %s WHERE key = %s', (value, DEVELOPMENT_REVISION))
            if not cursor.rowcount:
                cursor.execute('INSERT INTO ir_config_parameter (key, value) VALUES (%s, %s)', (DEVELOPMENT_REVISION, value))


def develop():
    """Install step of a live Development instance. A new database is initialized once, with demo data and locked
    demo logins. With Branch Settings "Update the existing build" (BUILD_DEVELOPMENT_UPDATE) the kept database is
    upgraded to the new commit instead. A restart of this step for the same commit leaves the database as it is."""
    if os.environ.get('BUILD_DEVELOPMENT') != 'true' or os.environ.get('FRESH_DATABASE') != 'true':
        raise ValueError('The develop step only runs for a Development instance')
    revision = os.environ.get('BUILD_REVISION', '')
    if 'base' in database_modules():
        if os.environ.get('BUILD_DEVELOPMENT_UPDATE') != 'true' or development_revision() == revision:
            print('Development database already initialized', flush=True)
            return
        # Kept database: upgrade it in place, without demo data (Odoo decides demo data at base install only).
        os.environ['FRESH_DATABASE'] = 'false'
        os.environ['BUILD_DEMO_DATA'] = 'false'
        _execute(False)
        development_revision(revision)
        print('BUILD_DEVELOPMENT_UPDATED', flush=True)
        return
    _execute(False)
    subprocess.run(['/entrypoint.sh', 'odoo', 'shell', '-d', DATABASE, '--no-http', '--workers=0', '--max-cron-threads=0',
                    '--addons-path=' + os.environ['BUILD_ADDONS_PATH'] + ',/work/addons'],
                   input=LOCK_DEMO_LOGINS, text=True, check=True)
    development_revision(revision)
    print('BUILD_DEVELOPMENT_READY', flush=True)

if __name__ == '__main__':
    {'extract': extract, 'check': lambda: execute(True), 'upgrade': lambda: execute(False), 'develop': develop}[sys.argv[1]]()
