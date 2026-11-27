# 17 — NVMe card install on hmlab2: shutdown and storage runbook

**Status (2026-11-27 evening):** the card is in, and `nvme-fast` is now **two mirrored pairs
(RAID10)**, converted online. VMs 202 and 203 replicate every 15 minutes to a ZFS pool on
`hmlab` with `pve-zsync`. **All four drives run firmware 5B2QGXA7 since 20:01 EET** (owner ran
the window early; see [Firmware update run](#firmware-update-run-2026-11-27)). Earlier the same day the pool was a
plain stripe; see [Result](#result-2026-11-27) and [Protection work](#protection-work-2026-11-27-evening),
which records two outages caused by a backup attempt. The rest of this document is the original
card-install plan, kept for the record.

**Monitoring:** Portal → Infrastructure → Proxmox shows NVMe temperatures, SMART drive health and ZFS pool
health (PR #513, deployed as `platform-setup` 317; disk-health timer on `hmlab2`). See the
[monitoring README](../../providers/hmlab/manifests/monitoring/README.md#proxmox-nvme-temperatures-and-health).
The boot disk (nvme0, PM981a, firmware 15305129) is healthy: spare 100%, 5% used, no media errors.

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

**Owner decision (2026-11-27, superseded the same evening): keep the stripe.** After seeing the
drive health and the risk of losing the pool, the owner chose mirrors and replication instead. See
[Protection work](#protection-work-2026-11-27-evening).

**Open items:**
- **Done 2026-11-27 17:39 UTC (owner request):** the old HDD copies of VMs 202 and 203
  (`unused0/1` on `hmlab-16tb`) were removed with `qm disk unlink … --force`, which freed
  81 GB (`hmlab-16tb` went from 106 GB to 25 GB used). The hmlab replica is their recovery copy
  now. The CI runners' old copies (`unused0` of VMs 210 and 211 on `local-lvm`) were removed
  next (owner request). The `local-lvm` thin pool went from 29.7% to 14.5% used (about 57 GB
  freed). No VM has an `unused` disk left.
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

## Protection work (2026-11-27 evening)

All times UTC (host clocks show EET, UTC+2).

### Failed attempt: Proxmox Backup Server (PBS) on the 16 TB HDD, removed

PBS was installed on `hmpve` with a datastore on `hmlab-16tb`, to take hourly VM backups. The first
full backup of VM 201 (`k8s-cp01`) worked (80 GiB read in 4 min 08 s, 16 GB stored). The backup of
VM 202 (`k8s-w01`) then **hung in the guest agent's `fs-freeze` call and froze the worker's
filesystems**:

| | Frozen | VM 202 reset | Recovered (all pods Running, 23/23 CNPG healthy) |
|---|---|---|---|
| Outage 1 | 16:52:34 | 17:05:40 (owner approved) | 17:07:25 |
| Outage 2 | about 17:08:50 | 17:15:57 (owner approved) | 17:17:46 |

- **Impact:** pods on `k8s-w01` could not write: project Odoo instances and their CNPG databases,
  the `odootec-store-db-1` primary, a `platform-db` replica, three portal UI pods and the Demos
  web/worker. The portal and Store front pages kept answering 200. The Demos portal returned 503
  for about a minute during the second restart.
- **Cause of the hang:** the guest agent never returned from `guest-fsfreeze`. The agent log on
  `k8s-w01` shows `guest-fsfreeze called` at 16:52:34 and nothing after. The same freeze worked on
  `k8s-cp01`. `k8s-w01` has about 30 CSI LVM ext4 volumes, each also bind-mounted under kubelet,
  with PostgreSQL calling fsync. The thaw could not be delivered because the agent was stuck, so
  only a VM reset recovered it.
- **Cause of outage 2:** the retry set `agent: 1,freeze-fs-on-backup=0`. **Proxmox VE 9.2 reads
  `freeze-fs`; it silently ignores `freeze-fs-on-backup`**
  (`PVE::QemuServer::Agent::should_fs_freeze`). A write watchdog caught the hang after about 45 s.
- **Now:** VMs 201, 202, 203, 210 and 211 have `agent: 1,freeze-fs=0`. Proxmox's own check
  reports freeze OFF, so no backup or snapshot freezes these guests. **Do not use guest-agent
  freeze on the Kubernetes VMs.**
- **Removed (owner decision):** the `pbs-16tb` storage, the PBS datastore, prune/verify jobs,
  token user, the `proxmox-backup-server` package and its apt source. The preinstalled
  `proxmox-backup-client` packages remain; they were upgraded 4.2.10 → 4.2.14.
- **Leftover (removed after the firmware reboot):** `nvme-fast/vm-202-fleece-0` and `-1` (56 KB each,
  empty) stayed held open by VM 202's QEMU, outside the disk path, until the host reboot. They were
  destroyed afterwards; see [Firmware update run](#firmware-update-run-2026-11-27).

### Old VMs on hmlab removed

`hmlab` (10.0.0.50) still held stopped copies of VMs 201–204 from the 14 November cutover, with
the same VMIDs and IPs as the live VMs (`onboot: 0`). They were destroyed with the owner's approval.
Template 9000 was saved first to `hmlab:/var/lib/vz/dump/vzdump-qemu-9000-2026_11_27-19_19_34.vma.zst`
(523 MB; restore it with `qmrestore`), then removed with the BX500 wipe.

### Replication to hmlab with `pve-zsync`

- **Target:** hmlab is a Xeon W-10885M with 16 threads and 62 GB RAM, Proxmox 9.2, not clustered.
  Its 2 TB Crucial BX500 SATA SSD (580 h, 100% life) was wiped and is now ZFS pool `replica`
  (`ashift=12`, lz4, `atime=off`), dataset `replica/hmpve`. ARC is capped at 4 GiB. The pool is
  not registered as Proxmox storage.
- **Source jobs on hmpve** (`/etc/cron.d/pve-zsync`, every 15 minutes, `--compressed`, 4
  snapshots kept on the source, 96, that is 24 hours, on hmlab):
  - `k8s-w01`: VM 202 to `10.0.0.50:replica/hmpve`. First sync 17:20:48–17:24:40 (20.6 GB).
  - `k8s-w02`: VM 203 to the same target. First sync about 17:25–17:31 (about 32 GB).
- **No guest involvement:** `pve-zsync` 2.4.0 only runs `zfs snapshot` and `zfs send`/`recv`
  (source read). The copies are crash-consistent. A write watchdog during the first syncs saw no
  stall: worst probe 1.3 s, mostly SSH time.
- **Link:** hmlab has 1 Gb/s (`nic1`), about 105 MB/s. hmpve has 10 Gb/s.
- **SSH:** hmpve's `known_hosts` has hmlab's ed25519 key under `10.0.0.50`, taken from hmlab
  over the already-trusted `hmlab` alias.
- **Not replicated:** VM 201 (`k8s-cp01`, on `local-lvm`, not ZFS; covered by the etcd snapshots
  in the external-disk backup), VMs 210/211 (CI runners, rebuildable) and VM 204 (on the HDD).
- **Check:** `pve-zsync list` on hmpve; on hmlab, `zfs list -t snapshot -r replica/hmpve`.
- **Failover (not tested):** VM configs are copied to `hmlab:/var/lib/pve-zsync/`. Copy a config to
  `/etc/pve/qemu-server/<vmid>.conf` on hmlab, point its disks at a `zfspool` storage for
  `replica/hmpve`, cut RAM (the workers to about 20 GB each; 201 must be restored separately),
  and start. Only do this if hmpve is down, never while the originals run (same IPs).

### Pool converted to mirrors, online

- **Steps (17:32–17:35):**
  1. `zpool remove nvme-fast …3020N`: 21.7 GB moved off in 7 s.
  2. `zpool remove nvme-fast …3061K`: 29.0 GB in a few seconds.
  3. `zpool attach nvme-fast …21598D …3020N` and `zpool attach nvme-fast …21585D …3061K`.
     Each drive with firmware damage is now paired with a cleaner one.
- **Resilver:** 87.5 GB in 42 s, but it **reported 7 errors**: checksum counts on all four drives
  (24/24 and 14/14) and "permanent errors" in pool metadata and in VM 211's zvol.
- **Scrub:** an immediate `zpool scrub` read everything back with **0 errors, 0 B repaired, "No
  known data errors"**, so these were transient reads during the resilver. There were no guest
  I/O errors (both workers, and VM 211 via the guest agent) and no NVMe errors in the host kernel
  log. The counters were reset with `zpool clear`.
- **Watch:** if checksum errors come back on a later scrub, treat them as real.
- **Result:** `mirror-1` (21598D + 3020N) and `mirror-3` (21585D + 3061K); 3.62 TB raw, 3.43 TB
  usable, 86.7 GB used. Device-removal remap tables use 399 KB of RAM. Throughout, no write probe
  failed, all pods stayed Running and the portals answered 200.

## Firmware update window (5B2QGXA7)

**Why:** all four drives run 3B2QGXA7, which has a known Samsung 980 PRO fault that wears out
spare blocks. It is the likely cause of `3020N`'s 52% spare and of the media errors. 5B2QGXA7 is
the newest version Samsung lists for the 980 PRO. The update stops further damage. It does not
reset the media-error counters or give back used spare. Afterwards, compare `smartctl` daily: if
spare or media errors still move, plan to replace that drive (`zpool replace`, online).

**Prepared on hmpve (2026-11-27); run the same evening, see
[Firmware update run](#firmware-update-run-2026-11-27):**
- **ISO:** `/root/fw-980pro/Samsung_SSD_980_PRO_5B2QGXA7.iso` (28,311,552 bytes), from
  `https://semiconductor.samsung.com/resources/software-resources/Samsung_SSD_980_PRO_5B2QGXA7.iso`.
- **ISO SHA-256** (`/root/fw-980pro/SHA256SUM`):
  `4c02f7b5641c2b6ab6f0b43686f80b303a50a33e0da1abc6465c1ba6d2dc6e1c`. Samsung publishes no checksum.
- **Updater:** extracted from the ISO's initrd to `/root/fw-980pro/rootfs/root/fumagician/`, with
  hashes in `/root/fw-980pro/fumagician-files.sha256`. `fumagician` is a static x86-64 binary
  and `5B2QGXA7.enc` the encrypted firmware. It is interactive and updates every supported drive
  it finds; the boot disk `nvme0n1` is a PM981a OEM drive and should be skipped. Activation needs
  a reset, so a host reboot follows.

**Window: 01:00 EET (23:00 UTC).** This is before the platform database backups (00:00 UTC) and
the project backup jobs (01:00 UTC). Expected outage on hmpve: about 15–20 minutes. **Run it from
the laptop**, because rebooting hmpve stops `k8s-cp01` and any session on it.

1. **Before:**
   - All nodes Ready, no failing pods, 23/23 CNPG healthy, no CI job running.
   - `zpool status nvme-fast` healthy.
   - `pve-zsync list` shows recent syncs. Run one more by hand for each job (copy the line from
     `/etc/cron.d/pve-zsync`).
2. **Drain and stop:** steps 2 and 3 of this runbook (drain the workers with `--disable-eviction`,
   then shut down VMs 211, 210, 204, 203, 202 and 201 in order). Check that `qm list` shows all
   of them stopped.
3. **Stage the firmware (as root on hmpve, from an SSH session with a terminal, `ssh -t`).**
   Corrected after the 2026-11-27 run; the four fixes are marked:
   ```bash
   sha256sum -c /root/fw-980pro/SHA256SUM
   (cd /root/fw-980pro/rootfs/root/fumagician && sha256sum -c /root/fw-980pro/fumagician-files.sha256)  # bare names
   command -v unzip || apt-get install -y unzip      # FIX 1: without unzip it exits silently, flashing nothing
   cp -a /etc/cron.d/pve-zsync /root/fw-980pro/pve-zsync.cron.bak
   sed -i 's|^\*/15 |#FWPAUSE */15 |' /etc/cron.d/pve-zsync   # FIX 2: no zfs send during the window
   pvesm set nvme-fast --disable 1                  # FIX 3: pvestatd re-imports an exported pool in seconds
   zpool export nvme-fast; sleep 20; zpool list     # must say no pools
   export TERM=xterm
   cd /root/fw-980pro/rootfs/root/fumagician && ./fumagician 2> /root/fw-980pro/fumagician-run.log
   #   FIX 4: run the binary, NOT fumagician.sh (it runs `reboot -f` when the updater exits).
   #   Prompts per drive: Y (drive details), Y (backup warning), then Y for "next device".
   nvme fw-log /dev/nvme1                           # frs1 5B2QGXA7, afi 0x11 = activates on reset
   zpool import -d /dev/disk/by-id nvme-fast && zpool set cachefile=/etc/zfs/zpool.cache nvme-fast
   pvesm set nvme-fast --delete disable
   sed -i 's|^#FWPAUSE \*/15 |*/15 |' /etc/cron.d/pve-zsync && diff /etc/cron.d/pve-zsync /root/fw-980pro/pve-zsync.cron.bak
   systemctl reboot
   ```
   If `fumagician` fails or finds no drive, re-import the pool, re-enable the storage, restore
   the cron and reboot anyway. The drives keep 3B2QGXA7. Check `fumagician-run.log` for the cause.
4. **After boot:**
   - **Firmware:** `for d in 1 2 3 4; do smartctl -i /dev/nvme${d}n1 | grep Firmware; done`
     should show 5B2QGXA7 on all four.
   - **Pool:** `zpool status nvme-fast` shows both mirrors ONLINE. Then run `zpool scrub nvme-fast`
     and expect 0 errors.
   - **VMs:** `qm list`, all `onboot` VMs running with no manual step. This also proves the
     `hmlab-16tb` boot-race fix.
   - **Leftovers:** `zfs destroy nvme-fast/vm-202-fleece-0` and `…-1` (done 2026-11-27).
   - **Kubernetes:** uncordon `k8s-w01` and `k8s-w02` and check pods, CNPG and the portals
     (step 6 of this runbook). `pve-zsync list` should resume.
   - **Baseline:** record `smartctl -A` for all four drives to compare against later.
5. **Rollback:** the firmware cannot be downgraded by these tools. If one drive does not come back,
   its mirror partner carries the data; replace the drive with `zpool replace`. If the pool does
   not import, the hmlab replica holds VMs 202 and 203 as of the last sync.

### Firmware update run (2026-11-27)

Run early at the owner's request, from a Claude session on the laptop (`ssh hmlab2`), well clear
of the 00:00 UTC backups.

- **Before:** 3 nodes Ready, 23/23 CNPG healthy, no active Job, CI runners idle, pool healthy.
  All checksums OK. Manual `pve-zsync` sync of 202 (19:50:59) and 203 (19:51:07). Drain exit 0.
  VMs stopped in order with `qm shutdown`.
- **Problems met (now fixed in step 3):** `pvestatd` imported the exported pool again within
  about 10 s, so the storage was disabled for the window. The first two `fumagician` runs flashed
  nothing: the first exited after an N to the backup-warning prompt, the second failed with
  `sh: 1: unzip: not found` in its log (only "Exiting…" on screen). `unzip` 6.0-29+deb13u1 was
  installed from Debian and stays on hmpve.
- **Flash:** the updater listed only the four 980 PROs (the PM981a boot disk is not offered). All
  four printed "Firmware Update Completed". `nvme fw-log` then showed slot 1 = 5B2QGXA7, afi 0x11.
  Pool imported, storage re-enabled, cron restored (identical to the backup), reboot at 20:01:32.
  Host down for about 100 s.
- **After boot:** all four drives report 5B2QGXA7 (boot disk unchanged, 15305129). Every `onboot`
  VM started with no manual step and `hmlab-16tb` was mounted in time, **which proves the
  `pve-guests` drop-in**. Scrub: 0 B repaired, 0 errors (1 m 49 s). Workers uncordoned; 23/23
  CNPG healthy, no pod not Ready, every PVC Bound, portal, demos portal and Store 200. The 20:00
  `pve-zsync` run was skipped while paused; cron resumes at 20:15.
- **Baseline after the update (compare daily):**

  | Drive | Spare | Media errors | Note |
  |---|---|---|---|
  | nvme1 `S69ENX0RA03061K` | 81% | 18 | unchanged since the card was installed |
  | nvme2 `S69ENF0RA21598D` | 79% | 0 | was 80% at install (same day, old firmware) |
  | nvme3 `S69ENX0RA03020N` | 52% | 76 | worst drive; replace first if it moves |
  | nvme4 `S69ENF0RA21585D` | 88% | 0 | was 89% at install (same day, old firmware) |

- **Cleanup (owner approved, about 18:20 UTC):** `nvme-fast/vm-202-fleece-0` and `-1` were destroyed. VM
  202's config still carries vzdump's bookkeeping line `fleecing-images:
  nvme-fast:vm-202-fleece-0,nvme-fast:vm-202-fleece-1`. `qm set --delete` does not accept that key,
  and it was left alone rather than hand-editing `/etc/pve`. It is harmless: the disk path is
  unaffected, and vzdump is not used on these VMs.
- **Replication after the window:** both `pve-zsync` jobs synced at 20:15 EET (18:15 UTC) and show `ok`.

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
