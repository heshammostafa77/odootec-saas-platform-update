# DigitalOcean installer working instructions

Read README.md, docs/LIVE-DEPLOYMENT.md and docs/CHECKPOINT.md here, and
docs/PORTAL-PROVIDERS.md at the repository root, before changing this installer.

- No DigitalOcean resource exists. Never create resources, run Terraform plan/apply against an
  account, push images, change DNS or install anything without the user's explicit approval for
  that exact step. Every executing command also needs its own exact, one-hour grant.
- The portal is `apps/portal` (and `apps/ui`), installed with Helm by `scripts/portal_release.py`.
  Cloud behaviour belongs in the portal as provider-neutral settings with tests in
  `apps/portal/tests`, never in a copy or patch inside this installer.
- Keep credentials, kubeconfigs, Terraform state/plans, private values files, image archives and
  database data out of Git. Configuration stores Secret names only.
- Every cluster operation names its saved target context explicitly. Never use the HMLAB cluster
  as a disposable test cluster.
- No broad reinstall or adoption on repeat runs: verify ownership, version and state, review
  diffs, keep installed identity, Secrets and volumes. PostgreSQL major upgrades, data migration
  and destructive cleanup are separate operations.
- Run `python scripts/check.py` here and `sh scripts/check.sh` at the repository root before
  publication. Update docs/CHECKPOINT.md (root) with actual status and remaining work.
