# 05 Data model

[Index](00-index.md) · [Tenant lifecycle](04-tenant-lifecycle.md)

## Store PostgreSQL

**[code]** The schema is applied in a transaction protected by an advisory transaction lock. The checked-in migration adds columns and replaces lifecycle constraints as needed. Evidence — `3579f14:store/db/schema.psql`, `3579f14:store/server/migrate.mjs`.

| Entity | Fields, relationships and invariants |
| --- | --- |
| `accounts` | **[code]** UUID primary key, unique email, company, password hash, customer/admin role, nullable full name and Odoo subdomain. Evidence — `3579f14:store/db/schema.psql`, `store/server/app.mjs`. |
| `sessions` | **[code]** Token-hash primary key, account FK with cascade on deletion, 12-hour schema default expiry. Evidence — `3579f14:store/db/schema.psql`, `store/server/app.mjs`. |
| `password_resets` | **[code]** Token-hash primary key, cascading account FK, 30-minute schema default expiry. Reset validity is checked before sending reset mail. Evidence — `3579f14:store/db/schema.psql`, `store/server/jobs.mjs`. |
| `subscriptions` | **[code]** UUID key, owner, solution, term, seats, status, request/review timestamps and reviewer, template, unique provider instance ID, instance URL and Ready timestamp. Solutions are construction/property/fund; terms 1/3/6/12/24; seats 1–1000. The six lifecycle statuses are review, declined, provisioning, ready, failed, retired. Company and address can be tracked on the subscription. A partial unique index reserves non-null subdomains in provisioning, ready and failed states. Restore fields track a distinct source subscription FK, backup ID and monthly USD cents. Evidence — `3579f14:store/db/schema.psql`, `store/server/app.mjs`. |
| `jobs` | **[code]** UUID, kind, unique dedupe key, JSONB payload, scheduling/lease timestamps, lease token, attempts, completion and error. Kinds are provision, received, ready, reset and retirement. Worker locks the due job with `SKIP LOCKED` and changes its result only with the current lease token. Evidence — `3579f14:store/db/schema.psql`, `store/server/jobs.mjs`. |

## Portal PostgreSQL and Kubernetes records

| Entity | Fields and behavior |
| --- | --- |
| `portal_catalog.records` | **[code]** Name primary key, unique UUID, monotonic sequence-backed revision and JSONB object. Names are the activation-code registry or validated project names that agree with the embedded project name. The migration backfills IDs from shadow records. The application maps row name, UID, revision and data back into a Kubernetes-like record interface. Evidence — `c59af69:scripts/platform-catalog-init.psql`, `chart/app/project-catalog.mjs`, `scripts/platform-catalog-backfill.py`. |
| Project record data | **[code]** JSONB carries project identity, repository/branches, placement and lifecycle state; managed records also carry order binding, phase and retirement evidence. The row does not provide a fixed SQL column for each JSON field. Evidence — `c59af69:chart/app/server.mjs`, `chart/app/project-catalog.mjs`, `chart/app/saas-retirement.mjs`, `chart/app/branch-delete.mjs`. |
| `saas_package_projects` and `saas_package_repositories` | **[code]** Both are keyed by the three package codes and track a revision UUID. Project mappings reference a project UID with cascade; repository mappings hold an optional source JSON object validated by the application. Evidence — `c59af69:scripts/saas-package-projects.psql`, `chart/app/saas-packages.mjs`. |
| `saas_subscription_projects` | **[code]** Subscription UUID primary key with a unique project UID FK and cascade on project deletion. There is no cross-database Store FK. The app role has read access. Evidence — `c59af69:scripts/saas-subscription-projects.psql`, `chart/app/saas-subscriptions.mjs`. |
| `saas_subscription_viewers` | **[code]** Positive GitHub numeric ID primary key and login text; controls Store-report viewer access. Evidence — `c59af69:scripts/saas-subscription-viewers.psql`, `chart/app/saas-subscriptions.mjs`, `chart/app/server.mjs`. |
| `project_creators` | **[code]** GitHub numeric ID primary key, login, `max_projects` (1–20, default 3), `granted_by`, `granted_at`; GitHub users the owner allows to create projects (new repositories only, one subscription code each, Admin of what they create). Missing table means no creators. Evidence — `scripts/project-creators.psql`, `chart/app/project-creators.mjs`, `chart/app/github.mjs`. |
| Self-service trials | **[code]** With `github.selfService.enabled`, every GitHub account without a grant is a creator with `selfService.maxProjects`. A new repository without a code is a free trial: the portal derives a `SUB-` code (HMAC of the project key, GitHub ID and name) and reserves it in `subscription-activation-codes` with `trialDays` (1–7) terms; `trials-<githubId>` lists the account's trial names (`trialProjects` ever, a retired name is never reopened). Project records carry `trial: 'true'`; `maxTrials` caps running trials. Off by default. Evidence — `chart/app/project-creators.mjs` (`selfServiceSettings`), `chart/app/subscriptions.mjs` (`reserveTrial`), `chart/app/github.mjs`, `tests/project-access.test.mjs`. |
| Build and import records | **[code]** Individual Kubernetes ConfigMaps store JSON state under `data.state`, identified by build/import labels; updates use resource versions. Additional immutable build source/runner maps and Jobs are tied to operation IDs. Evidence — `c59af69:chart/app/builds.mjs`, `chart/app/project-imports.mjs`. |
| Backup state | **[code]** Job/CronJob status tracks execution; private object storage holds archives and their metadata. Safety snapshots use per-environment rollback storage referenced in builds. Evidence — `c59af69:chart/app/project-backups.mjs`, `chart/app/backup-worker.py`, `chart/app/backup-s3.mjs`, `chart/app/builds.mjs`. |

## Per-environment Odoo database

- **[code]** Core Odoo models are defined by the Odoo image and installed addons. The HMLAB shared-state module sets `ir_attachment.location=db` and extends `ir.attachment` streaming for database-backed assets. Evidence — `c59af69:chart/modules/hmlab_shared_state/__init__.py`, `attachment.py`, and `chart/app/odoo-releases.mjs`.
- **[code]** `hmlab_http_session` stores session ID as primary key, JSONB payload and last update, with a prefix-based ID index. `hmlab_connect_ticket` stores consumed nonce primary keys and expiry for replay handling. Evidence — `c59af69:chart/modules/hmlab_shared_state/__init__.py`, `session_store.py`, `connect.py`, `ticket.py`.
- **[cluster]** The live cluster has separate CNPG clusters for Portal, Store and each of 12 project environments. Evidence — [CNPG inventory command](01-system-overview.md#k3-databases-and-storage).

## Unverified

- **[assumed]** Live PostgreSQL catalog contents, migration parity, project-record JSON variants and custom addon schemas were not queried. The schema statements describe checked-in migrations and application access. Evidence — `3579f14:store/db/schema.psql`, `c59af69:scripts/platform-catalog-init.psql`, `chart/app/project-catalog.mjs`, and the metadata-only CNPG command above.
