# Shared PostgreSQL for demos

Status: built 2026-12-04, plan approved by Hesham (thread "Move demos to a shared database"). Not yet deployed.

## What it does

New demos no longer get a CloudNativePG cluster each. They get one database and one login in the shared
cluster `demos-shared-db` (namespace `demos-projects`), both named `demo_<project>` with `-` turned into `_`
(for example `demo_saas_6558530a`).

| | One cluster per demo (before) | Shared cluster |
| --- | --- | --- |
| PostgreSQL servers | one per demo | 2 (primary + standby, different workers) |
| Memory booked | 1 GiB per demo | 1.5 GiB per instance, whatever the number of demos |
| Backups | none | WAL archive + nightly base backup, 7 days |
| Ready after create | ~1 minute (new server) | seconds (new database) |

Measured 2026-12-04: six idle demos used 497 MiB together on average (689 MiB peak) and booked 6 GiB.

## Isolation

- `pg_hba`: `host sameuser all all scram-sha-256`, then `host all all all reject`. A login can open only the
  database with its own name; every other network connection is refused before CloudNativePG's default rule.
- Each login is a CloudNativePG managed role: login only, no superuser, createdb, createrole, replication or
  bypassrls, connection limit 20. Its random password lives only in the demo's Secret `<project>-db-app`.
- Each database is a CloudNativePG `Database` owned by that login (reclaim policy `delete`), connection limit 20.
- Odoo runs with `--no-database-list` (admission policy) and `--db_maxconn=14`.
- Network: the cluster admits port 5432 only from demo Odoo pods and the engine's labelled build jobs, plus
  replication, the operator and Prometheus (`shared-database.yaml`).
- Server-wide caps: `idle_in_transaction_session_timeout` 10 min, `temp_file_limit` 1 GB. PostgreSQL cannot cap
  CPU or memory per database; the alert `HMLABDemoDatabaseLarge` fires above 2 GiB per demo database.

## Code

- `apps/portal/chart/app/shared-database.mjs`: setting, naming, create, readiness and delete.
- `project-workload.mjs`: a demo record with `sharedDatabase` gets the login, database and Secret instead of a
  cluster; Odoo connects to `demos-shared-db-rw` with `HMLAB_DATABASE=demo_<project>`.
- `builds.mjs` and `build-runner.py`: snapshot, restore and upgrade jobs use the deployment's own login and
  database (`HMLAB_DATABASE`, default `odoo`). The check pod's local database stays `odoo`.
- `project-delete.mjs`: after Odoo and the jobs stop, the `Database` is deleted (PostgreSQL drops it), then the
  login is marked absent (CloudNativePG drops it) and the Secret is deleted. Absent logins older than a day are
  removed from the list.
- Projects, Staging, Development and managed SaaS are unchanged: they never have `sharedDatabase`.

Known gaps: the PostgreSQL CPU and memory panels of a shared demo show no data (the server is shared); the
Production size screen does not apply to shared demos.

## Rollout (each step needs Hesham's approval)

1. `python3 providers/hmlab/rustfs/scoped_keys.py apply demos-projects` (scoped key for `demos-shared-db/`).
2. `kubectl apply -f providers/hmlab/manifests/demos/shared-database.yaml`; wait for 2/2 ready.
3. Engine deploy with `github.demos.sharedDatabase.enabled: true` (`environments/hmlab-demos/engine.yaml`).
4. Live test: create a demo, sign in, check that its login cannot open another demo's database, stop, start,
   delete, and check that its database and login are gone.

Existing demos keep their own cluster until they expire (at most 15 days).

## Rollback

Set `github.demos.sharedDatabase.enabled: false` (or helm rollback the engine). New demos go back to their own
cluster at once. Demos already on the shared cluster keep working until deleted; delete the cluster only when
`kubectl get databases -n demos-projects` is empty.
