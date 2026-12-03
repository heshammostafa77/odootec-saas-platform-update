"""Odoo 10 import steps that run in the Odoo 10 image (Python 2.7): validate and connect.

import-worker.py runs every other step in the PostgreSQL image. Odoo 10's pg_dump (11) cannot dump
PostgreSQL 18, so for Odoo 10 the normalized dump, ZIP and report are made by import-worker.py's
publish step in the PostgreSQL image. Written in the Python 2/3 common subset.
"""
from __future__ import print_function

import hashlib
import io
import json
import os
import re
import subprocess
import sys

FILESTORE = '/work/data/filestore/odoo'
STORE_NAME = re.compile(r'[0-9a-f]{2}/[0-9a-f]{40}\Z')


def emit(line):
    print(line)
    sys.stdout.flush()


def connect_database():
    import psycopg2
    value = os.environ['HMLAB_SESSION_DSN']
    # psycopg2 2.5 refuses keyword arguments next to a DSN; libpq reads the URI's.
    return psycopg2.connect(value + ('&' if '?' in value else '?') + 'connect_timeout=15')


def file_attachments():
    """(id, store_fname, checksum) of every file-stored attachment, or [] for a database without them."""
    connection = connect_database()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT to_regclass('public.ir_attachment')")
            if not cursor.fetchone()[0]:
                raise ValueError('The backup does not contain an Odoo database')
            cursor.execute('SELECT id, store_fname, checksum FROM ir_attachment WHERE store_fname IS NOT NULL ORDER BY id')
            return cursor.fetchall()
    finally:
        connection.close()


def verify_filestore(rows, root=FILESTORE):
    """Every file-stored attachment must be in the backup with its SHA-1, before Odoo touches it
    (Odoo 10 reads a missing file as empty data)."""
    for attachment_id, name, checksum in rows:
        if not STORE_NAME.match(name or ''):
            raise ValueError('Unsupported attachment storage path')
        path = os.path.join(root, *name.split('/'))
        if not os.path.isfile(path):
            raise ValueError('The backup is missing filestore attachment ' + str(attachment_id))
        digest = hashlib.sha1()
        with io.open(path, 'rb') as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(block)
        if digest.hexdigest() != (checksum or name.split('/')[-1]):
            raise ValueError('Attachment checksum differs: ' + str(attachment_id))
    return len(rows)


# The import pod runs as the PostgreSQL user (26), which the Odoo 10 image has no passwd entry for.
# Odoo 10 looks its own user up with pwd.getpwuid (cli/server.py check_root_user, service/db.py) and
# crashes on KeyError; Odoo 18-20 use getpass, which reads USER. Odoo's Python loads this fallback.
SITE_DIR = '/work/hmlab-python'
SITECUSTOMIZE = """import os
import pwd
_getpwuid = pwd.getpwuid
def _hmlab_getpwuid(uid):
    try:
        return _getpwuid(uid)
    except KeyError:
        return pwd.struct_passwd((os.environ.get('USER') or 'hmlab-import', 'x', uid, os.getgid(), '',
                                  os.environ.get('HOME') or '/work', '/bin/false'))
pwd.getpwuid = _hmlab_getpwuid
"""


def python_environment(site_dir=SITE_DIR):
    if not os.path.isdir(site_dir):
        os.makedirs(site_dir)
    with io.open(os.path.join(site_dir, 'sitecustomize.py'), 'w', encoding='utf-8') as stream:
        stream.write(SITECUSTOMIZE if isinstance(SITECUSTOMIZE, type(u'')) else SITECUSTOMIZE.decode('utf-8'))
    path = os.environ.get('PYTHONPATH')
    os.environ['PYTHONPATH'] = site_dir + (os.pathsep + path if path else '')


def odoo(*arguments, **kwargs):
    python_environment()
    if os.environ.get('HOST'):
        os.environ['PGHOST'] = os.environ['HOST']
        os.environ['PGPASSWORD'] = os.environ.get('PASSWORD', '')
    command = ['/entrypoint.sh', 'odoo'] + list(arguments)
    if 'script' not in kwargs:
        subprocess.check_call(command)
        return
    process = subprocess.Popen(command, stdin=subprocess.PIPE, universal_newlines=True)
    process.communicate(kwargs['script'])
    if process.returncode:
        raise subprocess.CalledProcessError(process.returncode, command[:3])


def odoo_script(script):
    odoo('shell', '-d', 'odoo', '--no-xmlrpc', '--workers=0', '--max-cron-threads=0', '--data-dir=/work/data',
         '--addons-path=' + os.environ['IMPORT_ADDONS_PATH'], script=script)


