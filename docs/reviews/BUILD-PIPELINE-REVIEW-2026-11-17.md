# Build and promotion pipeline review — 2026-11-17

Read-only review of how the OdooTec portal builds Development, Staging and Production (PRD)
environments and how a branch is promoted into PRD. Code reviewed at `main` 64ee1b6
(`apps/portal/chart/app/builds.mjs`, `build-runner.py`, `project-merge.mjs`, `project-workload.mjs`,
`staging-capacity.mjs`, `snapshot-guard.py`, `github.mjs`). Live data came from
`kubectl get` on HMLAB (`hmlab-projects`): 44 build records (7–14 Nov), 120+ build Jobs, network
policies and Deployments. Nothing was changed. This file is not committed.

## 1. Summary

The pipeline is careful about **data safety**: repository code never runs during extraction, every
rollout is checked against a fresh copy of the target database first, Odoo is stopped before a fresh
rollback dump, and a failed upgrade or readiness check restores the dump automatically. In 36
Staging/PRD rollouts it rolled back 4 times without manual work.

The weak points are about **code correctness and promotion identity**:

1. Modules are upgraded (`-u`) and tested **only when their manifest version increases**. A code
   change without a version bump ships new Python against an un-upgraded database, runs zero tests,
   and is reported as succeeded.
2. Promotion creates a **new merge commit**; PRD does not deploy the exact commit Staging tested, and
   a direct push to the PRD branch deploys to production with no Staging step or approval.
3. The rollback dump lives **only on the same worker's local disk** and is never cleaned up.
4. A single global build worker serializes every tenant; one 15-minute Development check blocks all
   PRD rollouts.
5. The audit trail loses the promoting user and the reason a rollout was rolled back.

Typical timing is good: a PRD/Staging rollout takes **~80 s end to end with ~40 s of customer-visible
maintenance**. Development checks take 40–250 s.

## 1a. Alignment with Odoo.sh (added after the user's request)

Goal: projects should behave the way Odoo developers expect from Odoo.sh. Source: Odoo.sh 18.0 docs
(`branches.html`, `builds.html`, `settings.html`). Items marked † are from general Odoo.sh knowledge,
not from those pages. The docs contradict each other on Staging: the builds page says each new revision
uses a fresh copy of production; the branches page says a push reuses the build and "New build" makes a
fresh copy. Confirm in an Odoo.sh project before building.

