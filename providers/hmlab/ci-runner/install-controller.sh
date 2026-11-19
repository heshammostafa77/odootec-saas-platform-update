#!/bin/sh
# Run as root on the HMLAB Proxmox host that will hold the CI VM (hmlab2 in use). Installs the runner pool controller; it does not
# start until /etc/hmlab-ci/github-token exists (see docs/PROXMOX-CI-RUNNERS.md).
#   sh install-controller.sh <vm-address> [max-runners]
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo 'Run as root on the Proxmox host' >&2; exit 1; }
case "$(hostname -s)" in
  hmlab) controller_address=10.0.0.50 ;;
  hmpve) controller_address=10.0.0.70 ;;
  *) echo 'Run on an HMLAB Proxmox host (hmlab or hmlab2/hmpve)' >&2; exit 1 ;;
esac
ip -o -4 address show | awk -v a="$controller_address" '{split($4,x,"/"); if(x[1]==a) f=1} END {exit !f}' ||
  { echo "This host does not own $controller_address" >&2; exit 1; }
vm_address=${1:?usage: install-controller.sh <vm-address> [max-runners]}
max_runners=${2:-14}
python3 -c 'import ipaddress,sys; ipaddress.IPv4Address(sys.argv[1])' "$vm_address"
case "$max_runners" in ''|*[!0-9]*) echo 'max-runners must be a number' >&2; exit 1 ;; esac

id hmlab-ci >/dev/null 2>&1 || useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin hmlab-ci
install -d -m 0750 -o root -g hmlab-ci /etc/hmlab-ci
if [ ! -f /etc/hmlab-ci/id_ed25519 ]; then
  ssh-keygen -q -t ed25519 -N '' -C hmlab-ci-controller -f /etc/hmlab-ci/id_ed25519
fi
chown hmlab-ci:hmlab-ci /etc/hmlab-ci/id_ed25519
chmod 0600 /etc/hmlab-ci/id_ed25519
cat > /etc/hmlab-ci/controller.env <<CONF
GITHUB_REPOSITORY=heshammostafa77/odootec-saas-platform
VM_ADDRESS=$vm_address
MAX_RUNNERS=$max_runners
RUNNER_LABELS=hmlab-ci
POLL_SECONDS=20
CONF
chmod 0640 /etc/hmlab-ci/controller.env
chgrp hmlab-ci /etc/hmlab-ci/controller.env
install -D -m 0644 controller.py /usr/local/lib/hmlab-ci/controller.py
install -m 0644 hmlab-ci-controller.service /etc/systemd/system/hmlab-ci-controller.service
systemctl daemon-reload
systemctl enable hmlab-ci-controller.service
if [ -s /etc/hmlab-ci/github-token ] && [ -s /etc/hmlab-ci/known_hosts ]; then
  systemctl restart hmlab-ci-controller.service
  systemctl is-active hmlab-ci-controller.service
else
  echo 'Installed. Next: create the VM (create-vm.sh), then add /etc/hmlab-ci/github-token and start hmlab-ci-controller.'
fi
