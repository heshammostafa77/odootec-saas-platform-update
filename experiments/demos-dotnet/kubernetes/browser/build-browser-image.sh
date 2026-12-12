#!/bin/sh
set -eu

here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
mkdir -p "${1:?Usage: build-browser-image.sh OUTPUT_DIRECTORY}"
output=$(CDPATH='' cd "$1" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
dotnet_ref=$(awk '$1 == "dotnet" {print $2}' "$here/../images.lock")
test -n "$dotnet_ref"

mkdir -p "$scratch/dotnet/pilot"
dotnet restore "$here/../../Demos.Pilot.csproj" --locked-mode
dotnet publish "$here/../../Demos.Pilot.csproj" -c Release --no-restore -p:UseAppHost=false \
  -o "$scratch/dotnet/pilot"
# The workload runs as UID 1654. Publish modes can inherit the build umask.
find "$scratch/dotnet/pilot" -type d -exec chmod 0755 {} +
find "$scratch/dotnet/pilot" -type f -exec chmod 0644 {} +
export COPYFILE_DISABLE=1
tar --no-xattrs -C "$scratch/dotnet" -cf "$scratch/dotnet.tar" pilot
crane append --platform linux/amd64 -b "$dotnet_ref" -f "$scratch/dotnet.tar" \
  -t localhost/demos-pilot-dotnet:browser-v1 -o "$output/browser-dotnet.tar"
