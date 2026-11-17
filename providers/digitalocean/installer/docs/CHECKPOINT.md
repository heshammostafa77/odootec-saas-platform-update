# Current checkpoint

**2026-11-17: superseded by the shared portal.** The installer installs `apps/portal` and `apps/ui`
from this repository with Helm (`scripts/portal_release.py`, `deploy.py portal-plan` /
`portal-install`). The frozen portal copy, overlays, cloud runtime, workers and pilot activation
described below were removed. The live status is in the repository root `docs/CHECKPOINT.md`;
the design is in `docs/PORTAL-PROVIDERS.md`. No DigitalOcean resource exists.


Date: 2026-11-10. **20/20 source packages complete, including prepared pilot execution.**
Next action: **wait for the user's decision to start DigitalOcean services**.
Do not create resources, transfer images, change DNS or deploy to HMLAB.
Read [CHECKPOINT-4.md](CHECKPOINT-4.md) and [LIVE-DEPLOYMENT.md](LIVE-DEPLOYMENT.md).

The default preview remains disabled. A separate gated pilot workflow is prepared
in source, with explicit saved-plan/account/target/permission approval stages.
Real-provider acceptance and business-production enablement remain pending.
No execution is implied by Git publication. Secrets, state, private journals and
artifacts stay outside Git; pull main on either laptop before continuing.

## React source synchronized — repository-only preparation

The installer now carries the current HMLAB React UI separately from its frozen
cloud backend. Read [REACT-UI-INSTALLER.md](REACT-UI-INSTALLER.md). The 61-file pin
is HMLAB implementation commit 6017ed578aee7158a32e61b6050d9910892966b8; HMLAB uses
UI release 23, backend 108. Those are provenance facts, not installer deployment.

Maintained package: **0.4.2-react-preparation**. Source packaging and saved-bundle
provenance include the React source; local preparation creates a parameterized
static chart with pull Secret reference and installation labels. Default live UI
routes and all cloud/provider/deployment gates remain disabled. The frozen
vendor/hmlab bytes and Envoy-only cloud backend are unchanged. No live HMLAB or
DigitalOcean action was run.

Validation: **453 installer tests + 67 actual UI tests**, TypeScript/Vite and local
package build pass. Both UI render modes (5 objects each) pass Helm/locked schemas;
all 8 existing workload profiles (72 objects) still pass schema checks. Generated
assets, dependency folders and evidence are local/ignored. The React release is
not yet wired into native pilot bootstrap/activation: API/response parity and
real image/TLS/network/provider acceptance remain explicit future integration
work. Do not infer cloud-ready React activation from these local checks.

**Next action:** keep resource creation and live cloud deployment disabled. Resume
only an explicitly requested offline integration task, or wait for the user's
DigitalOcean decision. The previous 20/20 package queue remains historical source
preparation, not provider acceptance. A new source candidate uses version
0.4.2-react-preparation.1; do not reuse the old 0.4.1 candidate for this source.
The new candidate was created and verified from clean implementation commit
`9d01f2413824ea565d4bb7090f7ed7dfb76978e9`; archives remain local and excluded from Git.

## Envoy-only follow-up complete — local validation only

User authorized an installer-only update after the HMLAB Envoy rollout. Fresh
cloud environments now compile to one Odoo container with two owned routes,
HTTP/WebSocket policies and an extension policy. Worker controls, subscription
expiry/renewal, build/import readiness, maintenance/rollback and CSI cleanup support
both routes with cloud reservation/UID/coordinator guards. Frozen upstream/UI/
terminal/addon bytes and all activation gates are preserved. Shared maintenance/
expiry support services still use the selected Nginx image.

Read [ENVOY-ONLY-INSTALLER.md](ENVOY-ONLY-INSTALLER.md). The maintained package is
**0.4.1-envoy-preparation**, with separately pinned HMLAB helper provenance from
`64d1c2f`; `vendor/hmlab` remains at its original hash. No cloud/HMLAB operations
or image/data transfers occurred. No existing-cloud migration or production
acceptance is implied.

Latest local validation: **447 tests passed** — 152 local Python, 105 local Node,
88 frozen Node, 35 frozen Python, 13 actual overlay build and 54 package Node.
Publication guard, both Helm lints and the default read-only RBAC audit pass.
Eight release/environment profiles (**72 non-Secret workload objects**) pass the
cached locked Kubernetes/CNPG/Envoy schemas. Client schema tests do not certify
admission/CEL, compiled gzip, TLS/network/CSI, primary fencing or real restore.
Envoy 1.9.3 target acceptance and independent image pulls remain pending.

The source-only candidate **0.4.1-envoy-preparation.1** was created and verified
from clean implementation commit `cf5353f`. Its execution/provider/image/data gates
are all false. Candidate archives remain local and excluded from Git; regenerate
from a clean commit on the other laptop using `release_candidate.py`.

**Next action remains: wait for the user's DigitalOcean decision.** Resource
creation, live deployment, account discovery and transfers stay disabled.

---

## Historical Tasks 1–3 checkpoint (superseded next action)


