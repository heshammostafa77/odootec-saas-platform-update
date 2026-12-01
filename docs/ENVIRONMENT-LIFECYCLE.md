# Project, branch and storage lifecycle

## Creation

New HMLAB Production projects and Staging forks use live capacity admission before
allocating resources. Checks require a healthy CNPG operator, fresh worker disk
and memory telemetry, Ready/non-pressured nodes, CPU/memory reservations and a
same-node database/rollback-PVC pair. New projects use a saved placement plan and
bounded Odoo/PostgreSQL/proxy resources. Existing serving workload budgets are
not retroactively changed. Local policy is configured through
`environments/hmlab/values-hmlab-capacity.yaml`; another provider must supply appropriate CSI/admission
policy instead of assuming HMLAB local-volume placement applies.

New Production and Staging builds wait for their PostgreSQL cluster to be Ready
before snapshot checks. Exception: the first build of a new portal project (no
revision deployed, not a SaaS seed or restore) whose cluster is still being
created has an empty database, so its check runs at once on an empty local
database (no snapshot), in parallel with PostgreSQL creation. The rollout then
waits in `checked` ("waiting for PostgreSQL readiness before the first rollout")
under the same five-minute limit. A project creation is about 30 s shorter. The bounded readiness deadline begins after provisioning;
failed readiness leaves serving data unchanged. Staging retains 2/project and
12/platform limits. Retry-safe staging intents and duplicate-push protection remain.

Trusted snapshot jobs check both remaining rollback-directory budget and actual
filesystem headroom using current PostgreSQL database size. The estimate reserves
at least 64MiB or twice database size, plus the configured worker disk reserve.
Insufficient space stops the snapshot/check or takes the existing backup-failure
recovery path. Production backups/rollback and PostgreSQL-backed
sessions/attachments remain intact.

## Pre-update backup (Odoo.sh-style)

When portal backups are enabled, every Production rollout of an existing
database takes an off-node pre-update backup first (Odoo.sh style). A rollout with
module changes writes two backups while Odoo is stopped, before the upgrade:

- the local rollback dump on `<env>-build-backups` (fast restore when the
  upgrade or readiness check fails), and
- an off-node **pre-update backup**: Job `update-<build hash>`, type `update`,
  comment `Before update to <sha>`, uploaded to the project's RustFS prefix like
  a manual backup. It is listed as "Before update", downloadable and
  restorable, and expires after 7 days.

The upgrade starts only after both succeed. If either fails, or the backup Job
cannot be created, the unchanged previous revision is restarted and the build
fails with the reason. Staging, Development and first builds keep only the local
dump. The two Jobs share the backup advisory lock, so they run one after the
other; the pre-update backup adds roughly its own duration (~10–15 s for current
databases) to the maintenance window.

Local recovery files are pruned only under this policy: each Production backup
Job keeps the newest `buildLocalSnapshots - 1` (default 1) earlier
`-production.dump` files plus the new one, and removes leftover check dumps and
temporary files. The check pod deletes its own copy of the Production dump when
it ends. Set `provisioning.backups.preUpdateBackup: false` to turn the off-node
backup off; local dumps are then never pruned, as before.

## Staging fresh copy and Rebuild (Odoo.sh-style)

A Staging build can run on a **fresh, neutralized copy of Production** instead of
the Staging database it already has:

1. `copying`: Job `<build>-copy` dumps the Production database to the Staging
   rollback volume. It runs with Production's job-database label, so it can read
   Production's PostgreSQL only, and takes the shared backup lock, so it waits for
   a running Production upgrade. Space is checked first, and older `-source.dump`
   files are removed.
2. `checking`: the isolated check database is restored from that copy, not from
   Staging.
3. After the usual quiesce and Staging rollback dump, `refreshing`: Job
   `<build>-refresh` replaces Staging's `public` schema with the copy, truncates
   sessions and Connect tickets, and removes `hmlab.connect_initialized` and
   `web.base.url`, as the fork import does. The copy is deleted afterwards.
4. `upgrading`: the normal Staging upgrade, with Odoo neutralization before and
   after, so no Production mail server, cron, payment or IAP setting stays active.

