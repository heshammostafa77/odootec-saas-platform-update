#!/bin/sh
# Run as root on the Proxmox host, after install-controller.sh (it reuses user hmlab-ci, its SSH key
# and the GitHub token). Installs the on-demand controller for the publishing VM; it starts runners
# only for queued publish-images.yml jobs on main (docs/PROXMOX-CI-RUNNERS.md).
#   sh install-publish-controller.sh <publish-vm-address> [max-runners]
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo 'Run as root on the Proxmox host' >&2; exit 1; }
id hmlab-ci >/dev/null 2>&1 && [ -f /etc/hmlab-ci/id_ed25519 ] || { echo 'Run install-controller.sh first' >&2; exit 1; }
vm_address=${1:?usage: install-publish-controller.sh <publish-vm-address> [max-runners]}
max_runners=${2:-3}
python3 -c 'import ipaddress,sys; ipaddress.IPv4Address(sys.argv[1])' "$vm_address"
case "$max_runners" in ''|*[!0-9]*) echo 'max-runners must be a number' >&2; exit 1 ;; esac
cat > /etc/hmlab-ci/publish.env <<CONF
GITHUB_REPOSITORY=heshammostafa77/odootec-saas-platform
VM_ADDRESS=$vm_address
KNOWN_HOSTS=/etc/hmlab-ci/publish_known_hosts
MODE=on-demand
RUNNER_PREFIX=hmlab-pub-
LABEL_PREFIX=hmlab-publish-
WORKFLOW=publish-images.yml
BRANCH=main
MAX_RUNNERS=$max_runners
POLL_SECONDS=15
CONF
chmod 0640 /etc/hmlab-ci/publish.env
chgrp hmlab-ci /etc/hmlab-ci/publish.env
install -D -m 0644 controller.py /usr/local/lib/hmlab-ci/controller.py
install -m 0644 hmlab-ci-publish-controller.service /etc/systemd/system/hmlab-ci-publish-controller.service
systemctl daemon-reload
systemctl enable hmlab-ci-publish-controller.service
if [ -s /etc/hmlab-ci/publish_known_hosts ]; then
  systemctl restart hmlab-ci-publish-controller.service hmlab-ci-controller.service
  systemctl is-active hmlab-ci-publish-controller.service
else
  echo 'Installed. Next: ROLE=publish create-vm.sh, then start hmlab-ci-publish-controller.'
fi