Date: 2026-11-10. **Tasks 1–3: all 16 packages complete for offline development.**
Target: DigitalOcean Kubernetes. Infrastructure does not exist; no cloud resource
creation or live deployment is authorized. Current HMLAB remains unchanged.

## Resume on either laptop

Pull shared main fast-forward while clean, read AGENTS.md and
TWO-LAPTOP-WORKFLOW.md, then run `python scripts/handover.py`. The queue reports
16/16 and no pending development package. Do not resume historical Task 2/3 fixes
as though they were still outstanding or deployed. No code was deployed by Git.

Next action: review candidate **0.3.0-offline.1**, CLOUD-TEST-RUNBOOK.md and
PORTAL-PARITY.md, then choose the next offline live-adapter/acceptance-design task.
Real resource creation/deployment and large image transfers require a later
explicit decision on a concrete target, cost, permission and acceptance plan.
There is no working live apply entry point in this candidate.

## Completed source and evidence

- **1A–1F:** CSI/HA resource admission; owned UID/RV journal/reservations; exact
  claim/volume receipts and PVC-only cleanup; version-pinned object snapshots;
  checked upgrade/rollback/recovery/deletion; active read-only preview RBAC.
- **2A–2F:** pinned dependency/artifact/SDK/image locks; real release-generated
  operator Pod budgets; credential-free Terraform validation; ownership/tool/API/
  quota preflight; no-echo fresh credentials; ordered DNS/TLS/network bootstrap;
  persisted fake install/update/no-op/resume engine; isolated smoke/cleanup plans.
- **3A–3D:** deterministic maintained chart/package; unchanged UI/terminal/addon
  bytes; selected fresh GitHub/registry/domain/namespaces and actual fake-handler
  project/staging/build/Connect/shell/logs/Monitor/backup/import/promotion workflows;
  manual archive version/readback guards and coordinated import/schedule capacity;
  offline parity/schema/recovery evidence; versioned source candidate/runbook.

Read CHECKPOINT-1A.md through CHECKPOINT-3D.md where present, especially 3B/3C/3D,
for exact evidence/limits. The historical frozen lab suite is reference evidence;
actual maintained cloud factory/handler tests run separately. Source mocks do not
certify networking, scheduling, CSI, restore, physical fencing or data safety.

## Latest validation

`python scripts/check.py`: **408 tests passed** — 125 local Python, 93 local Node,
88 frozen Node, 35 frozen Python, 13 actual overlay build and 54 compatible package
Node. Publication guard, both Helm lints, one replica/Recreate and actual active
read-only RBAC audit pass. Frozen 91-file provenance and terminal assets preserved.
Remote Actions execution is unobserved; these counts are local evidence.

Additional `portal_parity.py --cache` validation: eight Production/Staging release
profiles with the saved real operator contracts, **40 non-Secret workload objects**
pass locked OpenAPI/CRD schemas. No server-side admission/CEL validation occurred.
Earlier dependency/bootstrap/smoke schema counts are in CHECKPOINT-2A/2D/2F.

Candidate **0.3.0-offline.1** was built and verified from clean committed source
with archive checksums and exact package inventory. Reproduce it on either laptop
using release_candidate.py and the runbook. Candidate/source/image artifacts stay
out of Git. Only source/control metadata is pushed; no binary transfer is claimed.

## Gates that remain closed

- Production transport and portal server lifecycle; actual Kubernetes/SQL/GitHub/
  S3/DNS/metrics/exec adapters and activation permissions/admission review.
- Project rename, failed-build Retry, recovery unlock, object-version retention
  deletion, major upgrades and existing-data migration. UI controls are preserved;
  cloud harness reports explicit blocks rather than bypassing safety gates.
- Live account catalogs/support/cost/quota/CIDR/zone validation; real CSI attach/
  reclaim and TLS/network/browser/OAuth/monitoring acceptance; actual PG/S3 archive,
  restore/rollback, primary failover/partition fencing and measured RTO/RPO.
- Independent licensed Odoo image copies and destination pulls. The four source
  digests are inventory only; the lab registry is still their only verified
  location. The Linux snapshot-worker OCI smoke artifact was built/audited in 2A,
  but publication and an independent pull are unverified. No archive on this Mac
  should be treated as cross-laptop disaster recovery.

The separate portal permission proposal is review-only, outside active Helm/install
plans. Kubernetes RBAC does not enforce installation labels or metadata-only Secret
access. The current read-only portal account cannot run simulated workflows live.
Three database replicas do not make the single-worker portal fully HA.

## Scope and continuity

Preserve/rebuild the **solution only**. Existing Odoo databases, attachment/session
bytes and backup archives are excluded; no old data was exported, migrated or
removed. Fresh cloud projects may later use independent versioned backup storage.
No HMLAB API/SSH/DNS/GitHub App or current portal changes occurred in Tasks 1–3.

Repository main is the shared source of truth. Use codex/<task> branches, review
changes, run checks and push before switching laptops. Never force/reset another
laptop's work. Keep credentials/configs/kubeconfigs, proprietary source, artifacts,
Terraform state, runtime journals and browser sessions ignored/outside Git. The
Mac can be off when another laptop continues source work from its own clone.
