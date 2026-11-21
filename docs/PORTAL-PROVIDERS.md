# One portal for HMLAB and DigitalOcean

Status: design accepted 2026-11-17 (user chose "move cloud logic into the portal").
Phases 1–7 and the Store/SFTP gateway in the installer merged (#95–#109). DigitalOcean is **parked** until the
user picks a start date; the pending list is in docs/CHECKPOINT.md. 6d is open. No DigitalOcean resource exists; nothing here deploys.

## Why

The DigitalOcean installer did not install `apps/portal`. It kept a hash-frozen copy of the
old `hmlab-odoo-platform` portal at `4422beb` under
`providers/digitalocean/installer/vendor/hmlab` and turned it into a cloud portal with about
50 exact-text patches (`overlays/*.py`) plus 13 cloud modules (`runtime/cloud-*.mjs`, about
1,900 lines). On 2026-11-17 that copy was months behind main: `github.mjs` differed by about
3,700 lines, `projects.html` by 3,200 and `builds.mjs` by 1,500. A trial render of the overlays
against main matched 32 patch anchors, missed 17, and then aborted. Every portal change widened
the gap, so features such as Staging inactivity stop, build failure logs or no-downtime rollouts
never reached the cloud package.

From now on the cloud differences are **settings of the portal chart**. HMLAB and DigitalOcean
install the same `apps/portal/chart`, each with its own values file under `environments/`.
A merged pull request reaches both environments; each still has its own, separately approved
rollout.

## Rules for every phase

- **HMLAB stays byte-for-byte the same unless a phase says otherwise.** Every new setting
  defaults to today's HMLAB behaviour. Each PR shows `helm template` of the HMLAB values on
  `main` and on the branch; any difference must be listed and explained in the PR.
- **One provider-neutral switch per difference**, named after what it does (`storage.mode`,
  `buildBackups.target`), never after a provider (`if (digitalocean)`).
- **Port behaviour, not text.** Each cloud module is re-implemented against main's current
  code with its tests moved to `apps/portal/tests`. The frozen copy is not consulted after
  the phase that replaces it.
- **The installer keeps** Terraform, bootstrap, preflight, credentials and the gated pilot
  workflow. Only its portal copy, overlays and duplicated runtime go.
- Deployment to either environment remains a separate, approved operation.

## What differs between the environments

| Area | HMLAB today (main) | DigitalOcean need | Cloud source today |
|---|---|---|---|
| Volumes | Local PVs per node, `checkLocalCapacity`, local volume recycling (`volume-recycling.mjs`) | Dynamic CSI volumes (`do-block-storage`), no node pinning, no PV scrubbing | `cloud_rbac.py`, `cloud-storage.mjs`, `cloud-deletion.mjs` |
| Capacity admission | `staging-capacity.mjs` picks a node with free local PVs, disk and memory; requires single-instance databases | Admit on node allocatable CPU/memory and the 15-volumes-per-node attach limit; no disk telemetry | `cloud-capacity.mjs`, `cloud-provisioner.mjs` |
| Database HA | `databaseInstances: 1` for every environment | Production 2 (primary + standby, anti-affinity); Staging 1 | install policy |
| Jobs on HA databases | Jobs talk to the only instance | Build, backup and import Jobs must pin to the current primary and stop if it changes | `cloud-primary.mjs`, `workers/primary_guard.py` |
| Build backups | One `-build-backups` PVC per environment | Objects in Spaces, version-pinned (estimate B in the cost report) | `cloud-build-snapshots.mjs`, `workers/build_snapshot.py` |
| Manual backups / imports | S3 objects on RustFS | Same, plus exact-version read-back on a versioned bucket | `manual_worker_patches.py`, `workers/manual_archive.py` |
| DNS | Cloudflare (`cloudflareDns`) | Cloudflare or DigitalOcean DNS, decided with the domain plan | `portal_patches.py` DNS seam |
| Infrastructure page | Proxmox host monitor, local PV inventory | No Proxmox; CSI volume and node inventory | `portal_patches.py`, `cloud_rbac.py` |
| Permissions | Lab Roles in `setup.yaml`, `github-workload-rbac.yaml`, `infrastructure-reader.yaml` | Least-privilege Roles; refuse lab-only settings | `cloud_rbac.py` (`000-cloud-guards.yaml`) |
| Namespaces | `hmlab-platform` / `hmlab-projects` defaults in code | Configurable | `portal_patches.py` |
| Proxy | Envoy-only (already in main) | Same | already in main; `envoy_patches.py` obsolete |

## Phases

Each phase is one pull request to `main` with CI green, HMLAB render diff explained, and the
checkpoint updated. Phases 2–6 are independent of each other after phase 1 and can be reviewed
in any order; phase 7 needs all of them.

1. **DigitalOcean values profile and design (this PR).** `environments/digitalocean/` holds a
   placeholder values file (no secrets, no real IDs) that uses only settings main already has:
   CSI storage class, no local capacity checks or recycling, Envoy-only proxy, Spaces S3
   endpoint. `scripts/check.sh` lints and renders it so it cannot silently rot. HMLAB render:
   unchanged.
2. **Storage mode.** `github.provisioning.storage.mode: local | csi` (default `local`). Most
   local behaviour was already behind `checkLocalCapacity`, `localVolumeRecycling` and the
   capacity policies, so `csi` is a guard plus one admission change: the chart
   (`templates/storage-guards.yaml`) and the portal at start-up (`assertStorageSettings`) refuse
   `checkLocalCapacity`, `localVolumeRecycling` and `legacyProjectStorageClass`, and require a
   `storageClass`. Staging admission keeps the per-project and platform limits, the operator and
   readiness checks, but skips node-local placement, PV inventory and disk/memory telemetry.
   Deletion needs no change: volumes with the `Delete` reclaim policy go with their claims, and
   `Retain` volumes still stop for administrator cleanup. The installer's UID/resourceVersion
   cleanup receipts (`cloud-storage.mjs`) are left for the phase 7 decision on the pilot journal.
   In `local` mode, `growableStorageClass` (HMLAB: `hmlab-lvm`, OpenEBS LVM LocalPV) marks
   databases moved onto growable volumes. For those volumes, builds skip the root-disk reserve, since
   the volume is its own logical volume. Infrastructure reads kubelet volume usage for any
   `<env>-db-<n>` claim. Deletion scrubs a retained volume, then sets it to `Delete` so the CSI driver
   removes it instead of recycling it.
   With `growableNewEnvironments: true` as well, new environments use that class from the start.
   Placement picks a worker whose `CSIStorageCapacity` for the class fits the database instances
   plus the rollback volume, with the usual memory, CPU and root-disk checks (the root-disk budget
   no longer counts those volumes). No pool volume is pre-bound, and the pool-volume count is skipped.
   The rollback claim carries `volume.kubernetes.io/selected-node: <placement node>`, so it is created on
   the database's worker right away instead of wherever the first build pod runs.
3. **CSI capacity admission.** With `storage.mode: csi`, Staging and Production admission
   (`chooseCsiPlacement` in `staging-capacity.mjs`) reserves the new environment's Odoo pod, each
   database instance on a distinct worker, and its build-backup volume against node allocatable
   minus current pod requests, a per-node reserve (`nodeReserve`, default 100m CPU / 512Mi) and the
   CSI attach slots that each `CSINode` reports for the storage class's driver (DigitalOcean: 15).
   It refuses while any pod is unscheduled, reads no local PVs or Prometheus metrics, and leaves
   placement to the scheduler (no node pinning). The chart grants `csinodes` and
   `volumeattachments` read access only in csi mode. Not ported from `cloud-capacity.mjs`:
   ResourceQuota/LimitRange pre-evaluation (the API server still enforces `tenant-capacity`),
   ephemeral-storage and the durable reservation journal.
4. **Production database HA.** `databaseInstances` is the Production count; Staging copies use
   `stagingCapacity.databaseInstances` (default 1). With 2+ instances the CloudNativePG cluster keeps
   its required anti-affinity (distinct workers) and replicates synchronously
   (`method: any, number: 1, dataDurability: preferred`): a commit waits for one standby, so a
   failover loses no committed transaction, and writes continue while no standby is available.
   Builds on an HA database record the primary (`currentPrimary` and timeline) before the rollback
   snapshot. A switchover before the snapshot starts, or a failover during it, restarts the unchanged
   previous revision; a failover during the upgrade restores the pre-upgrade snapshot on the new
   primary. Jobs keep connecting through the `-rw` service, so a failover breaks their connection
   and they fail through the existing failure paths. This replaces the installer's per-process
   primary fencing (`cloud-primary.mjs`, `primary_guard.py`). Single-instance settings never read
   the cluster, so HMLAB builds are unchanged.
5. **Build backups in object storage.** `buildBackups.target: volume | objectStore` (default
   `volume`). With `objectStore` (needs `backups.enabled` with endpoint, bucket and Secret), no
   `-build-backups` claim is created: each build Job gets a scratch `emptyDir` sized by
   `buildBackupSize`, and dumps that must outlive their Job go to
   `<backups.prefix>/build-snapshots/<environment>/` in the backup bucket. The rollback snapshot is
   uploaded after the dump (size-verified, newest `buildLocalSnapshots` kept) and downloaded before a
   restore. The fresh Staging copy is uploaded by the copy Job (newest one kept), downloaded by the
   check and the refresh, and deleted after the refresh. Transfers use python3/boto3 from the
   CloudNativePG system image (it ships barman-cloud). Those pods get the label
   `hmlab.io/build-snapshot` and a NetworkPolicy allowing DNS and the backup endpoint only. CSI
   admission drops the build-backup volume slot, and SaaS sizing uses the scratch size in place of
   the claim. Deleting an environment removes its `build-snapshots/` objects (phase 6a).
6. **Cleanup and the remaining provider differences**, split into reviewable parts:
   - **6a (merged, #103):** deleting a project or Staging environment removes its object-stored build
     snapshots (`build-snapshots/<environment>/`) after its workloads, Jobs and database are gone.
     Off-site project backups keep their own retention.
   - **6b (merged, #104):** permissions audit and guard. Rendered with the DigitalOcean profile, the
     portal holds three scopes, all needed. In its own namespace it can create its database and
     records and read its database by name. In the projects namespace one Role covers
     provisioning, builds, backups and the Shell; Secrets can be read by name and never listed.
     Cluster-wide it has read-only node/pod/storage inventory, which CSI admission needs to count
     every pod's requests per worker. No separate `rbac.profile` is needed: the installer's cloud
     Roles belonged to a preview with provisioning disabled. The only lab-only Roles are the
     legacy pilot ones, so `storage.mode: csi` now refuses `github.workloadNamespace`,
     `workloadDeployment` and `addonPilot` (chart guard and portal start-up).
   - **6c (merged, #105):** backup bucket versions. No portal change is needed. Every read of a backup or
     import archive (final backups, restores, imports) already checks the recorded SHA-256 and size,
     so a replaced object fails instead of being used, and the installer's exact-version pinning
     (`manual_archive.py`) adds nothing to that. Versioning on the Spaces bucket (already in the
     installer's Terraform) keeps a replaced or deleted object recoverable. The gap was cost: old
     versions were never removed, so retention deletes never freed storage. The bucket now expires
     noncurrent versions after 30 days and aborts incomplete multipart uploads after 7. The plan
     review refuses a bucket without versioning or without that expiry.
   - **6d:** the infrastructure page hides the Proxmox view when no Proxmox host is configured
     (needs a React UI release), and `dns.provider: cloudflare | digitalocean` once the domain plan
     is decided. Cloudflare DNS already works from DigitalOcean unchanged.
7. **Installer switch-over (merged, #107).** The user chose to install the portal with Helm and retire
   the installer's runtime. `scripts/portal_release.py` renders `apps/portal/terminal-chart`,
   `apps/portal/chart` and `apps/ui/chart` with `environments/digitalocean/values-digitalocean.yaml`
   plus installation values compiled by `scripts/portal_config.py` (CSI storage, HA instances,
   object-stored build backups, Staging limits, release images, backup bucket). `deploy.py
   portal-plan` records the git revision and a digest. `portal-install` needs a `portal` grant
   for that digest and a completed, bound bootstrap, re-renders, refuses any difference, and runs
   `helm upgrade --install --atomic`. Removed: `vendor/hmlab`, `overlays/`, `runtime/`, `workers/`,
   `cloud_overlay`, `cloud_audit`, `cloud-policy`, `portal_package`, `portal_parity`, `react_ui`,
   `release_candidate`, `portal_permissions`, `worker_artifact`, the pilot activation path and their
   tests. Kept: Terraform, bootstrap (operators, platform database, gateway, DNS, TLS), credentials,
   preflight, dependencies and the grant workflow. The bootstrap plan no longer has a portal step.
   Production and platform databases may use 2 or 3 instances.

## Build-pipeline behaviour to keep intact

Every provider setting must leave these working in both environments (main at `7aafbe2`,
PRs #77–#94). They are covered by `apps/portal/tests/builds.test.mjs`, `test_build_archive.py`
and `staging-idle.test.mjs`.

- Live (no-downtime) code-only rollouts, with the Recreate fallback when the surge pod cannot be
  scheduled (`surgeUnschedulable`).
- Single-transaction restore (`restoreCommand`) with its fallback.
- The empty-database first build of a new project (`emptyDatabase`).
- Demo data (`BUILD_DEMO_DATA`) only for fresh Development databases.
- Resuming an idle-stopped Staging from the queued phase (`staging-idle.mjs`), and
  `staging-stopped` in the `project-envoy.mjs` backend list.

`builds.mjs` and `github.mjs` ship with gzip copies: regenerate them with
`gzip -n -9 -c builds.mjs > builds.mjs.gz` (same for `github.mjs`). `scripts/check.sh` checks
them and the 1 MiB release budget (66% on 2026-11-17). After a portal change is deployed on
HMLAB, `scripts/build-regression.py` re-runs 14 live cases (about 22 minutes) on the disposable
`build-e2e-test` project and SaaS tenant. It pushes commits to those test repositories, so run
it only with the user's go-ahead.

## Not decided yet

- Whether project DNS moves to DigitalOcean DNS or stays on Cloudflare (domain plan, Phase B).
- 6d: the Proxmox view (React UI release) and the DNS provider (domain plan).
- Store and SFTP gateway in the installer (merged, #109): the bootstrap creates Store and transfer
  namespaces and the Store database (2 instances, WAL and daily backups to Spaces); the credentials
  stage creates their Secrets; `portal-plan` adds the `odootec-store` and SFTP gateway releases wired
  to the portal (internal APIs, SaaS report, managed SaaS token, SFTP API with its own CA). The
  gateway gets its own load balancer (about $12 a month more than the cost report). Not yet covered:
  the portal catalog (`catalog.enabled` on HMLAB) and the managed SaaS release definitions
  (`managedSaasReleases`), which are configured after install.
