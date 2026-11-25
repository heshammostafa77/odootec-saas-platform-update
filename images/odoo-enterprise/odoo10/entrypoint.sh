#!/bin/bash

# odoo/docker 10.0/entrypoint.sh with one HMLAB change (security review N3): when PGPASSWORD
# is set, --db_password is not passed, so the password stays out of `ps` and /proc/<pid>/cmdline.
# Odoo 10 adds db_password to its connection string only when it is set, and libpq reads PGPASSWORD.

set -e

# set the postgres database host, port, user and password according to the environment
# and pass them as arguments to the odoo process if not present in the config file
: ${HOST:=${DB_PORT_5432_TCP_ADDR:=${PGHOST:='db'}}}
: ${PORT:=${DB_PORT_5432_TCP_PORT:=${PGPORT:=5432}}}
: ${USER:=${DB_ENV_POSTGRES_USER:=${POSTGRES_USER:=${PGUSER:='odoo'}}}}
: ${PASSWORD:=${DB_ENV_POSTGRES_PASSWORD:=${POSTGRES_PASSWORD:=${PGPASSWORD:='odoo'}}}}

DB_ARGS=()
function check_config() {
    param="$1"
    value="$2"
    if [ "$param" = db_password ] && [[ -v PGPASSWORD ]]; then
        return
    fi
    if ! grep -q -E "^\s*\b${param}\b\s*=" "$ODOO_RC" ; then
        DB_ARGS+=("--${param}")
        DB_ARGS+=("${value}")
   fi;
}
check_config "db_host" "$HOST"
check_config "db_port" "$PORT"
check_config "db_user" "$USER"
check_config "db_password" "$PASSWORD"

case "$1" in
    -- | odoo)
        shift
        if [[ "$1" == "scaffold" ]] ; then
            exec odoo "$@"
        else
            exec odoo "$@" "${DB_ARGS[@]}"
        fi
        ;;
    -*)
        exec odoo "$@" "${DB_ARGS[@]}"
        ;;
    *)
        exec "$@"
esac

exit 1
