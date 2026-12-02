#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "$(hostname -s)" in
  hmlab) address=10.0.0.50 ;;
  hmpve) address=10.0.0.70 ;;
  hmlab3) address=10.0.0.90 ;;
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
# NVMe SMART and ZFS health: a root timer writes a textfile that node_exporter (nobody) only reads.
for tool in smartctl zpool zfs python3; do command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }; done
install -d -m 0755 /var/lib/hmlab-proxmox-exporter
install -m 0755 disk-health-textfile.py /usr/local/lib/hmlab/disk-health-textfile.py
install -m 0644 hmlab-disk-health.service hmlab-disk-health.timer /etc/systemd/system/
# Cluster quorum, replication, backups and the RustFS mirror: read-only pvesh / PBS / zfs queries, same textfile directory.
install -m 0755 cluster-health-textfile.py /usr/local/lib/hmlab/cluster-health-textfile.py
install -m 0644 hmlab-cluster-health.service hmlab-cluster-health.timer /etc/systemd/system/
printf 'LISTEN_ADDRESS=%s\n' "$address" > /etc/hmlab-proxmox-exporter
systemctl daemon-reload
systemctl start hmlab-disk-health.service
systemctl enable --now hmlab-disk-health.timer
systemctl start hmlab-cluster-health.service
systemctl enable --now hmlab-cluster-health.timer
systemctl enable hmlab-proxmox-exporter.service
systemctl restart hmlab-proxmox-exporter.service
systemctl is-active hmlab-proxmox-exporter.service hmlab-disk-health.timer hmlab-cluster-health.timer
