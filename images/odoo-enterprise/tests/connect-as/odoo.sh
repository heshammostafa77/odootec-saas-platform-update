# Connect as test inside an odoo-platform image (Odoo 10 or 17+), against the postgres sidecar.
set -eu
export HOST=127.0.0.1 USER=odoo PASSWORD=test-db-password PGPASSWORD=test-db-password
if [ -d /usr/lib/python2.7/dist-packages/odoo ]; then
  PY=python; MAJOR=10; A=/opt/hmlab/addons,/opt/odoo/enterprise,/opt/odoo/themes,/usr/lib/python2.7/dist-packages/odoo/addons; M=web,auth_signup,hmlab_shared_state
else
  PY=python3; MAJOR=$(odoo --version | sed -E 's/.* ([0-9]+)\..*/\1/'); A=/opt/hmlab/addons; [ -d /opt/odoo/enterprise ] && A=$A,/opt/odoo/enterprise,/opt/odoo/themes; M=web,hmlab_shared_state,auth_totp
fi
echo "IMAGE odoo $(odoo --version) uid $(id -u)"
until psql -h 127.0.0.1 -U odoo -d odoo -Atc 'select 1' >/dev/null 2>&1; do sleep 2; done
/entrypoint.sh odoo -d odoo -i $M --without-demo=all --stop-after-init --addons-path=$A --log-level=warn > /tmp/init.log 2>&1 || { echo "INIT FAILED"; tail -40 /tmp/init.log; exit 1; }
echo "INIT ok"
# Test users: internal, portal, inactive and (17+) two-factor; ids for the client.
/entrypoint.sh odoo shell -d odoo --addons-path=$A --log-level=warn > /tmp/shell.log 2>&1 <<'PY' || true
import json
Users = env["res.users"].sudo().with_context(no_reset_password=True)
groups = "group_ids" if "group_ids" in Users._fields else "groups_id"
def make(login, group, **extra):
    values = {"name": login.title(), "login": login, groups: [(6, 0, [env.ref(group).id])]}
    values.update(extra)
    return Users.create(values)
sara, pat, gone = make("sara", "base.group_user"), make("pat", "base.group_portal"), make("gone", "base.group_user")
gone.active = False
admin = env.ref("base.user_admin", raise_if_not_found=False) or env.ref("base.user_root")
ids = {"admin": admin.id, "sara": sara.id, "pat": pat.id, "gone": gone.id, "public": env.ref("base.public_user").id}
template = env.ref("base.template_portal_user", raise_if_not_found=False) or env.ref("auth_signup.default_template_user", raise_if_not_found=False)
if template:
    ids["template"] = template.id
if "totp_secret" in Users._fields:
    tina = make("tina", "base.group_user")
    tina.sudo().write({"totp_secret": "JBSWY3DPEHPK3PXP"})
    ids["tina"] = tina.id
env.cr.commit()
print("IDS " + json.dumps(ids))
PY
grep "^IDS " /tmp/shell.log | cut -c5- > /tmp/ids.json || { echo "SHELL FAILED"; tail -30 /tmp/shell.log; exit 1; }
cat /tmp/ids.json
export HMLAB_SESSION_DSN="postgresql://odoo:test-db-password@127.0.0.1:5432/odoo" HMLAB_CONNECT_KEY=test-connect-key \
  HMLAB_CONNECT_ORIGIN=https://portal.example HMLAB_CONNECT_HOST=test.example HMLAB_CONNECT_USER=owner
# The --stop-after-init runs above must not have started the worker metrics process (port 9469).
$PY -c "
import socket; s = socket.socket(); s.bind(('127.0.0.1', 9469)); print('METRICS port free before serving')" || { echo "METRICS port busy after init"; exit 1; }
# Prefork workers, as Production runs, so the worker counter (hmlab_shared_state/worker_metrics.py) is exercised.
/entrypoint.sh odoo -d odoo --no-database-list --proxy-mode --workers=2 --max-cron-threads=1 --addons-path=$A --load=base,web,hmlab_shared_state --log-level=warn > /tmp/server.log 2>&1 &
for i in $(seq 90); do c=$($PY -c "
try:
    import urllib.request as u
except ImportError:
    import urllib2 as u
print(u.urlopen('http://127.0.0.1:8069/web/login', timeout=5).getcode())" 2>/dev/null || true); [ "$c" = 200 ] && break; sleep 2; done
[ "$c" = 200 ] || { echo "SERVER FAILED"; tail -40 /tmp/server.log; exit 1; }
$PY /scripts/client.py /tmp/ids.json || { grep -v ofxparse /tmp/server.log | tail -30; exit 1; }
$PY /scripts/metrics.py || { grep -v ofxparse /tmp/server.log | tail -30; exit 1; }
grep -E "Traceback|CRITICAL" /tmp/server.log | head -5 || true
echo ALL-PASSED
