set -eu
export PATH=/usr/lib/postgresql/18/bin:$PATH
echo test-db-password > /tmp/pw
initdb -D /tmp/pg -U postgres --auth-local=trust --auth-host=scram-sha-256 --pwfile=/tmp/pw -E UTF8 --locale=C.UTF-8 >/dev/null
postgres -D /tmp/pg -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c fsync=off -c password_encryption=scram-sha-256 &
until pg_isready -h 127.0.0.1 -q; do sleep 1; done
psql -h /tmp -U postgres -qc "create role odoo login createdb password 'test-db-password'"
psql -h /tmp -U postgres -qc "create database odoo owner odoo"
psql -h /tmp -U postgres -Atc "select rolname, left(rolpassword,13) from pg_authid where rolname='odoo'"
wait
