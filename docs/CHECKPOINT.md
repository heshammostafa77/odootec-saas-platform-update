# Current checkpoint

Date: 2026-11-08. Resume from GitHub main after a fast-forward pull.

## Deployed state

- Portal `platform-setup`: revision **91**, deployed in `hmlab-platform`.
- Deployed chart source: `f434f8b44661` on `codex/staging-capacity-controls`,
  integrated into main with this checkpoint for two-laptop continuity.
- GitHub installation ID preserved: `178586792`. Registry remains revision 3.
- CNPG operator memory repaired: request 256Mi / limit 1Gi, CPU unchanged.
  Replacement operator was Ready with zero restarts after 17 minutes.
- All listed CNPG clusters healthy; Production and existing Staging workloads
  remain available. This work did not promote staging data into Production.

## Staging controls

- Enabled policy: `values-hmlab-capacity.yaml`, applied with Helm reuse-values.
- Maximum 2 Staging environments per project / 12 across the platform.
- Health, fresh metrics, source database size, actual disk headroom, per-node
  requested/available memory and CPU, and eligible local PV checks precede new
  Staging creation. Missing telemetry blocks creation.
- New Staging workloads have explicit budgets and verified local-node placement.
  Existing Production and Staging workload budgets are not automatically changed.
- Build execution remains serialized; Staging checks wait for database readiness.
- Settings on a custom Staging branch provides confirmed Delete Staging, using
  existing ownership-checked cleanup. No environment was deleted during testing.
- No free local PV slots remain (Available count 0). Additional Staging requires
  administrator-replenished slots or added storage, even with free disk space.
- Automatic PV-slot creation remains disabled; approval review rejected expanding
  the portal service account to cluster-wide PersistentVolume create access.
- See `docs/STAGING-CAPACITY.md` for budgets, policy and limitations.

## Resolved STG-2 incident

Project `shada-custom-addons`, branch STG-2:

- Database `shada-custom-addons-stg-ec12e1cc1a2e-db` healthy after operator repair.
- Retry `build-31122474073a602b772048971f19a214` succeeded for immutable commit
  `aa2e40869861ea0fc470a2d54175803531f3fdb5`.
- Isolated check, safety backup, upgrade and HTTP readiness passed; rollback
  snapshot retained. HTTPS `/web/login` returned 200.
- Browser authenticated portal view confirms successful deployment. Historical
  failed build remains visible as history; no repeated retry is needed.

## Validation / laptop use

- 43 Node tests, 23 Python tests, indexed credential/exclusion guard and Helm lint
  pass. Browser JavaScript syntax validated; staging delete UI requires exact
  typed branch confirmation. Read-only live tests verify clear quota/storage
  refusals without creating another environment.
- Windows GitHub/server SSH works. Clone uses Windows OpenSSH; Git Bash scripts
  and commit hook locate Python. Local tools: Node 26.3.0, Python 3.11.2,
  Helm 3.16.3. The original recommended Node baseline remains 24.
- On the home laptop, first resolve/commit any local changes, then switch to main
  and pull with `git pull --ff-only origin main`. Do not reset/overwrite local work.
  Run `scripts/setup-laptop.sh` once for the clone and `scripts/check.sh`.
- Keep keys, tokens, kubeconfigs, exports and proprietary sources out of Git.
  Read AGENTS.md and HANDOVER.md before continuing; recheck live revision first.

## Next action

No further retry or feature deployment is queued. Before another Staging fork,
arrange eligible local volume slots with the administrator. Static local PV size
is still not a filesystem quota; monitor real worker disk and memory usage.
