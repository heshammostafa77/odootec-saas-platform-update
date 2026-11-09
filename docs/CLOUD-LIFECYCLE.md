# Cloud lifecycle development checkpoint

Packages 1A/1B remain **pure policy planners**. Package 1C integrates them in a
provenance-checked runtime candidate tested with an in-memory API only. See
[CHECKPOINT-1C.md](CHECKPOINT-1C.md). This is not a running cloud lifecycle. They do not call Kubernetes, DigitalOcean, Helm, S3 or
Terraform. The portal remains a bootstrap preview with provisioning disabled.
The frozen source and its checksums remain unchanged.

## 1A: admission contract

`runtime/cloud-capacity.mjs` exports `admitCloud(snapshot, desired, policy, now)`
and `effectiveRequest(podSpec, resource)`. The offline CLI is:

```sh
node scripts/cloud-policy.mjs admit --snapshot state/capacity.json --demand state/demand.json --policy state/capacity-policy.json
```

Local `state/` files stay outside Git. Tests contain synthetic schema examples.
The 1C snapshot collector and journal writer are implemented with injected test
I/O; real API/monitoring transport remains disabled. The eventual deployment needs a complete paginated inventory, UID-bound worker memory/ephemeral
telemetry, cluster identity, namespace quota usage, and durable records of only
not-yet-created workloads/claims. Collect these under the single provisioning
coordinator; a collected snapshot alone is neither a lock nor a reservation.

The policy checks:

- Production: three database demands with one CSI volume each and one required
  distinct-worker group. Staging: one database. Counts include pending/deleting
  Staging records; per-project and platform limits must be explicit.
- Ready, schedulable Linux/amd64 DigitalOcean workers without pressure or blocking
  taints. CPU, memory, ephemeral storage and pod slots subtract existing Pod
  requests and explicit reserves. Memory/ephemeral availability also bounds fit.
- Effective resource requests include init peaks, restartable init sidecars,
  limit-to-request defaulting, Pod overhead and Pod-level CPU/memory budgets.
- A reviewed `dobs.csi.digitalocean.com` Delete/WFFC StorageClass. No local slots
  or prebound PVs. CSI attachment budgets come from CSINode, not a hardcoded
  provider limit. Lingering attachments still count until they disappear.
- All unscoped ResourceQuota limits and reported usage, including per-class
  storage/PVC quotas. Missing usage, unknown quota resources, LimitRanges,
  unscheduled workloads or unsupported placement/resource constraints stop the
  planner conservatively instead of assuming spare capacity.

The output is provisional, short-lived and explicitly `readyForPortal=false`.
First-fit placement is conservative; rejection is not proof that no scheduler
placement exists. A positive result is not evidence of account volume quota,
provider capacity, filesystem health, actual scheduling or successful creation.
Candidate demands must eventually come from the exact generated workload specs,
including build scratch/resource peaks and unmaterialized durable reservations.
No integration may substitute an arbitrary smaller demand to pass admission.

The first profile deliberately requires WFFC. Default provider classes using
Immediate binding may be rejected: a later reviewed installer should create an
installation-owned class, rather than modifying/adopting the provider's class.
Topology-restricted classes need a provider topology adapter before support.

## 1B: storage ownership and cleanup contract

`runtime/cloud-storage.mjs` exports `captureStorageReceipt(snapshot, identity)`
and `planStorageCleanup(snapshot, receipt)`:

```sh
node scripts/cloud-policy.mjs capture-storage --snapshot state/storage.json --identity state/environment-identity.json
node scripts/cloud-policy.mjs cleanup-storage --snapshot state/storage.json --receipt state/immutable-receipt.json
```

These commands print decisions only. A future executor must persist the original
receipt as an immutable owned Kubernetes record **before** removing the database
or claims. A receipt binds cluster/installation/environment, project state UID,
CNPG UID, PVC UID and CSI PV UID/handle. Required installation/project labels and
CNPG UID annotations are added by the 1C maintained overlay, which keeps the
frozen workload builder unchanged. No fallback to name-only ownership. Direct
Cluster UID references or both inherited database/state UID annotations are
accepted for database claims, matching the reviewed CNPG inheritance path.

The cleanup planner checks every binding before proposing any PVC deletion,
rejects replacements/rebindings, foreign ownership, local storage and Retain
policy, and waits for all database/workloads/pods/attachments to stop/disappear.
It returns UID/resourceVersion delete preconditions. Retries can wait after the
PVC has disappeared using the original receipt, and finish only after the
recorded PV disappears. It never creates, deletes, patches, scrubs, rebinds or
removes finalizers from a PV/VolumeAttachment. Provider disk deletion still needs
real acceptance evidence, including CSI failures and interrupted cleanup.

Retain is an administrator-review path, not an automatic deletion option. The
planner also never changes a live volume's reclaim policy to Delete. Actual
application/database deletion, DNS and record cleanup remain in the unported
lifecycle until a tested adapter wires them to these contracts.

## Implemented integration and exact next package

1C collects complete paginated snapshots, persists resourceVersion-protected
reservations before writes, compiles candidate demands from the packaged workload
and real build Job templates, reconciles partial creation/restart and captures
immutable storage receipts. The bootstrap preview includes the maintained overlay
and initial journal. All I/O has only been exercised with an in-memory API;
production transport and portal project lifecycle remain disabled.

**1D is implemented for offline development**; see CHECKPOINT-1D.md. Cloud build
Jobs now use per-Job scratch, exact version/hash readback and immutable evidence
before upgrade/restore. **1E is implemented offline** with owned rollout/rollback,
primary-change quarantine and resumable receipt-driven PVC cleanup. **1F is
complete offline**: read-only rendered RBAC, rejected legacy settings and no local
recycler/static placement. **Next: 2A dependency locks/local Terraform validation.**
Read CHECKPOINT-1F.md, the 1C-1E briefs, the
current checkpoint and WORK-PACKAGES.json. Preserve all checks, quiesced backup,
maintenance, rollback/readiness, source neutralization and ownership gates. Actual
provider/operator locks, metrics, CSI behavior and live acceptance are pending.

Official references checked 2026-11-09:

- [Pod requests, limits and overhead](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [Restartable init sidecar resource accounting](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)
- [StorageClass binding and reclaim policies](https://kubernetes.io/docs/concepts/storage/storage-classes/)
- [CSI volume ownership/reclaim](https://kubernetes.io/docs/concepts/storage/persistent-volumes/)
- [CSI attachment limits](https://kubernetes.io/docs/concepts/storage/storage-limits/)
- [DigitalOcean Kubernetes volumes](https://docs.digitalocean.com/products/kubernetes/how-to/add-volumes/)
