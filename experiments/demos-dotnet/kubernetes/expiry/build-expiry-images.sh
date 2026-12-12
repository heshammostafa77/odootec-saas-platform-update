#!/bin/sh
set -eu

here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
mkdir -p "${1:?Usage: build-expiry-images.sh OUTPUT_DIRECTORY}"
output=$(CDPATH='' cd "$1" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
dotnet_ref=$(awk '$1 == "dotnet" {print $2}' "$here/../images.lock")
node_ref=$(awk '$1 == "fake-engine" {print $2}' "$here/../images.lock")
test -n "$dotnet_ref"
test -n "$node_ref"

mkdir -p "$scratch/dotnet/pilot" "$scratch/fixture/pilot"
dotnet restore "$here/../../Demos.Pilot.csproj" --locked-mode
dotnet publish "$here/../../Demos.Pilot.csproj" -c Release --no-restore -p:UseAppHost=false \
  -o "$scratch/dotnet/pilot"
install -m 0644 "$here/expiry-fixture.mjs" "$scratch/fixture/pilot/"
# The workload runs as UID 1654. Publish modes can inherit the build umask.
find "$scratch/dotnet/pilot" -type d -exec chmod 0755 {} +
find "$scratch/dotnet/pilot" -type f -exec chmod 0644 {} +
chmod 0755 "$scratch/fixture/pilot"
export COPYFILE_DISABLE=1
tar --no-xattrs -C "$scratch/dotnet" -cf "$scratch/dotnet.tar" pilot
tar --no-xattrs -C "$scratch/fixture" -cf "$scratch/fixture.tar" pilot
crane append --platform linux/amd64 -b "$dotnet_ref" -f "$scratch/dotnet.tar" \
  -t localhost/demos-pilot-dotnet:expiry-v1 -o "$output/expiry-dotnet.tar"
crane append --platform linux/amd64 -b "$node_ref" -f "$scratch/fixture.tar" \
  -t localhost/demos-pilot-expiry-engine:v1 -o "$output/expiry-engine.tar"
