# OdooTec projects portal: browser test plan

Run with Claude in Chrome on the owner's signed-in Chrome (the owner signs in; Claude never types passwords or MFA
codes). Test projects only: `build-e2e-test` (Odoo 20: PRD, STG-1, STG-2, dev-feature, main) and `odoo10-test`
(Odoo 10). Never real customers. Each result is checked on screen and, where it matters, against the cluster.

**R** = read-only (opens screens and dialogs, always cancels). **C** = changes data; run only after the owner's OK,
one at a time.

## 1. Navigation and branches
| # | Kind | Case | Expected |
|---|---|---|---|
| 1.1 | R | Branch list | PRD under Production; STG-1, STG-2 under Staging; dev-feature, main under Development; status dots |
| 1.2 | R | Top menu | Branches, Builds, Status, Audit Logs, Settings open; Documentation/FAQ marked unavailable |
| 1.3 | R | Tabs per kind | Production: Shell, Monitor, Logs, Backups, Settings. Staging adds **Mails**. Development: no Shell/Monitor/Logs/Backups/Mails |
| 1.4 | R | Browser console | No errors while navigating |

## 2. History and Connect
| # | Kind | Case | Expected |
|---|---|---|---|
| 2.1 | R | PRD History | One card per deploy; merge cards list merged commits and "merged via OdooTec"; relative times; one status per card |
| 2.2 | R | Connect menu | Opens the Connect-as list of internal and portal users (no service users) |
| 2.3 | R | Connect | Opens Odoo signed in (new tab), then closed |
| 2.4 | R | Connect as a test user | Pick an internal test user; Odoo opens signed in as that user; tab closed afterwards |

## 3. Builds
| # | Kind | Case | Expected |
|---|---|---|---|
| 3.1 | R | Builds list | Production, Staging, Development sections; filters by environment and text |
| 3.2 | R | Build logs | Errors/warnings and full log tabs; level filter; download name |
| 3.3 | R | Roll back… | Only on the newest successful PRD build; preview shows now-running → returns-to and files; Code only / Code and data with reasons; Cancel |
| 3.4 | C | Roll back (code only) | Rollback commit on PRD, build runs, Production returns to the previous revision |
| 3.4a | C | Roll back (code and data) | After an update that upgraded a module and a record written since: Code and data offered (Code only greyed with the reason); data-loss line; button disabled until the project name is typed; Backups shows *Code and data rollback*; maintenance, then the previous revision served, the record gone, a *Before rollback* backup, a rollback commit and its build; Audit Logs "Code and data" |
| 3.5 | R | Rebuild with fresh data (Staging) | Confirmation dialog explains data replacement; Cancel |

## 4. Staging and merging
| # | Kind | Case | Expected |
|---|---|---|---|
| 4.1 | R | Create Staging: invalid names | Messages for too long, bad first character, spaces/slashes/dots/underscores, Production name; button off |
| 4.2 | R | Create Staging: duplicates | "STG-1", "stg-1" (letter case), "dev-feature" refused with "already exists" |
| 4.3 | C | Create Staging with a new name | Staging created from Production, builds, appears in the list |
| 4.4 | R | Merge preview | Dev/Staging source into any other branch; Production never a source; commits, files, checks state; Cancel |
| 4.5 | C | Merge STG/Dev into another branch | Merge commit "via OdooTec", target builds |
| 4.6 | C | Delete branch | Exact-name confirmation; environment and its backups removed |
| 4.7 | C | Staging lifecycle | 4.3 then 4.6 on the same new branch: builds from Production, then deleting it removes its environment, database and backups (checked on the cluster) |

