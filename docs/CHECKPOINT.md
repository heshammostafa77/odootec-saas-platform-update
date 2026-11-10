# Current checkpoint

Date: 2026-11-10. Target: DigitalOcean Kubernetes; infrastructure DOES NOT EXIST yet.

## Active user instructions

Build the infrastructure setup scripts and continue the installer, update the repo
and push to GitHub. DO NOT create any DigitalOcean resources now. Assume HMLAB may
be lost, but preserve/rebuild the SOLUTION ONLY: existing Odoo databases,
attachments, sessions and backups are explicitly out of scope. Do not export or
delete current data. The current portal.cloud.odootec.com stays unchanged.
Spaces may be used for backups of NEW cloud projects; no bucket has been created.

## Active implementation queue / two-laptop continuity

The user authorized continuing steps 1-3 WITHOUT creating DigitalOcean resources
and requested small checkpoints for consistent work across the work/home laptops.
See WORK-PACKAGES.json (16 packages) and TWO-LAPTOP-WORKFLOW.md. Run
`python scripts/handover.py` from the new installer repository after pulling main.
Packages **1A-1F, 2A-2F and 3A-3C** are complete for offline development (15/16); **3D is next**.
Steps 1–2 are offline candidates. Read CHECKPOINT-2A.md through CHECKPOINT-2F.md
for current evidence; older pending descriptions below are historical. Task 3
portal integration and all real-provider acceptance remain incomplete.
The production transport and portal lifecycle stay disabled; no live readiness
is certified by fake-API tests. See CHECKPOINT-1F.md and the 1C-1E briefs.

- 1A runtime/cloud-capacity.mjs: pure, snapshot-driven CSI/HA admission with
  requests/init/sidecars/overhead, fresh UID-bound memory/ephemeral telemetry,
  explicit reserves, quotas, reservations, pod/CSI attach slots, distinct workers
  and Staging count limits. Fail closed on unsupported constraints and resizing.
- 1B runtime/cloud-storage.mjs: exact claim/volume/state/CNPG identity receipts and
  PVC-only cleanup decisions; no local scrub/recycle/PV mutation, no Retain auto
  cleanup, no force detach/finalizer removal. Tests cover retry, replacements,
  rebindings, attached/in-use storage and claim disappearance.
- scripts/cloud-policy.mjs remains an offline JSON-in/decision-out planner. The
  simulation-gated 1C runtime supplies collectors, reservations, receipts and owned
  execution; 1E integrates build/deletion callers. None is a live portal transport.
- scripts/handover.py validates the committed dependency queue, reports the next
  package/local revision/dirty state without fetching or calling cluster APIs.
  Future progress edits do not require updating tests for a hardcoded next ID.
- A dedicated installation-owned Delete/WFFC CSI class is required by the first
  profile. Default provider classes may be Immediate; do not modify/adopt them.
  See CLOUD-LIFECYCLE.md for contracts, conservative limits and official references.

## Completed: offline infrastructure / bootstrap / recovery tooling

- scripts/infrastructure.py: interactive non-secret config, offline intent plan,
  protected Terraform JSON generation and local Terraform-show JSON policy review.
  Declares VPC + HA DOKS/fixed worker pool, optional private registry and private
  versioned Spaces bucket. Exact version, management API allowlist, prevent_destroy,
  no cascade/force destruction, explicit external ownership modes. No apply/destroy
  command; no Terraform/doctl/cloud API invocation. Provider pinned to 2.107.0.
- scripts/bootstrap.py: local bootstrap manifests, current portal chart/values and
  target image-reference rendering. Three-instance platform PostgreSQL with
  independent operator PVCs, Barman ObjectStore/backup schedule and gateway.
  Ownership-aware diff never adopts foreign objects or deletes unmentioned ones;
  database storage/image/bootstrap changes and replica reductions are blocked.
- Bootstrap is a PREVIEW: installationReady=false; GitHub/project lifecycle stays
  disabled until installer/portal wiring and real acceptance are complete. The
  same portal source/style is copied independently of the old repo/cluster.
