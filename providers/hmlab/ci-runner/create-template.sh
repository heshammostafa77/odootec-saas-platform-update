#!/bin/sh
# Run as root on the Proxmox host. Creates an Ubuntu 24.04 cloud-image template for create-vm.sh,
# verifying the image against Ubuntu's SHA256SUMS. Prints the plan unless --apply is given.
#   TEMPLATE=9000 STORAGE=local-lvm sh create-template.sh [--apply]
set -eu
apply=0
[ "${1:-}" = --apply ] && apply=1
[ "$(id -u)" = 0 ] || { echo 'Run as root on the Proxmox host' >&2; exit 1; }
TEMPLATE=${TEMPLATE:-9000}
STORAGE=${STORAGE:-local-lvm}
BRIDGE=${BRIDGE:-vmbr0}
base=https://cloud-images.ubuntu.com/releases/noble/release
image=ubuntu-24.04-server-cloudimg-amd64.img
if qm status "$TEMPLATE" >/dev/null 2>&1; then echo "VM $TEMPLATE already exists" >&2; exit 1; fi
echo "Template $TEMPLATE from $base/$image on $STORAGE"
[ "$apply" = 1 ] || { echo 'Dry run only. Re-run with --apply.'; exit 0; }

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
curl -fsSL -o "$stage/SHA256SUMS" "$base/SHA256SUMS"
curl -fsSL -o "$stage/$image" "$base/$image"
(cd "$stage" && grep " \*\?$image\$" SHA256SUMS | sed 's/ \*/  /' | sha256sum -c -)
qm create "$TEMPLATE" --name ubuntu-2404-cloud --memory 2048 --cores 2 --cpu host \
  --net0 "virtio,bridge=$BRIDGE" --scsihw virtio-scsi-single --serial0 socket --vga serial0 --agent enabled=1
qm set "$TEMPLATE" --scsi0 "$STORAGE:0,import-from=$stage/$image,discard=on,iothread=1"
qm set "$TEMPLATE" --ide2 "$STORAGE:cloudinit" --boot order=scsi0
qm template "$TEMPLATE"
echo "Template $TEMPLATE ready"
