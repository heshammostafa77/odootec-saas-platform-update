# 1C: integrated cloud runtime candidate

Completed as offline implementation and fake-API integration, 2026-11-09. No
DigitalOcean resources, real Kubernetes workloads, buckets, DNS or portal changes
were made. Neither a management CLI nor the portal can activate live provisioning.

## What is implemented

`scripts/cloud_overlay.py` verifies every frozen upstream checksum and revision
before building a maintained chart overlay in a new local directory. It preserves
the original workload builder as `project-workload.lab.mjs`, keeps the UI, addons,
compressed terminal assets and licenses, and records package hashes. Exact build
factory anchors must match once. The vendored source is never modified.

The packaged `simulationCoordinator()` uses the same original workload builder
and patched build Job factory as the chart. A preview method exposes the real
check/backup/upgrade/restore Pod templates; the real Job path also uses bounded
ephemeral requests/limits. Candidate resource demands use these templates, not
hand-entered estimates. Four build phases are deliberately reserved together as
a conservative envelope; they share one rollback claim for storage quota while
attach/Pod budgets remain conservative. 1D/1E must implement phase-specific
object-store snapshots and reservation transitions before enabling any builds.

Database Pod overhead cannot be derived safely from only `Cluster.spec.resources`:
operator init containers/plugins can change it. A separate operator-generated Pod
budget contract is mandatory. It includes a source SHA256, exact operator image,
resource-profile hash and Pod spec. Resources must match the generated Cluster
profile and the observed operator image must match. Tests use explicitly synthetic
contracts. **No production operator contract or supported dependency lock is
certified here**; package 2A must produce/validate them, including plugin overhead
and admission mutations. There is no permissive default or production transport.

## Snapshot and reservation protocol

`runtime/cloud-snapshot.mjs` collects complete paginated Nodes, Pods, PVCs, PVs,
CSI attachments/CSINodes, namespace quotas/LimitRanges, CNPG Clusters, ReplicaSets
and Jobs. It rejects failed/expired lists, repeated continuation tokens, duplicate
UIDs, missing/changing list resourceVersions and excessive page counts. It checks
the saved cluster UID, operator generation/readiness/image, and re-reads node
identity after telemetry collection. Worker metrics must carry actual node UIDs
and timestamps; node-name-only metric joins are not sufficient. Real monitoring
and transport wiring remain gated; tests supply the metrics/API adapters.

`runtime/cloud-provisioner.mjs` uses an installation-owned projects-namespace
ConfigMap journal, whose UID is explicitly pinned in runtime configuration. Every
write has UID/resourceVersion conditions. It persists the complete demand and
intent fingerprint **before** creating any database, rollout claim or app object.
No connection password, Secret data, command/env payload or signing input is saved
in the journal. ConfigMap capacity is bounded and exhaustion fails closed.

One coordinator owns a random fencing token. A second request cannot steal a live
Pod/container's lock based on time. After a crash, resume is allowed only after
the API proves the old Pod/container identity is no longer running. A restarted
container can be distinguished by its container ID. The existing one-replica
portal/Recreate requirement remains; this is not multi-replica worker support.
An interrupted request retains its reservations. A lost create response is
reconciled by exact state UID, labels, intent/spec/Secret identity and subsequently
recorded object UIDs; foreign or changed objects are never adopted or overwritten.

Observed owned Pods/PVCs replace only their corresponding pending reservations.
Requests, CSI usage and quota usage already represented in the API are not charged
again as missing claims/Pods. ReplicaSet/Job/CNPG owner UID chains identify actual
workloads. Completed Pods do not satisfy future workload reservations. Admission
is revalidated with the complete journal before creation/resume and stops if its
freshness window expires. This is conservative admission, not a scheduler or an
account-volume-quota guarantee. External controllers can still change capacity;
real provider scheduling/failure behavior remains an acceptance gate.

## CSI objects and ownership evidence

Production renders three CNPG instances; Staging renders one. Required hostname
anti-affinity remains, with no single-node selector or PV prebinding. Rollout
storage is a dynamic RWO PVC; the retained baseline build mechanism is still
blocked pending 1D. Deployment replicas stay zero while the existing check/rollout
pipeline is gated. Source Staging imports retain neutralization and require the
parent journal/database UID, readiness and a fresh database-size measurement.

The bootstrap preview renders the initial empty journal only. A future installer
must preserve its installed UID and data on updates; never reapply an empty journal
over live reservations. The runtime requires an existing owned project-state
ConfigMap in the projects namespace; it does not create a replacement identity.

Official CNPG source reviewed on 2026-11-09 creates PVCs with inherited metadata
and does not require a direct Cluster owner reference in the PVC builder. The
adapter therefore adds fixed installation/project/reservation labels plus state
UID inheritance. After creating and reading the Cluster UID, it patches only its
inherited UID annotations using resourceVersion conditions. Receipt capture waits
for the operator to propagate that evidence; it never fabricates PVC owner refs,
adopts name-only claims or changes CNPG PVC retention/garbage-collection behavior.

The 1B receipt/cleanup contract now accepts either an exact Cluster owner UID or
both exact inherited database/state UID annotations. Bound CSI claims still require
the exact PV UID/handle and claimRef UID. The receipt is an immutable ConfigMap
owned by the persistent journal, surviving database/project-state cleanup. Retries
verify the same receipt identity/content. Missing or altered inherited proof,
Retain/local volumes, replacements and rebindings remain blocked. Actual workload
stop/deletion, CSI disappearance and receipt cleanup are package 1E work.

## Verify and continue

```sh
python scripts/cloud_overlay.py --output build/cloud-chart-1c
python scripts/check.py
python scripts/handover.py
```

The checks exercise the actual packaged integration with an in-memory API and run
the upstream build state-machine suite against the overlaid build factory, in
addition to the full frozen baseline. No Terraform, provider or cluster apply is
performed. `transport.kind` is deliberately restricted to `in-memory-test`, and
the packaged `provisionProject()` always throws a disabled-feature error.

**Next: 1D - immutable object-store build snapshots.** Remove dependence on the
shared rollback/check RWO PVC without dropping advisory locks, maintenance,
checksum/size validation, isolated tests, quiesced backup, restore or readiness
gates. Update the reservation templates with the actual new Jobs; preserve source
provenance and the tests against the packaged factory. Keep lifecycle disabled.

References used for source review; current main is context, not a release lock:

- [CNPG PVC construction](https://github.com/cloudnative-pg/cloudnative-pg/blob/main/pkg/reconciler/persistentvolumeclaim/build.go)
- [CNPG PVC metadata reconciliation](https://github.com/cloudnative-pg/cloudnative-pg/blob/main/pkg/reconciler/persistentvolumeclaim/metadata.go)
- [CNPG Pod construction and plugin patches](https://github.com/cloudnative-pg/cloudnative-pg/blob/main/pkg/specs/pods.go)
- [CNPG inheritedMetadata API](https://cloudnative-pg.io/docs/1.29/cloudnative-pg.v1/)
