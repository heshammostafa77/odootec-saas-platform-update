# Future platform enhancements

A place for suggestions that are agreed in principle but not built yet. Each entry says what it is, why it
matters, a sketch of the design and what must be decided before building it. When an entry is built, move it
to the checkpoint (`docs/CHECKPOINT.md`) and delete it here. Items 2-5 came from comparing the platform with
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

**The gap:** an update that installed or upgraded modules, or that damaged data, takes two separate steps
today: **Restore…** its *Before update* backup in Backups (built 2026-11-26), then push or roll back the old code.

**Suggested design:** a second choice in the same dialog, **Code and data**:

1. Show what is lost: "Data written since <time> (<N> minutes) will be lost"; type the project name to confirm.
2. Take a safety backup of the current state ("Before rollback") so the rollback itself can be undone.
3. Maintenance page; restore the update's pre-update backup (the Restore path in `project-imports.mjs` `restoreBackup`:
   isolated check, safety backup, rollback on failure).
4. Deploy the previous revision's saved pod template (`state.previous` in the build record) and add the same
   rollback commit on GitHub so Git matches what runs.
5. HTTP readiness check; remove maintenance. On failure follow the build pipeline's recovery path: return to
   the safety backup, or keep maintenance with `recovery_required`.

Guards: the Production lock (`project-locks.mjs` `envScope`), latest successful update only, its pre-update
backup must exist and have finished, recorded in History with who did it.

**To decide before building:** whether to allow it for SaaS subscriptions (the platform owner only), how long
after an update it is offered (pre-update backups follow the backup retention), and whether to notify project
members when Production data is rolled back.

## 2. Running Development environments

**Status:** design agreed 2026-11-26 with the owner; not built. Odoo.sh keeps every Development build's database for
about three days; today our Development builds only run checks.

**Decisions (owner, 2026-11-26):**
- **Opt-in per branch:** a **Keep running** switch per Development branch (Branch Settings). Other branches stay
  checks-only.
- **Lifetime:** each push rebuilds it fresh (new database, demo data per the project's Development settings) and
  restarts a **3-day** clock; then the environment is deleted automatically (the branch stays, the switch turns off).
- **Limit:** the subscription's existing Development limit (`projectLimits(data).development`, default 2, 0–10),
  plus the cluster capacity check used for Staging (`staging-capacity.mjs` admission).
- **Size:** small fixed: one Odoo process (no workers), 1 GiB memory, 2 GiB database volume, no backups, no daily
  schedule, neutralized like Staging (mail caught by the Mails tab).

**Implementation plan (separate PRs, each deployable on its own):**
1. **Data model and provisioning.** Record field `developmentEnvironments` (JSON: branch, name
   `<project>-dev-<sha12(branch)>`, host, configured, createdAt, expiresAt). A pilot built like `stagingPilot`
   (`kind:'development'`). Turning the switch on: limit and capacity admission, reserve, `provisionProject` with the
   small size, DNS. Turning it off or expiry: `deleteEnvironment` + remove the entry. Branch delete removes it too.
2. **Builds.** `resolveEnvironment` returns the running Development pilot for a switched-on branch, so its push
   builds and deploys it like Staging, with three differences: the check runs on an empty database
   (`emptyDatabase`), demo data follows the Development setting, and the upgrade job first resets the environment's
   database (new `BUILD_RESET_DATABASE` in `build-runner.py` / `build-runner-10.py`: drop and recreate `odoo`, then
   install). No pre-update or rollback backup (nothing to keep). Each successful build moves `expiresAt` to +3 days.
   Production and Staging paths must stay byte-for-byte unchanged; the existing builds tests guard that.
3. **Expiry controller.** A reconcile loop (like the backup scheduler) deletes environments past `expiresAt` and
   records it in History.
4. **UI.** Branch Settings switch with the limit and expiry shown; the branch list marks running Development
   branches; Connect, Logs and Mails (item 3) enabled for them; developer access as for their Staging.

**To decide while building:** whether Connect is offered to Developers on their own Development environments (Staging
already allows it), and whether an expired environment's last build stays listed.

## 3. Mail catcher for Development

**Status:** Staging part built 2026-11-26 (Mails tab, `staging-mails.mjs`: reads the neutralized database's own mail
queue, no SMTP service). Development follows item 2: once a Development branch can keep running, its Mails tab uses
the same reader. Chosen over an SMTP catcher (Mailpit), which would need a new service, a tenant egress change,
storage and a proxy; it would also catch the rare mail that bypasses Odoo's queue.

**To decide:** nothing new; Development inherits Staging's rules (visible until the database is replaced; Admins and
that branch's Developers).

## 4. Optional approval before Production deploys

**Status:** suggested 2026-11-26 (gap 5; Odoo.sh reference 13 `awaiting_approval`).

**Today:** anyone with GitHub write access can push to the Production branch; it deploys after checks. Portal
merges into Production need a project Admin.

**Sketch:** a project setting **Require approval for Production**. Production builds stop after checks in a new
`awaiting_approval` phase; a project Admin approves or rejects in Builds (recorded with who and when). A newer
commit supersedes a waiting one. Alternatively, document GitHub branch protection for the Production branch.

**To decide:** default (off), whether approval expires, and how it interacts with the code-only rollback commit.

## 5. Business smoke tests after a Production deploy

**Status:** suggested 2026-11-26 (gap 6; Odoo.sh reference 5.3).

**Today:** the readiness check confirms Odoo serves `/web/login`; business defects pass it.

**Sketch:** an optional list in Branch Settings: URLs that must answer 200, and/or a test user that must be able
to sign in. Run after the readiness check; a failure rolls back like a failed readiness check (code-only
updates) or marks the build "deployed with failing smoke tests" with the rollback action highlighted.

**To decide:** where test credentials are stored (a Kubernetes Secret, never the record), and timeouts.