| Behaviour | Odoo.sh | OdooTec today | Action |
|---|---|---|---|
| PRD module update rule | Only modules whose manifest version increased | Same (`module_plan`) | **Keep.** Add a yellow "warning" when files changed without a bump (replaces the F1 hard fail) |
| PRD new modules | Installed by the user from Apps | Not auto-installed in PRD | Keep |
| Pre-update backup | Automatic, type "Update", listed with normal backups | Local dump on the worker only | **Align:** also write it to RustFS as type `update`, downloadable and restorable |
| Update failure | Revert to previous revision, DB rolled back | Same, automatic | Keep |
| Update tried on a PRD copy first | Not stated | Yes (check Job) | Keep (we go further) |
| Direct push to PRD branch | Deploys | Deploys | Keep; approval stays optional (F3 becomes opt-in) |
| Promotion | Drag-and-drop merge, code only | Merge button, code only | Keep; add drag-and-drop in the UI. Fast-forward (F2) stays optional |
| Staging data | Fresh, neutralized copy of PRD (per build or on "New build") | One-time copy at fork | **Align:** fresh copy per build (or a Rebuild button) |
| Staging retention | Deleted after one month | Kept until deleted | Align: inactivity expiry |
| Staging tests | Not run | Run for planned modules | Keep (cheap, more than Odoo.sh) |
| Neutralization | Crons off, mail intercepted, IAP off, payment/shipping in test mode | Odoo `neutralize_database` (same scope) | Keep |
| Mail catcher (Staging/Dev) | Yes, viewable in the UI | None; mail cannot leave anyway | **Align:** a per-project mail catcher (e.g. Mailpit) and an "Outgoing e-mails" view |
| PRD outgoing mail | Sent | Blocked (egress = DB + DNS only) | **Align:** allow SMTP egress, use Odoo's mail server or the customer's own |
| PRD scheduled actions | Run | `--max-cron-threads=0` everywhere | **Align (top priority):** run crons in PRD |
| PRD workers | Configurable worker count | Threaded mode, fixed | Align: workers + cron thread, sized by plan |
| Dev database | Fresh DB **with demo data** | Fresh DB, `--without-demo=all` | **Align:** load demo data (many Odoo tests need it) |
| Dev module install | "Only my modules" (default) / full / list | all / selected / none | Align names and add "full installation, no tests" |
| Dev tests | Run; failures fail the build; tags configurable | Run per installed module; tags fixed | Align: configurable test tags (`at_install,post_install,custom`) |
| Dev live database | Kept ~3 days, connect, logs, shell | No running instance | **Align:** keep the last Dev build running for ~3 days (scale to zero after) |
| Build status | Green / yellow (warnings) / red | succeeded / failed | Align: add "warning" from log WARNING lines |
| Rebuild | Yes | Retry for failed builds only | Align: Rebuild for any build |
| `requirements.txt` † | Installed automatically | Build blocked | Align: build a cached image layer per requirements hash |
| Git submodules † | Supported (private ones with deploy keys) | Rejected | Align later |
| Backups | Daily, 7 daily / 4 weekly / 3 monthly, manual backups on PRD and Staging | Daily, same GFS 7/4/3 (`backup-worker.py`) | Keep; add manual Staging backups if missing |

### What this changes in the findings
* **F1** is Odoo.sh behaviour, so a version-bump rule is what Odoo developers expect. Keep it, and
  show a yellow warning listing modules with changed files and an unchanged version. Do not fail the build.
* **F2:** Odoo.sh also merges. The real gap is Staging freshness: do a fresh PRD copy per Staging build.
  Fast-forward promotion becomes an optional extra.
* **F3:** Odoo.sh deploys on a direct push too. Keep that by default; offer approval as an opt-in.
* **F4** stays High and matches Odoo.sh's "Update" backup type.
* **F10** becomes the top parity item: Odoo.sh PRD runs crons and sends mail.

### Odoo.sh parity roadmap (replaces section 6 ordering)
1. **PRD runtime parity:** cron thread and worker count in PRD; SMTP egress for PRD; mail catcher for
   Staging/Dev. This changes how PRD behaves for customers (scheduled actions start running on live
   data), so roll it out per project with an opt-in.
2. **Backups and rollback parity:** pre-update dump uploaded as type `update`; local dump cleanup (F4); keep
   the first failure reason (F6).
3. **Staging parity:** fresh neutralized PRD copy on each build or on "Rebuild"; one-month inactivity expiry;
   restricted access (F7).
4. **Dev parity:** demo data; install modes "only my modules / full / list"; configurable test tags; keep
   the last Dev build running ~3 days.
5. **Build UX parity:** green/yellow/red status; Rebuild; version-bump warning (F1); smoke test and
   traceback scan (F5); actor in the audit trail (F6).
6. **Dependencies:** `requirements.txt` via cached image layers; submodules.
7. **Beyond Odoo.sh (keep or add):** PRD check on a PRD copy before downtime; per-environment parallel
   worker (F8); optional approval and fast-forward promotion; OCI artifacts (F9).

## 2. Stage-by-stage flow

