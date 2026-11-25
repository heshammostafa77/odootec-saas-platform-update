set -eu
export PATH=/usr/lib/postgresql/18/bin:$PATH
echo test-db-password > /tmp/pw
initdb -D /tmp/pg -U postgres --auth-local=trust --auth-host=scram-sha-256 --pwfile=/tmp/pw -E UTF8 --locale=C.UTF-8 >/dev/null
# trust for the import worker's 127.0.0.1 connections without a password (as the import check database)
sed -i '1i host all odoo 127.0.0.1/32 trust' /tmp/pg/pg_hba.conf
postgres -D /tmp/pg -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c fsync=off &
until pg_isready -h 127.0.0.1 -q; do sleep 1; done
psql -h /tmp -U postgres -qc "create role odoo login createdb password 'test-db-password'"
psql -h /tmp -U postgres -qc "create database odoo owner odoo"
touch /shared/pg-ready
# Run commands the Odoo container asks for (pg_dump/psql 18 and the PostgreSQL-image import step).
while true; do
  if [ -f /shared/cmd ]; then mv /shared/cmd /shared/cmd.run; set +e; sh /shared/cmd.run > /shared/cmd.out 2>&1; echo $? > /shared/cmd.rc; set -e; fi
  sleep 1
done
