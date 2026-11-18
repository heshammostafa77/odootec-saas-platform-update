#!/bin/sh
# Run as root on the HMLAB Proxmox host (hmlab2 in use), after install-controller.sh. Prints the plan unless
# --apply is given. Clones the Ubuntu cloud template (create-template.sh) into a new CI runner VM.
#   VMID=... STORAGE=... IPCONFIG='ip=<addr>/24,gw=<router>' DNS='<resolver>' sh create-vm.sh [--apply]
# Optional: TEMPLATE=9000 SNIPPETS=local BRIDGE=vmbr0 CORES=16 MEMORY=32768 DISK=120G LAN=10.0.0.0/24
#           JOB_MEMORY=3g JOB_CPUS=2
set -eu
cd "$(dirname "$0")"
apply=0
[ "${1:-}" = --apply ] && apply=1
[ "$(id -u)" = 0 ] || { echo 'Run as root on the Proxmox host' >&2; exit 1; }
case "$(hostname -s)" in
  hmlab) controller_address=10.0.0.50 ;;
  hmpve) controller_address=10.0.0.70 ;;
  *) echo 'Run on an HMLAB Proxmox host (hmlab or hmlab2/hmpve)' >&2; exit 1 ;;
esac
ip -o -4 address show | awk -v a="$controller_address" '{split($4,x,"/"); if(x[1]==a) f=1} END {exit !f}' ||
  { echo "This host does not own $controller_address" >&2; exit 1; }

: "${VMID:?set VMID (an unused Proxmox VM ID)}"
: "${STORAGE:?set STORAGE (Proxmox storage for the VM disk)}"
: "${IPCONFIG:?set IPCONFIG, e.g. ip=<address>/24,gw=<router>}"
: "${DNS:?set DNS (resolver address(es), comma-separated)}"
TEMPLATE=${TEMPLATE:-9000}
SNIPPETS=${SNIPPETS:-local}
BRIDGE=${BRIDGE:-vmbr0}
CORES=${CORES:-16}
MEMORY=${MEMORY:-32768}
DISK=${DISK:-120G}
LAN=${LAN:-10.0.0.0/24}
JOB_MEMORY=${JOB_MEMORY:-3g}
JOB_CPUS=${JOB_CPUS:-2}
vm_address=$(printf '%s\n' "$IPCONFIG" | sed -n 's/.*ip=\([0-9.]*\)\/.*/\1/p')
[ -n "$vm_address" ] || { echo 'IPCONFIG needs a static ip=<address>/<prefix>' >&2; exit 1; }

[ -f /etc/hmlab-ci/id_ed25519.pub ] || { echo 'Run install-controller.sh first' >&2; exit 1; }
if qm status "$VMID" >/dev/null 2>&1; then echo "VM $VMID already exists" >&2; exit 1; fi
qm config "$TEMPLATE" | grep -q '^template: 1' || { echo "VM $TEMPLATE is not a template" >&2; exit 1; }
pvesm status --content snippets | awk 'NR>1 {print $1}' | grep -qx "$SNIPPETS" ||
  { echo "Storage $SNIPPETS does not hold snippets (pvesm set $SNIPPETS --content ...,snippets)" >&2; exit 1; }

snippet=hmlab-ci-runner-$VMID.yaml
snippet_path=$(pvesm path "$SNIPPETS:snippets/$snippet")
disk=$(qm config "$TEMPLATE" | sed -n 's/^boot: order=\([a-z]*[0-9]*\).*/\1/p')
disk=${disk:-scsi0}

run() { echo "+ $*"; [ "$apply" = 1 ] && "$@"; return 0; }
echo "CI runner VM $VMID from template $TEMPLATE on $STORAGE, $CORES vCPU / $MEMORY MiB / $DISK ($disk)"
echo "Address $vm_address; jobs blocked from $LAN except DNS $DNS; SSH only from $controller_address"
if [ ! -f /etc/hmlab-ci/vm_host_ed25519 ]; then
  run ssh-keygen -q -t ed25519 -N '' -C "hmlab-ci-runner-$VMID" -f /etc/hmlab-ci/vm_host_ed25519
fi
run mkdir -p "$(dirname "$snippet_path")"
run python3 -I render-user-data.py --controller-key /etc/hmlab-ci/id_ed25519.pub \
  --controller-address "$controller_address" --host-key /etc/hmlab-ci/vm_host_ed25519 \
  --lan "$LAN" --dns "$DNS" --job-memory "$JOB_MEMORY" --job-cpus "$JOB_CPUS" --output "$snippet_path"
run qm clone "$TEMPLATE" "$VMID" --name hmlab-ci-runner --full 1 --storage "$STORAGE"
run qm set "$VMID" --cores "$CORES" --cpu host --memory "$MEMORY" --balloon 0 --agent enabled=1 --onboot 1 \
  --net0 "virtio,bridge=$BRIDGE,firewall=1" --ipconfig0 "$IPCONFIG" --nameserver "$(printf '%s' "$DNS" | tr ',' ' ')" \
  --cicustom "user=$SNIPPETS:snippets/$snippet" --description 'HMLAB GitHub Actions runners (providers/hmlab/ci-runner)'
run qm resize "$VMID" "$disk" "$DISK"
if [ "$apply" = 1 ]; then
  printf '%s %s\n' "$vm_address" "$(cut -d' ' -f1-2 /etc/hmlab-ci/vm_host_ed25519.pub)" > /etc/hmlab-ci/known_hosts
  chmod 0644 /etc/hmlab-ci/known_hosts
  sed -i "s/^VM_ADDRESS=.*/VM_ADDRESS=$vm_address/" /etc/hmlab-ci/controller.env
fi
run qm start "$VMID"
[ "$apply" = 1 ] || echo 'Dry run only. Re-run with --apply to create the VM.'
