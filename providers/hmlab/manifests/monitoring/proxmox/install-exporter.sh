#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "$(hostname -s)" in
  hmlab) address=10.0.0.50 ;;
  hmpve) address=10.0.0.70 ;;
  *) echo 'Unrecognized HMLAB Proxmox host' >&2; exit 1 ;;
esac
test "$(id -u)" = 0
ip -o -4 address show | awk -v expected="$address" '{split($4,a,"/"); if(a[1]==expected) found=1} END {exit !found}'
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
chmod 755 "$stage"
(
  cd "$stage"
  apt-get download prometheus-node-exporter
  dpkg-deb -x ./prometheus-node-exporter_*.deb package
)
install -D -m 0755 "$stage/package/usr/bin/prometheus-node-exporter" /usr/local/lib/hmlab/proxmox-node-exporter
install -m 0644 hmlab-proxmox-exporter.service /etc/systemd/system/hmlab-proxmox-exporter.service
printf 'LISTEN_ADDRESS=%s\n' "$address" > /etc/hmlab-proxmox-exporter
systemctl daemon-reload
systemctl enable --now hmlab-proxmox-exporter.service
systemctl is-active hmlab-proxmox-exporter.service
