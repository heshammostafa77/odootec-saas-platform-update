#!/bin/sh
set -eu

here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
project=${1:?Usage: verify-expiry.sh path/to/Demos.Pilot.csproj}
project=$(CDPATH='' cd "$(dirname "$project")" && pwd)/$(basename "$project")
for dependency in dotnet node initdb pg_ctl createdb; do
  command -v "$dependency" >/dev/null
done
umask 077
scratch=$(mktemp -d /private/tmp/demos-expiry-it.XXXXXXXX)
cleanup() {
  pg_ctl -D "$scratch/pg" -m fast -w stop >/dev/null 2>&1 || true
  rm -rf "$scratch"
}
trap cleanup EXIT
initdb -D "$scratch/pg" -U expiry_tester --locale=C -E UTF8 --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D "$scratch/pg" -l "$scratch/postgres.log" \
  -o "-c listen_addresses='' -k $scratch -p 57329" -w start >/dev/null
createdb -h "$scratch" -p 57329 -U expiry_tester demos_expiry
createdb -h "$scratch" -p 57329 -U expiry_tester demos
dotnet restore "$project" --locked-mode --nologo
dotnet build "$project" --no-restore -c Release -warnaserror --nologo -o "$scratch/app"
node "$here/verify-expiry.mjs" "$scratch/app/Demos.Pilot.dll" "$scratch" 57329
