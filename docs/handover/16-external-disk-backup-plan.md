# 16 External-disk backup plan for HMLAB (platform only)

[Index](00-index.md) · [Infrastructure inventory](03-infrastructure-inventory.md) · [Operations runbook](11-operations-runbook.md)

Status: **latest backup 2026-11-30 on both disks** (see [Fourth run](#fourth-run-2026-11-30)); 2026-11-26 on
both disks (see [Third run](#third-run-2026-11-26)); earlier runs 2026-11-21 (see [Second run](#second-run-2026-11-21)); first
backup 2026-11-19 (see [First run](#first-run-2026-11-19)). It went onto
the owner's existing data disk in a plain folder; the rest of this document is the original plan.
Repeat runs and the second disk use `providers/hmlab/ext-backup/run.sh`.

Scope: an extra, local, encrypted copy of what is needed to **restore or rebuild the HMLAB platform**
on an external hard disk. This copy comes on top of the existing RustFS/Barman backups.

**Excluded by owner decision (2026-11-19, confirmed): the Odoo instances.** The disk copy leaves out every
managed SaaS and project Odoo instance: their CNPG databases in `hmlab-projects`, their
filestores and PVs, their backup archives in RustFS (`portal-project-backups/`), the worker VM disk
images that hold those volumes, and the Odoo test/drill instances (`hmlab-failover-pilot`,
`hmlab-odoov20-restore`). These instances, including the real customers KFC, talabat and aqary,
keep relying on the existing daily RustFS backups. The disk does not protect them. See
[Decisions](#decisions-for-the-owner) item 1.

Evidence tags follow the handover convention: **[live]** was checked read-only on 2026-11-19 (from
`k8s-cp01` with `sudo -n kubectl/helm --kubeconfig /etc/kubernetes/admin.conf`, context
`kubernetes-admin@kubernetes`, and by SSH to `hmlab2` with `qm`/`pvesm`/`lsblk`/`df`/`qm guest exec df|du`);
**[docs]** comes from repo documents; **[assumed]** has not been verified.

## First run (2026-11-19)

The owner chose to use an existing 4 TB WD My Passport (exFAT, label `My Passport`, already holding
their own data, 1.8 TB free). The plan changed accordingly: **no disk-level encryption, no
formatting, no restic**. Everything goes in one dated folder, `HMLAB-backup/2026-11-19/`. Files
holding credentials are still encrypted, one file at a time, with the existing etcd snapshot
passphrase (`openssl enc -aes-256-cbc -pbkdf2 -iter 600000`). The key itself is **not** on the
disk. It is at `hmlab2:/root/hmlab-etcd-snapshot.key`, in Secret `kube-system/etcd-snapshot-key`
and in the owner's password manager.

| Folder | Content | Size | Check |
| --- | --- | --- | --- |
| `plain/` | `hmlab2-inventory.txt`; Kubernetes objects without Secrets (17 namespaces, tenant namespaces excluded); bare mirrors of the 3 platform repos; registry as OCI layouts (5 repos, **142/142 tags**) | 6.9 GB | skopeo copy exit status per tag |
| `encrypted/` | hmlab2 host config (`/etc/pve`, network, CI controller + token, snippets); etcd snapshot (rev 14445245, 2,985 keys, 286 MB) + `/etc/kubernetes`; Secrets + Helm values/manifests for 10 releases; `pg_dump -Fc` + globals of `platform` and `odootec_store` | 206 MB | Host config decrypted and listed (103 entries); each dump decrypted and listed by `pg_restore -l` (8 and 12 table-data entries) |
| `vm-images/` | VM 201 `k8s-cp01` live snapshot (guest-agent freeze/thaw), encrypted; template 9000, plain | 12.6 GB + 0.55 GB | Decrypt + `zstd -t` passed for both |
| `README-RESTORE.txt`, `SHA256SUMS` | Restore notes; checksums of all 1,090 files | — | — |

Total **20 GB**. Wall time about 8 minutes of copying: the VM 201 image took 3 min 13 s, the
registry 3 min 30 s, and the rest under a minute. Then the disk was unmounted on `hmlab2` (mounted
temporarily at `/mnt/hmlab-ext`, mount point removed afterwards). VM 201 kept running throughout
and holds no lock. The registry pull credential sat only in `hmlab2:/run` during the copy and
was deleted. The temporary etcd snapshot file on `k8s-cp01` was deleted.

**Not included in this run:** the Barman/RustFS mirror of the two platform databases (no S3 client
on the hosts; the `pg_dump` copies cover them), and the DNS/FortiGate exports (manual, owner).

**Second disk (same day, 17:45–17:55 UTC):** a 2 TB Seagate ST2000LM003 (exFAT, label `Transcend`,
partition 2) was filled by `providers/hmlab/ext-backup/run.sh` end to end in **9 min 14 s**
with the same contents and checks (etcd rev 14459016, registry 142/142, VM images verified by
decrypt + `zstd -t`, 1,090 checksummed files, 19 GB). It was then unmounted.

## Second run (2026-11-21)

Taken after three days of environment changes, onto **both disks**, with `run.sh` unchanged. Each
disk now holds `HMLAB-backup/2026-11-19/` and `HMLAB-backup/2026-11-21/`.

| Disk | UTC | Size | etcd | Registry | VM 201 dump |
| --- | --- | --- | --- | --- | --- |
| WD My Passport 4 TB (`sdc1`) | 18:16:49–18:27:25 (10 min 36 s) | 24 GB | rev 16970529, 3,451 keys, 357 MB | 215/215 tags | 3 min 17 s |
| Seagate ST2000LM003 2 TB (`sdc2`, `Transcend`) | 18:29:04–18:41:02 (11 min 58 s) | 23 GB | rev 16980561, 3,398 keys, 357 MB | 215/215 tags | 3 min 20 s |

Both passed every check: `platform` and `odootec_store` dumps read back by `pg_restore -l` (10 and
12 table-data entries), VM 201 and 9000 images decrypted and `zstd -t` tested, `SHA256SUMS`
written. Both disks were unmounted, `/mnt/hmlab-ext` removed, and no temporary files were left on
`k8s-cp01` or `hmlab2`. Odoo instances still excluded. Free space afterwards: 1.8 TB on each.

## Third run (2026-11-26)

`run.sh` unchanged, onto **both disks**. Each now holds `2026-11-19/`, `2026-11-21/` and `2026-11-26/`.

| Disk | UTC | Size | etcd | Registry | VM 201 dump |
| --- | --- | --- | --- | --- | --- |
| WD My Passport 4 TB (`sdc1`) | 20:34:06–20:48:25 (14 min 19 s) | 34 GB | rev 23162649, 4,012 keys, 376 MB | 282/282 tags | 4 min 41 s |
| Seagate ST2000LM003 2 TB (`sdc2`, `Transcend`) | 20:54:07–21:09:30 (15 min 23 s) | 33 GB | rev 23180817, 3,897 keys, 376 MB | 282/282 tags | 4 min 31 s |

Both passed every check: `platform` and `odootec_store` dumps read back by `pg_restore -l` (11 and 12
table-data entries), VM 201 and 9000 images decrypted and `zstd -t` tested, `SHA256SUMS` written.
Both disks were unmounted, `/mnt/hmlab-ext` removed, and no temporary files were left on `k8s-cp01` or
`hmlab2`. Odoo instances still excluded. Free space afterwards: 1.7 TB (My Passport) and 1.8 TB (Seagate). The run grew about 10 GB
in five days, mostly registry images (215 → 282 tags).

## Fourth run (2026-11-30)

Onto the **WD My Passport 4 TB** (`sdc1`) only, 18:46:04–18:57:22 UTC (11 min 18 s), 24 GB. `run.sh`
now also dumps the Billing (`odootec-billing/odootec-billing-db`, `odootec_billing`), Demos
(`odootec-demos/odootec-demos-db`, `odootec_demos`) and demos engine
(`demos-engine/demos-engine-catalog`, database `platform`, file `db-demos_engine_catalog`) databases, and
excludes `demos-projects` (demo Odoo instances) like the other Odoo namespaces.

etcd rev 28173415, 4,174 keys, 418 MB. Registry 345/345 tags. Dumps read back by `pg_restore -l`:
`platform` 12, `odootec_store` 12, `odootec_billing` 3, `odootec_demos` 11, `demos_engine_catalog` 4
table-data entries. VM 201 (2 min 31 s) and 9000 images decrypted and `zstd -t` tested, `SHA256SUMS`
written. Disk unmounted, `/mnt/hmlab-ext` removed, no temporary files left on `k8s-cp01` or `hmlab2`.
1.7 TB free afterwards. The RustFS bucket (Barman prefixes, including `odootec-billing-db/`) is still not
mirrored; the direct dumps cover those databases.

**Seagate ST2000LM003 2 TB (`sdc2`, `Transcend`), same day:** 19:00:37–19:13 UTC, 23 GB, etcd rev 28189225
(4,174 keys, 418 MB), registry 345/345 tags, same five dumps read back (12/12/3/11/4), VM 201 dump 2 min 33 s.
The operator's SSH session to `k8s-cp01` dropped after the registry step, but `run.sh` kept running and wrote
`README-RESTORE.txt` and `SHA256SUMS`. Afterwards `sha256sum -c` passed for all 2,530 files. Disk unmounted.

**Next runs:** plug the disk into `hmlab2` and mount it at `/mnt/hmlab-ext` (exFAT:
`mount -t exfat -o noatime,uid=0,gid=0,fmask=0077,dmask=0077 /dev/sdX<n> /mnt/hmlab-ext`). On
`k8s-cp01`, run `providers/hmlab/ext-backup/run.sh`; it refuses to overwrite an existing dated
folder. Then `ssh hmlab2 'cd / && sync && umount /mnt/hmlab-ext'`. Space: about 20–35 GB per run (growing with the registry).
Delete old dated folders by hand. Keep one disk away from the lab.

## 1. Key findings

- **[live]** **All VMs run on one Proxmox host, `hmlab2` (`hmpve`, 10.0.0.70, PVE 9.2.26). It is a
  standalone node with no corosync cluster.** VMs: 201 `k8s-cp01`, 202 `k8s-w01`, 203 `k8s-w02`,
  204 `hmlab-backup` (RustFS), 210 `hmlab-ci-runner`, 211 `hmlab-ci-publish`, template 9000. No
  containers.
- **[live]** **The host has no Proxmox backup job.** `vzdump.cron` is empty, there is no `jobs.cfg`, and
  root has no crontab. Today no VM is backed up at the image level.
- **[live]** **The worker disks (202, 203) and the RustFS VM (204, with its 100 GiB data disk) share
  one physical disk.** That disk is `/dev/sdb`, a single Seagate ST16000DM001 16 TB desktop drive
  (`hmlab-16tb`, ext4, no RAID, SMART PASSED, about 1,500 power-on hours). The primary data and its
  only backup copy therefore sit on the same spindle. VM 201 is on the NVMe `local-lvm`.
  **The external disk is the first copy of the platform databases and etcd that lives off
  `/dev/sdb`.**
- **[live]** RustFS backups are therefore "off-VM" but neither off-disk nor off-host. The etcd job is
  even named `etcd-offhost-snapshot` while writing to the same host.
- **[docs]** The SFTP gateway (`hmlab-sftp`, `sftp.dev.odootec.com:2222`) is an **upload path for
  imports**, not a backup store. Its 4 GiB spool is transient (sealed files are moved into private S3
  and removed). Nothing there needs a disk copy.
- **[live]** `hmlab2` has a second internal disk, `/dev/sda` (Toshiba MK2002TSKB, 1.8 TB). Its single
  partition is unmounted and has no Linux filesystem signature (it looks like an NTFS
  "Basic data partition"). Purpose unknown. **Do not use it or wipe it** without the owner
  confirming what is on it.
- **[live]** Housekeeping, not backup: `hmlab-16tb` still holds a stale 80 GiB `images/201/vm-201-disk-0.raw`
  (17 GiB allocated, last written Nov 16; VM 201 now boots from `local-lvm`). It also holds
  `hmlab-cutover-archives/` (17 GiB) and `/var/lib/vz/dump/hmlab-w02-cutover-20261114/`.
- **[assumed]** The old host `hmlab` (10.0.0.50) answers ping. Its SSH host key is not in
  `known_hosts` on `k8s-cp01` or `hmlab2`, so it was **not inspected**. The docs say its old VM copies are
  stopped with autostart disabled.

## 2. Inventory

Size = data actually used now (not provisioned size). Change = how fast it changes.
Criticality: **A** = the platform cannot be rebuilt without it; **B** = rebuildable, but slow or with
lost history; **C** = convenience.

### 2.1 Proxmox host `hmlab2`

| Item | Size | Backed up today | Crit. | Change | Disk plan |
| --- | --- | --- | --- | --- | --- |
| Host config: `/etc/pve` (VM configs, `storage.cfg`), `/etc/network/interfaces`, `/etc/fstab`, `/var/lib/vz/snippets` (cloud-init), exporter units, `/etc/hmlab-ci` (contains the CI GitHub token), `/root/hmlab-etcd-snapshot.key` | < 50 MB **[live]** for `/etc/pve`, `/etc/network`, `/root` | No | A | On each change | Included, encrypted (restic) |
| VM 201 `k8s-cp01`, 80 GiB on `local-lvm` | 34 GiB thin-allocated, 24 GiB used in the guest **[live]** | No | A | Daily (etcd, audit logs) | `vzdump` image, weekly |
| VM 202 `k8s-w01`, 200 GiB on `hmlab-16tb` | 72 GiB used in the guest; 32 GiB allocated **[live]** | No | B | Daily | **Excluded**: holds Odoo instance volumes. Rebuild from template and `kubeadm join`. |
| VM 203 `k8s-w02`, 200 GiB on `hmlab-16tb` | 97 GiB used in the guest; 38 GiB allocated **[live]** | No | B | Daily | **Excluded**, same reason. Registry and platform data are copied logically (2.3, 2.5). |
| VM 204 `hmlab-backup` (RustFS): 24 GiB OS + 100 GiB data disk | 5.3 GiB allocated for both disks **[live]**; no guest agent, so in-guest use is unknown | No | A for the platform prefixes | Daily | OS **not imaged**: the image would include tenant archives. Platform prefixes are copied over S3 (2.4). RustFS config is noted (decision 6). |
| VM 210 `hmlab-ci-runner`, VM 211 `hmlab-ci-publish` | 20 GiB / 11 GiB used **[live]** | No | C | Recreated by design | **Excluded**: single-use runner VMs, rebuilt with `providers/hmlab/ci-runner/create-vm.sh`. The host-side controller config is in the host config row. |
| Template 9000 `ubuntu-2404-cloud` | ~1.8 GiB **[live]** | No | B | Rarely | `vzdump` image, monthly (or rebuild with `create-template.sh`) |

### 2.2 Kubernetes control plane

| Item | Size | Backed up today | Crit. | Change | Disk plan |
| --- | --- | --- | --- | --- | --- |
| etcd (`/var/lib/etcd`) | 640 MiB on disk **[live]** | Yes. `kube-system/etcd-offhost-snapshot` runs daily at 02:30 UTC: snapshot plus `/etc/kubernetes/pki`, AES-256 encrypted, to RustFS `hmlab-postgres/hmlab-etcd/k8s-cp01/`, kept 14 days (min. 7). Last 3 runs Complete **[live]**. | A | Constantly | Copy the newest encrypted bundle from RustFS **and** take a fresh `etcdctl snapshot save` streamed to the disk |
| `/etc/kubernetes` (PKI, admin/kubelet kubeconfigs, static-pod manifests, audit policy) | 124 KiB **[live]** | PKI only, inside the etcd bundle | A | When certificates rotate | Included (restic, encrypted) |
| `/var/lib/hmlab-operations` on `k8s-cp01` (operator records, two old etcd copies 618 MiB + 205 MiB) | 830 MiB **[live]** | No | B | Occasionally | Included in the VM 201 image. Only the small records (without the `*.db` files) also go to restic. |
| Helm releases (10) and their user values | < 10 MB | Only in the cluster (Helm release Secrets) | A | On every deploy | `helm get values` and `helm get manifest` for each release (secrets inside → encrypted) |
| Kubernetes objects: Secrets (231), ConfigMaps, CRs (CNPG `Cluster`/`ScheduledBackup`/`ObjectStore`, Gateway, cert-manager, MetalLB), PV definitions | < 50 MB | Only via etcd | A | Daily | YAML export of all namespaces **except** `hmlab-projects`, `hmlab-failover-pilot` and `hmlab-odoov20-restore` (encrypted) |

**[live]** Helm releases on 2026-11-19: `platform-setup` 223, `platform-ui-preview` 81,
`odootec-store` 71, `hmlab-registry` 5, `hmlab-sftp` 5, `hmlab-terminal-assets` 1,
`hmlab-monitor` 5, `hmlab-odoo-events` 2, `eg` 1, `cert-manager` 1.

### 2.3 Platform databases (CloudNativePG)

| Item | Size | Backed up today | Crit. | Change | Disk plan |
| --- | --- | --- | --- | --- | --- |
| `hmlab-platform/platform-db`: 2 instances, 10 GiB PVs on w01 and w02 | ~0.6 GiB per volume, including WAL **[live]** | Yes. Barman Cloud plugin to `hmlab-rustfs` (`s3://hmlab-postgres/`), `platform-db-daily` at 00:00 UTC. The ObjectStore has **no retention policy** **[live]**. | A | Constantly | Logical `pg_dump -Fc` daily **plus** a copy of its Barman prefix (base backups + WAL) |
| `odootec-store/odootec-store-db`: 2 instances, 5 GiB PVs | ~0.6 GiB per volume **[live]** | Yes. Barman to the same bucket, `odootec-store-db-daily` at 00:30 UTC, retention 30d, plus manual pre-change backups **[live]** | A | Constantly | Same as `platform-db` |
| `hmlab-projects/*-db` (13 clusters: `saas-*` tenants including KFC/talabat/aqary, project prod/stg) | 2 GiB PVs each | Daily logical backups at 01:00 UTC to RustFS `portal-project-backups/` (7 daily/4 weekly/3 monthly) | — | — | **Excluded (Odoo instances)** |
| `hmlab-restore-test/platform-db-restore`, `hmlab-odoov20-restore`, `hmlab-failover-pilot` | 10/10/5 GiB | Drill copies | C | — | Excluded |

### 2.4 Object storage (RustFS, VM 204)

**[live]** One endpoint `https://10.0.0.54:9000`, bucket `hmlab-postgres`, private CA in the
`hmlab-rustfs` Secret. Allocated space for the whole VM is 5.3 GiB. **[docs]/[assumed]** Prefixes:
`hmlab-etcd/k8s-cp01/` (etcd bundles), one Barman prefix each for `platform-db` and `odootec-store-db`
(named after the cluster; exact names to confirm with a listing), and `portal-project-backups/`
(Odoo instance archives, **excluded**). Disk plan: an S3 mirror (`rclone copy`, read-only key) of the
etcd and the two platform Barman prefixes. This mirror is a *copy of the backups* and does not
replace the direct `pg_dump`.

### 2.5 Container registry

**[live]** `hmlab-platform/hmlab-registry` (`registry:3.0.0` behind nginx), a 50 GiB Retain PV at
`k8s-w02:/var/lib/hmlab-volumes/registry`. **3.3 GiB used.** It holds the pinned Enterprise Odoo,
portal, Store and worker images. No backup exists today. **[docs]** A one-off image backup from
2026-11-13 sits on the owner's laptop drive "New Volume" (13 images); it is not current.
Criticality **A**: rebuilding these images needs the Enterprise/theme sources and is slow. It
changes on every CI publish. Disk plan: export every repository/tag to an OCI layout with
`regctl`/`skopeo` (pull access, read-only), weekly plus after each release. The images are code,
not instance data, so they are included.

### 2.6 Monitoring

**[live]** Prometheus PV 6.4 GiB on `k8s-w02` (`hmlab-monitoring-local`). Criticality C: the stack is
rebuilt from Helm values and only history is lost. **Excluded** by default (decision 5).

### 2.7 Outside the lab (needed to rebuild)

| Item | Where it lives | Disk plan |
| --- | --- | --- |
| Git repositories (`odootec-saas-platform`, installer `odoo-kubernetes-platform`, addon repos) | GitHub | `git clone --mirror` weekly, refreshed with `git remote update`. Tenant repos are excluded. |
| GitHub App (app ID, client ID, private key, webhook secret, installation ID) | Secret `hmlab-platform/platform-github-app`, Helm values | In the encrypted Secret export. The private key cannot be downloaded again from GitHub, only replaced. |
| Cloudflare DNS (zone `odootec.com`: `*.dev`, `portal`, `store`, `registry`, `sftp` → `41.32.30.29/.30`, DNS-only) | Cloudflare | Monthly BIND zone export (dashboard, or API with a read-only token) to restic. The API credential is already in Secret `project-cloudflare-dns`. |
| FortiGate (WAN NAT 80/443/2222, policies) **[assumed]** | Firewall | Owner downloads an encrypted config backup after changes, then adds it to restic |
| Let's Encrypt wildcard `*.dev.odootec.com` | cert-manager Secret (expires 2027-02-10) | In the Secret export. It can also be reissued. |
| CI fine-grained token, registry credentials, RustFS keys, etcd snapshot passphrase | `/etc/hmlab-ci/github-token`, Secrets `hmlab-registry-*`, `hmlab-rustfs`, `etcd-snapshot-key` | Host config / Secret export (encrypted). The passphrase must **also** be kept outside the disk (password manager). |
| This plan, restore notes and the disk/passphrase register | Repo + password manager | A printed copy goes with each disk |

## 3. What goes on the disk, and how big

| Set | Tool | Schedule | One copy | Notes |
| --- | --- | --- | --- | --- |
| VM 201 image | `vzdump --mode snapshot --compress zstd` (guest agent freezes the filesystems) | Weekly (Sun) | ~12–15 GiB | Crash-consistent etcd; the logical etcd snapshot is the authoritative copy |
| VM 9000 template | `vzdump` | Monthly | ~1 GiB | |
| Host config | `tar` → `restic backup --stdin` | Daily | < 50 MB | |
| etcd snapshot + `/etc/kubernetes` | `etcdctl snapshot save` on `k8s-cp01` streamed over SSH | Daily | ~0.6 GiB raw | Plus a copy of the newest encrypted RustFS bundle |
| Helm values/manifests, K8s object YAML incl. Secrets | `helm get`, `kubectl get -o yaml` streamed | Daily | < 60 MB | Never written unencrypted to any disk |
| `platform-db`, `odootec-store-db` logical dumps | `pg_dump -Fc -Z0` from each primary, streamed | Daily | ~0.1–0.4 GiB each **[assumed]** | `-Z0` so restic deduplicates; restic compresses |
| Barman prefixes (2 DBs) + etcd prefix | `rclone copy` from RustFS | Daily | ≤ 3 GiB first copy **[assumed]**, then small | Delta only |
| Registry | `regctl image copy` → OCI layout → restic | Weekly + after a release | 3.3 GiB, then small deltas | Content-addressed, so deltas are small |
| Git mirrors | `git clone --mirror` | Weekly | ~1 GiB **[assumed]** | |
| DNS zone, FortiGate config | Manual/API export | Monthly | KB | |

**Estimated first full copy: ~25 GiB.** Daily increment: ~0.3–1 GiB after deduplication. Weekly VM
201 image: ~13 GiB. With the retention in §6, the steady state is **~150–200 GiB per disk**. A
**1 TB** disk leaves room to grow. A **2 TB** disk also fits worker images if decision 1 is ever reversed
(+60–80 GiB per weekly image set).

## 4. Tools, format, encryption and where the disk connects

- **Connection: USB 3 on `hmlab2`.** **[live]** It has USB 3.0 root hubs. It hosts every VM, so
  `vzdump` writes locally with no network hop. The old host `hmlab` is an alternative, but it would
  pull everything over the 1 GbE LAN and is unverified.
- **Format:** GPT, one partition, **LUKS2** (argon2id) with **ext4** inside, label `hmlab-ext-A` / `hmlab-ext-B`.
  Mount it at `/mnt/hmlab-ext` only after unlocking. The job refuses to run unless that path is a
  mountpoint (`mountpoint -q` guard, the same idea as `hmlab-16tb`'s `is_mountpoint`). Do **not**
  register it in `/etc/fstab` or as Proxmox storage with auto-activation. A missing disk must not
  stall boot or fill the root filesystem.
- **Layout on the disk:** `/mnt/hmlab-ext/vzdump/` (VM images, written with
  `vzdump --dumpdir`, so no PVE storage entry is needed) and `/mnt/hmlab-ext/restic/` (one restic
  repository for everything else).
- **Why restic:** it deduplicates, so daily runs are incremental without a full/incremental chain.
  It encrypts (AES-256) on its own, so a repository copied offsite stays protected without LUKS.
  `restic check --read-data-subset` gives an integrity check. Borg would do equally well. restic is
  chosen because it has a single binary in the Debian archive and can run `--stdin` uploads.
- **Why not PBS now:** Proxmox Backup Server would give dirty-bitmap incrementals and
  removable-datastore support. It would mean installing another product on the host, or a new VM,
  and with workers excluded the VM image set is small. Revisit if decision 1 changes.
- **Secrets handling:** every export that can contain secrets goes straight into restic through a
  pipe (`ssh k8s-cp01 '…' | restic backup --stdin --stdin-filename …`). No plaintext file is ever
  written to the host, the VMs or the disk. Logs record only names, byte counts and SHA-256.
- **Passphrases (two):** the LUKS passphrase and the restic repository password. Both go in the
  owner's password manager plus a sealed paper copy kept with the offsite disk's location record,
  not with the disk. On `hmlab2`, the restic password sits in `/root/.config/hmlab-ext/restic.pass`
  (mode 0400) only if the job is scheduled (decision 3).
- **Access needed by the job:** `hmlab2` root → `ubuntu@k8s-cp01` SSH (with `sudo -n` for
  `kubectl`/`helm`/`etcdctl`), a **read-only RustFS key** limited to the three platform prefixes, and
  registry pull credentials. **[assumed]** `hmlab2` → `k8s-cp01` SSH trust is not yet set up. It
  needs to be created with approval.

## 5. Procedure

A script `providers/hmlab/ext-backup/run.sh` (to be written after approval) runs these steps
in order. Each step fails loudly, and a summary manifest (names, sizes, SHA-256, durations) is
stored in restic and printed.

1. **Preflight.** Confirm the disk is unlocked and mounted at `/mnt/hmlab-ext` with ≥ 50 GiB free.
   Confirm the label matches the expected rotation disk. Check the context is
   `kubernetes-admin@kubernetes` and all three nodes are Ready. Abort if a CNPG backup or the
   02:30 UTC etcd job is still running.
2. **Host config.** `tar -C / -cf - etc/pve etc/network etc/fstab etc/hosts etc/hmlab-ci var/lib/vz/snippets etc/systemd/system root/hmlab-etcd-snapshot.key | restic backup --stdin --stdin-filename host/hmlab2-etc.tar`. Then add `pveversion -v`, `qm config` for every VM, `pvesm status` and `lsblk` as text.
3. **etcd.** On `k8s-cp01`, `etcdctl snapshot save` (the `etcdctl` from the `registry.k8s.io/etcd:3.7.0-0` image, as in `etcd-offhost-snapshot`) to a tmpfs path, then `etcdutl snapshot status`, then stream it plus `tar /etc/kubernetes` into restic and delete the tmpfs copy.
4. **Kubernetes objects.** For each non-excluded namespace, plus cluster-scoped objects (CRDs, ClusterRoles, StorageClasses, PVs, MetalLB/Gateway/cert-manager CRs), stream `kubectl get <kinds> -o yaml` into restic. Stream Secrets separately.
5. **Helm.** For each release: `helm get values --all -o yaml` and `helm get manifest` into restic. Keep the GitHub installation ID as installed (never re-derive it).
6. **Databases.** For `platform-db` and `odootec-store-db`, find the primary (`kubectl get cluster -o jsonpath={.status.currentPrimary}`) and stream `kubectl exec <primary> -c postgres -- pg_dump -Fc -Z0 <db>` into restic. Also stream `pg_dumpall --globals-only`. The `pg_dump` runs in one transaction snapshot, so it is consistent while the database runs. It includes PostgreSQL attachments and sessions. **No `exec` into any `hmlab-projects` pod.**
7. **RustFS mirror.** `rclone copy` (read-only key) of the etcd and two Barman prefixes to a scratch directory on the LUKS disk, then into restic. Compare object counts and sizes with the source listing.
8. **Registry** (weekly or after a release). Read the catalog, then `regctl image copy` each tag into `/mnt/hmlab-ext/scratch/oci`, then `restic backup`. Check each manifest digest against the registry.
9. **Git** (weekly). `git remote update` for each mirror, then `restic backup`.
10. **VM images** (Sundays). `vzdump 201 --mode snapshot --compress zstd --dumpdir /mnt/hmlab-ext/vzdump --notes-template '{{guestname}} ext-disk'`; on the first Sunday of the month, also back up 9000. Write `sha256sum` next to each file.
11. **Retention and check.** Run `restic forget --prune` (§6), delete old vzdump files, then `restic check --read-data-subset=5%` (daily) or `10%` (weekly).
12. **Finish.** `sync`, unmount, `cryptsetup close`, and record the result in `docs/CHECKPOINT.md` (names and sizes only).

**Manual or scheduled (decision 3).** At first, run it **manually** for four weeks: plug in, unlock,
`run.sh`, unplug. Then optionally add a systemd timer on `hmlab2` at **03:30 UTC (05:30 Cairo)**.
That is after the platform Barman backups (00:00/00:30 UTC), the project backups (01:00 UTC) and
the etcd job (02:30 UTC). The timer uses `ConditionPathIsMountPoint=/mnt/hmlab-ext`, so it skips
quietly when the disk is away. A scheduled run requires a keyfile to unlock LUKS on the host,
which weakens the at-rest protection while that disk is attached.

## 6. Retention and rotation

- **restic:** `--keep-daily 14 --keep-weekly 8 --keep-monthly 12`.
- **VM images:** keep the last 4 weekly and 6 monthly images (about 10 × 13 GiB).
- **Two disks, A and B, swapped weekly.** One is attached or at the lab, the other is **offsite**
  (another building), so a fire or theft at the lab never takes both. Each disk is a complete,
  independent repository with the same passphrases.
- **Optional cloud copy (decision 7):** `restic copy` to an S3 bucket at another provider (Backblaze
  B2, Cloudflare R2 or DigitalOcean Spaces). It is already client-side encrypted.
- Replace each disk after 4–5 years or at the first SMART reallocated-sector warning. Run
  `smartctl -a` at each swap.

## 7. Restore tests

Test into **isolated** targets only, never over the live platform. Do all of them once after the
first full copy, then quarterly (the database ones monthly).

| Item | Test | Pass condition |
| --- | --- | --- |
| VM 201 image | `qmrestore` to a new VMID with the network **disconnected** (`link_down=1`) on `local-lvm`, boot it, inspect | Boots; `etcdutl snapshot status` works on the copy; then destroy the test VM |
| etcd snapshot | `etcdutl snapshot restore` into a scratch dir on a throwaway VM | Restores without error; member/revision counts match the manifest |
| K8s/Helm exports | `restic restore` to a tmpfs, `kubectl apply --dry-run=server` against a kind/k3d cluster | All objects parse; Secret names complete. Compare counts with live. |
| `platform-db`, `odootec-store-db` dumps | `pg_restore` into a disposable PostgreSQL 18 container on the laptop or a scratch namespace | Restores; row counts of the key tables match a live read-only count |
| Barman mirror | Point a test CNPG `Cluster` (`bootstrap.recovery`) at a scratch RustFS/MinIO loaded from the mirror (the pattern of the earlier `hmlab-restore-test`) | Recovers to the latest WAL |
| Registry OCI layout | `regctl image copy` from the OCI layout into a throwaway local `registry:3` | Every digest matches; one image pull-runs |
| Host config | Diff restored `/etc/pve/qemu-server/*.conf` against live | Identical |
| Git mirrors | `git clone` from the mirror; `git fsck` | Clean |
| Whole disk | Open disk B on a different machine with only the password-manager passphrases | Unlocks; `restic snapshots` lists the expected set |

## 8. Full-rebuild order (total loss of `hmlab2` or its disks)

1. New or repaired Proxmox host: install PVE 9.x, restore `/etc/network/interfaces`, then recreate
   the storages from `storage.cfg` (new disks).
2. Restore template 9000 (or run `create-template.sh`).
3. Restore VM 201 from its image **or** build a new VM and restore etcd from the snapshot with the
   original `/etc/kubernetes/pki`. The snapshot is more current. Use it on top of the image if the
   image is older.
4. Rebuild workers 202/203 from the template: install containerd and kubeadm at matching versions,
   `kubeadm join`, recreate the `/var/lib/hmlab-volumes/*` directories and loop/capped mounts
   (`providers/hmlab/manifests/*storage*.yaml`, checkpoint notes), and recreate PV objects from the
   export.
5. Rebuild VM 204 RustFS (new disk). Restore the mirrored etcd/Barman prefixes and recreate the
   bucket, keys and CA from the Secret export.
6. Cluster add-ons: Calico, MetalLB, Envoy Gateway, cert-manager, CNPG and the Barman plugin, at the
   versions in [03](03-infrastructure-inventory.md) and the Helm export.
7. Registry: install the `hmlab-registry` release, then push the OCI layout back.
8. Platform databases: recover `platform-db` and `odootec-store-db` from Barman (point in time), or
   `pg_restore` the dumps into fresh CNPG clusters.
9. Helm: `hmlab-terminal-assets`, `platform-setup`, `platform-ui-preview`, `odootec-store`,
   `hmlab-sftp`, monitoring, all with the exported values (keep the installed GitHub installation ID).
10. DNS/FortiGate: check that the records and NAT match the exports. Check the certificate is Ready.
11. **Odoo instances:** they are not on this disk. Restore them from RustFS `portal-project-backups/`,
    if RustFS survived, through the portal's import/restore path.
12. CI: recreate VMs 210/211 with `providers/hmlab/ci-runner/` and a new fine-grained token.

## 9. Time per run (estimates, USB 3 HDD at ~120 MB/s)

| Run | Time |
| --- | --- |
| First full copy (all sets, both VM images) | 30–45 min |
| Daily (config, etcd, K8s/Helm, 2 dumps, RustFS delta, restic check 5%) | 5–10 min |
| Weekly (+ VM 201 image, registry, Git, check 10%) | 20–30 min |
| Monthly restore tests | ~1–2 h of operator time |

## 10. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| A running database copied inconsistently | Never copy PGDATA or the PV. Use `pg_dump` (a single snapshot) and Barman (consistent base + WAL). |
| etcd file copy is inconsistent | Use `etcdctl snapshot save` only. The VM image is a secondary copy. |
| Registry changes during the export | Export after CI publishing has finished. Content addressing and digest checks catch a partial copy. |
| Secrets leaking into logs or plaintext files | Stream into restic only. Logs hold names, sizes and hashes. Nothing goes in Git. |
| Lost passphrase, so the backup is unreadable | Two password-manager entries plus a sealed paper copy in a separate place; tested by the whole-disk restore test |
| USB disk unplugged mid-run, or job runs without a disk | Mountpoint guard; restic is transactional; the vzdump temp file is discarded |
| `vzdump` snapshot I/O slows the control plane | Run at 03:30 UTC; VM 201 only; optional `--bwlimit` |
| The disk is the only off-`/dev/sdb` copy until rotation starts | Run the first copy soon. Separately, consider moving RustFS's data disk off `hmlab-16tb` (decision 8). |
| Odoo instances are not covered by this disk | Accepted by the owner. They depend on RustFS, which shares `/dev/sdb` with the workers. |
| Tenant *metadata* is still on the disk (etcd and the VM 201 image contain all Secrets, including tenant DB passwords and CRs) | Unavoidable for a restorable etcd; encrypted. See decision 2. |
| Unknown `/dev/sda` mistaken for the backup disk | Check the label and serial in preflight; never run `mkfs` on an unlabeled device without owner confirmation |

## Decisions for the owner

1. **Odoo instance exclusion: confirmed by the owner on 2026-11-19.** Tenant databases, filestores
   and backup archives (KFC, talabat, aqary and all projects) stay off the disk. Their only copies
   remain in RustFS on `/dev/sdb`.
2. **Tenant metadata in etcd/Secret exports:** accept it (recommended, needed for a working etcd
   restore), or strip `hmlab-projects` Secrets from the YAML export only.
3. **Manual or scheduled runs**, and therefore whether a LUKS keyfile is kept on `hmlab2`.
4. **Disk size and count:** recommended 2 × 2 TB USB 3 (A/B rotation); the minimum is 2 × 1 TB.
5. **Prometheus history** (6.4 GiB): excluded unless wanted.
6. **SSH/keys for the job:** approve creating `hmlab2` → `k8s-cp01` SSH trust, a read-only RustFS key
   limited to the platform prefixes, and enabling the QEMU guest agent in VM 204 so its RustFS
   config can be read.
7. **Offsite:** where disk B lives, and whether to add a cloud `restic copy`.
8. **Out of scope but found:** the single 16 TB desktop disk carries the workers *and* RustFS; the
   purpose of `/dev/sda` (1.8 TB); the stale VM 201 raw file and cutover archives on `hmlab-16tb`;
   access to the old `hmlab` host (10.0.0.50).
