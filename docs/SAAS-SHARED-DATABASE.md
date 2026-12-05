# Shared PostgreSQL for managed SaaS clients

Status: plan approved by Hesham on 2026-12-05 (cap of 25 clients per server, move the 4 existing clients after a
test client passes, automatic move to an own database on a plan upgrade above 15 users or to Dedicated hosting).
Plan: https://claude.ai/artifact/M91xoY4o4DHnt8kZn3NDkb. Built in steps; nothing is applied until Hesham approves
each step. Git Projects, Dedicated hosting and clients on Odoo 18 or 19 keep their own database.

It follows the shared demo database (`docs/demos-portal/SHARED-DATABASE.md`), with Production settings.

## Phase 0 measurements (2026-12-05, read-only, 7 days)

| Client | Environment | Database size | PostgreSQL memory avg / max | CPU avg | Max connections |
| --- | --- | --- | --- | --- | --- |
| kfc | Production | 65 MB | 114 / 127 MiB | 14m | 4 |
| kfc | Staging | 62 MB | 74 / 87 MiB | 14m | 2 |
| zara | Production | 60 MB | 111 / 121 MiB | 14m | 4 |
| client-1 | Production | 61 MB | 113 / 154 MiB | 13m | 3 |
| clent-2 | Production | 61 MB | 113 / 170 MiB | 13m | 4 |

All run Odoo 20.0 Enterprise and PostgreSQL 18.6, one instance each, on k8s-w01, booking 150m CPU and 1 GiB each
(Staging 50m / 256 MiB). None uses Barman: each has a nightly `<project>-daily` CronJob that writes to its
`-build-backups` volume. CNPG 1.30.1, Barman Cloud plugin 0.15.1. Raw outputs: `~/claude_folder/saas-shared-db-phase0/`
on Hesham's Mac.

## Servers (PR 1: `providers/hmlab/manifests/saas/shared-databases.yaml`)

| | saas-db-1 (Production) | saas-staging-db-1 (Staging) |
| --- | --- | --- |
| Instances | 2, on different workers, synchronous `preferred` | 1 |
| Clients | up to 25 (`hmlab.io/client-cap`) | up to 40 |
| Memory booked / limit per instance | 1.5 / 2 GiB, grown by the portal at 80% (later PR) | 512 MiB / 1 GiB |
| CPU booked / limit per instance | 250m / 4 | 100m / 2 |
| Disk | 15 GiB data + 5 GiB WAL, growable `hmlab-lvm` | 10 GiB |
| Backups | Barman WAL archive + nightly base backup (23:30 UTC = 01:30 Cairo) to `s3://hmlab-postgres/saas-shared-db`, 30 days | none (rebuilt from Production) |

The servers live in `hmlab-projects`, next to the clients' Odoo pods, because CloudNativePG reads each managed
role's password from a Secret in the Cluster's namespace, and Odoo reads the same Secret (`<project>-shared-db`).