METRICS = '''
env.cr.execute("CREATE OR REPLACE VIEW public.hmlab_filestore_metrics AS SELECT COALESCE(sum(octet_length(db_datas)),0) AS database_bytes FROM public.ir_attachment WHERE db_datas IS NOT NULL")
env.cr.execute("SELECT 1 FROM pg_roles WHERE rolname='cnpg_metrics_exporter'")
if env.cr.fetchone():
    env.cr.execute("GRANT USAGE ON SCHEMA public TO cnpg_metrics_exporter")
    env.cr.execute("GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter")
'''

PREPARE = '''
import os
from odoo.modules.module import get_modules
p = env['ir.config_parameter'].sudo()
installed = env['ir.module.module'].sudo().search([('state', '=', 'installed')])
# Imported modules (Odoo Studio's studio_customization) live in the database and have no code on disk.
in_database = installed.filtered('imported') if 'imported' in installed._fields else installed.browse()
missing = sorted(set((installed - in_database).mapped('name')) - set(get_modules()))
if missing:
    raise ValueError('Installed addon code is missing: ' + ', '.join(missing[:50]))
base = installed.filtered(lambda m: m.name == 'base').latest_version
if not base.startswith(os.environ['ODOO_VERSION'] + '.'):
    raise ValueError('Restored database version does not match the project')
# Verifies each file's SHA-1 and moves every attachment, field attachments included, into PostgreSQL.
env['ir.attachment']._hmlab_move_to_database()
p.set_param('web.base.url', 'https://' + os.environ['IMPORT_HOST'])
p.set_param('report.url', 'http://127.0.0.1:8069')
# Restoring this environment's own backup keeps its mail servers and catch-all domain.
restore_own = os.environ.get('IMPORT_RESTORE_BACKUP') == 'true'
p.search([('key', 'in', ['hmlab.connect_initialized'] if restore_own else ['mail.catchall.domain', 'hmlab.connect_initialized'])]).unlink()
if not restore_own:
    env['ir.mail_server'].sudo().search([]).write({'active': False})
if not restore_own and 'fetchmail.server' in env:
    env['fetchmail.server'].sudo().search([]).write({'active': False})
env.cr.execute('TRUNCATE hmlab_http_session, hmlab_connect_ticket')
''' + METRICS + '''
if os.environ.get('IMPORT_STAGING') == 'true':
    # Odoo 10 has no neutralize_database: stop crons and switch payment acquirers to test.
    env['ir.cron'].sudo().search([]).write({'active': False})
    if 'payment.acquirer' in env:
        env['payment.acquirer'].sudo().search([('environment', '=', 'prod')]).write({'environment': 'test'})
p.set_param('hmlab.deployed_revision', os.environ['IMPORT_REVISION'])
env.cr.commit()
'''

CONNECT = '''
import os
p = env['ir.config_parameter'].sudo()
p.set_param('web.base.url', 'https://' + os.environ['IMPORT_HOST'])
p.set_param('report.url', 'http://127.0.0.1:8069')
if getattr(env['res.users'], '_hmlab_connect_version', 1) < 2:
    env.ref('base.user_root').sudo().write({'password': os.environ['HMLAB_CONNECT_PASSWORD'], 'active': True})
# v2 preserves the imported administrator password and active state.
p.set_param('hmlab.connect_initialized', '1')
env.cr.execute('TRUNCATE hmlab_http_session, hmlab_connect_ticket')
''' + METRICS + '''
env.cr.commit()
'''


def main(mode):
    if os.environ.get('IMPORT_MANAGED_RESTORE') == 'true' or os.environ.get('SAAS_LOGIN'):
        raise ValueError('Managed SaaS restores are not available for Odoo 10')
    if mode == 'validate':
        verified = verify_filestore(file_attachments())
        emit('Verified %d filestore attachments before migration' % verified)
        odoo('-d', 'odoo', '--stop-after-init', '--workers=0', '--max-cron-threads=0', '--no-xmlrpc',
             '--load=base,web,hmlab_shared_state', '--data-dir=/work/data', '--addons-path=' + os.environ['IMPORT_ADDONS_PATH'],
             '-i', 'hmlab_shared_state,' + os.environ.get('BUILD_WEB_MODULE', 'web'))
        odoo_script(PREPARE)
        # The PostgreSQL-image publish step dumps and packages the prepared database (import-worker.py).
    elif mode == 'connect':
        odoo_script(CONNECT)
        emit('IMPORT_CONNECT_READY')
    else:
        raise ValueError('Unknown Odoo 10 import worker mode')


if __name__ == '__main__':
    main(sys.argv[1])
