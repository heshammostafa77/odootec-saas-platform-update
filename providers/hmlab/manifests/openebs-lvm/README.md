# OpenEBS LVM LocalPV (growable local volumes)

Installed 2026-11-21 as a trial. Gives HMLAB a storage class whose volumes can be **grown while in
use**. The older `hmlab-*-capped-local` classes are fixed 2 GiB loop-file volumes on the workers'
root disk and cannot grow. Nothing uses `hmlab-lvm` yet: existing projects stay on their current
volumes, and moving one is a separate, planned step.

## Disks (Proxmox)

Each worker VM has a second virtual disk just for this volume group:

| VM | Disk | Storage | Size | Settings |
|---|---|---|---|---|
| k8s-w01 | `scsi1` (`/dev/sdb`) | `hmlab-16tb` | 300 GiB | VirtIO SCSI single, raw, Discard on, IO thread on, no cache |
| k8s-w02 | `scsi1` (`/dev/sdb`) | `hmlab-16tb` | 300 GiB | same |

On each worker the whole disk is one LVM physical volume in volume group **`hmlab-lvm`**:

```bash
D=/dev/disk/by-id/scsi-0QEMU_QEMU_HARDDISK_drive-scsi1   # check it is the new, empty disk first
sudo pvcreate "$D" && sudo vgcreate hmlab-lvm "$D"
echo dm_snapshot | sudo tee /etc/modules-load.d/hmlab-lvm.conf && sudo modprobe dm_snapshot
```

`hmlab-16tb` is a spinning disk. A 500 × 8 KiB fsync test took about 50 ms per write both on this disk
and on the current root disk (`sda`), so it is not slower than today's project storage.

## Install

Chart `lvm-localpv` **1.10.1** from `https://openebs.github.io/lvm-localpv` (sha256
`ab079a4944d4e32315cd3063f0955a5fb135c02542f517bc06295137aefcb350`, matches the repository index).
Images: `docker.io/openebs/lvm-driver:1.10.1` and the `registry.k8s.io/sig-storage` CSI sidecars.
Anonymous usage analytics are turned off in `values.yaml`.

```bash
helm install openebs-lvm lvm-localpv-1.10.1.tgz -n openebs --create-namespace -f values.yaml --wait
kubectl apply -f storageclass.yaml
kubectl -n openebs get lvmnodes   # both workers list hmlab-lvm with free space
```

The chart also installs the VolumeSnapshot CRDs and the cluster's only snapshot-controller (none was
installed before).

## Storage class `hmlab-lvm`

Not the default class. `WaitForFirstConsumer`, so a volume is created on the node where its pod is
scheduled, and it stays on that node like the current local volumes. `allowVolumeExpansion: true`:
raise the claim's `spec.resources.requests.storage` and the volume and ext4 filesystem grow online
(about a minute). Volumes can never shrink. `reclaimPolicy: Retain`: deleting a claim keeps the data.
To really remove it, delete the PV, then `kubectl -n openebs delete lvmvolume <pv-name>` (that removes
the logical volume).

## Trial (2026-11-21)

A 1 GiB test volume on k8s-w02 was written to (200 MB, with a checksum). It was grown to 3 GiB while
the pod kept running: the pod did not restart, the checksum still matched, and 1.5 GB more could be
written. Then everything was deleted, leaving `hmlab-lvm` with 300 GiB free and no logical volumes.

## Rollback

With no volumes in use: `kubectl delete storageclass hmlab-lvm`, `helm uninstall openebs-lvm -n openebs`
(the CRDs are kept), then on each worker `sudo vgremove hmlab-lvm && sudo pvremove <disk>` and detach
`scsi1` in Proxmox.

## Migration trial: e2e-test Production database (2026-11-21)

`build-e2e-test-db` moved from pool volume `hmlab-production-k8s-w01-pool-10` (class
`hmlab-production-capped-local`) to `hmlab-lvm`. It stayed on k8s-w01, and the project kept its
record, domain, GitHub link, Staging and settings. The 54 MB database keeps its attachments inside
PostgreSQL. Method (CloudNativePG 1.30.1, no `cnpg` kubectl plugin needed):

