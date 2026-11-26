# Future platform enhancements

A place for suggestions that are agreed in principle but not built yet. Each entry says what it is, why it
matters, a sketch of the design and what must be decided before building it. When an entry is built, move it
to the checkpoint (`docs/CHECKPOINT.md`) and delete it here. Items 2-8 came from comparing the platform with
an Odoo.sh environment and workflow reference (Odoo 19.0 baseline) on 2026-11-26.

To add a suggestion, append a section with the same headings. Keep it short; link to the code it would touch.

## 1. Production rollback: "Code and data"

**Status:** suggested 2026-11-26 by the owner. The code-only rollback was built first (see below).

**What exists now (code only):** on the newest successful Production build, project Admins can select
**Roll back…** (`apps/portal/chart/app/project-rollback.mjs`, `apps/ui/src/project-rollback.ts`). The portal
adds a commit on the Production branch with the files of the revision that served before that update; the
commit then runs the normal pipeline (checks, pre-update backup, zero-downtime rollout). Data is kept. It is
refused when the update installed or upgraded modules, because older module code must not run on an upgraded
database (Odoo does not downgrade). Odoo.sh has no equivalent: it leaves this to a manual `git revert`.

**The gap:** an update that installed or upgraded modules, or that damaged data, can only be undone today by
downloading its *Before update* backup from Backups, bringing it back with **Import Database**, and pushing the
old code separately. See also "One-click Restore of a listed backup" below.

**Suggested design:** a second choice in the same dialog, **Code and data**:

1. Show what is lost: "Data written since <time> (<N> minutes) will be lost"; type the project name to confirm.
2. Take a safety backup of the current state ("Before rollback") so the rollback itself can be undone.
3. Maintenance page; restore the update's pre-update backup (today's Import Database path in `project-imports.mjs`:
   isolated validation, safety backup, rollback on failure).
4. Deploy the previous revision's saved pod template (`state.previous` in the build record) and add the same
   rollback commit on GitHub so Git matches what runs.
5. HTTP readiness check; remove maintenance. On failure follow the build pipeline's recovery path: return to
   the safety backup, or keep maintenance with `recovery_required`.

Guards: the Production lock (`project-locks.mjs` `envScope`), latest successful update only, its pre-update
backup must exist and have finished, recorded in History with who did it.

**To decide before building:** whether to allow it for SaaS subscriptions (the platform owner only), how long
after an update it is offered (pre-update backups follow the backup retention), and whether to notify project
members when Production data is rolled back.

## 2. One-click Restore of a listed backup

**Status:** suggested 2026-11-26 (Odoo.sh comparison, gap 1).

**Today:** the Backups tab offers Create Backup, Download and Import Database. Bringing a backup back means
downloading the ZIP and uploading it again with Import Database (or Upload via SSH). Odoo.sh restores from its list.

**Sketch:** a **Restore…** action on each completed Production backup row (Admins). It reuses the Import Database
pipeline (`project-imports.mjs`: isolated validation, safety backup, apply, readiness, rollback on failure) with
the archive read straight from backup storage instead of an upload. The dialog states the data-loss window
("data written since <backup time> is lost") and asks for the project name.

**To decide:** whether restoring also returns the code to the revision recorded in the backup, or keeps the
current code and warns when the backup's module versions differ.

## 3. Restore a Production backup into a Staging environment

**Status:** suggested 2026-11-26 (gap 2; Odoo.sh reference 9.2 step 4: "Restore the selected backup into staging first").

**Today:** **Rebuild with fresh data** copies the *current* Production database only.

**Sketch:** on a Staging branch, **Load a Production backup…** picks a listed backup, loads it into that Staging
database, neutralizes it as for a fresh copy, and builds the Staging code on it. It checks a recovery point
before touching Production, and lets Staging reproduce a past state.

**To decide:** who may use it (backups hold Production data), and whether it counts against backup download limits.

## 4. Running Development environments

**Status:** suggested 2026-11-26 (gap 3).

**Today:** Development builds are checks only (fresh database, demo data, tests); there is nothing to open.
Odoo.sh keeps a Development database for about three days, which you can connect to.

**Sketch:** an opt-in **Keep running** per Development branch: after passing checks, keep the check database
behind a short-lived environment (small fixed size, demo data, mail blocked), stopped and deleted after N days
or on the next push. It counts against cluster capacity like Staging (`staging-capacity.mjs`).

**To decide:** limits per project, size, lifetime and whether it is part of the subscription.

## 5. Mail catcher for Staging and Development

**Status:** suggested 2026-11-26 (gap 4).

**Today:** neutralization blocks outgoing mail; nobody can read what would have been sent.

**Sketch:** an SMTP catcher (for example Mailpit) per project namespace; neutralized databases get it as their
outgoing server, and the portal shows a **Mails** tab for Staging/Development. Never connected to Production.

**To decide:** retention of caught mail (it may hold Production-derived personal data) and access rights.

## 6. Optional approval before Production deploys

**Status:** suggested 2026-11-26 (gap 5; Odoo.sh reference 13 `awaiting_approval`).

**Today:** anyone with GitHub write access can push to the Production branch; it deploys after checks. Portal
merges into Production need a project Admin.

**Sketch:** a project setting **Require approval for Production**. Production builds stop after checks in a new
`awaiting_approval` phase; a project Admin approves or rejects in Builds (recorded with who and when). A newer
commit supersedes a waiting one. Alternatively, document GitHub branch protection for the Production branch.

**To decide:** default (off), whether approval expires, and how it interacts with the code-only rollback commit.

## 7. Business smoke tests after a Production deploy

**Status:** suggested 2026-11-26 (gap 6; Odoo.sh reference 5.3).

**Today:** the readiness check confirms Odoo serves `/web/login`; business defects pass it.

**Sketch:** an optional list in Branch Settings: URLs that must answer 200, and/or a test user that must be able
to sign in. Run after the readiness check; a failure rolls back like a failed readiness check (code-only
updates) or marks the build "deployed with failing smoke tests" with the rollback action highlighted.

**To decide:** where test credentials are stored (a Kubernetes Secret, never the record), and timeouts.

## 8. Manual backups for Staging

**Status:** suggested 2026-11-26 (gap 7).

**Today:** the Backups tab, and Create Backup, are Production only. Odoo.sh allows manual Staging backups.

**Sketch:** show Backups for Staging environments with Create Backup and Download only (no daily schedule),
kept 7 days like other manual backups, labelled with the Staging branch.

**To decide:** storage quota (Staging data is Production-derived), and whether Import Database is allowed on Staging.