```mermaid
flowchart TD
  P[GitHub push or portal action] --> W{webhook HMAC ok<br/>project + branch resolved}
  W -->|Dev branch| QD[record queued<br/>development=true]
  W -->|Staging branch| QS[record queued<br/>env = project-stg-hash]
  W -->|PRD branch| QP[record queued<br/>env = project]
  M[Portal Merge: preview SHA pinned<br/>owner only] -->|GitHub /merges → new merge commit| QP
  F[Staging fork] -->|CNPG import from PRD DB, once| QS
  QD & QS & QP --> G[queued gates: head still current, not README-only,<br/>no rollout lock, PG Ready ≤5 min, rollback PVC + disk headroom]
  G --> PK[download tarball of exact SHA → 384 KiB ConfigMaps<br/>build-ID-src-N + -runner sha256]
  PK --> C[check Job: extract + syntax/XML/manifest<br/>snapshot target DB → ephemeral PG → neutralize<br/>-i/-u planned modules + --test-enable]
  C -->|Dev| DD[succeeded — nothing deployed]
  C -->|Stg/PRD| HC[head still current, worker disk ok]
  HC --> Q[quiesce: maintenance route, replicas 0]
  Q --> B[backup Job: pg_dump to local -build-backups PVC<br/>snapshot guard, advisory lock]
  B -->|fail| R0[restart old revision: failed]
  B --> U[upgrade Job on live DB: -i/-u + setup<br/>neutralize if Staging]
  U -->|fail| RS[restore Job: drop schema + pg_restore]
  U --> D[patch Deployment, wait ≤180 s for<br/>rollout + GET /web/login 200]
  D -->|unhealthy| RS
  D --> OK[route back to Odoo: succeeded]
  RS --> RB[previous spec, health → rolled_back<br/>or recovery_required]
```

### Development
* **Trigger**: push to any branch that is neither PRD nor a configured Staging branch.
* **Gates**: subscription active, branch not reserved for Staging, head SHA still current,
  README-only push is skipped (single modified `README.md`).
* **Build**: tarball of the exact SHA (limit 32 MiB compressed, 64 MiB/10 000 entries expanded) split into
  immutable ConfigMaps; the runner verifies SHA-256, rejects unsafe paths, links, files over 8 MiB,
  non-empty `requirements.txt`, the reserved `hmlab_shared_state`, and parses every `.py` (AST), `.xml`
  and `__manifest__.py`.
* **Database**: empty PostgreSQL inside the pod (`initdb` in an `emptyDir`, 4 Gi).
* **Install/tests**: `base`, `hmlab_shared_state`, `web`/`web_enterprise` plus repository modules per the
  Development policy (`all`/`selected`/`none`), `--test-enable --test-tags=/<module>` for installed modules.
* **Result**: `succeeded` with nothing deployed. A passed Development check is the gate for merging a
  Development branch into PRD.

### Staging
* **Creation (fork)**: owner chooses PRD as source; PRD must be Ready at its GitHub head; capacity admission
  (CNPG operator, node health, CPU/memory, same-node DB + rollback PVC, max 2/project, 12/platform).
  The CNPG cluster bootstraps with a **logical import of the PRD database** (sessions and Connect tickets
  truncated, `web.base.url` removed). Human users and passwords are kept.
* **Build**: same check as PRD but the snapshot is the **Staging** database; then the same
  quiesce → backup → upgrade → deploy → rollback flow. `HMLAB_NEUTRALIZE_DATABASE=true` runs Odoo's
  `neutralize_database` before and after the upgrade.

### Production (PRD)
* **Trigger**: any push to the PRD branch, or a portal merge (which enqueues directly and via webhook;
  the build ID is a hash of environment + branch + SHA, so duplicates collapse).
* **Check**: `pg_dump` of the **live PRD database** into the check pod, restored to an ephemeral
  PostgreSQL, neutralized, then the planned install/upgrade with tests. This is a real
  "upgrade on a copy of PRD data" gate and it runs before any downtime.