If the copy fails, Staging is untouched. If the refresh, upgrade or readiness check
fails, the Staging rollback dump is restored. The first build after a fork, and
Production and Development builds, never copy. Attachments are stored in
PostgreSQL, so there is no separate filestore to copy.

**When it happens:** `provisioning.stagingFreshData`, which is `rebuild` (default)
or `always`.
- With `rebuild`, Staging keeps its data across pushes and copies only when an
  administrator clicks **Rebuild with fresh data**.
- With `always`, every Staging push copies Production first.

**Rebuild:** in Builds, administrators can rebuild the newest finished build of a
Development or Staging branch for the same commit, once nothing is running for that
branch. Development rebuilds run the checks again on a new database; Staging
rebuilds always take a fresh copy. Production is never rebuilt; retry a failed
build or push a commit. API: `POST /api/project-builds?rebuild=<build>` (same-origin,
`X-HMLAB-Project: 1`).

## Database restore speed

Build restores (the check copy, Staging refresh, and the rollback restore of a
failed Production or Staging upgrade) run `pg_restore --single-transaction`. On
HMLAB volumes every commit waits for a disk flush, so restoring an Odoo dump
object by object was the slow part. Measured on 2026-11-17: a 1.4 MB dump went
from 86 s to 1 s, and a 6.6 MB dump (1,184 relations) from 183 s to 3.3 s. A
transaction larger than PostgreSQL's lock table (`max_locks_per_transaction` ×
connections, about 6,400 objects by default; the largest tenant has 2,238) rolls
back completely. The target is then emptied and the restore retries object by
object, with the message "Single-transaction restore failed; retrying object by
object".

## Code-only rollouts without downtime (Odoo.sh-style)

Odoo updates a module's data and views only when its version increases, which
matches Odoo.sh. When the check finds nothing to install or upgrade, the rollout cannot change the
database. This covers a Python fix, a README edit, or a new addon that is not
installed yet. Such a Production or Staging build therefore skips the maintenance
window:

1. no maintenance page, no Odoo stop and no rollback dump. In Production the
   off-node pre-update backup (`update-<build hash>`, "Before update") still runs
   first, online while Odoo keeps serving; the rollout continues only after it
   passes, and if it fails or cannot start the build fails and Production keeps the
   previous revision untouched;
2. the `upgrade` Job runs while Odoo keeps serving. It refreshes the Apps list
   and storage settings, and it re-checks the module plan against the live
   database. If modules changed since the check (for example someone installed
   one), it fails with "Modules changed since the check …", Production keeps the
   previous revision, and a retry takes the full path;
3. the new revision rolls out with `RollingUpdate` (one extra Odoo pod, none
   unavailable). The previous pod serves until the new one passes the HTTP
   readiness check, and the strategy is then set back to `Recreate`;
4. if the new revision is not ready within 3 minutes, the Deployment returns to
   the previous revision, which never stopped. No database restore is needed.
   If there is no room for the extra pod for 30 seconds, the rollout becomes an
   in-place restart (a short interruption) instead of failing.

Version bumps, new installs, first builds, fresh Staging copies and SaaS seeds
keep the full path with maintenance, both backups and rollback. Set
`provisioning.buildLiveRollouts: false` to always use the full path.

## Install warnings (Odoo.sh-style yellow builds)

Production and Staging builds update only installed modules. After the tests
pass, the check also tries to install the repository addons that are not
installed yet, on its throwaway copy of the database. If Odoo cannot install them, the
build still passes, and Builds shows it yellow with a warning line such as
`Cannot install e2e_extra: KeyError: 'ir.model.access' while loading e2e_extra/security/ir.model.access.csv`.
Users learn about the problem before someone clicks Install in Odoo Apps on the
live database.

The same yellow warning flags installed modules whose version in the commit is
lower than in the database, for example a Staging branch behind Production after
a fresh copy: `e2e_probe: the database has 20.0.1.0.3 but this commit has
20.0.1.0.2 (older). Odoo does not downgrade modules; merge Production into this
branch.` The build is not failed. Development builds install every addon and fail instead.
`provisioning.buildInstallCheck: false` turns the trial off. It adds one Odoo
install run to checks of repositories that keep uninstalled addons.

