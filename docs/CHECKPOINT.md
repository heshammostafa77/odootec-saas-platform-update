# Current checkpoint

Date: 2026-11-09. Target: DigitalOcean Kubernetes; infrastructure DOES NOT EXIST yet.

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
Only packages 1A and 1B pure policy planners are complete; 1C is next. None of the
three major steps is complete. Do not infer runtime readiness from policy tests.

- 1A runtime/cloud-capacity.mjs: pure, snapshot-driven CSI/HA admission with
  requests/init/sidecars/overhead, fresh UID-bound memory/ephemeral telemetry,
  explicit reserves, quotas, reservations, pod/CSI attach slots, distinct workers
  and Staging count limits. Fail closed on unsupported constraints and resizing.
- 1B runtime/cloud-storage.mjs: exact claim/volume/state/CNPG identity receipts and
  PVC-only cleanup decisions; no local scrub/recycle/PV mutation, no Retain auto
  cleanup, no force detach/finalizer removal. Tests cover retry, replacements,
  rebindings, attached/in-use storage and claim disappearance.
- scripts/cloud-policy.mjs is offline JSON-in/decision-out only. Neither module
  has an API client, snapshot collector, durable reservation/receipt writer or
  mutating executor. Neither is wired into the portal. All labels/owner references
  required by the contract still need the 1C workload/retention integration.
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
  disabled until CSI/HA project admission, deletion and rollback are ported. The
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

All 165 tests passed via scripts/check.py: 23 local Python, 19 local Node,
88 upstream Node and 35 upstream Python. Publication guard, CLI syntax, both
Helm lints and offline bootstrap Helm template passed. All cloud policy/CLI
checks use synthetic local snapshots; no live acceptance is claimed.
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

**1C - Wire runtime snapshots, durable reservations and CSI provisioning.** Read
WORK-PACKAGES.json and CLOUD-LIFECYCLE.md before editing. Build a provenance-checked
overlay outside the frozen vendor source; derive demands from actual Pod/CNPG/build
templates, collect complete paginated API/metrics inventory under the single
coordinator, persist only unmaterialized reservations with concurrency controls,
and add exact installation/project/CNPG owner evidence before cloud PVC cleanup.
Required 3/1 database profiles must not pin all replicas to one node. Cover partial
creation, restart and concurrent attempts using a fake API. Keep provisioning off
until the HA-safe snapshot/check/rollback/deletion packages 1D-1F are complete.
No lab source/portal/cluster resources were changed by these new planners.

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
