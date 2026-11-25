set -eu
export HOST=127.0.0.1 USER=odoo PASSWORD=test-db-password PGPASSWORD=test-db-password
export HMLAB_SESSION_DSN="postgresql://odoo:test-db-password@127.0.0.1:5432/odoo" HMLAB_CONNECT_PASSWORD=connect-test-password HMLAB_CONNECT_HOST=legacy.example
BASE=/opt/hmlab/addons,/opt/odoo/enterprise,/opt/odoo/themes,/usr/lib/python2.7/dist-packages/odoo/addons
pg_run() { echo "$1" > /shared/cmd.tmp; mv /shared/cmd.tmp /shared/cmd; while [ ! -f /shared/cmd.rc ]; do sleep 1; done; rc=$(cat /shared/cmd.rc); cat /shared/cmd.out; rm -f /shared/cmd.rc /shared/cmd.out /shared/cmd.run; return $rc; }
q() { psql -h 127.0.0.1 -U odoo -d ${2:-odoo} -Atc "$1" 2>/dev/null; }
until [ -f /shared/pg-ready ]; do sleep 1; done
cp /scripts/runner10.py /runner/runner10.py
# bundle <dir>: GitHub-style tarball of a repository directory into /bundle, archive.json into /runner
bundle() { rm -f /bundle/part-*; python - "$1" <<'PY'
import hashlib, io, json, os, sys, tarfile
raw = io.BytesIO()
with tarfile.open(fileobj=raw, mode='w:gz') as t:
    t.add(sys.argv[1], arcname='repo-0123')
data = raw.getvalue(); open('/bundle/part-000', 'wb').write(data)
json.dump({'parts': ['part-000'], 'sha256': hashlib.sha256(data).hexdigest()}, open('/runner/archive.json', 'w'))
PY
}
mkrepo() { rm -rf /tmp/repo; mkdir -p /tmp/repo/hmlab_test_addon/data; cat > /tmp/repo/hmlab_test_addon/__manifest__.py <<M
{'name': 'HMLAB test addon', 'version': '$1', 'depends': ['base'], 'data': ['data/attachment.xml']}
M
  echo "" > /tmp/repo/hmlab_test_addon/__init__.py
  cat > /tmp/repo/hmlab_test_addon/data/attachment.xml <<X
<odoo><record id="test_attachment" model="ir.attachment"><field name="name">hmlab-addon.txt</field><field name="datas_fname">hmlab-addon.txt</field><field name="datas">SE1MQUIgYWRkb24gYXR0YWNobWVudA==</field></record></odoo>
X
}
step() { echo "== $1"; }
step "build 1: extract"; mkrepo 10.0.1.0; bundle /tmp/repo; rm -rf /work/*; python /runner/runner10.py extract | grep -E "BUILD_MODULES|Validated"
export BUILD_ADDONS_PATH=$BASE BUILD_WEB_MODULE=web_enterprise BUILD_REVISION=aaa111 HMLAB_ENVIRONMENT=production
step "build 1: fresh upgrade (development policy installs the repository module)"
FRESH_DATABASE=true BUILD_DEVELOPMENT=true python /runner/runner10.py upgrade > /tmp/b1.log 2>&1 || { tail -30 /tmp/b1.log; exit 1; }
grep -E "BUILD_MODULE_PLAN|BUILD_UPGRADE_PASSED" /tmp/b1.log
q "select 'modules: '||string_agg(name||'='||state, ', ' order by name) from ir_module_module where name in ('web_enterprise','hmlab_shared_state','hmlab_test_addon')"
q "select 'attachments: files='||count(*) filter (where store_fname is not null)||' db='||count(*) filter (where db_datas is not null) from ir_attachment"
q "select 'params: '||string_agg(key||'='||value, ', ' order by key) from ir_config_parameter where key in ('ir_attachment.location','hmlab.connect_initialized','hmlab.deployed_revision','web.base.url','report.url')"
[ "$(q "select count(*) from ir_attachment where store_fname is not null")" = 0 ]
step "build 2: version bump is upgraded"; mkrepo 10.0.1.1; bundle /tmp/repo; rm -rf /work/*; python /runner/runner10.py extract >/dev/null
BUILD_REVISION=bbb222 python /runner/runner10.py upgrade > /tmp/b2.log 2>&1 || { tail -30 /tmp/b2.log; exit 1; }
grep -E "BUILD_MODULE_PLAN|BUILD_UPGRADE_PASSED" /tmp/b2.log
q "select 'test addon version: '||latest_version from ir_module_module where name='hmlab_test_addon'"
step "server with the deployment's arguments"

/entrypoint.sh odoo -d odoo --no-database-list --proxy-mode --max-cron-threads=0 --addons-path=$BASE,/work/addons --load=base,web,hmlab_shared_state --log-level=warn > /tmp/server.log 2>&1 & SERVER=$!
for i in $(seq 60); do c=$(python -c "import urllib2;print urllib2.urlopen('http://127.0.0.1:8069/web/login',timeout=5).getcode()" 2>/dev/null || true); [ "$c" = 200 ] && break; sleep 2; done; echo "login http=$c"; kill $SERVER; sleep 3; [ "$c" = 200 ]
step "repository without addons: placeholder keeps the addons path valid"
rm -rf /tmp/empty && mkdir -p /tmp/empty && echo '# empty' > /tmp/empty/README.md && bundle /tmp/empty && rm -rf /work/* && python /runner/runner10.py extract | grep -E "BUILD_MODULES"
ls /work/addons
/entrypoint.sh odoo -d odoo --stop-after-init --no-xmlrpc --addons-path=$BASE,/work/addons --log-level=warn > /tmp/empty.log 2>&1 || { tail -10 /tmp/empty.log; exit 1; }; echo "odoo accepts the placeholder addons path"
step "check build on a copy (neutralizes)"
mkrepo 10.0.1.1; bundle /tmp/repo; rm -rf /work/*; python /runner/runner10.py extract >/dev/null
python /runner/runner10.py check > /tmp/c.log 2>&1 || { tail -30 /tmp/c.log; exit 1; }
grep -E "Neutralized|BUILD_WARNING|BUILD_CHECK_PASSED" /tmp/c.log
q "select 'active crons='||count(*) from ir_cron where active"
step "import: a customer-style Odoo 10 database with filestore attachments"
python - <<'PY'
import psycopg2; c=psycopg2.connect('postgresql://odoo:test-db-password@127.0.0.1:5432/postgres'); c.autocommit=True; c.cursor().execute('CREATE DATABASE legacy OWNER odoo')
PY
/entrypoint.sh odoo -d legacy -i base,web --without-demo=all --stop-after-init --no-xmlrpc --data-dir=/tmp/src --addons-path=$BASE --log-level=warn > /tmp/src.log 2>&1 || { tail -20 /tmp/src.log; exit 1; }
/entrypoint.sh odoo shell -d legacy --no-xmlrpc --data-dir=/tmp/src --addons-path=$BASE --log-level=warn <<'PY' 2>&1 | grep SOURCE
import base64
a = env['ir.attachment'].create({'name': 'customer-file.txt', 'datas_fname': 'customer-file.txt', 'datas': base64.b64encode('customer bytes ' * 1000)})
env.cr.commit()
env.cr.execute("SELECT count(*) FILTER (WHERE store_fname IS NOT NULL), count(*) FILTER (WHERE db_datas IS NOT NULL) FROM ir_attachment")
print('SOURCE files=%d db=%d' % env.cr.fetchone())
PY
pg_run "pg_dump -h /tmp -U postgres --no-owner --no-acl -d legacy -f /work/source.sql && psql -h /tmp -U postgres -qc 'DROP DATABASE IF EXISTS odoo' -c 'CREATE DATABASE odoo OWNER odoo' && psql -h /tmp -U odoo -d odoo -q -v ON_ERROR_STOP=1 -f /work/source.sql > /dev/null && echo restored"
mkdir -p /work/data/filestore && cp -r /tmp/src/filestore/legacy /work/data/filestore/odoo
export HMLAB_SESSION_DSN="postgresql://odoo@127.0.0.1:5432/odoo" IMPORT_ADDONS_PATH=$BASE ODOO_VERSION=10.0 IMPORT_HOST=legacy.example IMPORT_REVISION=ccc333 IMPORT_ID=import-test IMPORT_STAGING=false
step "import: a missing filestore file is refused before Odoo touches it"
one=$(find /work/data/filestore/odoo -type f | head -1); mv "$one" /tmp/held
python /scripts/import10.py validate > /tmp/i0.log 2>&1 && { echo "FAIL missing file accepted"; exit 1; } || grep -o "The backup is missing filestore attachment [0-9]*" /tmp/i0.log
mv /tmp/held "$one"
step "import: validate (Odoo 10 image)"
python /scripts/import10.py validate > /tmp/i1.log 2>&1 || { tail -30 /tmp/i1.log; exit 1; }
grep -E "Verified" /tmp/i1.log
q "select 'after validate: files='||count(*) filter (where store_fname is not null)||' db='||count(*) filter (where db_datas is not null)||' location='||(select value from ir_config_parameter where key='ir_attachment.location') from ir_attachment"
step "import: publish's finalize (PostgreSQL image) makes the normalized dump and ZIP"
pg_run "cd /work && PGHOST=127.0.0.1 PGUSER=odoo PGDATABASE=odoo PGPASSWORD=unused IMPORT_ID=import-test ODOO_VERSION=10.0 IMPORT_REVISION=ccc333 python3 -c \"import importlib.util as u; s=u.spec_from_file_location('w','/scripts/import.py'); m=u.module_from_spec(s); s.loader.exec_module(m); m.finalize(); print(open('/work/report.json').read())\""
python -c "import zipfile,json; z=zipfile.ZipFile('/work/validated.zip'); m=json.loads(z.read('manifest.json')); print('zip entries=%s major_version=%s attachments=%s' % (sorted(z.namelist()), m['major_version'], m['hmlab']['attachmentCount']))"
echo ALL-PASSED
