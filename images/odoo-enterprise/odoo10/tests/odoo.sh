set -eu
export HOST=127.0.0.1 USER=odoo PGPASSWORD=test-db-password
A=/opt/odoo/enterprise,/opt/odoo/themes,/usr/lib/python2.7/dist-packages/odoo/addons
M=web_enterprise,theme_anelusia
if [ -d /opt/hmlab/addons/hmlab_shared_state ]; then A=/opt/hmlab/addons,$A; M=$M,hmlab_shared_state; PLATFORM=1; else PLATFORM=0; fi
until PGPASSWORD=$PGPASSWORD psql -h 127.0.0.1 -U odoo -d odoo -Atc 'select 1' >/dev/null 2>&1; do sleep 2; done
echo "IMAGE odoo $(odoo --version) python $(python --version 2>&1) uid $(id -u) libpq-auth ok"
start=$(date +%s)
/entrypoint.sh odoo -d odoo -i $M --without-demo=all --stop-after-init --addons-path=$A --log-level=warn > /tmp/init.log 2>&1 || { echo "INIT FAILED"; tail -40 /tmp/init.log; exit 1; }
grep -E "ERROR|CRITICAL|Traceback" /tmp/init.log | head -20 || true
echo "INIT took $(( $(date +%s) - start ))s"
q() { psql -h 127.0.0.1 -U odoo -d odoo -Atc "$1"; }
q "select 'after_install files='||count(*) filter (where store_fname is not null)||' db='||count(*) filter (where db_datas is not null) from ir_attachment"
q "select name||'='||state from ir_module_module where name in ('web_enterprise','theme_anelusia','hmlab_shared_state','website') order by name"
if [ $PLATFORM = 0 ]; then
  /entrypoint.sh odoo -d odoo --addons-path=$A --no-database-list --log-level=warn >/tmp/server.log 2>&1 &
  for i in $(seq 60); do c=$(python -c "import urllib2;print urllib2.urlopen('http://127.0.0.1:8069/web/login',timeout=5).getcode()" 2>/dev/null || true); [ "$c" = 200 ] && break; sleep 2; done
  echo "LOGIN http=$c"; grep -E "ERROR|CRITICAL" /tmp/server.log | head -5 || true; [ "$c" = 200 ]; exit 0
fi
# What the portal's init container does after installation.
/entrypoint.sh odoo shell -d odoo --addons-path=$A --log-level=warn <<'PY' 2>&1 | grep -v "^$" | tail -5
import os
admin = env.ref("base.user_root")
params = env["ir.config_parameter"].sudo()
admin.write({"password": "admin-test-password"})
params.set_param("web.base.url", "https://test.example")
params.set_param("ir_attachment.location", "db")
moved = env["ir.attachment"]._hmlab_move_to_database()
env.cr.execute("SELECT count(*) FILTER (WHERE store_fname IS NOT NULL), count(*) FILTER (WHERE db_datas IS NOT NULL) FROM ir_attachment")
files_left, in_db = env.cr.fetchone()
env.cr.commit()
print("SHELL location=%s moved_now=%d files_left=%d in_db=%d" % (params.get_param("ir_attachment.location"), moved, files_left, in_db))
PY
export HMLAB_SESSION_DSN="postgresql://odoo:test-db-password@127.0.0.1:5432/odoo" HMLAB_CONNECT_KEY=test-connect-key \
  HMLAB_CONNECT_ORIGIN=https://portal.example HMLAB_CONNECT_HOST=test.example HMLAB_CONNECT_USER=owner
serve() { /entrypoint.sh odoo -d odoo --no-database-list --proxy-mode --addons-path=$A --load=base,web,hmlab_shared_state --log-level=warn --log-handler=odoo.addons.base.ir.ir_http:INFO >>/tmp/server.log 2>&1 & echo $! > /tmp/server.pid
  for i in $(seq 60); do c=$(python -c "import urllib2;print urllib2.urlopen('http://127.0.0.1:8069/web/login',timeout=5).getcode()" 2>/dev/null || true); [ "$c" = 200 ] && return 0; sleep 2; done; return 1; }
serve || { echo "SERVER FAILED"; tail -40 /tmp/server.log; exit 1; }; echo "SERVER up"
python /scripts/client.py phase1 || { [ -n "${HOLD:-}" ] && { echo HOLDING; sleep 900; }; grep -v "ofxparse" /tmp/server.log | tail -25; q "select left(sid,6), jsonb_typeof(payload), (select string_agg(k||':'||jsonb_typeof(payload->k),',') from jsonb_object_keys(payload) k), payload->>'uid', payload->>'login', payload->>'db', (payload->>'password') is not null, length(payload->>'password') from hmlab_http_session"; exit 1; }
echo "RESTART server"; kill $(cat /tmp/server.pid); sleep 6; serve || { echo "RESTART FAILED"; tail -30 /tmp/server.log; exit 1; }
python /scripts/client.py phase2 || { tail -30 /tmp/server.log; exit 1; }
q "select 'sessions='||count(*) from hmlab_http_session"; q "select 'tickets='||count(*) from hmlab_connect_ticket"
q "select 'db_attachments='||count(*) from ir_attachment where db_datas is not null"; q "select 'file_attachments='||count(*) from ir_attachment where store_fname is not null"
ls /var/lib/odoo/filestore/odoo 2>/dev/null | head -3; echo "filestore_dirs=$(ls /var/lib/odoo/filestore/odoo 2>/dev/null | wc -l)"
n=0; for f in /proc/[0-9]*/cmdline; do tr '\0' ' ' < $f 2>/dev/null | grep -q -- '--db_password' && n=$((n+1)); done; echo "processes with --db_password: $n"
grep -E "ERROR|CRITICAL|Traceback" /tmp/server.log | head -10 || true
[ "$(q "select count(*) from ir_attachment where store_fname is not null")" = 0 ] || { echo "FAIL attachments stored as files"; exit 1; }
echo ALL-PASSED
