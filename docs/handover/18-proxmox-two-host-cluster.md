# HMLAB Proxmox: two-host cluster (2026-12-02)

**[live]** State after the owner-approved re-layout on 2026-12-02. It replaces the single-host layout and the
`pve-zsync` replication to the Mini PC described in [17-nvme-card-maintenance.md](17-nvme-card-maintenance.md).
Recheck live state before acting; this page is a record, not a guarantee.

The owner refers to the hosts by hardware model: **Gold** = `hmlab2`, **Platinum** = `hmlab3`, **Mini PC** = `hmlab`.

## Hosts

| Host (SSH alias) | Node name, IP | Hardware | Role |
| --- | --- | --- | --- |
| `hmlab2` (Gold) | `hmpve`, 10.0.0.70 | HP Z6 G4, 2x Xeon Gold 6148 (80 threads), 256 GB | Cluster node 1. Runs k8s-cp01, k8s-w01, RustFS VM, CI VMs. Holds the PBS *copy*. |
| `hmlab3` (Platinum) | `hmlab3`, 10.0.0.90 (was `hmlabpve2`) | HP Z6 G4, 2x Xeon Platinum 8276 (112 threads), 256 GB | Cluster node 2. Runs k8s-w02 and k8s-w03. Primary Proxmox Backup Server. Receives replicas. |
| `hmlab` (Mini PC) | 10.0.0.50 | Xeon W-10885M, 64 GB | **Isolated.** No VMs and no replication; only the cluster vote (`corosync-qnetd`). The Z6 hosts have no SSH access to it. Its old pool `replica` (73 GB, stale since 2026-12-02 16:30) awaits an owner decision. |

Both Z6 hosts: Proxmox VE 9.3.1, kernel 7.0.14-31, `pve-no-subscription` repository, and the same post-install tuning
(ZFS ARC 32 GiB, log2ram, sysctl). The network is a single 1 GbE link on 10.0.0.0/24. The Gold has an unused dual
SFP+ card; the Platinum has no 10 GbE card.

## Cluster and quorum

- Cluster `hmlab`: `hmpve` (node id 1) + `hmlab3` (node id 2) + QDevice on the Mini PC = 3 votes. Either Z6 host plus
  the Mini PC is quorate, so one Z6 host can be down for maintenance.
- **Proxmox HA is off on purpose.** A Kubernetes worker restarted automatically from a replica up to 15 minutes old
  would come back with lost database writes. Fail over by hand (see below).
- Config backups taken before forming the cluster: `/root/cluster-20261202/` on both Z6 hosts.

## Storage

| Storage ID | Where | Backing |
| --- | --- | --- |
| `nvme-fast` | both (same name, local to each) | Gold: 4x Samsung 980 PRO, two ZFS mirrors. Platinum: 4 TB WD SN5000. |
| `nvme-dedicated` | `hmlab3` only | 2 TB Samsung 970 EVO, ZFS. Free since 2026-12-04 (only the old k8s-w03 disk copies `old-w03-disk-0/1`). |
| `hdd-bulk` | `hmlab3` only | 14 TB HDD, ZFS. Slow VMs; dataset `hdd-bulk/rustfs-copy`. |
| `hmlab-16tb` | `hmpve` only | 16 TB HDD (ext4). RustFS VM data and the PBS copy. |
| `local`, `local-lvm` | both | Boot disks. |
| `pbs-hmlab3` | both | PBS datastore `backup-hdd` on `hmlab3` (`hdd-backup/pbs`, 18 TB pool, 6 TB quota). |

## Virtual machines

| VMID | Name | Node | Disks | Replication |
| --- | --- | --- | --- | --- |
| 201 | k8s-cp01 (10.0.0.51) | hmpve | `nvme-fast` | `201-0` → hmlab3, every 15 min |
| 202 | k8s-w01 (10.0.0.52) | hmpve | `nvme-fast` | `202-0` → hmlab3 |
| 203 | k8s-w02 (10.0.0.53) | hmlab3 | `nvme-fast` | `203-0` → hmpve |
| 204 | hmlab-backup / RustFS (10.0.0.54) | hmpve | `hmlab-16tb` | none (backed up by PBS) |
| 205 | k8s-w03 (10.0.0.55) | hmlab3 | `nvme-fast` | `205-0` → hmpve |
| 210 | CI runner (10.0.0.80), 48 vCPU / 96 GiB, 20 runners of 4 CPU / 6 GiB | hmlab3 | `nvme-fast` | `210-0` → hmpve |
| 211 | CI publish (10.0.0.81) | hmpve | `nvme-fast` | `211-0` → hmlab3 |

Since 2026-12-02 all cloud-init drives of 201, 202 and 203 are on `nvme-fast`. A cloud-init drive on a single-node
storage such as `hmlab-16tb` blocks migration. The CI VMs' `cicustom` snippets live on each host's `local`
storage; since 2026-12-02 copies are also on `hmlab3`'s `local` (`/var/lib/vz/snippets/`). Keep both in sync after a change.

## Kubernetes nodes

