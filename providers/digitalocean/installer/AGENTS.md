# Portable Odoo platform working instructions

Read README.md, docs/ARCHITECTURE.md and docs/CHECKPOINT.md first.
Run scripts/handover.py for the next package in docs/WORK-PACKAGES.json and read
docs/TWO-LAPTOP-WORKFLOW.md. Continue that package unless the user redirects work.
The user authorized steps 1-3 as offline development and Task 4 as repository-only
live-workflow preparation. Do not execute resource creation or activation now.
No DigitalOcean resources or existing portal changes are authorized.
Mark a package complete only with its recorded acceptance evidence; pure policy
planners do not complete runtime integration or real-cloud acceptance.
Target: DigitalOcean Kubernetes, but the user has NOT created the infrastructure.
Current instruction: build/test scripts only; do not create DigitalOcean resources.
Solution recovery assumes HMLAB may be unavailable but EXCLUDES existing Odoo
databases, attachments, sessions and backups. New credentials are configured fresh.
Read docs/INFRASTRUCTURE.md, docs/BOOTSTRAP.md and docs/SOLUTION-RECOVERY.md.
Checkpoint 1C is a packaged runtime candidate tested through in-memory API I/O;
read docs/CHECKPOINT-1C.md. Checkpoint 1D adds version-pinned object snapshots and
per-Job scratch/evidence gates; read docs/CHECKPOINT-1D.md. Checkpoint 1E integrates rollout/recovery/deletion
through fake API tests; read docs/CHECKPOINT-1E.md. Checkpoint 1F hardens the
rendered preview RBAC and removes local lifecycle paths; read CHECKPOINT-1F.md
in docs before 2A. Production
image publication/pulls and real S3/PostgreSQL acceptance remain pending. The default
server/lifecycle stays disabled. A separate native pilot entry point is prepared
but must not be activated until the user decides to start and reviews its exact
account, target, cost, permissions and plan. Business-production enablement still
requires real acceptance. Read docs/LIVE-DEPLOYMENT.md and CHECKPOINT-4.md. No mock result certifies
a production operator budget contract, telemetry integration or provider behavior.
The current phase includes offline Terraform/bootstrap renders; it is not a
fully deployable cloud platform release.

- Pull first, inspect git status and use codex/<task> branches. Never force/reset
  another laptop's work. Commit/push before switching laptops.
- Keep credentials, kubeconfigs, image binaries/archives, downloaded proprietary
  sources, database data and runtime evidence out of Git. Configuration stores
  Secret names only. Do not log Secret values or raw authenticated headers.
- Every future cluster operation must name its saved target context explicitly.
  Never use the current HMLAB cluster as a disposable new-provider test cluster.
- Preserve vendor/hmlab as a frozen upstream snapshot and its provenance hashes.
  Portable changes need reviewed patches or an explicitly maintained fork, plus
  upstream/parity regression coverage. Do not silently claim the lab chart is
  cloud/HA ready. Keep compressed terminal assets and licenses.
- No broad reinstall/adoption on repeat runs. Verify ownership/version/state,
  review diffs and keep installed identity/Secrets/volumes. PostgreSQL major
  upgrades, data migration and destructive cleanup are separate operations.
- Preserve rollout backups, maintenance, neutralization, rollback, sessions and
  attachment bytes. Cloud CSI volumes must not use lab PV scrub/recycle logic.
- Portal replicas stay one until distributed worker coordination is implemented.
  Three database instances do not make the portal/application stack fully HA.
- Run scripts/check.py before publication. Update docs/CHECKPOINT.md with actual
  status, tests, remaining work and large-image transfer tasks. Never mark image
  preservation or provider acceptance complete without real evidence.

React UI follow-up: read docs/REACT-UI-INSTALLER.md. Keep overlays/react-ui/source
verbatim with its UPSTREAM.json inventory. HMLAB live values are excluded. Local
React builds use scripts/react_ui.py and ignored output directories; never commit
node_modules/dist/runtime gzip assets. Frozen vendor/hmlab remains unchanged. The
new UI release is not yet integrated into native pilot activation; do not enable
live routes or claim backend/provider parity based on a static build.