* **Rollout**: maintenance route, replicas 0, wait for pods to stop, fresh `pg_dump` (snapshot guard: at
  least 64 MiB or 2× DB size inside the PVC budget and filesystem), upgrade Job on the live DB under the
  backup advisory lock, patch the Deployment (code is mounted from the build ConfigMaps and extracted by
  an init container at every pod start), wait up to 180 s for `/web/login?db=odoo` = 200, route back.
* **Failure**: upgrade failure or readiness failure → stop → `DROP SCHEMA public` + `pg_restore` →
  previous Deployment spec → `rolled_back`. Restore failure → `recovery_required`, maintenance stays on.

### Promotion (Staging → PRD)
`/api/project-merge` (`project-merge.mjs`): owner only, same-origin + `x-hmlab-project` header.
GET returns a preview pinned to `baseSha`/`headSha` (commits, files, ahead/behind). POST re-reads both
branch heads and refuses if either moved, if PRD or Staging is not Ready at its own head, or if the
rollout lock is held. For a Development source it requires a succeeded Development build of that exact
SHA. It then calls GitHub `POST /repos/{repo}/merges`, which **always creates a new merge commit** on the
PRD branch, and enqueues that commit as a normal PRD build. Conflicts (409) and branch-protection denials
(403) are surfaced; nothing is force-pushed and no database is copied.

## 3. Checks

Legend: ✅ exists · ⚠️ partial · ❌ missing · ★ recommended priority.

| Check | Dev | Staging | PRD | Notes / recommendation |
|---|---|---|---|---|
| Exact-SHA source, SHA-256 verified, path/size limits | ✅ | ✅ | ✅ | — |
| Head still current (supersede stale builds) | ✅ | ✅ | ✅ | Checked at queue and before quiesce |
| Python syntax (`ast.parse`) | ✅ | ✅ | ✅ | Syntax only, no lint |
| XML well-formedness | ✅ | ✅ | ✅ | Not view/arch validation; that happens only on install/upgrade |
| `__manifest__` is a literal dict | ✅ | ✅ | ✅ | ❌ no key checks (depends exist, data files exist, version series = Odoo version, license) ★ |
| Version decrease / unchanged version with changed files | ❌ | ❌ | ❌ | ★★ fail or auto-upgrade (see F1) |
| Removed addon still installed | — | ✅ | ✅ | Good guard |
| `requirements.txt` | ✅ blocks | ✅ | ✅ | ❌ `external_dependencies` not compared with image ★ |
| `ir.model.access.csv` parse / model refs | ⚠️ install only | ⚠️ | ⚠️ | Static CSV check ★ |
| pylint-odoo / flake8 | ❌ | ❌ | ❌ | Warn-level lint in Dev |
| Install on empty DB | ✅ | ❌ | ❌ | Dev only |
| `-u` on a copy of target data | — | ⚠️ Staging data | ✅ fresh PRD dump | Only for version-bumped modules (F1) |
| `-u` on a copy of **PRD** data **before merge** | — | ❌ | — | ★★ promotion rehearsal (F2) |
| `--test-enable` | ✅ installed modules | ⚠️ planned modules only | ⚠️ planned modules only | Zero tests when no version bump; reverse dependents never tested ★ |
| Translation/asset build | ❌ | ❌ | ❌ | Fetch backend/frontend asset bundles in smoke test ★ |
| Migration scripts (`migrations/<ver>/`) | ⚠️ run implicitly | ⚠️ | ⚠️ | Only run when version bumps; no dry-run report |
| Odoo version compatibility | ⚠️ | ⚠️ | ⚠️ | Image pinned; manifest series not checked |
| Neutralization (mail, crons, payment, etc.) | ✅ fresh DB | ✅ before/after upgrade | ✅ in check copy only | Uses Odoo `neutralize_database` |
| Staging data anonymization | — | ❌ | — | Full PII copy, human logins active ★ |
| Filestore copy | n/a | n/a | n/a | Attachments forced into PostgreSQL (`ir_attachment.location=db`); build fails if file-backed attachments exist |
| PG ready / capacity / disk headroom | ⚠️ | ✅ | ✅ | — |
| Approval before deploy | — | ❌ (auto) | ⚠️ merge UI only; direct push auto-deploys | ★★ (F3) |
| Fresh pre-upgrade backup | — | ✅ local | ✅ local only | ★★ copy to RustFS (F4) |
| Writes stopped during backup/upgrade | — | ✅ | ✅ | ~40 s maintenance |
| Automatic rollback (DB + code) | — | ✅ | ✅ | 4/36 exercised |
| Post-deploy health | — | ⚠️ `/web/login` 200 | ⚠️ same | ★ login + version_info + assets + menu load |
| Log scan for tracebacks after upgrade/start | ⚠️ diagnostics shown | ❌ gate | ❌ gate | `buildDiagnostics` parses logs for display only ★ |
| Audit: actor, before/after SHA, reason | ⚠️ | ⚠️ | ❌ actor lost, rollback reason lost | ★ (F6) |

