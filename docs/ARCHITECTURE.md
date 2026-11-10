# Architecture and portability review

First target: DigitalOcean Kubernetes. The user clarified on 2026-11-09 that no
cluster exists yet and only infrastructure/installer scripts should be built now.
Offline Terraform rendering is separate from platform bootstrap. No cloud
resources may be created in this phase. HMLAB may be lost: solution/image
preservation is required, but existing Odoo databases/data are out of scope.
The future installer always uses the explicitly saved kubeconfig context.

## Preserve the application

vendor/hmlab is a frozen source snapshot, including current portal styling and
features: GitHub authentication/projects, branch history/status/version/spinners,
staging, isolated builds, code-only promotion, maintenance/check/backup/rollback
and readiness gates, backups/import/export, monitoring/status, admin shell,
PostgreSQL-backed sessions/attachments and resource policies. Its upstream SHA and
per-file hashes are recorded in UPSTREAM.json. This preserves source functionality;
it does not establish parity on a new provider. Binary Odoo images are separate.

Portable changes should be reviewed overlays/patches or an explicit maintained
fork of this baseline, with both upstream and provider integration coverage. Keep
source-update provenance so later lab fixes can be selectively imported. Do not
copy local PV inventories, installed release values, secrets, VM addresses or
historic restore manifests into a target installation.

## Current reality versus the HA target

| Area | Existing lab | Target portable design |
|---|---|---|
| Platform PostgreSQL | 2 instances | 3, each with independent CSI PVC |
| Production project PostgreSQL | 1 instance, no database HA | 1 primary + 2 replicas on distinct workers |
| Staging PostgreSQL | 1 instance | 1 initially; optional production-like profile later |
| Database disks | Static local PVs on workers | Provider CSI volumes, retained ownership tracking |
| Backups/WAL | Private RustFS plus local rollout PVCs | External S3-compatible storage and tested recovery |
| Gateway | Envoy + MetalLB LAN address | Envoy + cloud LoadBalancer Service on DOKS |
| TLS/DNS | Existing wildcard/Cloudflare setup | Installer-selected issuer/DNS, user-owned domain |
| Registry | Private single-node lab registry | Existing private managed OCI registry preferred |
| Portal worker | One durable worker, Recreate | Remain one until distributed coordination exists |

CloudNativePG provides PostgreSQL replication; every instance needs its own volume.
A shared RWO volume is not database HA. Synchronous replication/RPO policy must be
selected deliberately and tested; asynchronous replication cannot promise zero
loss. A backup is not a failover replica, and replicas are not a substitute for a
restore-tested backup. Use separate failure domains when the provider exposes
real usable zones. Do not claim regional resilience from three workers in one
DOKS region. Independent backup placement is required for disaster recovery.

The portal stores durable project/build state in Kubernetes records and has a
single in-process worker coordinator. Adding PostgreSQL replicas does not solve
portal worker concurrency. Keep one portal replica. Other stack availability
(gateway replicas, Odoo replicas, source distribution, cron ownership and registry)
requires separate design/acceptance; database HA alone is not full-stack HA.

## Initial review (historical source gaps; see current status below)

1. Replace static slot admission with CSI/PVC/quota-aware admission, effective Pod
   CPU/memory requests, telemetry freshness and explicit workload/node reserves.
   Current staging-capacity.mjs refuses databaseInstances other than one.
2. Replace local PV scrub/recreation with cloud-volume ownership and deletion/
   retention policy. Retain volumes must not silently leak or be rebound. Do not
   grant cluster PV-create permissions merely to imitate local slot recycling.
3. Resolve shared rollback/check PVC behavior under primary failover and RWO
   attachment moves. Current builds.mjs uses file paths under /backups. Prefer
   immutable object-store snapshots or a proven HA-safe backend; do not drop gates.