## Demo data on Development builds (Odoo.sh-style)

Development builds create a new test database for every push, like Odoo.sh. By
default that database is created with Odoo demo data (`--with-demo`), so module
tests that rely on demo records run as they would on Odoo.sh. Turn it off per
project in **Project Settings → Development Branches → Load demo data** (stored
as `developmentDemoData` on the project record; missing means on).

Demo data is never added to Production or Staging: the portal sets
`BUILD_DEMO_DATA=true` only on a Development build's check with a new database,
and the runner refuses the flag anywhere else. Odoo decides demo data when `base`
is installed, so existing databases are unaffected either way.

## Creating Development branches and the 3-day count (Odoo.sh-style)

A **+** beside Development in the branch sidebar (project administrators) creates a branch on GitHub
from any branch of the project (Production, a Staging branch or another Development branch) and queues its
Development build at once. `POST /api/development-branch?project=&source=&branch=` (same-origin,
`X-HMLAB-Project: 1`) checks the name, refuses an existing branch or a Production/Staging name, applies the
Development limit, creates the ref at the source head and enqueues the build; the action is audit-logged as
*Create Development branch*.

A Development branch counts toward the project's limit only while its latest build is newer than
`provisioning.developmentRetentionDays` (default 3, as on Odoo.sh). An older branch stays on GitHub and keeps
its history but no longer blocks new branches; a new push counts it again (and is refused if the project is full).
Development checks install every addon of the branch by default on the new demo database
(`developmentModulePolicy`: all, selected or none, in Project Settings).

## Live Development instances (Odoo.sh-style)

With `provisioning.developmentInstances.enabled: true` (HMLAB), a Development build whose checks pass starts a
live Odoo for its branch, as on Odoo.sh:

- **Address:** `https://<project>-dev-<12 hex>.<baseDomain>` (the hex is a hash of the branch name), with its own
  Service, route, DNS name and Connect secret, created like a Staging environment's.
- **Database:** new on every push or Rebuild, with demo data and the branch's modules installed per Project
  Settings → Development Branches (all, selected or none; Load demo data). PostgreSQL runs inside the Odoo pod on
  scratch space (`developmentInstances.databaseSize`, default 2Gi), so an instance uses no disk volume, has no
  backups, and a pod restart starts again from a new database. The database is neutralized like Staging (no
  scheduled actions, no outgoing mail).
- **Logins:** demo data creates well-known logins (demo/demo, portal/portal). Because the address is public, every
  user except the administrator gets a random password; open the instance with **Connect** or **Connect as**.
- **Portal:** the branch shows *Running* and its address; Connect, Connect as, Logs (Odoo log only) and Shell work
  for project administrators, as on Staging. Monitor, Backups and imports are not offered.
- **Build phases:** `checking` (the usual isolated tests) → `deploying` (the instance's install step creates the
  database, then Odoo starts) → `succeeded` with *Development instance ready at https://…*. The wait does not hold
  the build queue. A failed install stops the instance and fails the build with the real error and its log; an
  instance not ready within `developmentInstances.startupSeconds` (default 1200) is stopped too. A newer push
  replaces the instance and supersedes the older build. A failed check leaves the previous instance running.
- **Resources:** Odoo 384Mi request / 1536Mi limit, PostgreSQL 96Mi / 512Mi, install step 384Mi / 2Gi
  (`developmentInstances.resources` overrides them).
- **Limit:** a branch with a running instance counts toward the project's Development limit even after the 3-day
  window, so instances never outnumber it.
- **Removal:** an instance is removed 3 days after its last build (`developmentInstances.lifetimeDays`), like
  Odoo.sh, and as soon as its branch becomes the Production or a Staging branch. A loop in the portal checks every
  minute, under the branch's lock so it never races that branch's build. The branch and its history stay; the next
  push or Rebuild starts a new instance. The branch page shows when the instance will be removed. Deleting the
  branch (portal or GitHub) or the project also removes it.
