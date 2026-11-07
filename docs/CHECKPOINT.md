# Current checkpoint

Date: 2026-11-07.

## Completed

- Source and non-secret HMLAB configuration prepared for private GitHub repository
  `heshammostafa77/hmlab-odoo-platform`.
- Handover, two-laptop workflow, SSH alias example and project instructions added.
- Local setup enables a staged-content credential/exclusion pre-commit guard.
- Artifacts, nested worktrees, credentials, SQL/ZIP backups, recordings and
  downloaded Enterprise/themes source excluded. No secret export is needed.
- Validation: 34 Node tests and 23 Python tests passed; indexed source credential
  and exclusion scan passed. Helm lint passed on the control-plane host.
  The guard rejected a synthetic private key even when the working-tree copy
  was subsequently cleaned without restaging.
- Latest live portal baseline verified: Helm `platform-setup` revision 89;
  registry revision 3; all three Kubernetes nodes Ready.
- Administrator Shell implementation is deployed; Source release includes all
  prior portal features. This handover task does not redeploy or change the lab.

## Next session

1. Pull the selected branch before editing. Read AGENTS.md and HANDOVER.md.
2. Configure the new laptop's own GitHub/server SSH public-key access and LAN/VPN.
3. Run `scripts/setup-laptop.sh`, `scripts/check.sh` and the read-only SSH checks.
4. Confirm the portal sign-in and a selected project work from the new laptop.
5. Choose the next feature with the user; no new platform feature is implicitly queued.

## Known constraints

- Customer project databases default to single-instance CNPG, not HA.
- Static local PV sizes are not filesystem quotas; monitor disk and available slots.
- Production and Staging upgrades preserve data via tested backup/rollback gates;
  custom migration code can still modify records.
- Development performs disposable checks and currently has no persistent route.
- Clean-provider bootstrap and off-host disaster recovery are separate work.
- This document preserves operational context, not the full Codex transcript.

Replace this checkpoint after future material changes; record the actual deployed
Git commit and Helm revision at that time, without logging secrets or raw data.
