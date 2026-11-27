# 17 — NVMe card install on hmlab2: shutdown and storage runbook

**Status: done 2026-11-27, with a different pool layout from the plan below.** The card is in and
the pool `nvme-fast` is live, but it is a **plain 4-drive stripe, not RAID10**. The owner chose to
keep the stripe (2026-11-27). See [Result](#result-2026-11-27). The rest of this document is the
original plan, kept for the record.

The owner added a PCIe card that holds four M.2 NVMe SSDs (2 TB each) to the Proxmox host
`hmlab2`. The goal is fast writes.

## Result (2026-11-27)

**[live]** Checked read-only on 2026-11-27 about 18:10 UTC, host up 55 minutes.

**Pool.** `zpool create` ran at 17:19 UTC with no `mirror` keyword: four single-drive top-level
vdevs. Size 7.25 TB, 7.05 TB available; `ashift=12`, `compression=lz4` (1.76x), `atime=off`,
`xattr=sa`, `autotrim=off` (the monthly `zfsutils-linux` TRIM and scrub crons are in place).
ARC is capped at 32 GiB (`/etc/modprobe.d/zfs.conf`). Proxmox storage `nvme-fast`
(`zfspool`, `sparse 1`, `images,rootdir`) is active. Zvols use `volblocksize=16K`.

**Disks moved (`qm disk move`, 17:20–17:27 UTC):**

| VM | Disk | Now on | Old copy (stale since the move) |
|---|---|---|---|
| 202 k8s-w01 | scsi0 200G, scsi1 300G | `nvme-fast` | `unused0/1` on `hmlab-16tb` |
| 203 k8s-w02 | scsi0 200G, scsi1 300G | `nvme-fast` | `unused0/1` on `hmlab-16tb` |
| 210 hmlab-ci-runner | scsi0 120G | `nvme-fast` | `unused0` on `local-lvm` |
| 211 hmlab-ci-publish | scsi0 60G | `nvme-fast` | `unused0` on `local-lvm` |
| 201 k8s-cp01 | scsi0 80G | `local-lvm` (boot NVMe), unchanged | — |
| 204 hmlab-backup | 24G + 100G | `hmlab-16tb` (HDD), unchanged | — |

The workers' `scsi1` holds the `hmlab-lvm` PVs (every CNPG and Odoo volume) and the registry
local PV (`/var/lib/hmlab-volumes/registry` on k8s-w02), so all of them are now on `nvme-fast`.
The RustFS backup target (`10.0.0.54:9000`) is not on the pool.

**Health after the move.** All three nodes Ready; no non-Running pods; all PVCs bound; all 23
CNPG clusters at their full ready-instance count. Inside both workers: no I/O or filesystem
errors in `dmesg`, iowait about 0%, discard granularity 4K (TRIM reaches the zvols). Portal,
Store, Demos portal and an Odoo demo answered 200; the registry answered its normal 401.

**Drives (`smartctl`).** All four are used Samsung 980 PRO 2 TB (firmware 3B2QGXA7, about 14,787
power-on hours, PCIe x4 links, about 35 °C). Temperature and health monitoring is separate work.

| Serial | Media errors | Available spare | Written |
|---|---|---|---|
| S69ENX0RA03061K (nvme1n1) | 18 | 81% | 4.67 TB |
| S69ENF0RA21598D (nvme2n1) | 0 | 82% | 4.56 TB |
| S69ENX0RA03020N (nvme3n1) | **76** | **52%** | 13.1 TB |
| S69ENF0RA21585D (nvme4n1) | 0 | 89% | 5.20 TB |

The media errors look historical: the drives' recent error-log entries are empty and the kernel
logged no NVMe or ZFS I/O errors this boot. `zpool status` shows no errors.

**Owner decision (2026-11-27): keep the stripe.** Accepted risk: one failed drive destroys the
whole pool, that is both worker VMs and every PostgreSQL, Odoo and registry volume on them.
Recovery would then mean rebuilding the workers and restoring from RustFS (daily, up to about a
day of loss) and the external-disk backup (which excludes the Odoo instances). Watch
`S69ENX0RA03020N` most closely: if its available spare falls toward the 10% threshold or its
media errors rise, move the disks off the pool before it fails.

**If the owner later wants redundancy (not done):** with only 76 GB used, the pool can be
rebuilt online. Move the disks off with `qm disk move` (202 and 203 to `hmlab-16tb`, 210 and 211
to `local-lvm`), `zpool destroy nvme-fast`, recreate it as `mirror 3020N 21598D mirror 3061K
21585D` (about 3.6 TiB), and move them back. No VM downtime.

**Open items:**
- The old `unused` copies are frozen at about 17:20 UTC; going back to them loses later writes.
  Remove them (`qm disk unlink <vmid> --idlist unused0,unused1 --force`) only once the owner is
  satisfied. Until then they use about 110 GB on `hmlab-16tb` and space in `local-lvm`.
- **Fixed, not yet proven by a reboot: `hmlab-16tb` mounted too late at boot.** The fstab entry is
  correct (`UUID=d5174cce-… /mnt/pve/hmlab-16tb ext4 defaults,nofail 0 2`). At the 17:13 EET
  boot, Proxmox's guest auto-start (`pve-guests.service`) ran at 17:13:37. The HDD mount only
  came up at 17:14:06, about 30 s later, because `nofail` stops boot waiting for it. VMs 201–204
  failed to start ("directory is expected to be a mount point") and were started by hand. All
  four need the disk: VM 204 lives on it, and 201–204 keep their cloud-init disks there.
  The fix is a drop-in added at 17:39 EET:
  `/etc/systemd/system/pve-guests.service.d/wait-hmlab-16tb.conf` containing
  `[Unit]` / `WantsMountsFor=/mnt/pve/hmlab-16tb`. It makes guest auto-start wait for the mount
  job. `WantsMountsFor` was chosen over `RequiresMountsFor` so that, if the HDD fails, the VMs
  on NVMe still start, after the 90 s device timeout. **[live]** Checked 2026-11-27: the
  drop-in is loaded (`DropInPaths`, `NeedDaemonReload=no`), and the mount is in
  `pve-guests.service`'s `After=` list. It is not proven by a reboot yet; at the next planned
  host restart, check that `qm list` shows all `onboot` VMs running with no manual step. The
  drop-in is outside `/etc/pve`; if the host is rebuilt, recreate it.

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