## 4. Promotion findings (ranked)

**F1 — High — Upgrades and tests depend on a manifest version bump.** `module_plan()` adds a module to
`-u` only when `version_key(incoming) > version_key(installed)`. If a developer edits a view, adds a
field or fixes data without bumping `version`, the check runs `--test-tags=/__hmlab_no_module_tests__`
(no tests), the upgrade Job does nothing for that module, and the new Python is deployed against an
un-upgraded schema. `/web/login` still returns 200, so the build is `succeeded`. Errors then appear at
runtime (missing columns, stale views). A lowered version is silently ignored.
*Fix*: compute changed modules from `compare(deployedSha...sha)` and upgrade them (plus installed reverse
dependents for tests), or fail the check with "files changed in X without a version bump". Reject version
decreases.

**F2 — High — PRD does not deploy the commit Staging tested.** GitHub's merge API always creates a new
merge commit. When PRD has commits Staging lacks (`behind_by > 0`: hotfixes, direct pushes), the merged
tree was never built or tested before it landed on the PRD branch. The PRD check (fresh PRD dump +
upgrade + tests) catches many problems, but only after the merge: a failure leaves the PRD branch ahead of
running PRD with unreleased code that every later push builds on, and recovery is a manual revert.
Staging data is also a one-time copy from the fork date, so Staging upgrades run on stale data.
*Fix*: require `behind_by == 0` and fast-forward the PRD ref to `headSha` (`PATCH git/refs`) so PRD's
SHA equals Staging's; before moving the ref, run a "promotion rehearsal" check Job of `headSha` against a
fresh PRD dump (the existing check Job already does this) and show its result in the preview. Optionally
offer "Refresh Staging from PRD".

**F3 — High — Any push to the PRD branch auto-deploys; Staging can be skipped.** The webhook enqueues
pushes to the PRD branch as PRD builds with no approval, so anyone with GitHub write access bypasses the
portal's owner-only merge. Development branches may also be merged straight into PRD after only an
empty-database check. The portal does not verify GitHub branch protection.
*Fix*: per-project "Require approval for PRD" (build stops at `checked` until an owner clicks Deploy, with
an optional maintenance window); check branch protection on the PRD branch and warn when absent; policy
option "PRD merges only from Staging".

