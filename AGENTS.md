# HMLAB platform working instructions

Read `HANDOVER.md` and `docs/TWO-LAPTOP-WORKFLOW.md` before changing this project.
This repository is the shared source of truth across two laptops. The live lab
is separate remote infrastructure; a Git commit or push here does not deploy it.

When asked to resume handover work on either laptop, read the active Next action
in `docs/CHECKPOINT.md` and its referenced task brief. Continue that pending task
unless the user's latest instructions choose different work. Recheck current Git
and remote state first; do not treat a documented pending fix as already deployed.

- Pull before starting work; use `codex/<task>` branches for changes. Push committed
  work before switching laptops. Never force push, reset or overwrite another
  laptop's work to resolve divergence.
- Keep passwords, tokens, private keys, kubeconfigs, database backups, downloaded
  Enterprise/themes source, local artifacts and test browser sessions out of Git.
  Use existing Kubernetes Secret references. Never include secret contents in logs.
- Run `scripts/setup-laptop.sh` once per clone, then `scripts/check.sh` before a push.
- Preserve the compressed assets under `apps/portal/chart/terminal/`; they are required for the
  administrator Shell and avoid Helm release-size limits. Do not replace with CDN assets.
- Deployment is a separate intentional operation. Verify the cluster context and
  remote Helm revision first; preserve installed values and GitHub installation ID.
- Do not reapply historical PV/restore manifests or register a replacement GitHub
  App just to connect another laptop. The running cluster owns its existing state.
- Production promotion merges code only; never copy staging data into PRD. Preserve
  backup/check/maintenance/rollback gates and PostgreSQL attachments and sessions.
- Update the handover and checkpoint after material changes so a fresh chat on
  either laptop can continue without depending on this chat's local history.