1. Check: no build lock, no running build/import/backup. Take a backup and record row counts.
2. `spec.storage.storageClass: hmlab-lvm` and `spec.affinity.podAntiAffinityType: preferred` (one
   ~30 s primary restart). Existing volumes are not changed; only new instances use the new class.
3. `spec.instances: 2`: `db-2` joined on k8s-w01 on a new `hmlab-lvm` volume in under 30 s; streaming,
   lag 0.
4. Switchover: `kubectl patch cluster <name> --type merge --subresource status -p
   '{"status":{"targetPrimary":"<name>-2","phase":"Switchover in progress","phaseReason":"..."}}'`
   (what the cnpg plugin does). Took ~20 s; Odoo showed one HTTP 500, then reconnected by itself.
5. `spec.instances: 1`: CloudNativePG removed the replica `db-1`. Its PV stays **Released** (Retain)
   with the data on disk as a rollback. Nothing recycles it until the project is deleted.
6. `podAntiAffinityType: required` again (another ~30 s restart; ~15 s of failed page loads).
7. Online grow: `spec.storage.size` 2Gi → 3Gi; the volume and filesystem grew in ~75 s with no restart.

Results: row counts identical (4 users, 5 partners, 67 attachments, 54 modules). The cluster spec
differs from before only in `storageClass` (and the later size). Odoo's own connection writes to the
new primary. The project's daily backup job ran successfully against it. Of 144 page checks
(every 2 s), 5 failed: during the switchover and the step-6 restart, plus one isolated timeout.
The step-2 restart was not probed.

Portal checks after the move (07:45–07:52 UTC): a STG-1 **Rebuild** copied fresh, neutralized
Production data from the new primary (copy took ~9 s; Staging counts match Production) and
succeeded. A **Production build** and a later STG-1 build also succeeded. The Production build had no
module changes, so it deployed without the rollback snapshot: a snapshot taken from the new primary
is still untested. Production kept its Odoo Workers settings, and the new primary logged no errors.