- scripts/solution.py: solution-only inventory, clean committed-source packaging,
  streaming archive SHA256 and OCI tag/manifest/config/layer verification. Refuses
  path escapes, missing/wrong images and existing-data inclusion. No downloads,
  credentials, data export or archive import. No independent image copy is verified.
- Generated local Terraform JSON and bootstrap resources are small (about 2.8KB
  and 6.1KB before the portal chart). No image layers transferred over VPN.
- Current portal/HMLAB resources, DNS, GitHub App and data have not been modified.
- Publication guard now excludes build/recovery/state/secret bundles and Terraform
  state/plans/vars. Documentation covers new-resource planning, state credentials,
  Spaces, current portal separation and loss-of-HMLAB solution-only rebuilding.

## Validation

Checkpoint 1F: final scripts/check.py run passed all 265 tests: 54 local Python,
75 local Node, 88 frozen upstream Node, 35 frozen upstream Python and 13 upstream
build regression tests against the actual overlaid factory. Publication guard,
both Helm lints, portal template and actual snapshot-worker ConfigMap render
passed, including worker packaging checks. All new protocol tests
use synthetic/in-memory S3/Kubernetes and mocked PostgreSQL, not live services.
The 28 added Node cases/subcases cover nine lost rollout state-save responses,
five deletion response boundaries, primary changes, failed restore, resource
replacement, retry ownership and subsequent commits. Five added Python cases
cover the pinned-primary subprocess guard. 1F adds nine rendered-audit/negative
configuration Python tests and three packaged entry-point Node tests. The actual
rendered RBAC audit passes; all 91 vendor source hashes remain unchanged.

No Terraform executable/provider was available, so Terraform validate/provider
schema/account-catalog/cost checks have NOT run. No cloud API, server-side CRD
validation, real DOKS/CSI/Gateway/Spaces operation, HA failover/restore or cloud
portal feature-parity acceptance has run. Do not describe this as deploy-ready.

## Preserved foundation

Frozen upstream portal/chart/addons/terminal assets/tests/recipes from
4422bebb59184436c6dfc8765cfc2b8cbf1d366d remain under vendor/hmlab, with all 91
source checksums unchanged. Includes 88 Node and 35 Python upstream tests.
Current four Odoo digest references are in images/odoo-images.lock.json. Inventory
is NOT an image backup. The source snapshot is about 0.86MB uncompressed.

## Next action

**3D — versioned offline source candidate and runbook.** Read CHECKPOINT-3C.md
and PORTAL-PARITY.md for 405 passing regressions and 40 schema-validated workload
objects. Keep all live acceptance and actual deployment disabled.
Read CHECKPOINT-3B.md for the actual packaged-handler integration and limitations.
Keep live transport, resource creation and deployment disabled. Do not interpret
fake APIs, localhost WebSockets or archive readback fixtures as provider acceptance.
Read CHECKPOINT-2A.md through CHECKPOINT-2F.md for current installer evidence;
older pending descriptions below are historical and do not replace those reports.

1F completed offline: replaced inherited portal RBAC with named platform database
get plus read-only node/Pod/PVC/PV/CSI inventory. No Secret API, exec, wildcard,
aggregated or mutating grants; one portal replica/Recreate. Removed recycler and
legacy deletion/local admission/static prebinding from the maintained package.
Helm/GitHub startup reject legacy enablement; old manual backup/import templates
remain frozen reference only until reviewed portal integration. The render audit
and full baseline/actual-overlay regressions pass. Future project lifecycle rights
and transport still require 2B/3B review; current read-only grants cannot run them.
No HMLAB/cloud changes or real-provider/physical-fencing acceptance occurred.

