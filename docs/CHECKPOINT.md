# Current checkpoint

Date: 2026-11-09. First provider selected by user: existing DigitalOcean Kubernetes.

## Completed foundation

- New repo initialized from its existing main. Frozen upstream source imported
  from hmlab-odoo-platform commit 4422bebb59184436c6dfc8765cfc2b8cbf1d366d.
  The snapshot includes chart/app/portal styling/features, addons, terminal assets,
  image recipes, tests and reference scripts, with per-file provenance hashes.
  Only 860,896 bytes of uncompressed source were copied, not images or data.
- Cross-platform standard-library CLI: interactive non-secret configuration,
  read-only tool/context/node/provider/storage/RBAC/version checks, existing Helm
  inventory/update intent, request-floor estimate, structural readiness and
  non-executing registry/offline image transfer plans.
- SHA-pinned inventory of 4 Odoo images; binary preservation remains pending.
- Validation passed: 6 foundation tests + 88 upstream Node tests + 35 upstream
  Python tests = 129 tests, publication guard and Helm lint. Working and staged
  upstream bytes match all 91 provenance hashes. Windows check runner selects
  Git Bash rather than an inactive WSL shim; no WSL installation is required.
- Architecture, prerequisites, HA/CSI gaps, update semantics, image preservation
  and isolated acceptance criteria documented. No current lab changes.

## Not implemented / not verified

This is NOT a ready portable installer. There is no apply command. It always
reports applyReady=false; passing doctor is not provider acceptance.
No DOKS cluster/context/domain/registry/bucket credentials were supplied, and no
cloud resources, database replicas, test deployments or image copies were created.
The frozen chart still has lab assumptions; do not deploy it with instances=3 and
claim HA. No real provider failover/restore/UI acceptance has been performed.

## Next action

Continue implementing the existing-DOKS adapter. Start with CSI-aware ownership/
cleanup, HA-aware capacity admission and HA-safe rollback/check storage while
preserving the current portal gates. Use reviewed patches or a maintained fork of
the frozen source, with provenance and regression tests. Select/pin compatible
operator/chart/runtime versions against the actual target Kubernetes version.
Then implement dependency bootstrap, Secret-reference provisioning, explicit
context apply/diff/update/resume, DNS/TLS/networking and monitoring/backups.

Collect the actual DOKS context, base domain, StorageClass, expected project count,
S3 bucket/endpoint and existing private registry/GitHub App details via the wizard
and trusted secret flow. Run isolated acceptance from docs/ACCEPTANCE.md before
marking the DOKS profile deployable. Never test on the existing lab by default.

## Home LAN tasks

Inspect image manifest sizes/platforms, export or copy current image layers from
the trusted lab server, verify digests/archive checksums, import/pull tests and
private destination references. Keep all binaries/credentials/data outside Git.
Use registry-to-registry control-only operation when suitable; see docs/IMAGES.md.
The current image lock is an inventory, NOT a completed image backup.

## Two-laptop continuity

Pull main fast-forward, read AGENTS.md and this checkpoint, inspect local status.
Keep real deployment configs, kubeconfigs and credentials local/ignored. Push
reviewed source/tests/docs before switching laptops. Deployment is separate.
