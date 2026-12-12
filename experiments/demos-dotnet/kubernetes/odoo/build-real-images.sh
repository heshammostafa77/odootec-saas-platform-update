#!/bin/sh
set -eu

here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
mkdir -p "${1:?Usage: build-real-images.sh OUTPUT_DIRECTORY}"
output=$(CDPATH='' cd "$1" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
dotnet_ref=$(awk '$1 == "dotnet" { print $2 }' "$here/../images.lock")

mkdir -p "$scratch/dotnet/pilot" "$scratch/odoo"
dotnet restore "$here/../../Demos.Pilot.csproj" --locked-mode
dotnet publish "$here/../../Demos.Pilot.csproj" -c Release --no-restore -p:UseAppHost=false \
  -o "$scratch/dotnet/pilot"
printf '%s\n' 'Official Odoo 19 Community for the offline test instance' >"$scratch/odoo/demos-odoo-base"
export COPYFILE_DISABLE=1
tar --no-xattrs -C "$scratch/dotnet" -cf "$scratch/dotnet.tar" pilot
tar --no-xattrs -C "$scratch/odoo" -cf "$scratch/odoo.tar" demos-odoo-base
crane append --platform linux/amd64 -b "$dotnet_ref" -f "$scratch/dotnet.tar" \
  -t localhost/demos-pilot-dotnet:odoo-v1 -o "$output/odoo-dotnet.tar"
crane append --platform linux/amd64 -b "$(cat "$here/odoo-image.lock")" -f "$scratch/odoo.tar" \
  -t localhost/demos-pilot-odoo:19-v1 -o "$output/odoo.tar"
