# Shared PostgreSQL for demos

Status: LIVE on HMLAB 2026-12-04 (PRs 716, 717, 719, 722, 723, 724), plan approved by Hesham (thread "Move demos
to a shared database"). New Odoo 20 demos use the shared cluster (live-tested with demotest-4: install, isolation,
stop/start and delete). `moveExisting` is on: on 2026-12-04 all seven existing demos (all Odoo 20) moved, with
matching row counts and no failures; memory requests went from 7 GiB (seven clusters) to 3 GiB. Their old clusters
are hibernated and are removed with each demo. kfc had an older Odoo start command and blocked the queue at
`switching` until its command was updated by hand; PR 724 now skips such a demo before stopping it.

## What it does

New demos no longer get a CloudNativePG cluster each. They get one database and one login in the shared
cluster `demos-shared-db` (namespace `demos-projects`), both named `demo_<project>` with `-` turned into `_`
(for example `demo_saas_6558530a`).

| | One cluster per demo (before) | Shared cluster |
| --- | --- | --- |
| PostgreSQL servers | one per demo | 2 (primary + standby, different workers) |
| Memory booked | 1 GiB per demo | 1.5 GiB per instance, whatever the number of demos |
| Backups | none | WAL archive + nightly base backup, 3 days |
| Ready after create | ~1 minute (new server) | seconds (new database) |

Measured 2026-12-04: six idle demos used 497 MiB together on average (689 MiB peak) and booked 6 GiB.

## Isolation

