#!/bin/sh
set -eu

here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
repo=$(CDPATH='' cd "$here/../../.." && pwd)
mkdir -p "${1:?Usage: build-images.sh OUTPUT_DIRECTORY}"
output=$(CDPATH='' cd "$1" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
from() { awk -v name="$1" '$1 == name {print $2}' "$here/images.lock"; }

mkdir -p "$scratch/dotnet/pilot" "$scratch/fake/pilot" "$scratch/postgres"
dotnet restore "$here/../Demos.Pilot.csproj" --locked-mode
dotnet publish "$here/../Demos.Pilot.csproj" -c Release --no-restore -p:UseAppHost=false \
  -o "$scratch/dotnet/pilot"
cp "$repo/apps/demos/tests/fake-engine.mjs" "$here/fake-engine-server.mjs" "$scratch/fake/pilot/"
printf '%s\n' 'Official PostgreSQL 17.12 base for the Demos pilot' >"$scratch/postgres/demos-pilot-base"
export COPYFILE_DISABLE=1
tar --no-xattrs -C "$scratch/dotnet" -cf "$scratch/dotnet.tar" pilot
tar --no-xattrs -C "$scratch/fake" -cf "$scratch/fake-engine.tar" pilot
tar --no-xattrs -C "$scratch/postgres" -cf "$scratch/postgres.tar" demos-pilot-base
crane append --platform linux/amd64 -b "$(from dotnet)" -f "$scratch/dotnet.tar" \
  -t localhost/demos-pilot-dotnet:provision-v1 -o "$output/dotnet.tar"
crane append --platform linux/amd64 -b "$(from fake-engine)" -f "$scratch/fake-engine.tar" \
  -t localhost/demos-pilot-fake-engine:v1 -o "$output/fake-engine.tar"
crane append --platform linux/amd64 -b "$(from postgres)" -f "$scratch/postgres.tar" \
  -t localhost/demos-pilot-postgres:17.12-v1 -o "$output/postgres.tar"