4. Remove fixed node/root-disk/IP/namespace assumptions, dynamic DNS dependencies,
   hardcoded backup egress CIDRs and local CA paths. Use selected provider CSI,
   gateway status, public/private endpoint trust and explicit network policy.
5. Install/inspect compatible CNPG/Barman, Gateway API/Envoy, cert-manager, metrics,
   logging and backup resources in dependency order. On DOKS use cloud load
   balancing; do not install MetalLB over the cloud provider by default.
6. Preserve installed Secrets, GitHub identity and volumes on updates. Adopt
   existing operators only after verifying ownership/version/configuration.
   CRD removal, PostgreSQL major upgrades and volume destruction are not ordinary
   Helm updates. Cluster/provider upgrades are separately reviewed operations.
7. Preserve all portal feature gates and certify parity with the isolated tests
   in ACCEPTANCE.md before advertising a provider profile as deployable.

## Versions

The lab version set is reference evidence, not a universal supported lock. CNPG
1.30's published table lists Kubernetes 1.34-1.36 as supported and 1.37 as tested
but unsupported. The lab accepted that exception; do not carry it automatically
to cloud deployments. Detect the target DOKS version and select a currently
supported operator/chart/PostgreSQL combination. Never downgrade an existing
cluster to satisfy an old lab baseline. CRD/API compatibility must be checked
before pinning a release. The foundation doctor flags baseline incompatibility;
the offline release/artifact/Pod-contract locks are now in dependencies/; actual account support and provider acceptance remain pending.

References reviewed 2026-11-09:
- https://docs.digitalocean.com/products/kubernetes/how-to/connect-to-cluster/
- https://docs.digitalocean.com/products/kubernetes/how-to/add-volumes/
- https://cloudnative-pg.io/docs/1.30/supported_releases/

## 1C implementation status

The maintained overlay now integrates policy, snapshots, reservations, 3/1-instance
workload rendering and immutable ownership receipts through in-memory API tests.
The original local implementation remains frozen. Live transport and portal
provisioning are still disabled; HA-safe build storage/deletion, dependency locks,
real monitoring and provider acceptance remain pending. See CHECKPOINT-1C.md.

## 1D implementation status

The maintained build overlay now replaces the cloud rollout/check PVC backend
with version-pinned, checksum-readback S3 artifacts and per-Job scratch. Verified
completion is persisted before upgrade; restore validates immutable evidence and
remote bytes before schema changes. Build reservations follow a metadata-only
state/build-record/Job/Pod UID chain. These are source/fake-service checks only;
1E now wraps the actual pipeline with journal/UID checks, pinned-primary guards,
recovery quarantine and resumable CSI cleanup. See CHECKPOINT-1E.md. All evidence
is synthetic; actual CNPG fencing/partitions/CSI and provider acceptance remain
pending. The portal entry point and production transport stay disabled.

## 1F implementation status

The maintained package now excludes lab recycler/scrub code and static placement.
Rendered portal RBAC is read-only (no Secret API, exec, PV/attachment mutation or
other writes). Helm and the GitHub startup adapter reject legacy enablement.
The actual rendered audit and baseline/overlaid lifecycle tests pass. These grants
cannot execute real provisioning; installer/portal integration must review needed
namespace writes and operator/probe access. See CHECKPOINT-1F.md. Next is 2A;
production transport, real CSI/failover/provider acceptance and independent image
preservation remain pending. Portal replicas stay one with Recreate.

## Current Task 3 candidate

Tasks 1–3 implement the reviewed CSI admission/ownership, versioned object snapshots,
primary/recovery guards, selected-target portal workflows and installer previews
for offline development. Read PORTAL-PARITY.md, CHECKPOINT-3B.md through
CHECKPOINT-3D.md and CLOUD-TEST-RUNBOOK.md. Historical source limitations above
explain the frozen baseline, not a claim those paths are active in the cloud
overlay. All production transport remains disabled. No cloud resources, HMLAB
changes, independent Odoo image copies or live failover/restore acceptance occurred.