- **Capacity admission:** before an instance starts, the portal checks that a Ready, schedulable worker without a
  NoSchedule taint has its CPU and memory requests free (the larger of install step + database and Odoo + gateway +
  database), and that the platform runs fewer than `developmentInstances.maxInstances` (10) instances. The
  instance being rebuilt counts as free. A refusal fails the build with "Checks passed, but the Development
  instance could not start: the platform has no room…"; Rebuild later to try again.
- **Not offered for** SaaS subscriptions, their workspaces, demos and Odoo 10 projects: their Development builds
  stay check-only. With the setting off, every Development build is check-only as before.

### Development branch settings (Odoo.sh-style)

Project Settings → Development Branches holds the defaults; each Development branch's Settings tab can tick off
"Use default development branch settings" and keep its own copy (`developmentBranchSettings` on the project record,
`development-settings.mjs`). Project administrators only. Deleting the branch drops its copy.

| Setting | Choices | Effect |
| --- | --- | --- |
| Behavior upon new commits | Start a new build (default) / Update the existing build / Do nothing | Update: checks run as usual, then the running instance keeps its database on its own volume (`<instance>-devdb`, `developmentInstances.databaseSize`, project storage class) and every installed repository module is upgraded in place, without new demo data. A Rebuild still starts on a new database. Switching back to new builds deletes the volume. Do nothing: the push stays in History, no build runs; Rebuild still builds by hand, and a Development Rebuild always builds the branch head |
| Module installation | All repository modules (default) / All standard Odoo and repository modules / A specific list / None | Standard: every installable standard addon except test, hardware and localization addons and addons whose external dependencies are not in the image (about 800 to 950 addons on Odoo 18 to 20); turns the test suite off. Its check and the instance's install get up to 60 minutes (`developmentInstances.standardTimeoutSeconds`, default 3600) and a 4Gi memory limit (`standardMemory`) instead of 15 and 20 minutes and 2Gi; such a check holds the project's build queue meanwhile |
| Test suite | Run tests on module selection (default) / Disable / Custom test filtering | Custom: Odoo `--test-tags`, syntax `[-][tag][/module][:class][.method]`, validated in the portal and again in the runner |

Demo data stays one project switch. Production and Staging builds ignore these settings. Each build copies them when it
starts, so they can be saved while other builds run. A failed in-place update
stops the instance with the error and keeps the volume (no backups, as on Odoo.sh); push a fix or Rebuild. The
3-day removal deletes the volume with the instance. Capacity admission checks CPU and memory only; the volume uses
the project storage class.

Resources carry `hmlab.io/project=<instance>`; the Deployment also has `hmlab.io/development-of=<project>` and the
annotations `hmlab.io/development-branch` and `hmlab.io/development-built-at`. Its build sources are kept while it
runs.

## Staging inactivity stop (Odoo.sh-style)

A Staging environment with no push or build for **90 days** (`stagingIdleDays`,
`0` turns it off) is stopped: its address first switches to the
`staging-stopped` page, then Odoo is scaled to zero. The database, volumes and
GitHub branch are kept. Visitors see:

> **This Staging environment is stopped.** It was stopped automatically after 90
> days without a new build. Its database and files are kept. To start it again,
> push a commit to its branch or open the project in the OdooTec portal and choose
> **Resume**.

The portal shows **Stops on <date> if there are no new builds** while it runs,
**Stopped: no builds for 90 days (since <date>). Data is kept.** with a **Resume**
button (Branch Settings → Inactivity Stop) once stopped, then **Starting Staging…**.
A push to a stopped Staging starts it again first (build message *Starting the
stopped Staging environment, then running checks*). Either way the count restarts,
and the address returns to Odoo once it is ready.

The count starts from the newest of the fork, the last Resume and the latest
Production/Staging build record for that environment. Staging under a build lock
or a paused subscription is never stopped. The check runs every minute in the
portal (`staging-idle.mjs`); state is kept as annotations on the Staging
Deployment (`hmlab.io/staging-idle-stopped`, `hmlab.io/staging-activity`).