`k8s-cp01`, `k8s-w01`, `k8s-w02`, `k8s-w03`, all v1.37.2, Ubuntu 24.04, containerd 2.2.1. The cluster still has a
single control plane; losing the Gold stops the API until k8s-cp01 is started from its replica on `hmlab3`.

**k8s-w03** is a shared worker since 2026-12-04: 20 vCPU, 48 GB, 100 GB system disk and a 400 GB `hmlab-lvm` data disk,
both on `nvme-fast` and replicated to the Gold. It was the dedicated-hosting test node until then; its taint and label
`odootec.io/pool=dedicated` are gone, also from `/etc/default/kubelet`. The OpenEBS LVM node plugin still tolerates that
taint, for a future dedicated worker (k8s-w04, planned; the Gold has more free memory than the Platinum).

## Backups

| What | When (EET) | Where |
| --- | --- | --- |
| PVE job `nightly-pbs-hmlab3`: VMs 202-205, 210, 211, snapshot mode, fleecing on `nvme-fast` | 21:30 | PBS `backup-hdd` on `hmlab3`. Keep 14 daily, 8 weekly, 12 monthly. Prune 04:30, GC 05:00, verify Saturday 06:00. |
| PVE job `nightly-pbs-cp01`: VM 201 (k8s-cp01) only, snapshot mode, fleecing on `nvme-fast`, no bandwidth limit | 04:00 | PBS `backup-hdd` on `hmlab3`; same retention through the 04:30 prune. About 5 minutes. |
| PBS sync job `pull-hmlab3` (remove-vanished) | 06:00 (07:00 until 2026-12-05) | PBS `backup-copy` on the Gold, `/mnt/pve/hmlab-16tb/pbs-copy`. GC 08:00. |
| RustFS bucket `hmlab-postgres` mirror (`hmlab-rustfs-copy.timer`) | 05:00 (06:30 until 2026-12-05) | `/hdd-bulk/rustfs-copy` on `hmlab3`, then a ZFS snapshot; 14 kept. Read-only RustFS user `hmlab3-mirror` (`providers/hmlab/rustfs/scoped_keys.py mirror`). |

Access tokens: the Gold's PVE uses a backup-only PBS token (cannot delete); the Gold's PBS pulls with a
read-only token. In PBS a token's rights are the intersection of the user's and the token's ACLs, so the user needs
the role too. No token or key value is stored in Git.

Fleecing (2026-12-05, Hesham): without it, a snapshot backup makes each guest write wait while QEMU sends the old
block to PBS over the 1 GbE link. On k8s-cp01 that stalled etcd every night at 21:30 (fdatasync up to 16 s, thousands
of slow-apply warnings, API timeouts for about 4 minutes). With fleecing the old blocks go to a thin local image on
`nvme-fast` instead. The control plane also has its own 04:00 job. A bandwidth limit or `ionice` does not help here
(the disks use mq-deadline; a slower backup only lengthens the stall). Rollback copies on hmlab2:
`/root/jobs.cfg.2026-12-05` (before any change) and `/root/jobs.cfg.2026-12-05-step2` (before fleecing on the 21:30 job).

The Kubernetes VMs run the guest agent with `freeze-fs=0`, so a snapshot backup does not freeze the guests' file
systems (an fs-freeze during a backup caused two outages on 2026-11-27).

## Procedures

**Move a Kubernetes worker between hosts (planned).** Used for k8s-w02 on 2026-12-02 (pods down about 6 minutes):

1. Check that no Helm deploy is running.
2. `kubectl cordon <node>` and `kubectl drain <node> --ignore-daemonsets --delete-emptydir-data --disable-eviction`.
   Eviction is disabled because the CNPG PodDisruptionBudgets allow no disruptions. Pods still get their grace period.
3. `qm shutdown <vmid>`. Then, with the VM stopped, `qm migrate <vmid> <target>`. A fresh replica makes this take seconds.
4. `qm start`, wait for the node to be Ready, `kubectl uncordon`. Check that the CNPG clusters are healthy.
   Replication reverses direction automatically.

**Restart k8s-cp01.** No drain is needed. The API is down for about 2.5 minutes; workloads keep running.

**Gold lost (unplanned).** `hmlab3` + QDevice stay quorate. Move the VM configs of 201/202/211 from
`/etc/pve/nodes/hmpve/qemu-server/` to `/etc/pve/nodes/hmlab3/qemu-server/`, then start them on `hmlab3` from their
replicas (data up to 15 minutes old). The RustFS VM 204 has no replica: restore it from PBS (its data disk is on the
Gold's `hmlab-16tb`). Do this only after confirming the Gold is really off, so that no VM runs twice.

## Open items (not approved yet)

- Second corosync link over a direct cable between the Z6 hosts.
- Decide the Mini PC's stale `replica` pool.
- Install the Proxmox exporter and cluster-health timer on `hmlab3` (Proxmox page PR, see `docs/CHECKPOINT.md`).
- A harmless stray `issue_discards = 1` at line 27 of the Gold's `/etc/lvm/lvm.conf`.