## 5. Backups and restore
| # | Kind | Case | Expected |
|---|---|---|---|
| 5.1 | R | PRD Backups list | Daily schedule and retention line; Show system backups reveals Before update/import |
| 5.2 | R | Create Backup dialog | Opens with comment field; Discard |
| 5.3 | R | Restore… dialog | Lost-data warning, revision warning when different, Check backup; Cancel |
| 5.4 | C | Restore a backup on PRD | Check passes, Review and import, safety backup, Odoo back; timings fast (one-transaction-free replay) |
| 5.5 | R | Staging Backups | Own list, no daily schedule, Create Backup, note about Production-derived data |
| 5.6 | R | Load a Production backup… (Staging) | Lists PRD backups, warning about Production data; Cancel |
| 5.7 | C | Load a Production backup into STG | Check, Review and import, Staging neutralized |
| 5.8 | C | Create Backup on Staging | Appears in the Staging list, Download works |
| 5.9 | C | Create Backup on PRD and download | Listed with the comment; the download is a ZIP with the database dump and filestore, named after the project and time |
| 5.10 | C | Data after 5.4 / 5.7 | A record changed after the backup is back to its backed-up value; the safety backup is listed under system backups; Staging mail server and crons neutralized |

## 6. Logs, Monitor, Mails, Shell, Status
| # | Kind | Case | Expected |
|---|---|---|---|
| 6.1 | R | Logs | "health checks hidden"; no `/web/login?db=odoo` 200 lines; search and level filters |
| 6.2 | R | Monitor | System, Storage and HTTP sections load (charts, tiles, donuts, deploy markers) |
| 6.3 | R | Mails (STG-1) | Lists the digest mail; opens as plain text; links listed; Production has no Mails tab |
| 6.4 | R | Shell | Opens and shows the OdooTec banner; exit without commands |
| 6.5 | R | Status page | Off-site backup storage and Production database wording; no internal IPs or "HMLAB" |
| 6.6 | C | Real mail in Mails | Trigger a password reset or invitation in Staging's Odoo; it appears in Mails as "Not sent (Staging)" with readable text and its links |
| 6.7 | C | Shell command | Run a harmless command (`ls`, `pwd`); output shown; exit closes the session |

## 7. Settings
| # | Kind | Case | Expected |
|---|---|---|---|
| 7.1 | R | Project Settings | Name, collaborators, SSH, Production size, Odoo workers (worker limits shown), Development settings, delete section |
| 7.2 | R | Branch Settings | Per-branch settings and Inactivity Stop; no save |
| 7.3 | C | Production size and Odoo workers | Change, save, rollout runs, new size shown; then change back |
| 7.4 | C | Inactivity Stop | Staging stops after the idle time; the next visit starts it again |
| 7.5 | R | Subscription limits | Staging and Development branch limits shown; creating one beyond the limit is refused with a clear message |

## 8. Roles (needs a second GitHub account in another Chrome profile)
| # | Kind | Case | Expected |
|---|---|---|---|
| 8.1 | R | Developer view | Only their Staging; no Production data, Backups, Settings; Mails and Logs for their Staging |
| 8.2 | R | Developer direct URLs | Production API calls refused (403) |
| 8.3 | C | Collaborator added and removed | Added in Project Settings: the second account sees the project with its role; removed: access ends on the next request |

## 9. Odoo 10 (`odoo10-test`)
| # | Kind | Case | Expected |
|---|---|---|---|
| 9.1 | R | History, Logs, Connect | Work as on Odoo 20 |
| 9.2 | C | Odoo 10 push | Push builds and deploys; the build log warns that repository tests do not run on Odoo 10 |
| 9.3 | C | Odoo 10 failing push | A syntax error fails the checks with a readable reason; the environment keeps serving |

## 10. Push, merge and failure scenarios (Odoo.sh workflow)
Pushes are commits in GitHub's web editor (owner's Chrome); merges and rollbacks in the portal. After every step the
branch head is compared with the serving revision (`hmlab.io/git-revision`, scenario 17), and PRD is probed every 2 s
(`/web/login`) while it changes. Odoo.sh references: §4 branch matrix, §6 merges, §7 upgrades, §8.1 failures, §9.1 rollback.