## Cancelling a build

The build queue is serial for the whole platform, so a long build (for example "All standard Odoo and repository
modules") holds every project's builds. Project administrators can **Cancel build** (Builds tab;
`POST /api/project-builds?cancel=<id>`, audit "Cancel build") while a build is queued, copying Production for a Staging
check, or running its isolated check: it becomes *failed* with "Cancelled by <login>; nothing was changed." and its
check and copy Jobs are deleted. Backups, upgrades, rollouts and recovery cannot be cancelled. A check or copy Job that
disappears (deleted by hand) fails its build the same way instead of stalling the queue.

## Build failure reasons

A failed or rolled-back build's message starts with its cause, which is the line the
Builds card shows:

- failed Odoo tests by name, with module and assertion
  (`Checks failed: Tests failed (1 failed, …): TestProbe.test_release_record (e2e_probe): AssertionError: …`);
- otherwise the real exception, not the runner's `CalledProcessError` wrapper,
  with the addon file or the data file being loaded
  (`KeyError: 'ir.model.access' while loading e2e_extra/security/ir.model.access.csv`);
- a rollback keeps it: `Rolled back: <cause>` and then `Previous database and code restored`.

The last 80 lines of the failed step's container log are saved in the build record
(`failureLogs`, lines that mention passwords, secrets, tokens or private keys are
dropped). **Build logs** shows them once the Job's pod is gone. Retry and Rebuild
start without them. Expected build-step failures do not e-mail `KubeJobFailed`; see
the monitoring README.

## Production runtime: scheduled actions and outgoing mail

Like Odoo.sh, Production can run scheduled actions and send e-mail; Staging and
Development never do (their data is neutralized and their Odoo always runs with
`--max-cron-threads=0` and no SMTP egress). Both are off by default.

- **New projects** follow `provisioning.productionRuntime`: `cronThreads` (0–4)
  sets `--max-cron-threads` on the Production Odoo container, and
  `smtpEgress: true` creates NetworkPolicy `<project>-smtp-egress`. That policy
  selects the serving Odoo pods only (not build Jobs) and allows TCP 25, 465, 587
  and 2525 to public addresses; private, cluster, CGNAT, loopback and
  link-local ranges stay blocked.
- **From the portal** (project owner): **Project Settings → Production Runtime**
  shows the current state, active Odoo mail servers and queued e-mails, and
  previews warnings and refusals for the chosen setting (scheduled actions off,
  1 or 2 threads; outgoing mail blocked or allowed). **Apply** uses the same
  checks as the script below (`runtimePlan` in `production-runtime.mjs`); queued
  e-mails need the explicit *Send the N queued e-mails* tick. Changing scheduled
  actions restarts Production Odoo; changing mail only adds or removes the policy.
  The database counts are read with a short read-only `psql` in the PostgreSQL
  primary (`project-runtime.mjs`).
- **Existing projects**, one at a time:
  `node scripts/production-runtime.mjs --project NAME --cron-threads 1 --smtp-egress on`
  prints a read-only plan: current and target settings, overdue scheduled
  actions, queued outgoing e-mails and configured outgoing mail servers. Add
  `--apply --context <kubectl context>` to create or remove the policy and patch the
  Odoo arguments; patching the arguments restarts Odoo (Recreate, a short outage). The
  script refuses Staging, a held rollout lock, active builds or imports, and
  queued e-mails that would be sent at once (`--allow-queued-mail` overrides).
  Build rollouts keep the Deployment's arguments, so the setting survives later
  builds.
- SMTP egress only opens the network. Odoo still needs an outgoing mail server
  (Settings > Technical > Outgoing Mail Servers); without one, mail fails and is
  marked as an exception. Decision (2026-11-17): customers configure their own
  outgoing server (for example Google Workspace or Microsoft 365 SMTP); the
  platform provides no default relay.
- When crons are first enabled, overdue scheduled actions run shortly after the
  restart (once each).