**F4 — High — Rollback dump is local only and never pruned.** The pre-upgrade dump is written to
`<env>-build-backups`, a local PV on the same worker as the single-instance CNPG database. Losing that
node loses both. The latest RustFS backup may be up to 24 h old (daily 01:00). Each PRD build also leaves
`<id>-check.dump` and `<id>-production.dump`; nothing deletes them ("existing recovery files are never
silently deleted"), so the 2 Gi budget will eventually block every rollout with a backup failure.
*Fix*: upload the production dump to `portal-project-backups/` (reuse `backup-worker.py`) before the
upgrade; delete `-check.dump` when the check ends; keep the last N production dumps.

**F5 — Medium — Health gate is shallow and its deadline disagrees with the probe.** Success is one HTTP 200
from `/web/login?db=odoo`. The platform rolls back after 180 s, but the Deployment's startup probe allows
450 s (90 × 5 s): a slow but healthy start on a larger database will be rolled back. Broken assets,
broken menus or tracebacks after start are not detected.
*Fix*: align deadlines (or derive from DB size); add a smoke test: `/web/webclient/version_info`, an
authenticated JSON-RPC call as the Connect user, fetch `web.assets_web`/`web.assets_frontend` bundles,
load `ir.ui.menu` for admin; scan the upgrade log and the first 60 s of pod logs for `ERROR`/`Traceback`.

**F6 — Medium — Audit trail gaps.** The merge commit is authored by the GitHub App and the build record
has an empty `author` for portal merges, so who promoted is not recorded. All 4 `rolled_back` records
show only "Previous database and code restored…": the upgrade/readiness error is overwritten
(`failureMessage` is set only for backup failures). Build pods vanished after the 16 Nov node restarts
while Jobs remain, so logs are gone well before the 7-day TTL.
*Fix*: append-only promotion log in the catalog DB (actor, preview SHAs, merge SHA, build ID, outcome);
keep the first failure reason; copy build logs to RustFS when a build ends.

**F7 — Medium — Staging privacy.** Staging is a full PRD copy (PII, cloned human logins with real
passwords) on a public hostname. Neutralization stops mail and integrations but does not limit access.
*Fix*: optional anonymization script, IP allowlist or Envoy basic-auth for Staging, and an explicit
"contains production data" banner.

**F8 — Medium — One global serial worker.** `refresh()` steps the oldest active record and stops. A
Development check that ran 931 s on 13 Nov held every tenant's PRD rollout for 15 minutes; queue waits of
up to 97 s were observed. A fleet-wide SaaS release update serializes all tenants.
*Fix*: serialize per environment (and per worker node for disk I/O) with a small global concurrency (2–3);
keep the rollout lock as is.

**F9 — Low — Build sources in etcd.** 309 source ConfigMaps (153 MB) back 9 live builds; a large repo uses
63 parts (~24 MiB). Running pods depend on them (extracted at each start). Identical SHAs in Staging and
PRD are stored twice. At tens of tenants this approaches etcd's quota.
*Fix*: content-address parts by archive SHA-256 and share them; longer term build an immutable OCI image
or artifact per SHA in `registry.dev.odootec.com` and promote that digest (also closes F2's identity gap).

**F10 — Low — Platform observation.** Every Odoo Deployment runs `--max-cron-threads=0` and its egress
policy allows only PostgreSQL and DNS. Scheduled actions, outgoing mail and payment callbacks never run
in PRD. If that is intentional for the lab, document it; it also means neutralization does not protect
anything in practice yet.

Strengths worth keeping: exact-SHA and checksum-verified sources; repo code never runs in extraction;
PRD check against a fresh PRD dump before downtime; writes stopped before the rollback dump; advisory
lock between backups and upgrades; rollout lock annotation; durable phases that survive a portal
restart; preview pinned to SHAs; conflicts left for GitHub; no database ever copied into PRD; build pods
isolated by NetworkPolicy (DNS only, plus the job-DB policy).

## 5. Time breakdown (live, 7–14 Nov 2026)

| Phase | n | Median | Max | Where the time goes |
|---|---|---|---|---|
| Queue → check Job start | 36 | 5.6 s | 97 s | Packaging ConfigMaps; waiting behind other builds |
| Check Job (Stg/PRD) | 31 | 31 s | 120 s | pg_dump + restore + Odoo boot + planned -u/tests |
| Check Job (Dev) | 4 (+1 timeout) | 144 s | 240 s; one hit the 900 s deadline | Fresh install of base/web + all modules + tests (odoo container 220 s) |
| Check → backup start | 31 | 12 s | 39 s | 3 s poll per phase, quiesce, pod stop |
| Backup Job | 31 | 4 s | 8 s | Small DBs |
| Backup → upgrade | 31 | 2 s | 3 s | Poll |
| Upgrade Job | 31 | 14 s | 79 s | Odoo boot + -u + setup + neutralize |
| Deploy + health | 31 | 8.4 s | 12.7 s | Init extract < 1 s, Odoo start ~5 s |
| Restore Job (rollback) | 4 | 15 s | 23 s | — |
| **Total Stg/PRD** | 31 | **80 s** | 319 s | First SaaS build longest |
| **Maintenance (customer impact)** | — | **≈ 40 s** | — | Check → backup gap + backup + upgrade + deploy |

All databases are small today (2 Gi PVCs), so dump/restore is cheap; those phases grow linearly with
data because attachments are stored in PostgreSQL.

### Optimisations ranked by gain ÷ effort

| # | Change | Gain | Effort |
|---|---|---|---|
| 1 | Per-environment parallel worker (global cap 2–3) | Removes head-of-line waits (up to 15 min) | M |
| 2 | Upgrade/test only changed modules (F1 fix) | Correctness; fewer full `-u` | S–M |
| 3 | Dev: cache a template DB with base/web/enterprise installed per image digest (`createdb -T` or cached dump) | 30–90 s per Dev check | S |
| 4 | Dev: test changed modules + reverse deps instead of all | 50–150 s on large repos | S |
| 5 | Shorter poll while a rollout is in maintenance (or watch Jobs) | ~5–10 s less downtime | S |
| 6 | Directory-format `pg_dump -j` / `pg_restore -j` | Large at > 1 GB DBs | S |
| 7 | Share source ConfigMaps by archive hash; later OCI artifact | Less etcd I/O, faster packaging | M / L |
| 8 | Staging refresh via CNPG clone/snapshot instead of logical import | Minutes → seconds at size | M |
| 9 | Blue/green DB: upgrade a CNPG clone, then switch | Near-zero downtime | L |

Readiness probes are already fast (Odoo Ready ~5 s after start); tuning them gains little.
Filestore copying does not apply (attachments live in PostgreSQL).

## 6. Phased plan

**Phase 0 — quick fixes (1–3 days)**
* Keep the first failure reason on `rolled_back` records (F6).
* Record the portal actor on merges and in the build record (F6).
* Delete `-check.dump` after the check; retain the last N production dumps (F4).
* Align the 180 s deploy deadline with the startup probe (F5).
* Fail the check when a module's files changed without a version bump, and on version decreases (F1 stop-gap).

**Phase 1 — promotion safety (1–2 weeks)**
* Changed-module detection from Git diff → `-u` and tests for changed modules plus installed dependents (F1).
* Fast-forward-only promotion; PRD SHA = Staging SHA (F2).
* Promotion rehearsal: check Job of `headSha` on a fresh PRD dump before moving the ref (F2).
* Copy the pre-upgrade dump to RustFS (F4).
* Smoke test + traceback scan as a gate (F5).
* Static checks: manifest keys/depends/data files, CSV, `external_dependencies` (Checks table).

**Phase 2 — governance and speed (2–4 weeks)**
* Optional approval step and maintenance window for PRD; branch-protection check; "merge only from Staging" policy (F3).
* Per-environment parallel worker (F8).
* Dev template DB cache and changed-module tests (Opt. 3–4).
* Staging refresh, anonymization and access restriction (F2, F7).
* Archive build logs to RustFS (F6).

**Phase 3 — artifacts and zero downtime (later)**
* Immutable OCI image per SHA promoted by digest; drop source ConfigMaps (F9, F2).
* Blue/green database upgrade for large tenants.
* Decide on crons/egress for PRD (F10).
