# 17 — NVMe card install on hmlab2: shutdown and storage runbook

**Status: plan, not yet run (written 2026-11-27).** The owner is adding a PCIe card that holds
four M.2 NVMe SSDs (2 TB each) to the Proxmox host `hmlab2`. The goal is fast writes.

## Why this runs from the laptop

**[live]** Every HMLAB VM runs on the one Proxmox host `hmlab2` (hostname `hmpve`, HP Z6 G4,
10.0.0.70, Proxmox VE 9.2, not clustered). Powering it off stops `k8s-cp01`, and any Claude
session running there. Run the shutdown from a Claude session **on the owner's laptop**. The
laptop needs SSH to `ubuntu@k8s-cp01` (10.0.0.51), for `kubectl`, and to `root@10.0.0.70`.
After the host boots again, the storage steps can run from the laptop or from `k8s-cp01`.

**[live] VMs on hmlab2 (all `onboot: 1`, all with the guest agent enabled):**

| VMID | Name | Disks |
|---|---|---|
| 201 | k8s-cp01 | local-lvm (NVMe boot disk) |
| 202 | k8s-w01 | hmlab-16tb (HDD), 200G + 300G |
| 203 | k8s-w02 | hmlab-16tb (HDD), 200G + 300G |
| 204 | hmlab-backup | hmlab-16tb (HDD) |
| 210 | hmlab-ci-runner | local-lvm |
| 211 | hmlab-ci-publish | local-lvm |
| 220, 9000 | pentest-vm, template | already stopped |

**[live] Existing disks; do not touch them:** `nvme0n1`, the Samsung PM981a 512 GB boot disk
(Proxmox root and `local-lvm`); `sda`, the Toshiba 2 TB; `sdb`, the Seagate 16 TB that backs
`hmlab-16tb`.

**[live] Kubernetes facts that shape the order:** kubelet has `shutdownGracePeriod: 0s`, so
shutting down a VM does not stop its pods gracefully. Drain the workers first. There are 23
CloudNativePG clusters. Their PodDisruptionBudgets allow 0 disruptions, so a normal drain
blocks, and the drain uses `--disable-eviction`, which still gives pods their full graceful
termination. Some clusters have `stopDelay: 1800`. Daily project CronJobs run at 01:00, so
avoid that window.

## 1. Before the window (laptop)

```bash
ssh ubuntu@10.0.0.51 'kubectl get nodes; kubectl get pods -A | grep -vE "Running|Completed"'
ssh root@10.0.0.70 'qm list; pvesm status'
```

Check that no CI job is running on `hmlab-ci-runner` and no backup is in progress.

## 2. Drain Kubernetes (laptop → k8s-cp01)

```bash
ssh ubuntu@10.0.0.51 'kubectl cordon k8s-w01 k8s-w02'
ssh ubuntu@10.0.0.51 'kubectl drain k8s-w01 k8s-w02 --ignore-daemonsets --delete-emptydir-data --disable-eviction --timeout=20m'
ssh ubuntu@10.0.0.51 'kubectl get pods -A -o wide | grep -E "k8s-w0[12]" | grep -v -E "calico|kube-proxy|csi|alloy|node-exporter"'
```

The last command should list nothing but DaemonSet pods. Pods with local volumes stay Pending
until the workers come back; that is expected.

## 3. Stop the VMs (laptop → hmlab2), in this order

```bash
ssh root@10.0.0.70 'for v in 211 210 204; do qm shutdown $v --timeout 300; done'
ssh root@10.0.0.70 'for v in 203 202; do qm shutdown $v --timeout 600; done'
ssh root@10.0.0.70 'qm shutdown 201 --timeout 600'
ssh root@10.0.0.70 'qm list'
```

All VMs must show `stopped`. If one does not stop, investigate before you use `qm stop`.

## 4. Power off the host

```bash
ssh root@10.0.0.70 'shutdown -h now'
```

## 5. Install the card

- **[live]** The free CPU-attached full-length slot is **SLOT5 (PCIe3 x16)**. SLOT2 (x16) and
  SLOT4 (x8) are in use. SLOT1, SLOT3 and SLOT6 are only x4, so only one drive would show.
- **[assumed]** A plain 4×M.2 card with no switch chip needs the slot set to **x4x4x4x4
  bifurcation** in the HP BIOS (F10 → Advanced → slot settings for Slot 5). Otherwise only one
  drive appears. A card with its own PLX/ASMedia switch needs no change. Check the exact menu
  name on the machine.
- Power on. All VMs start again by themselves (`onboot: 1`).

## 6. After boot: bring Kubernetes back

```bash
ssh ubuntu@10.0.0.51 'kubectl get nodes'
ssh ubuntu@10.0.0.51 'kubectl uncordon k8s-w01 k8s-w02'
ssh ubuntu@10.0.0.51 'kubectl get pods -A | grep -vE "Running|Completed"'
```

Check the portal and Store health pages. Check that every CloudNativePG cluster is healthy.

## 7. Configure the new storage (hmlab2)

**Layout: ZFS striped mirrors (RAID10).** This is the fastest layout that still survives a
drive failure: writes stripe across two mirrors. About 3.6 TiB usable. RAIDZ is slower for
VM and PostgreSQL random writes. A plain stripe is faster still but loses everything if one
drive fails, so it is not used.

```bash
# Identify the four new drives by stable ID. Never use nvme0n1 (the boot disk).
lsblk -d -o NAME,SIZE,MODEL,SERIAL
ls -l /dev/disk/by-id/ | grep nvme- | grep -v part
nvme list; for d in /dev/nvme[1-4]n1; do smartctl -H $d; done

# Create the pool. Replace the IDs with the four by-id names you found.
zpool create -o ashift=12 -O compression=lz4 -O atime=off -O xattr=sa \
  nvme-fast mirror /dev/disk/by-id/nvme-AAA /dev/disk/by-id/nvme-BBB \
            mirror /dev/disk/by-id/nvme-CCC /dev/disk/by-id/nvme-DDD
zpool status nvme-fast

# Cap the ZFS ARC at 32 GiB. The host has 282 GB; the VMs are given about 176 GB.
echo 'options zfs zfs_arc_max=34359738368' > /etc/modprobe.d/zfs.conf
echo 34359738368 > /sys/module/zfs/parameters/zfs_arc_max
update-initramfs -u -k all

# Register the pool in Proxmox, thin provisioned.
pvesm add zfspool nvme-fast --pool nvme-fast --content images,rootdir --sparse 1
pvesm status
```

Also enable the monthly scrub (`systemctl list-timers | grep zfs`; Proxmox ships the
`zfsutils-linux` scrub cron by default).

## 8. Not part of this runbook (separate approved step)

No VM disk moves automatically. The worker disks, which hold PostgreSQL and Odoo volumes,
are on the 16 TB **HDD** today. Moving them to `nvme-fast` is where the write speed-up comes
from. Do it per disk with `qm disk move <vmid> scsi1 nvme-fast --delete 0` during a
maintenance window, after a backup, with owner approval. Keep the old copy until the VM has
been verified.