Cleanup requests paged `PartialObjectMetadataList` responses from Kubernetes,
which omit ConfigMap source bundles. Requests are bounded to 2MiB; unsupported or
unexpected full-payload responses fail safely. Empty metadata collections may
omit `items`, which is treated as an empty list. Deletion uses exact UID
preconditions and a bounded sequential request stream. Whole-project cleanup
processes environments sequentially; scrub Jobs have CPU/memory/ephemeral limits.

The portal API has a general response-size cap. Its lab memory request/limit is
128Mi/512Mi. It is a single durable worker, deployed with Recreate to avoid two
portal workers overlapping during upgrades. A portal upgrade briefly interrupts
the portal; independently running customer Odoo services continue. Do not scale
portal replicas above one without adding distributed work coordination.

The original volume scrub, claim ownership, immutable evidence and local slot
recycling checks remain. Cleanup does not mark a volume reusable until successful
scrub and ownership checks. Pending cleanup can retry after interruption. Changed
ownership/UID, failed scrub, mounted claims or a reused slot stop unsafe deletion.

## Change Production branch (Odoo.sh-style swap)

A project administrator can make a Development branch the Production branch: **Make Production** on the branch,
or drop it on Production and choose it. Production keeps its database and address; the old branch becomes a
Development branch. The change runs as a tagged Production build (check refusing older module versions, full
maintenance path, a 90-day *Before Production branch change* backup) and is undone automatically if that build
fails. See [PRODUCTION-BRANCH-CHANGE.md](PRODUCTION-BRANCH-CHANGE.md).

## Delete branch

In a project workspace, select a non-Production branch and use **Delete** in the
branch action toolbar. Type its exact name in the popup. This queues permanent
GitHub branch and related environment deletion; it is not a merge or promotion.
Production requires the separate Delete Project flow. GitHub's default branch is
also protected; change its default on GitHub first if appropriate.

Signed GitHub `push` events with `deleted=true` automatically queue the same
cleanup, as requested by the administrator. Tags, unlinked projects, wrong
installation IDs and Production are not treated as environment deletions. No
additional GitHub permissions or Kubernetes RBAC grants were required.

A one-minute audit of complete GitHub branch inventories recovers missed deletion
webhooks when `provisioning.branchDeletion.reconcileMissing` is enabled. Incomplete
inventories, API failures or changed repository identities cannot authorize cleanup.
It audits configured Staging and retained Development-build branches. GitHub's
current default and the configured Production branch remain protected.

```mermaid
flowchart TD
  A[Portal confirmation or verified missing GitHub branch] --> B[Durable deletion intent]
  B --> C{Active build or import?}
  C -->|Yes| D[Wait; cancel deleted-branch checks before live changes]
  D --> C
  C -->|No| E[Recheck Git ref, default branch and reservation]
  E --> F{Staging or Development?}
  F -->|Staging| G[Stop Odoo and PostgreSQL, scrub owned volumes]
  G --> H[Remove services, route, database, claims and artifacts]
  H --> I[Recycle verified-cleared local slots and remove DNS]
  F -->|Development| J[Remove its live instance, then that branch's check Jobs, pods and source artifacts]
  I --> K[Complete; repository and PRD retained]
  J --> K
```

Deletion state lives on the parent project's ConfigMap. An external deletion
supersedes queued/checking/checked builds before live changes. Active migrations,
recovery or imports must finish safely before cleanup. A changed Git head after
portal confirmation cancels the ref deletion. Recreated branches seen before
cleanup cancel stale requests. Once destructive cleanup has begun, wait for it
to finish before reusing the branch name. Recreated reservations must not match a
stale deletion fingerprint; completed cleanup cannot be reopened by a stale retry.

Development cleanup removes the branch's live instance (if any) and its own build IDs; it must never
delete the parent PRD database, backup PVC or serving workload. Staging cleanup removes its database and Odoo resources. The
existing **Delete Staging** setting still removes only the environment while
keeping its GitHub branch. **Delete Project** keeps the GitHub repository.

## Subscription codes and environment limits

**Settings → Subscriptions** (platform owner, React portal; `/subscriptions` redirects there):