**Portal gaps fixed (PR #261, `platform-setup` 233, 2026-11-21):** with
`github.provisioning.growableStorageClass: hmlab-lvm`, builds accept `hmlab-lvm` rollback volumes,
Infrastructure shows database disk usage for any `<env>-db-<n>` claim (kubelet fallback), and
project deletion scrubs `hmlab-lvm` volumes and then sets them to `Delete`, so OpenEBS removes them.
That deletion path was checked on a throwaway volume. The list below is the state before that fix:

Not moved and known gaps (portal changes needed before moving more projects):
- `build-e2e-test-build-backups` stays on the pool: builds' `checkWorkerDisk` requires a classic
  local PV.
- Infrastructure → disk usage looks up `<project>-db-1` by name, so it shows no value after the switch.
- Project deletion refuses retained volumes that are not local pool volumes, so do not delete
  e2e-test until deletion can remove `hmlab-lvm` volumes.
- Fewer restarts: skip step 6, or do it at the next planned restart.

Rollback now: restore the database from the backup taken before the trial, or rebind `pool-10`.
Recycle `pool-10` only after the rollback window (a few days).

## Migration: e2e-test rollout-backup volume (2026-11-21)

`build-e2e-test-build-backups` (2 GiB, two rollback dumps, 2.6 MB) moved from pool volume
`hmlab-production-k8s-w01-pool-01` to `hmlab-lvm` volume `pvc-6e0e3fcb-06c4-424c-a6af-0e56f72b742c`
on k8s-w01. The claim keeps its name and labels, which builds and deletion rely on. Steps:

1. Check that no build is running.
2. Create a temporary `hmlab-lvm` claim and copy with a pod pinned to the same worker (`cp -a`,
   then `chown 26:26` and `chmod 2770` on the new root). Compare the dumps' sha256 checksums.
3. Delete the temporary claim. The new PV is *Released* (Retain). Point its `claimRef` at the real claim
   name (namespace and name only; drop the uid).
4. **Before deleting the old claim, delete the project's finished build pods that mount it**
   (save their logs first). On this cluster, finished pods still hold a claim through
   `kubernetes.io/pvc-protection`. While the claim is stuck *Terminating*, new Production build pods
   cannot use it. That happened here: 28 finished pods had to go. Their logs are saved outside Git;
   the portal no longer shows full logs for those older builds, but their results and failure
   excerpts remain.
5. Delete the old claim and create the new one (same name and labels, `storageClassName: hmlab-lvm`,
   `volumeName: <new PV>`). The old PV stays *Released* with its data as a rollback.

Verified: bound on k8s-w01, both dumps read back with the same checksums, and user 26 can write. A
Production build that bumped `e2e_probe` to 20.0.1.0.8 (build `build-11491196…`, 08:21–08:22 UTC) then
ran quiescing → backing_up → upgrading → deploying → succeeded. It wrote a 7.0 MB rollback snapshot to
the new volume and pruned the oldest dump, keeping two. The database and site were healthy afterwards.

## Internal batch (2026-11-21, 08:31–08:44 UTC)

`migrate-environment.py <environment>` runs both moves above with a check at every step. It stops
on anything unexpected, and a rerun skips what is already done. It skips step 6 of the database
method (anti-affinity stays `preferred`), so each environment has one ~30 s restart plus a few
seconds at the switchover. It pins the database to the worker it was on.

| Environment | Database counts (before = after) | Rollback files |
|---|---|---|
| construction-saas-kit | 4/5/73/101 | 2 |
| hmlab-ee20-verify | 4/5/14/23 | 6 |
| build-e2e-test-stg-62c6021d77cd | 4/5/67/54 | 3 |
| build-e2e-test-stg-ec12e1cc1a2e | 4/5/67/54 | 1 |
| construction-saas-kit-stg-62c6021d77cd | 4/5/65/101 | 2 |
| hmlab-ee20-verify-stg-ae045e64479e | 4/7/39/59 | 4 |
| hmlab-ee20-verify-stg-ec12e1cc1a2e | 4/7/39/59 | 2 |

Each took under 2 minutes. Page checks every 2 s showed 4–7 failures per environment. 47 finished
build pods were removed, with their logs saved outside Git. Afterwards all eight internal
environments (with e2e-test) were healthy on `hmlab-lvm`, and each site answered 200. The old pool
volumes are *Released* and kept as rollbacks. Some *Released* `hmlab-project-local` volumes predate
this work and were not touched.

## SaaS subscriptions (2026-11-21, 08:46–08:57 UTC, approved by the owner as one run)

Each subscription's own backup job ran first (`<env>-premigrate-HHMMSS`, `BACKUP_COMPLETED` checked).
Then `migrate-environment.py` ran, stopping at the first problem. None occurred.

| Subscription | Host | Counts (before = after) | Rollback files |
|---|---|---|---|
| saas-4344… | loadtest1 | 4/2005/80/138 | 1 |
| saas-4980… | mango | 4/5/76/101 | 1 |
| saas-c396… | comcrete | 4/5/65/101 | 1 |
| saas-1281… | kfc | 4/5/76/101 | 1 |
| saas-786e… | talabt | 4/6/77/102 | 8 |
| saas-ff65… | aqary | 4/5/76/102 | 8 |

About 1.5–2 minutes each, with 4–6 failed page checks (every 2 s) per subscription. All six are healthy
on `hmlab-lvm`, and each site answers 200. Nothing in `hmlab-projects` uses the pool classes any more.
Free space in `hmlab-lvm`: k8s-w01 ~259 GiB, k8s-w02 ~284 GiB.

Remaining on the pools: the demos-engine copy in `demos-projects`. New environments still get pool volumes until
provisioning places them on `hmlab-lvm`.

## Demos platform (2026-11-21, 09:46–09:57 UTC)

- `demos-engine` 13 → **14** from `main` with `--reset-then-reuse-values --set
  github.provisioning.growableStorageClass=hmlab-lvm --set github.provisioning.growableNewEnvironments=true`
  (`environments/hmlab-demos/engine.yaml` matches). This also brought it the app changes since 2026-11-20.
  The deployed manifest matches the render. New demos get `hmlab-lvm` volumes. The engine has no capacity
  policy (its limit is `demos.maxRunning: 16`), so the scheduler uses CSIStorageCapacity to place volumes.
- Running demo `saas-3ad9…` (mango.demos): `migrate-environment.py saas-3ad9… --namespace demos-projects`.
  Counts 4/15/129/75 identical; the 1 rollback file was verified.
- Platform databases, `--database-only` with an exact total-row check, after a private `pg_dump` of each
  (deleted afterwards): `demos-engine-catalog` (2 tables / 3 rows) and `odootec-demos-db` (11 / 70). About
  4 minutes each (the new instance took longer to join). The public demos site failed 3 of 239 checks.
  barman-cloud WAL archiving continued on timeline 2: one failed attempt at the switch, then success. The
  nightly base backup will start the new timeline's backup chain. `../demos/databases.yaml` now says
  `hmlab-lvm` with each database's worker.
- No demos claim uses a pool class any more. The `demos-capped-local` and `hmlab-demos-db-local` volumes
  are Released or Available; retire them with the other pools after a few quiet days.

## Old pool volumes removed (2026-11-21, approved by the owner)

All 48 *Released* volumes in the pool classes were deleted for good: the 32 left by today's moves
(`hmlab-production-capped-local`, `-staging-capped-`, `-saas-capped-`, `demos-capped-local`,
`hmlab-demos-db-local`) and 16 older `hmlab-project-local` leftovers from 2026-11-05 to 11-13, two of
them from the old `odootec-construction-pilot` namespace. Before deleting, each was re-checked: still
*Released*, its claim bound elsewhere or gone, no live volume on the same worker path, path under
`/var/lib/hmlab-volumes/`. Then, per volume: the PV was deleted (UID checked). For the 30 loop volumes,
the systemd mount unit was disabled and removed and the `.img` deleted; then the folder (18 were plain
folders), and parent folders that were left empty. Root disk use fell from 73 to 50 GiB on k8s-w01 and
from 100 to 96 GiB on k8s-w02. Afterwards all 17 project and demos databases were healthy and every
site answered 200.

The project subscriptions' fresh backups from before their moves are now the only copies older than
`hmlab-lvm`. Still present: about 79 empty pool slots (*Available*) and the pool StorageClasses, which
the values still name (`storageClass`, `legacyProjectStorageClass`). Remove them in a separate cleanup
once those settings point at `hmlab-lvm`.

## Pools retired (2026-11-21)

- PR #277 (`e172b3d`): `storageClass` and `stagingCapacity.storageClass` → `hmlab-lvm`, and
  `legacyProjectStorageClass` removed. The 512 MB WAL cap for 2 GiB Production databases now also
  applies with `growableStorageClass`. `platform-setup` 236 → **237** and `demos-engine` 14 → **15**:
  the only values changes are these settings, and the only code change is `project-workload` (the WAL cap).
- The 79 empty pool slots (`Available`, all checked empty) were removed: PVs, loop mount units, images
  and folders. Root disk use is now 30 GiB on k8s-w01 and 40 GiB on k8s-w02 (73 and 100 GiB this morning).
- StorageClasses deleted after a zero-reference check (PVs, claims, CNPG clusters, Helm values):
  `hmlab-production-capped-local`, `hmlab-staging-capped-local`, `hmlab-saas-capped-local`,
  `hmlab-project-local`, `demos-capped-local`, `hmlab-demos-db-local`. Remaining classes belong to the
  platform's own services and `hmlab-lvm`.
- The pool manifests and scripts in this repository (`../project-storage.yaml`, `../demos/storage.yaml`,
  the `*-storage.json` slot lists and the like) are now historical. Do not reapply them.