Isolation, as on demos: `pg_hba` lets a login open only the database with its own name (`saas_<project>`) and
`postgres` (Odoo's start-up check), and rejects the rest; no superuser access; each login is a CNPG managed role
without createdb, createrole, replication or bypassrls. Only pods the portal labels
`hmlab.io/shared-database: <server>` reach port 5432 (network policy). Odoo 20 keeps its bus and cron notifications in
its own database (`PGDATABASE_SYSTEM`); that is why Odoo 18 and 19 clients stay on their own cluster.

Per-client limits (set on the login by the portal, later PR): 24 connections on the login and database, Odoo
`db_maxconn` 16, `statement_timeout` 5 minutes (backup, restore, upgrade and move jobs set 0 for their session),
`work_mem` 8 MB, `temp_file_limit` 2 GB. Server-wide: `idle_in_transaction_session_timeout` 10 minutes,
`max_connections` 600 (25 x 24).

## Alerts (PrometheusRule `saas-shared-db`)

| Alert | Fires when |
| --- | --- |
| HMLABSaasClientDatabaseLarge | a client database is over 15 GiB for 1 hour |
| HMLABSaasClientOutgrewShared | a client database is over 20 GiB for 1 hour (move it to its own database) |
| HMLABSaasClientConnectionsHigh | a client uses over 20 connections for 15 minutes |
| HMLABSaasClientHeavyLoad | a client takes over 30% of a server's query time for 1 hour (`pg_stat_statements`, custom metric `cnpg_saas_db_statements_exec_seconds`) |
| HMLABSaasSharedDatabaseMemoryHigh | an instance is over 90% of its memory request for 30 minutes |
| HMLABSaasSharedDatabaseDiskHigh | a data or WAL volume is over 75% full |
| HMLABSaasSharedDatabaseNoStandby | a Production server has no streaming standby for 15 minutes |
| HMLABSaasSharedDatabaseWalArchiveFailing | WAL archiving to RustFS fails for 15 minutes |
| HMLABSaasSharedDatabaseBackupMissing | no base backup in 26 hours |

## Creating the servers (each step needs Hesham's approval)

1. `python3 providers/hmlab/rustfs/scoped_keys.py apply hmlab-projects/saas-shared-db-rustfs` with the RustFS admin
   key in the environment (see the script). It creates the Secret `saas-shared-db-rustfs` with a key that reaches only
   `saas-shared-db/`; it does not touch other Secrets.
2. `kubectl apply -f providers/hmlab/manifests/saas/shared-databases.yaml` (first creation only). Wait for
   `saas-db-1` 2/2 and `saas-staging-db-1` 1/1 ready, the first base backup completed, WAL archiving working
   (`kubectl get cluster saas-db-1 -n hmlab-projects -o jsonpath='{.status.conditions}'`) and the retention check
   clean in the plugin log.
3. No client uses the servers until the portal code (later PRs) is deployed and turned on.

Never `kubectl apply` a Cluster document again once a client exists: its `managed.roles: []` would remove the client
logins. Patch only the fields that change and keep the file in step. Apply the other documents on their own.

Rollback before any client: `kubectl delete -f` the file (removes both servers, their policies, alerts and
ScheduledBackup), then delete the `saas-shared-db/` prefix in RustFS if wanted.

## Restoring one client from Barman

The client's daily logical backup stays the first choice for one client. To restore one client to a point in time:

1. Create a temporary Cluster `saas-db-1-restore` in `hmlab-projects` with `bootstrap.recovery` from the
   `saas-shared-db-rustfs` ObjectStore (`serverName: saas-db-1`, `recoveryTarget.targetTime`), one instance,
   `enableSuperuserAccess: false`, and no WAL archiver (so it does not write into the live server's archive).
2. Once it is ready, `pg_dump -Fc` the client's database from it, and restore that dump with the portal's normal
   restore path (it stops Odoo, restores and starts Odoo).
3. Delete the temporary Cluster and its volume.

This runbook is tested once during the HMLAB rollout (phase 3).

## Placement, cap and new servers (PR 2: `apps/portal/chart/app/saas-shared-database.mjs`)

Setting `github.saasSharedDatabase` (HMLAB: `{enabled: true, cap: 25, stagingCap: 40, reserve: 3, maxServers: 10}`).

- The live cluster is the catalog. A server is a Cluster labelled `hmlab.io/shared-database=saas` with a kind label;
  its clients are the CloudNativePG `Database` objects whose `spec.cluster.name` is that server (not `ensure: absent`).
  A server's own cap is its `hmlab.io/client-cap` annotation (20 to 30; Staging 10 to 60), else the setting.
- State: `draining` (annotation `hmlab.io/client-state: draining`, set by hand), `full` (at its cap, or its fullest
  data or WAL volume at 70% or more, from Prometheus), otherwise `open`.
- A new client goes to the open, healthy server of its kind with the fewest clients (then the oldest). With none,
  placement fails with "a new one is starting, retry" and the next server is created.
- Every 5 minutes the portal checks each kind: when the open healthy servers have 3 or fewer places left, it creates
  the next server (`saas-db-N`, `saas-staging-db-N`) as a copy of the newest healthy one: its NetworkPolicy (names
  replaced), the Cluster (no client logins, no status) and, for Production, its nightly ScheduledBackup. Only one is
  created at a time (a server still starting counts), up to `maxServers` per kind. `autoCreate: false` leaves it to
  an administrator; the portal log then says a server is needed.
- `GET /api/internal/managed-saas/shared-databases` (managed token) returns the servers, their clients, free places,
  state and health, and the capacity plan per kind, for Store Admin (the Store page comes with PR 6).
- RBAC (only with the setting on): list Databases, get and create ScheduledBackups. A new server copies the
  template's memory as it is then (after any growth).

Deploy: platform-setup only (no new terminal-assets module). With the setting on and fewer than 22 clients nothing is
created; the controller only reads.

## New clients on a shared server (PR 3)

Switch: `github.saasSharedDatabase.provisionNew` (default `false`). Turn it on for one test client first, then leave
it on. With it off nothing changes for new clients. LIVE on HMLAB since 2026-12-05 (platform-setup 388); test client
client-3 (`saas-d6ba33f23980410e9dfd55724`) passed: database and login on saas-db-1, no own cluster, site up.

- At order time (`reserveManagedProject`) a new Odoo 20+ client that is not a restore gets the server from
  `placement('production')` and stores it as `sharedDatabase` on its project record. With no room the order answers
  503 with "a new one is starting, retry". Odoo 18/19, restores and Dedicated keep their own cluster.
- Provisioning (`project-workload.mjs`, shared with demos, `shared-database.mjs`): Secret `<env>-shared-db`, a managed
  login and a `Database` both named after the environment with `_` (`saas_<id>`), connection limit 24, label
  `hmlab.io/shared-database=<server>` on the Database, and NetworkPolicy `<env>-shared-db-access` that admits only
  the client's own pods (`hmlab.io/project`) and jobs (`hmlab.io/job-database`) to the server on 5432. Odoo gets
  `HOST=<server>-rw`, `USER`/`HMLAB_DATABASE=saas_<id>` and `PGDATABASE_SYSTEM` (Odoo 20). The order waits for the
  Database to be applied before the first build.
- Everything that used `<env>-db-rw` / `odoo` now follows the client's target: daily and manual backups
  (`project-backups.mjs`, backups record `database: saas_<id>`; old `odoo` backups stay restorable), imports and
  restores (`project-imports.mjs`, `import-worker.py`), the fresh Staging copy (`builds.mjs` reads Production's
  Odoo env), the Staging fork import (`project-workload.mjs`) and the Shell (`psql`/`odoo-bin shell` use
  `$HMLAB_DATABASE`).
- Staging copies: see the next section.
- Delete drops the client's Database, login and Secret, then both policies (`project-delete.mjs`).
- RBAC: Databases get, list, create, delete.

Known gaps (follow-ups): per-login `statement_timeout`/`work_mem`, per-client metrics (PR 6), Production size page
and runtime facts show the server, not the client.

Store → subscription → Resources (`managedSizing` in `github.mjs`) works for a shared client: it used to read the
client's own `<env>-db` cluster and answered "Managed subscription unavailable". The PostgreSQL disk and compute it
shows are the plan's (`saasSizing`) and cannot change there, because they belong to the server (422); Odoo compute
still changes on the client's Deployment. The rollback size has no volume to grow when the snapshots are in the
bucket (PR 4): saving it updates `saasSizing`, which sizes each build's scratch volume.

## Staging copies on the Staging server (PR 3b)

- A Staging fork of a client on `saas-db-N` (with `provisionNew` on, not an upgrade rehearsal) gets a place from
  `placement('staging')`, recorded as `sharedDatabase` on its Staging entry. Staging copies of clients with their
  own cluster, and copies made before this change, keep their own cluster.
- Login and database: the Staging environment name with `_` (`saas_<id>_stg_<12 hex>`, 47 characters; SaaS names may
  be up to 58). Secret `<env>-shared-db`, Database `<env>-db` on `saas-staging-db-N`, access policy as for Production.
- Data: Job `<env>-db-import` (PostgreSQL image) waits for the new database, dumps Production with Production's
  login, restores it into the Staging database in one transaction (object by object if that fails), then clears
  Production sessions, Connect tickets, `hmlab.connect_initialized` and `web.base.url` (as the CloudNativePG import
  does). Policies: `<env>-db-import` lets only that Job into Production's server; `<env>-db-import-egress` lets it
  reach the two servers and DNS. Builds wait for the Job ("Waiting for the copy of the Production database into
  Staging"); a failed copy fails the build: delete the Staging environment and create it again. Odoo neutralizes the
  copy when Staging starts, as always.
- Fresh-data builds, backups, Shell, Staging mails, Connect As, the user count and delete use the Staging target
  (`environmentTarget`); delete drops the Staging database, login, Secret, Job and policies.
- Also fixed for shared Production: the Store's active-user count and Connect As read the client's own database.

## Backups and rollback snapshots in RustFS (PR 4)

- Daily, manual and pre-update backups already went to RustFS for every client (`project-backups.mjs`, bucket
  `hmlab-postgres`, prefix `portal-project-backups/<environment>/`) and follow the client's own login and database
  since PR 3. Nothing changes there.
- Rollback snapshots and fresh Staging copies of a client on a shared server (`saas-db-N` or `saas-staging-db-N`) now
  live in the same bucket under `portal-project-backups/build-snapshots/<environment>/`, as with
  `buildBackups.target: objectStore`, instead of a `-build-backups` volume: the environment gets no such volume (one
  disk and one PVC less per environment), and each build Job only gets a scratch `emptyDir`. The rule is
  `objectStoreSnapshots()` in `shared-database.mjs`; it needs `backups.enabled` with endpoint, bucket and
  `existingSecret`. Own clusters and demos keep the volume.
- A build records its choice (`state.objectSnapshots`) when it starts, so a deploy in the middle of a build does not
  switch it. Builds started before PR 4 keep the platform setting.
- The `project-build-snapshots` NetworkPolicy (egress to the backup endpoint for pods labelled
  `hmlab.io/build-snapshot`) now exists whenever `github.saasSharedDatabase.enabled` is on.
- Delete removes the environment's snapshots from the bucket.
- Clients placed before PR 4 (client-3 and its Staging) keep their `-build-backups` volume until they are deleted;
  their next build simply stops using it.

## Moving existing clients (PR 5)

- Same engine as the demo move (`shared-database-move.mjs`), one client at a time, one step every 5 seconds:
  stop Odoo under the rollout lock, create the login, Database and access rule `<env>-shared-db-access` on the
  server `placement('production')` names, copy with a Job (`<env>-db-move`: dump, single-transaction restore,
  row counts of users, partners, attachments and installed modules must match), switch Odoo to the shared server,
  start it, and once Odoo is available hibernate the old `<env>-db` cluster. Its volume stays as the way back
  until the client is deleted. Before the switch any failure or 30 minutes puts Odoo back on its own cluster
  untouched and drops what was created on the server (`failed`, not tried again).
- Production moves first. Then each Staging copy of a listed client that still has its own cluster moves the
  same way to the shared Staging server `placement('staging')` names (move state and server on its entry in
  `stagingEnvironments`; builds and imports of the client hold it). Upgrade rehearsals are skipped. New Staging
  copies of a moved client go to `saas-staging-db-N` anyway.
- Development: SaaS clients have no live Development instances; build checks use a throwaway database inside the
  build pod, so there is nothing to move.
- Trigger: `github.saasSharedDatabase.moveClients`, a list of Production environment names (`saas-<id>`) in
  the order to move. Hesham approves each client: add one name per approval, e.g.
  `helm upgrade platform-setup ... --reuse-values --set-json 'github.saasSharedDatabase.moveClients=["saas-..."]'`
  (keep earlier names in the list; moved clients are skipped). A move under way finishes even if its name is
  removed. Watch the record's `sharedDatabaseMove` phase (`stopping` ... `done`) and the Job log.
- Downtime: Odoo is stopped for the copy (about a minute for a 60 MB database).
- Rollback of one moved client (manual, with Hesham's OK): scale Odoo to 0, wake the old cluster (remove
  `cnpg.io/hibernation`), point the Deployment back at `<env>-db-rw` / `odoo`, drop `sharedDatabase` from the
  record. Data written after the move is only on the shared server.

## Moving a client to its own database (PR 6b, `apps/portal/chart/app/own-database-move.mjs`)

Hesham 2026-12-05: Store Admin button, and automatically when included users go above 15; both run in the nightly
window, 00:00-02:00 Saudi time (21:00-23:00 UTC, a move starts only before 22:30 UTC).

- Orders above 15 included users start on their own cluster (`reserveManaged`: `order.seats <= sharedSeatLimit`).
- Store → subscription → Resources → **Database** shows where PostgreSQL runs and has **Move to own database**. Store →
  subscription → Licence → **Included users** changes the seats (`POST /api/admin/subscriptions/:id/seats`); above 15 the
  Store schedules the move (reason `seats`). Both call `POST /api/internal/managed-saas/<id>/database`
  `{reason: 'admin' | 'seats', seats?}`; GET returns `{server, shared, move, seatLimit, nextWindow}`.
- State `ownDatabaseMove` on the project record: `scheduled` (waits for the window, then creates `<env>-db` exactly as
  provisioning does for its plan, its policy `<env>-db` and the `-build-backups` volume while Odoo runs), `creating`
  (cluster healthy, then Odoo stops under the rollout lock `own-database-move`), `stopping`, `copying` (Job
  `<env>-db-move-own`: dump from `saas_<id>` on the shared server, restore into `odoo` in one transaction, row counts
  must match), `switching` (Odoo back on `<env>-db-rw` / `odoo`, egress policy `<env>-own-db-egress`, record
  `sharedDatabase: ''`), `starting`, `verifying`, `done`. Downtime: the copy only (about a minute for 60 MB).
- The client's database, login, Secret and access rule on the shared server stay 24 hours as the way back, then go
  (`cleanedAt`). Before switching, a failure or 30 minutes puts Odoo back on the shared server and deletes the new
  cluster (`failed`; the button schedules a new attempt). One move at a time across all clients.
- A moved client is never moved back by the listed-clients mover (`moveCandidate` refuses a record with
  `ownDatabaseMove`). Its Staging copies stay on the Staging server; new Staging forks read Production from its own
  cluster. Rollback snapshots go back to the `-build-backups` volume.
- Manual way back within 24 hours (Hesham's OK): scale Odoo to 0, point the Deployment at `saas-db-N-rw` with the
  `saas_<id>` login again (`<env>-shared-db` Secret), set `sharedDatabase` back, delete `<env>-db`. Data written after
  the move is only on the own cluster.
## Store Admin page, client metrics and memory growth (PR 6a)

- Store → Administration → Operate → **Databases** (`/admin/databases`, `AdminDatabases` in `apps/store/src/main.jsx`)
  shows every shared server: kind, state (open, full, draining, not ready), ready instances, clients against the cap,
  fullest volume and memory request, with free places and whether a new server is starting per kind. "Show clients"
  lists the client databases on a server with company (linked to the subscription), Staging copies, included users,
  open connections and database size. The Store reads `GET /api/internal/managed-saas/shared-databases` and matches a
  client's environment to its subscription by the portal's slug (`saas-` + the first 25 hex digits of the id).
- Sizes and connections come from Prometheus (`cnpg_pg_database_size_bytes`, `cnpg_backends_total` by `datname` on the
  server pods); without Prometheus the page lists the clients without them.
- Memory growth: `github.saasSharedDatabase.maxMemoryMi` (HMLAB 6144). Every 5 minutes the capacity check runs the same
  growth as the demo database (`sharedDatabaseMemory`) for each server: at 80% of the memory request for 15 minutes the
  request and limit rise by 512 MiB per instance (CloudNativePG restarts the standby, switches over, then restarts the
  old primary: a few seconds of reconnects), up to the ceiling, then an hour's cooldown. Nothing lowers it. Without the
  setting nothing grows and `HMLABSaasSharedDatabaseMemoryHigh` is the only signal.

## Next PRs

5. Done for own to shared (above). Still to do: shared to own (automatic move on upgrade), between servers, Store Admin action.
6. Per-client metrics and Store Admin flags; docs.