1E completed offline: shared journal exclusion and saved project/database/build
UIDs wrap the actual overlaid pipeline. Persist source/previous spec before check
creation and verified receipt before upgrade. Changed primary epochs or uncertain
live writes retain maintenance and recovery_required without automatic replay.
Jobs pin their SQL endpoint/epoch and stop on detected loss. This application
guard does not certify CNPG fencing, partition safety or zero data loss.
Deletion verifies the original immutable CSI receipt before stopping workloads,
uses UID/RV preconditions, waits for database/claim/PV/attachment disappearance,
then removes owned metadata/state and the receipt last. It never writes PVs or
VolumeAttachments. Deleted tombstones prevent automatic environment-name reuse.
No S3 version cleanup, force detach/finalizer removal or recovery unlock was added.
Real SQL-probe transport, worker/operator locks and real failure/CSI/S3 tests remain
pending. The current portal and production mutation entry points stay disabled.


1D completed: versioned unique S3 attempt keys, pinned VersionIds, full SHA-256
archive and completion readback; multipart abort without completed-version deletion;
strict HTTPS origin/CA hash and Secret references; PostgreSQL advisory/snapshot/
attachment/session/client-version/size guards; verify archive TOC before schema
changes; per-Job scratch, no cloud rollout PVC; real transformed Job budgets;
owned completion message -> immutable receipt -> upgrade/restore gates; metadata-
only build-record inventory and phase reservation materialization by UID chain.
No live API/S3/database operation was performed. The production worker image,
SDK/operator locks, Secret/egress setup and provider acceptance remain pending.
Unique version-pinned artifacts are not Object Lock/WORM. Existing snapshot
versions are never automatically deleted; retention/orphans need separate review.

1C completed: provenance-checked chart overlay; paginated cluster/UID/telemetry
snapshots; Pod/container fencing and CAS journal with pinned journal UID; persistent
missing-resource reservations without claim quota double counting; owned create/
resume and connection identity checks; dynamic CSI/no node or PV prebinding;
3-instance Production and 1-instance Staging; fresh parent readiness/size gates;
immutable storage receipts with direct or inherited database/state UID proof.
The real API/metrics/installer bridge is not enabled. Synthetic operator budget
contracts are used in tests; 2A must validate a supported production operator/plugin
lock and generated Pod contract. Official current-main CNPG PVC inheritance was
reviewed, but is NOT a certified release lock. No HMLAB resources were changed.

Select validated operator/chart/runtime version locks against an actual supported
DOKS version, implement dependency/Secret/DNS/TLS/network/monitoring bootstrap and
later reviewed deploy/update/resume execution. Terraform JSON needs real CLI and
provider validation plus account catalogs, prices/quotas/CIDR review. Protect
Terraform state independently of HMLAB; state can include kubeconfig credentials.
Do not execute any resource creation unless a later user instruction authorizes it.

Collect actual region/version/worker sizes/budget/domain/registry/backup settings
through the two configure wizards; the examples are placeholders. Future new
credentials/GitHub App are configured fresh, not extracted from the old cluster.
Run ACCEPTANCE.md in an explicitly owned disposable cloud environment when creation
is authorized. Preserve the existing portal; any current-hostname cutover is a
separate decision. No existing Odoo data migration is planned.

## Home LAN tasks / solution independence

Copy the current Odoo image layers to an independent private registry or verified
OCI archives while HMLAB is available. Check digests, layer contents, archive
checksums and real import/pull tests. Keep binaries outside Git and avoid a laptop
VPN data path. Fresh source packaging can be done from clean Git via solution.py.
No old database dumps, attachments, sessions or backup archives are requested.
Without independent image copies, loss of the lab registry still loses those
images; use authorized source material/rebuild and record new digests if needed.
See SOLUTION-RECOVERY.md and IMAGES.md. Actual image preservation remains PENDING.

## Laptop handover

Pull main fast-forward, read AGENTS.md and this checkpoint, inspect local state.
Use root scripts; vendored historical lab migration scripts are reference/test
inputs, not cloud installer entry points. Keep deployment configs, credentials,
state and artifacts ignored. Push reviewed work before switching laptops.