- **New subscription code**: choose a duration of 1–24 months, 0–5 Staging environments and
  0–10 Development branches (defaults 1 month, 2 and 2). The code is shown once and stored only as a
  hash with its terms (`terms-<hash>` in the `subscription-activation-codes` registry). Activating it
  in Create Project sets `expiresAt` that many calendar months ahead and stores `stagingLimit` and
  `developmentLimit` on the project record. Codes issued before terms existed activate with the
  defaults. A deleted project's code entry is removed and can never be claimed again.
- **Projects**: every project, portal or SaaS, shows its expiry, code, Staging in use and its
  limits, which the owner can change. Projects without stored limits use 2 Staging and 2 Development.
  Portal projects can be extended to a chosen date; a SaaS instance's expiry follows the Store.

Enforcement:

- **Staging**: a new fork is refused when the project already has its Staging limit. The project
  limit replaces the capacity policy's `maxPerProject`. There is no platform-wide count cap
  (`maxTotal` is ignored since 2026-11-18); the live CPU, memory and disk admission checks still refuse
  a Staging environment the cluster has no room for.
- **Development**: a push to a branch that is not Production or Staging is refused once the project
  already has its limit of Development branches, counted as branches that still exist on GitHub and
  have Development builds (`main` counts). The refused push appears in the branch history as a failed
  build with the reason; a branch already counted keeps building. Deleting a Development branch on
  GitHub frees its place. GitHub is queried only when the project might be at its limit.

## Operational limits

Local PV sizes remain declarations, not filesystem quotas. These checks reduce
risk and fail closed when measurements/budgets are insufficient; unrelated node
writes, future database growth and custom modules can still exhaust resources.
Monitor worker disks and restore backups regularly. Recovery snapshots and
retained build history are not automatically pruned by this change: hitting a
budget requires administrator review/expansion. RustFS archive retention remains
separate; branch deletion does not delete Production backup archives.

## Verification

See the current checkpoint for deployed source/revision and final live results.
Regression coverage includes metadata pagination/empty lists, UID preconditions,
branch recreation/default/Production protection, interrupted deletion, missed
webhooks, new-project admission, PostgreSQL readiness and snapshot headroom checks.

### Live build regression run

`scripts/build-regression.py` repeats the build-pipeline tests against the live
cluster after any pipeline change and deploy. It touches only the disposable
`build-e2e-test` project and the disposable SaaS tenant "Disposable isolation c"
(`saas-1d76ed31…`), and refuses to start if a build is already running there or if
a customer environment is configured. Run it on `k8s-cp01` (or with `KUBECTL`
pointing at a working kubectl) with `gh` signed in:

```bash
scripts/build-regression.py                  # both suites, about 30 minutes
scripts/build-regression.py --suite project  # build-e2e-test only
scripts/build-regression.py --suite saas     # SaaS tenant only
```

Each case pushes a scripted commit, waits for the build and checks the phase,
live or full path, backups, warnings, failure reason, the module version in the
database and failed requests to the login page (polled every 0.5 s):

| Case | Expected |
|---|---|
| P1 code-only push to Production | live rollout, no backup, 0 failed requests |
| P2 version bump | full path with backups, database upgraded |
| P3 broken data file | failed at the check with a ParseError, Production untouched |
| P4 upgrade failing only in the Production Job | rolled back, database unchanged |
| P5 back to the good code | live rollout, 0 failed requests |
| S1 merge Production into Staging | succeeded, no warnings |
| S2 Staging version ahead | full path |
| S3 Staging code older than its database | live rollout with the older-code warning |
| S4 Staging fixed | live rollout, no warnings |
| M1 merge Staging into Production | full path with backups, database upgraded |
| T1 SaaS code-only push | live rollout, 0 failed requests |
| T2 SaaS broken data file | failed at the check |
| T3 SaaS revision that never becomes ready | rolled back, previous revision kept serving |
| T4 SaaS back to the starting code | live rollout; tenant files as before the run |

The `e2e_probe` version on `build-e2e-test` advances by two each run. The script
exits non-zero if any case fails and writes `build-regression.json`.
