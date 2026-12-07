# OdooTec SaaS platform working instructions

Read `README.md`, `HANDOVER.md` and `docs/handover/00-index.md` before changing this
project. The live HMLAB lab and the future DigitalOcean environment are separate
infrastructure; a commit or push here does not deploy them. Paths changed when the
repositories were combined: see `docs/REPOSITORY-LAYOUT.md`. Historical records such
as `docs/CHECKPOINT.md` and the tags `portal-179` and `store-41` use the old paths.

When asked to resume handover work, read the active Next action in `docs/CHECKPOINT.md`
and its referenced task brief. Recheck current Git and remote state first; do not
treat a documented pending fix as already deployed.

- Work on a branch and open a pull request to `main`; CI must pass. Never push to
  `main` directly, force push, or overwrite someone else's work.
- Pull before starting work. Push committed work before switching machines.
- Keep passwords, tokens, private keys, kubeconfigs, database backups, downloaded
  Enterprise/themes source, local artifacts and test browser sessions out of Git.
  Use existing Kubernetes Secret references. Never include secret contents in logs.
- Run `scripts/setup-laptop.sh` once per clone, then `scripts/check.sh` before a push.
- Preserve the compressed assets under `apps/portal/chart/terminal/`; they are required for the
  administrator Shell. Do not replace with CDN assets. They ship in their own Helm release
  (`apps/portal/terminal-chart`, ConfigMap `hmlab-terminal-assets`) because the portal release
  record must stay under 1 MiB; `scripts/check.sh` checks both budgets. That release also ships the
  static portal pages (`<name>-pages`, merged into the portal's `/app`): upgrade it before the portal,
  and restart the portal after a page-only change.
  It also ships the largest portal modules (`modules/`, today `github.mjs.gz`, `builds.mjs.gz` and `project-imports.mjs.gz`) as ConfigMap
  `<name>-modules-<digest>`, kept by Helm; the portal mounts the name in `apps/portal/chart/app/modules.digest`.
  After changing one of those modules, regenerate the twin and run `python3 scripts/portal-modules-digest.py --write`,
  and always deploy `hmlab-terminal-assets` before `platform-setup` (a missing ConfigMap only blocks the new pod).
- Deployment is a separate intentional operation. Verify the cluster context and
  remote Helm revision first; preserve installed values and GitHub installation ID.
- Do not reapply historical PV/restore manifests or register a replacement GitHub
  App just to connect another laptop. The running cluster owns its existing state.
- Production promotion merges code only; never copy staging data into PRD. Preserve
  backup/check/maintenance/rollback gates and PostgreSQL attachments and sessions.
- Update the handover and checkpoint after material changes so a fresh chat on
  either laptop can continue without depending on this chat's local history.
