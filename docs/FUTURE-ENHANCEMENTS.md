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

**Status:** suggested 2026-11-26 (gap 3).

**Today:** Development builds are checks only (fresh database, demo data, tests); there is nothing to open.
Odoo.sh keeps a Development database for about three days, which you can connect to.

**Sketch:** an opt-in **Keep running** per Development branch: after passing checks, keep the check database
behind a short-lived environment (small fixed size, demo data, mail blocked), stopped and deleted after N days
or on the next push. It counts against cluster capacity like Staging (`staging-capacity.mjs`).

**To decide:** limits per project, size, lifetime and whether it is part of the subscription.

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

## 6. Audit Logs page

**Status:** suggested 2026-11-26 by the owner, from Odoo.sh's **Audit Logs** menu (one list per project: date
(UTC), user, stage, action, extra information; filter and sort; the last 30 days on screen, up to one year as XLS or
CSV for project administrators).

**Today:** the portal's **Audit Logs** menu is shown as unavailable. What happened is scattered: Shell sessions are
recorded as their own records (`project-shell.mjs`); Connect as is written only to the portal's container log
(`github.mjs`, "Connect as: …"), which rolls over; merges and rollbacks carry `Merged-by:` / `Rolled-back-by:` in the
commit; builds, imports, restores and backups have their own records with times but not always the person who
started them.

**Sketch:** one append-only audit store per project, written by the portal at the moment of each action: date (UTC),
GitHub user, environment (Production, Staging name, Development branch), action and a short detail. Actions:
Connect as (which Odoo user), Shell opened and closed, Open database logs, merge, roll back, rebuild with fresh
data, create and delete Staging, create, download and restore backups, import and load a Production backup,
settings and collaborator changes, sign-in. An **Audit Logs** page for project Admins (Developers see nothing, or
only their own Staging) with filter, sort, paging over 30 days, and an XLS/CSV download covering one year. Stored in
the platform's PostgreSQL (not ConfigMaps, which do not scale to a year of rows), never containing passwords,
tokens or Odoo data.

**To decide:** where it is stored and how it is backed up; retention (one year, as Odoo.sh); whether Developers see
their own entries; whether failed attempts (refused merges, denied Connect as) are logged; whether to backfill
from existing records.

## 7. CPU split by HTTP and cron workers (Monitor → System)

**Status:** pending, owner decision 2026-11-26 (from Odoo.sh's System CPU chart: Other, Cron Worker, HTTP Workers,
Postgresql).

**Today:** Monitor → System → CPU shows Odoo and PostgreSQL as a share of the environment's CPU limit
(`platform-setup` 311). Kubernetes measures CPU per container, and Odoo's main process, its prefork HTTP and cron
workers and the gevent worker all run in one container with the same command line, so the platform cannot tell
them apart from outside.

**Sketch:** the platform's Odoo module (which already exports the `hmlab_odoo_*` metrics) counts CPU time per worker
type: each prefork worker knows whether it is `WorkerHTTP` or `WorkerCron`, and the main and gevent processes are
"Other". A counter such as `hmlab_odoo_cpu_seconds_total{worker="http|cron|other"}` (from `resource.getrusage` or
`/proc/self/stat`, added at each request or cron run and on a timer) feeds a stacked CPU chart: Other, Cron Worker,
HTTP Workers, PostgreSQL. Alternative: run cron in its own container (`--no-http` with cron threads, HTTP with
`--max-cron-threads=0`), which gives the split from container metrics but changes how environments run.

**To decide:** in-module counters or a separate cron container; Odoo 10 support (older worker classes); how
threaded (non-prefork) environments are labelled.