| # | Kind | Case | Expected |
|---|---|---|---|
| 10.1 | C | Push to STG-1 (comment in `probe.py`) | Checks pass; zero-downtime rollout |
| 10.2 | C | Merge STG-1 → STG-2 with a version bump | Merge "via OdooTec"; full upgrade with maintenance |
| 10.3 | C | Syntax error pushed to STG-2 | Checks fail naming file and line; STG-2 keeps serving |
| 10.4 | R | Merge the broken STG-2 → PRD | Refused |
| 10.5 | C | Merge STG-1 → PRD (code only) | Pre-update backup; no downtime |
| 10.6 | C | Roll back that update | Rollback commit; previous revision served; no downtime |
| 10.7 | C | PRD push that breaks only a test (no version bump) | Checks run the changed module's tests and fail; PRD unchanged |
| 10.8 | C | Cleanup | Every branch green |
| 10.9 | C | Conflicting edits, then merge | "GitHub found merge conflicts"; nothing merged |
| 10.10 | R | Merge with nothing new | "No new code to merge" |
| 10.11 | C | Push to the target after opening the preview | "Branches changed since the preview" |
| 10.12 | C | Version bump on STG-1 | Full upgrade; database module version updated |
| 10.13 | C | Data file change without a version bump | Code-only; database record unchanged |
| 10.14 | C | Failing migration with a version bump (STG-2) | Checks fail; STG-2 keeps serving; fix-forward recovers |
| 10.15 | C | Merge a version bump into PRD, then Roll back… | Maintenance plus pre-update backup; Roll back refuses and points to Restore |
| 10.16 | C | New Development branch from Staging, then merge it into Staging | Listed under Development, checks pass, merge builds the target |
| 10.18 | C | Rebuild STG-1 with fresh data | Production copy, neutralized: dummy mail server, crons off |
| 10.19 | R | Production as a merge source | Not offered |
| 10.20 | C | Push a version bump to PRD, write a record, then Roll back… → Code and data | Backup checked against the previous code; maintenance, safety backup, restore; previous revision served; record gone; rollback commit and its build without downtime |

### Results 2026-11-26 (`build-e2e-test`, `platform-setup` 306, then 307 from 10.7 rerun on)
Times are queue → finished from the build record; "maint." is the PRD probe's 503 window.

| # | Result | Time | Notes |
|---|---|---|---|
| 10.1 | Pass | 71 s (checks 33 s) | |
| 10.2 | Pass | 91 s | ≈46 s maintenance; 0.7 → 0.8 |
| 10.3 | Pass | 10 s | "SyntaxError … probe.py line 18" |
| 10.4 | Pass | instant | Message repeats "review again" (open) |
| 10.5 | Pass | 74 s | Pre-update backup 9 s; probe 42/42 OK |
| 10.6 | Pass | 75 s | Probe 44/44 OK |
| 10.7 | **Failed on 306, pass on 307** | 78 s / 36 s | 306 ran no tests on code-only pushes and deployed it; fixed by PR #483 |
| 10.8 | Pass | 75 s | PRD test restored (code-only, probe 39/39) |
| 10.9 | Pass | 68 s to resolve | The preview cannot predict conflicts |
| 10.10 | Pass | instant | |
| 10.11 | Pass | 69 s build | |
| 10.12 | Pass | 94 s | ≈49 s maintenance; STG-1 database 20.0.1.0.9, PRD still 0.8 |
| 10.13 | Pass | 70 s | Tested `e2e_probe`; record stayed `v1.0.1` |
| 10.14 | Pass | 50 s | Earlier migration-only push passed checks, then superseded. Fix-forward (delete the migration) 95 s, full upgrade |
| 10.15 | Pass | 96 s | Off-site pre-update backup; 503 maintenance 14:08:58–14:09:42 (≈44 s), 44 × 200 otherwise; Roll back refused |
| 10.16 | Pass | Dev checks 181 s; STG-2 67 s | Ran on new branch `dev-s16` (old `dev-feature` uses an `addons/` layout and would duplicate the module) |
| 10.17 | Pass | — | Serving = head after every success; unchanged after every failure |
| 10.18 | Pass | 122 s | Mail server `invalid:1025`; 1/21 crons (Auto-vacuum); `database.is_neutralized`; Staging base URL |
| 10.19 | Pass | — | No merge button on PRD |
| 10.20 | Gap found, fixed, pass | 96 s + 97 s + 77 s | First attempt (portal 313) stuck: previous revision's sources pruned; fixed by #504 (portal 314). Rerun 19:25–19:31 UTC: update 50191c6, rollback 19:27:34–19:29:11, maintenance ≈52 s, record gone, e2e_probe 0.9, d2c93d1 deployed without downtime |

