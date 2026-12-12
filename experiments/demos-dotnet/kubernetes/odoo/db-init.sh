#!/bin/sh
set -eu
psql --no-password --set ON_ERROR_STOP=1 --set="app_password=$ODOO_DB_PASSWORD" \
  --username "$POSTGRES_USER" --dbname postgres <<'SQL'
CREATE ROLE odoo_app LOGIN NOSUPERUSER CREATEDB PASSWORD :'app_password';
SQL