- `pg_hba`: `host sameuser all all scram-sha-256`, `host postgres all all scram-sha-256`, then
  `host all all all reject`. A login can open only the database with its own name, and `postgres`; every other
  network connection is refused before CloudNativePG's default rule. `postgres` is open because the Odoo images'
  `wait-for-psql.py` checks the server there before Odoo starts (found in the first live test, 2026-12-04:
  demotest-3's install stopped on it). Nothing is stored or notified there:
- Odoo 20 runs with `PGDATABASE_SYSTEM=demo_<project>` (`--db-system`), so its bus and cron LISTEN/NOTIFY stay in
  the demo's own database. Odoo 18 and 19 always use `postgres` for that, which every demo would share, so a demo
  on Odoo 18 or 19 gets its own cluster even with the setting on (`sharedDatabaseSupports`), and is never moved.
- Each login is a CloudNativePG managed role: login only, no superuser, createdb, createrole, replication or
  bypassrls, connection limit 20. Its random password lives only in the demo's Secret `<project>-shared-db`
  (`<project>-db-app` is CloudNativePG's Secret of a demo's own cluster, which a moved demo keeps until it is deleted).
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
- `shared-database-move.mjs`: moves demos that still have their own cluster (below).
- Projects, Staging, Development and managed SaaS are unchanged: they never have `sharedDatabase`.

Known gaps: the PostgreSQL CPU and memory panels of a shared demo show no data (the server is shared); the
Production size screen, the subscription user count and the runtime facts read `<project>-db` and do not apply
to shared demos.

## Memory growth

Hesham's rule (2026-12-04): when the shared cluster's memory use reaches 80%, give it 1 GiB more, and keep
applying the same rule at the new size. The demo engine checks every 5 minutes: if the busiest instance has used
at least 80% of its memory request for 15 minutes (Prometheus, `container_memory_working_set_bytes`), it raises
the request and limit by 512 MiB per instance, so 1 GiB for the pair (3 GiB, then 4, 5, 6). It patches only
`spec.resources.*.memory` on the live Cluster and then waits an hour; it does nothing while the cluster is not
healthy. The ceiling is `github.demos.sharedDatabase.maxMemoryMi` per instance (3072 on HMLAB, so 6 GiB for both);
leave it out to turn growth off. It never lowers memory.

Each change restarts the instances one at a time with a switchover, so the demos reconnect for a few seconds.
Alert `HMLABDemoDatabaseMemoryHigh` (over 90% of the request for 30 minutes) means it is at the ceiling or could
not resize. To lower it by hand, patch the same fields (never re-apply the Cluster document).

## Moving existing demos

Hesham chose to move the demos created before the shared cluster instead of waiting for them to expire. With
`github.demos.sharedDatabase.moveExisting: true` the engine moves them one at a time (`shared-database-move.mjs`).
The move state is in the demo record (`sharedDatabaseMove`, JSON with `phase`):

| Phase | What happens |
| --- | --- |
| `stopping` | Odoo is scaled to 0 under the rollout lock (`hmlab.io/build-lock: shared-database-move`). The Demos portal shows the demo as busy. |
| `preparing` | The login, database and Secret `<project>-shared-db` are created in the shared cluster. |
| `copying` | Job `<project>-db-move` (policy `<project>-db-move`: DNS and port 5432 of both clusters only) dumps `<project>-db`, restores it as the demo login in one transaction, and compares the counts of users, partners, attachments and installed modules. |
| `switching` | Odoo's container gets the shared host, login, database and Secret (the same settings a new shared demo gets); policy `<project>-shared-db-egress` lets Odoo reach the shared cluster; `<project>-job-db` is removed so builds recreate it; the record gets `sharedDatabase`. |
| `starting`, `verifying` | Odoo starts with its old replica count. Once it is available, `<project>-db` is hibernated (`cnpg.io/hibernation: on`): its volume stays as the way back until the demo is deleted, which removes it. |
| `done` | Moved. |

Each demo is down for about a minute or two. Before `switching`, a failed copy, different counts, a build or
import during the copy, or 30 minutes without finishing put Odoo back on its own cluster untouched (`failing`),
drop the new database and login, and stop at `failed`; that demo is not tried again and keeps its own cluster
until it expires. A demo whose Odoo start command or options the move does not recognise (for example one
created with an older start command) is marked `failed` before it is stopped, and if its template changes during
the move it is put back at `switching` the same way, so it no longer blocks the demos behind it. If Odoo is not available 15 minutes after the switch, the phase is `unavailable` and the old
cluster stays running for a look. A move under way finishes even if `moveExisting` is turned off.

Watch: `kubectl get jobs -n demos-projects -l hmlab.io/database-move` and the engine log
(`Shared demo database: moving ...`, `moved ...`). The Job's log prints both sets of counts.

Way back for one moved demo (manual, owner only): remove the hibernation annotation from `<project>-db`, wait
for it to be ready, and set the record's `sharedDatabase` to empty and the Odoo container back to
`<project>-db-rw` / `odoo` (a new demo is usually quicker).

## Rollout (each step needs Hesham's approval)

1. `python3 providers/hmlab/rustfs/scoped_keys.py apply demos-projects` (scoped key for `demos-shared-db/`).
2. `kubectl apply -f providers/hmlab/manifests/demos/shared-database.yaml` (first creation only, see below); wait
   for 2/2 ready.
3. Engine deploy with `github.demos.sharedDatabase.enabled: true` (`environments/hmlab-demos/engine.yaml`).
4. Live test: create a demo, sign in, check that its login cannot open another demo's database, stop, start,
   delete, and check that its database and login are gone.
   After the `postgres` fix (2026-12-04): pg_hba patched on the live Cluster first, then the engine deploy without
   the `enabled=false` override, then a new Odoo 20 demo (demotest-4) passed this test.

Done 2026-12-04: demos-terminal-assets revisions 3 and 4, demos-engine revisions 34 (on), 35 (off after
demotest-3 failed on the `postgres` connection), 36 (fix, on), 37 (off after the half-finished delete), 38 to 40
(delete fixes PRs 722 and 723, on), 43 (`moveExisting` on; demos-terminal-assets revision 6).

Changing the shared cluster later: never `kubectl apply` its Cluster document once demos exist. Its
`managed.roles: []` would remove every demo login the engine added. Patch only the changed fields
(`kubectl patch cluster demos-shared-db -n demos-projects --type merge -p ...`), keep the file in step, and
apply the other documents on their own.
5. Turn on `moveExisting` (`environments/hmlab-demos/engine.yaml`) and deploy the engine. Check each demo after
   its move: sign in, and see that its data is there. Then the old clusters' memory bookings are free.

## Rollback

Set `github.demos.sharedDatabase.enabled: false` (preferred to a helm rollback: an engine from before PR 716 cannot
delete a shared demo). New demos go back to their own cluster at once. Demos already on the shared cluster keep
working and can still be deleted (the engine keeps its `databases` permission while the setting is present);
delete the cluster only when `kubectl get databases -n demos-projects` is empty. Turn `moveExisting` off and let a
move under way finish before turning the whole setting off: with it off, the engine does not run moves.

Done once, 2026-12-04 (engine revision 35, `--set github.demos.sharedDatabase.enabled=false`), after the first
live test found the `postgres` connection of `wait-for-psql.py`. Before that fix, demos-engine revision 34
created demotest-3 on the shared cluster; its install failed and it was kept to test deletion.