Observations: the merge dialog defaulted the target to PRD even for a Development source; a failing `post-migrate.py`
was reported "while loading e2e_probe/data/probe.xml"; the merge-refused message repeated "review again". All three
fixed in PR #485 (deployed as portal 308 / UI 128). Not fixed: a fresh Staging keeps Production's
`database.uuid` (Odoo's neutralization does not change it).

### Results 2026-11-26, batch 2 (`platform-setup` 314, then 315 from the 5.7 retest)
| # | Result | Time | Notes |
|---|---|---|---|
| 5.9 | Pass | 8 s backup | Comment shown; download 4.3 MB ZIP `<project>-<backup id>.zip` with `dump.sql` + `manifest.json` (attachments are in the dump; no separate filestore) |
| 5.4 | Pass | check 31 s; 54 s confirm → Ready | 503 maintenance ≈51 s |
| 5.10 | Pass | — | Value changed after the backup restored; *Before import* safety backup listed |
| 5.7 | **Failed on 314, pass on 315** | check 33 s; 56 s confirm → Ready | 314: safety backup *AccessDenied* (prefix `-import-rollback` not allowed by the scoped key), STG-1 unchanged; fixed by #506. 315: Production data loaded, STG-only value gone, mail `invalid:1025`, 1/21 crons, neutralized, Staging base URL |
| 5.8 | Pass | 7 s | Staging backup listed with comment; ZIP download |
| 4.7 | Blocked, then **pass** (2026-11-28) | build 89 s; delete 55 s | First run: limit of 2 Staging reached. Rerun after deleting STG-2 (owner approved; branch and 49 cluster objects gone in ≈60 s). STG-47 from PRD: same `e2e_probe` 0.9 and partners as PRD, neutralized, own URL 200. A manual backup was added, then STG-47 deleted (wrong-case name keeps the button off): GitHub branch, 40 cluster objects, CNPG database, 2 PVs, backup ZIP+JSON, build records removed; URL 404 |
| 7.5 | Pass (limit) | — | "This project has reached its limit of 2 Staging environments"; button stays off |
| 6.6 | Pass | — | Chatter message to a test contact listed "Not sent (Staging)" with text and links. Odoo's invitation (immediate send) is refused and kept nowhere on neutralized Staging. Cosmetic: preview text shows as a duplicate first line; empty From |
| 6.4, 6.7 | Pass | — | Banner, `pwd`, `ls`, `exit` (banner lists `hmlab-storage`: wording, see 12.4) |
| 2.3, 2.4 | Pass | — | STG-1 as administrator; PRD as internal user (not admin). STG-1 shows Connect as only after its next deploy |
| 9.1 | History, Connect pass; Logs **failed on 314, opens on 315** | — | "Log response exceeded the size limit" (Odoo 10's 3,000-line tail); #506 keeps the newest lines. Live check on 315 ran on a short log (pod restarted 19:58) |
| 9.2 | Pass | 62 s | README push; no downtime; warning "Odoo 10: repository tests are not run by the platform checks" |
| 9.3 | Pass | 10 s | "SyntaxError: invalid syntax in probe10/__manifest__.py line 1"; PRD kept serving; cleanup push deployed (106/106 probes 200) |

### Retest after the security fixes (2026-11-28, `platform-setup` 333, `platform-ui-preview` 141)
The audit fixes deployed in 320–333 and UI 140–141 touched areas already tested on 319/139. Retested in Chrome
17:59–18:21 UTC on `build-e2e-test`.

| # | Result | Time | Notes |
|---|---|---|---|
| 12.1, 12.4, 12.5 | Pass | — | Projects, Infrastructure, Builds, Status, Audit Logs open with no console errors (static pages from `hmlab-terminal-assets` 3); Monitor draws with the 329 pod patterns; all pages HSTS one year; signed-out landing page has the Security menu and no internal words. Cosmetic: Audit Logs labels "Create Staging" with stage "Development · <name>" |
| 2.4 | Pass | — | PRD Connect as an internal user: Odoo session uid 6, not admin (connect version 3) |
| 2.3 | **Gap found, fixed, pass** | build 57 s | STG-48 and recreated STG-2 opened the chosen user. STG-1 kept its pre-25 Nov image (no `/hmlab/connect/version`) because builds reused its own Deployment image. Fixed by PR #594 (portal 334, UI 142): Staging builds use Production's pinned image. Retest: push `93b4c60` (18:34:25–18:35:23) moved STG-1 to PRD's image; connect version 3; Connect as opened uid 6, not admin |
| 6.4, 6.7 + hidden input | Pass | — | New banner (`odootec-*`, "Input not shown on screen … not recorded"); `read -s` answer stored as `? [input not shown on screen; not recorded]` |
| 5.8/5.9 old backups | Pass | — | PRD lists 24 system + 2 manual backups (26 stored, none with `recordUid` yet); a 26 Nov backup downloads (Audit Logs Done) |
| 5.7 | Pass | check 27 s; apply 47 s | Today's PRD daily into STG-1; safety backup; neutralized, mail `invalid:1025`, 1/21 crons |
| 10.18 | Pass | 96 s | Rebuild with fresh data on STG-1; a README push `87006d0` then deployed in 66 s without downtime |
| 4.6/4.7 via Settings | Pass | delete 57 s | STG-48 from PRD (94 s), ZIP upload validated, manual backup; branch Settings › Delete Staging removed 40 objects, 2 PVs, backup (2 objects), import upload (3 objects) and the import record; URL 404. GitHub branch kept as the dialog says (shown under Development; deleted afterwards) |
| 4.3 | Pass | 99 s | STG-2 recreated after its deletion; the deleted-name guard did not refuse it; connect version 3 |
| 1.x | Pass | — | Sign out: `/api/projects` has no user and no projects; Sign in with GitHub used the owner's GitHub session (no password typed) |

## 11. More failure cases
| # | Kind | Case | Expected |
|---|---|---|---|
| 11.1 | C | Broken XML data file (Staging) | Checks fail naming the data file; Staging keeps serving |
| 11.2 | C | Missing dependency in `__manifest__.py` | Checks fail naming the missing module |
| 11.3 | C | Broken `ir.model.access.csv` | Checks fail naming the CSV and the bad row |
| 11.4 | C | Two quick pushes to one branch | The older build is superseded; the newer one deploys |
| 11.5 | C | Push while the same branch is building | Second build waits, then runs; no overlap |
| 11.6 | C | Merge while the target is building | Merge refused until the target's build finishes ("has a build in progress. Wait for it to finish"); the merge button stays off |
| 11.7 | C | Production upgrade that fails after checks pass | Trigger: a migration that raises unless `database.is_neutralized` is set (passes on the neutralized check copy, fails on Production). Expected: maintenance, snapshot + backup, upgrade fails, database restored from the snapshot, previous code back |

### Results 2026-11-27 (`build-e2e-test` STG-2, `platform-setup` 318)
Failure pushes and pushes A–C in GitHub's web editor (Claude in Chrome); the precise-timing push for 11.5 and the
cleanup reverts with git. Times run from the push to the end of the build. Each failure commit also bumped the module version where needed and was reverted afterwards.

| # | Result | Time | Notes |
|---|---|---|---|
| 11.1 | Pass (message fixed) | 13 s | STG-2 kept serving. Message lacked the file ("ParseError: mismatched tag: line 5, column 35"); #519 names it ("Invalid XML in e2e_probe/data/probe.xml: …"). Re-pushed on 319: "ValueError: Invalid XML in e2e_probe/data/probe.xml: …" |
| 11.2 | Pass | 29 s | "You try to upgrade the module e2e_probe that depends on the module: e2e_missing_dep" |
| 11.3 | Pass (message fixed) | 24 s | Caught without a version bump. Card said "Failed to initialize database `odoo`"; #519 keeps "file e2e_probe/security/ir.access.csv could not be processed: No matching record found for name 'e2e.missing.model'". Re-pushed on 319: card shows the CSV file and cause |
| 11.4 | Pass | A 36 s, B 86 s | Push A superseded ("Newer commit arrived before production was changed"); B, 10 s later, queued and deployed |
| 11.5 | Pass | — | E pushed 19:14:14 during D2's upgrade; E queued, started 19:14:40 after D2 succeeded 19:14:32; no overlap |
| 11.6 | Pass (refused by design) | — | Merge dialog: "Staging (STG-2) has a build in progress. Wait for it to finish"; button off. Expected result updated |
| 11.7 | Pass | 92 s | Portal 319, PRD: migration added (code only, no downtime), then the version bump: checks passed 19:45:05; maintenance 19:45:14–19:46:04 (25 × 503); upgrade failed naming `post-migrate.py line 6`; pre-upgrade database and previous code restored ("Rolled back"); e2e_probe stayed 0.9, data kept. Cleanup reverted both commits (f75c490, no downtime) |

## 12. Interface quality (read-only)
| # | Kind | Case | Expected |
|---|---|---|---|
| 12.1 | R | Console on every page and tab | No errors |
| 12.2 | R | Phone width (about 390 px) | Every tab usable; no sideways scrolling; dialogs fit |
| 12.3 | R | Dark mode | Every tab readable; charts and badges keep contrast |
| 12.4 | R | Wording sweep | No "Kubernetes", "HMLAB", internal addresses or stack traces in any message |
| 12.5 | R | Logs and build logs | Filters work; download file names; Monitor charts load |

### Results 2026-11-27 (portal 319 / UI 138, Claude in Chrome, 19:55–20:02 UTC)
| # | Result | Notes |
|---|---|---|
| 12.1 | Pass | No console errors on 17 pages (Projects; PRD History, Monitor, Logs, Backups, Branch Settings, Shell; Builds, Status, Audit Logs, Project Settings; STG-1 Mails, Backups; dev-s16; odoo10-test Logs) |
| 12.2 | **Gap found, fixed (UI 139)** | At 390 px (a 390 px window measured live; screenshots from demo mode): 10 of 12 pages fit and the Create Backup dialog fits. **Audit Logs** is 844 px wide (header, filters, table) and **Status** 682 px (header illustration). Fixed by #523; live recheck: all 390 px |
| 12.3 | Pass | History, Builds, Backups, Audit Logs, Monitor readable in dark mode; badges keep contrast |
| 12.4 | Pass with notes | Portal text clean. "HMLAB" only in content: an old commit title ("via HMLAB"), Odoo's own log lines (`/opt/hmlab/addons`, `hmlab_shared_state`), and odoo10-test's older startup line "HMLAB: report.url was not synchronized" (current code has no prefix; replaced on its next workload update) |
| 12.5 | Pass | Logs search "WARNING" 43 → 12; level "Warnings and errors" 12; build-log dialog: full log, errors & warnings, filters, First error, Copy, Download; Monitor 24 charts; Odoo 10 Logs opens on a full-day log (9.1 fix live) |

## 13. Next run
Proposed order (about 1.5 hours on `build-e2e-test`, plus `odoo10-test`): 5.9, 5.4 and 5.10 (Production data is
replaced and Odoo is offline for a few minutes while the restore applies), 5.7, 5.8, 4.7, 6.6, 6.4 and 6.7, 2.4,
then 9.1–9.3. Section 8 (including 8.3) needs the owner to sign in a second GitHub account in another Chrome profile.
Sections 11 and 12 can follow in a separate session.

For the report: save screenshots during the run (not afterwards); take phase timings from the build or import
records; probe Production every 2 s while it changes; record start and end times in UTC.

Not covered by the browser: typing passwords or sign-in codes (the owner signs in), real customer projects, load
and performance (many users, large databases), and node or database failure during an update (cluster tests).

