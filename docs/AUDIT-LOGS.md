# Project Audit Logs

**Project → Audit Logs** lists who did what, when and where in one project, like Odoo.sh's Audit Logs menu.
Built 2026-11-26. Code: `apps/portal/chart/app/project-audit.mjs` (store, action list, CSV),
`apps/portal/chart/app/github.mjs` (recorder around the project API, the `/api/project-audit` routes),
`apps/portal/chart/app/project-shell.mjs` (shell sessions), `apps/ui/src/AuditLogs.tsx` (page).

## Decisions (owner, 2026-11-26)

| Question | Decision |
|---|---|
| Storage | Platform PostgreSQL (`platform` database, `portal_catalog.audit_log`), backed up with the platform database |
| Retention | **90 days**: the page shows the last 30 days; Admins download all 90 days as CSV |
| Who sees what | Project Admins and the platform owner: the whole project. Developers: only their own entries |
| Refused attempts | **Recorded**, with result `refused` and the reason the portal gave |
| Backfill | **None**: the log starts on the day it is deployed |

## What is recorded

Each row: date (UTC), GitHub user (login and immutable id), stage (Production, Staging + branch, Development + branch,
or Project for project-wide changes), action, result (done / refused / failed) and a short detail.

| Area | Actions |
|---|---|
| Access | Connect, Connect as (Odoo user id), Open shell, Close shell (reason and duration), Open logs (once per 10 minutes per person and log) |
| Code | Merge, Roll back, Retry build, Rebuild, Rebuild with fresh data (Staging), Delete branch |
| Environments | Create Staging, Delete Staging, Resume Staging, Create project, Rename project, Delete project |
| Data | Create backup, Download backup, Restore backup, Import backup, Load imported backup, SFTP import |
| Settings | Change Production settings, Change Development settings, Change size, Grow disk, Change Production runtime, Change SSH access, Apply subscription code, Add / Change / Remove collaborator |

Never recorded: passwords, tokens, subscription codes, SSH keys, request bodies, Odoo data. Details come from an
allow-list per action (`auditAction`). Reads (lists, previews, the Audit Logs page itself) are not actions. Requests
from people who are not members of the project, and requests for unknown projects, leave no row. A failure to write
the log never blocks the action; it is reported in the portal container log as `Audit log: …`.

Not in the project log: portal sign-in (not tied to a project), SaaS subscription shells (platform owner only, not a
project) and pushes made directly on GitHub (shown in Builds with the commit author).

## Installing

Apply the table once on the platform database primary (idempotent):

```bash
kubectl -n hmlab-platform exec -i platform-db-2 -c postgres -- psql -d platform < scripts/audit-log.psql
```

Until the table exists, nothing is recorded and the page shows "Audit Logs are not set up yet."

The CSV starts with a UTF-8 byte-order mark so Excel shows Arabic names, and cells starting with `= + - @` are
prefixed with an apostrophe so they never run as formulas.
