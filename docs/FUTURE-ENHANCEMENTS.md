# Future platform enhancements

A place for suggestions that are agreed in principle but not built yet. Each entry says what it is, why it
matters, a sketch of the design and what must be decided before building it. When an entry is built, move it
to the checkpoint (`docs/CHECKPOINT.md`) and delete it here (built on 2026-11-26: the Audit Logs page, `docs/AUDIT-LOGS.md`, and the Production rollback "Code and data"; on 2026-11-29: the CPU split by HTTP and cron workers, Monitor → CPU; see the checkpoint). Items 1-4 came from comparing the platform with
an Odoo.sh environment and workflow reference (Odoo 19.0 baseline) on 2026-11-26.

To add a suggestion, append a section with the same headings. Keep it short; link to the code it would touch.

## 1. Running Development environments

**Status:** suggested 2026-11-26 (gap 3).

**Today:** Development builds are checks only (fresh database, demo data, tests); there is nothing to open.
Odoo.sh keeps a Development database for about three days, which you can connect to.

**Sketch:** an opt-in **Keep running** per Development branch: after passing checks, keep the check database
behind a short-lived environment (small fixed size, demo data, mail blocked), stopped and deleted after N days
or on the next push. It counts against cluster capacity like Staging (`staging-capacity.mjs`).

**To decide:** limits per project, size, lifetime and whether it is part of the subscription.

## 2. Mail catcher for Development

**Status:** Staging part built 2026-11-26 (Mails tab, `staging-mails.mjs`: reads the neutralized database's own mail
queue, no SMTP service). Development follows item 1: once a Development branch can keep running, its Mails tab uses
the same reader. Chosen over an SMTP catcher (Mailpit), which would need a new service, a tenant egress change,
storage and a proxy; it would also catch the rare mail that bypasses Odoo's queue.

**To decide:** nothing new; Development inherits Staging's rules (visible until the database is replaced; Admins and
that branch's Developers).

## 3. Optional approval before Production deploys

**Status:** suggested 2026-11-26 (gap 5; Odoo.sh reference 13 `awaiting_approval`).

**Today:** anyone with GitHub write access can push to the Production branch; it deploys after checks. Portal
merges into Production need a project Admin.

**Sketch:** a project setting **Require approval for Production**. Production builds stop after checks in a new
`awaiting_approval` phase; a project Admin approves or rejects in Builds (recorded with who and when). A newer
commit supersedes a waiting one. Alternatively, document GitHub branch protection for the Production branch.

**To decide:** default (off), whether approval expires, and how it interacts with the code-only rollback commit.

## 4. Business smoke tests after a Production deploy

**Status:** suggested 2026-11-26 (gap 6; Odoo.sh reference 5.3).

**Today:** the readiness check confirms Odoo serves `/web/login`; business defects pass it.

**Sketch:** an optional list in Branch Settings: URLs that must answer 200, and/or a test user that must be able
to sign in. Run after the readiness check; a failure rolls back like a failed readiness check (code-only
updates) or marks the build "deployed with failing smoke tests" with the rollback action highlighted.

**To decide:** where test credentials are stored (a Kubernetes Secret, never the record), and timeouts.

**Platform side started 2026-11-30:** every `platform-setup` deploy now runs a smoke test on the test project
`build-e2e-test` (branches, history, Staging start) and rolls back on failure ([PORTAL-SMOKE-TESTS.md](PORTAL-SMOKE-TESTS.md)).
The customer-facing list in Branch Settings above is still open.
