#!/bin/bash
# Demo volume pool on one worker (README.md, "Volume pool"). Run as root on k8s-w01 and k8s-w02:
#
#   ssh k8s-w01 'sudo bash -s -- 8 1' < pool-worker.sh            # create 8 volumes of 1 GiB
#   ssh k8s-w01 'sudo bash -s -- 8 1 --rebuild' < pool-worker.sh  # replace the existing pool
#
# Arguments: number of volumes (two per demo), size of each in GiB, optional --rebuild.
# Each volume is a fully allocated ext4 file mounted at /var/lib/hmlab-volumes/demos-capped/pool-NN.
# --rebuild first removes every existing pool volume. It refuses to touch anything while a
# volume is in use or its data folder is not empty, so delete the pool PVs (no demos running) first.
set -euo pipefail
count="${1:?number of volumes}"; size="${2:?size in GiB}"; mode="${3:-}"
[[ "$count" =~ ^[0-9]+$ && "$count" -ge 2 && "$count" -le 40 && $((count % 2)) -eq 0 ]] || { echo "count must be an even number 2-40"; exit 1; }
[[ "$size" =~ ^[0-9]+$ && "$size" -ge 1 && "$size" -le 16 ]] || { echo "size must be 1-16 GiB"; exit 1; }
root=/var/lib/hmlab-volumes/demos-capped
unit() { systemd-escape -p --suffix=mount "$1"; }

if [ "$mode" = --rebuild ]; then
  shopt -s nullglob
  for p in "$root"/pool-[0-9][0-9]; do
    if mountpoint -q "$p"; then
      left=$(find "$p/data" -mindepth 1 -maxdepth 1 2>/dev/null | head -1)
      [ -z "$left" ] || { echo "$p/data is not empty; is a demo still using it? Nothing changed."; exit 1; }
      fuser -m "$p" >/dev/null 2>&1 && { echo "$p is in use; nothing changed."; exit 1; }
    fi
  done
  for p in "$root"/pool-[0-9][0-9]; do
    u=$(unit "$p")
    systemctl disable --now "$u" 2>/dev/null || true
    rm -f "/etc/systemd/system/$u" "$p.img"
    rmdir "$p"
    echo "removed $p"
  done
  systemctl daemon-reload
elif [ "$mode" != "" ]; then echo "unknown option $mode"; exit 1; fi

install -d -m 0710 -o root -g tape "$root"
free=$(df --output=avail -BG "$root" | tail -1 | tr -dc 0-9)
need=$((count * size + 20))
[ "$free" -ge "$need" ] || { echo "only ${free} GiB free; need ${need} GiB (pool plus 20 GiB headroom)"; exit 1; }
for i in $(seq -w 1 "$count"); do
  n=$(printf '%02d' "$((10#$i))"); p="$root/pool-$n"; img="$p.img"; u=$(unit "$p")
  if [ ! -e "$img" ]; then fallocate -l "${size}G" "$img"; chmod 600 "$img"; mkfs.ext4 -q -m 0 "$img"; fi
  install -d -m 0755 "$p"
  printf '[Unit]\nDescription=OdooTec Demos capped volume\n\n[Mount]\nWhat=%s\nWhere=%s\nType=ext4\nOptions=loop,nosuid,nodev\n\n[Install]\nWantedBy=local-fs.target\n' "$img" "$p" > "/etc/systemd/system/$u"
done
systemctl daemon-reload
for i in $(seq -w 1 "$count"); do
  n=$(printf '%02d' "$((10#$i))"); p="$root/pool-$n"
  systemctl enable --now "$(unit "$p")"
  install -d -m 2770 -o root -g tape "$p/data"
done
echo "$(hostname): $count volumes of ${size} GiB ready"
df -h "$root"/pool-* | awk 'NR==1 || /pool-/'
