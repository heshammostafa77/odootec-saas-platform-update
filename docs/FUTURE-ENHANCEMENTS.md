# Future platform enhancements

A place for suggestions that are agreed in principle but not built yet. Each entry says what it is, why it
matters, a sketch of the design and what must be decided before building it. When an entry is built, move it
to the checkpoint (`docs/CHECKPOINT.md`) and delete it here.

To add a suggestion, append a section with the same headings. Keep it short; link to the code it would touch.

## Production rollback: "Code and data"

**Status:** suggested 2026-11-26 by the owner. The code-only rollback was built first (see below).

**What exists now (code only):** on the newest successful Production build, project Admins can select
**Roll back…** (`apps/portal/chart/app/project-rollback.mjs`, `apps/ui/src/project-rollback.ts`). The portal
adds a commit on the Production branch with the files of the revision that served before that update; the
commit then runs the normal pipeline (checks, pre-update backup, zero-downtime rollout). Data is kept. It is
refused when the update installed or upgraded modules, because older module code must not run on an upgraded
database (Odoo does not downgrade). Odoo.sh has no equivalent: it leaves this to a manual `git revert`.

**The gap:** an update that installed or upgraded modules, or that damaged data, can only be undone today by
restoring its pre-update backup from Backups and pushing the old code separately.

**Suggested design:** a second choice in the same dialog, **Code and data**:

1. Show what is lost: "Data written since <time> (<N> minutes) will be lost"; type the project name to confirm.
2. Take a safety backup of the current state ("Before rollback") so the rollback itself can be undone.
3. Maintenance page; restore the update's pre-update backup (`project-backups.mjs` restore path).
4. Deploy the previous revision's saved pod template (`state.previous` in the build record) and add the same
   rollback commit on GitHub so Git matches what runs.
5. HTTP readiness check; remove maintenance. On failure follow the build pipeline's recovery path: return to
   the safety backup, or keep maintenance with `recovery_required`.

Guards: the Production lock (`project-locks.mjs` `envScope`), latest successful update only, its pre-update
backup must exist and have finished, recorded in History with who did it.

**To decide before building:** whether to allow it for SaaS subscriptions (the platform owner only), how long
after an update it is offered (pre-update backups follow the backup retention), and whether to notify project
members when Production data is rolled back.
