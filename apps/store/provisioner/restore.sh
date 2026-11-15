#!/bin/sh
set -eu
export PGHOST="$HOST" PGUSER="$USER" PGPASSWORD="$PASSWORD" PGDATABASE=odoo
cat /seed/part-* > /tmp/seed.dump
printf '%s  /tmp/seed.dump\n' "$SEED_SHA256" | sha256sum -c -
pg_restore --single-transaction --no-owner --no-acl --dbname=odoo /tmp/seed.dump
rm /tmp/seed.dump
/entrypoint.sh odoo shell -d odoo --no-http --workers=0 --max-cron-threads=0 \
  --addons-path=/opt/hmlab/addons,/opt/odoo/enterprise,/opt/odoo/themes,/mnt/extra-addons,/mnt/project-addons <<'PY'
import os
from uuid import uuid4

config = env['ir.config_parameter'].sudo()
set_parameter = getattr(config, 'set_str', None) or config.set_param
set_parameter('database.uuid', str(uuid4()))
set_parameter('database.secret', uuid4().hex + uuid4().hex)
set_parameter('web.base.url', 'https://' + os.environ['TENANT_HOST'])
set_parameter('web.base.url.freeze', 'True')
admin = env.ref('base.user_admin').sudo()
admin.write({
    'name': os.environ['TENANT_COMPANY'],
    'login': os.environ['TENANT_EMAIL'],
    'email': os.environ['TENANT_EMAIL'],
    'password': os.environ['TENANT_PASSWORD'],
})
assert env['ir.module.module'].search([('name', '=', 'base_account_budget')]).state == 'installed'
assert env['budget.budget'].sudo().search_count([]) >= 0
env.cr.commit()
print('Verified tenant database and Budget Management registry.')
PY
