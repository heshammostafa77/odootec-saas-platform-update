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
| 1.2 | R | Top menu | Branches, Builds, Status, Settings open; Audit Logs/Documentation/FAQ marked unavailable |
| 1.3 | R | Tabs per kind | Production: Shell, Monitor, Logs, Backups, Settings. Staging adds **Mails**. Development: no Shell/Monitor/Logs/Backups/Mails |
| 1.4 | R | Browser console | No errors while navigating |

## 2. History and Connect
| # | Kind | Case | Expected |
|---|---|---|---|
| 2.1 | R | PRD History | One card per deploy; merge cards list merged commits and "merged via OdooTec"; relative times; one status per card |
| 2.2 | R | Connect menu | Opens the Connect-as list of internal and portal users (no service users) |
| 2.3 | R | Connect | Opens Odoo signed in (new tab), then closed |

## 3. Builds
| # | Kind | Case | Expected |
|---|---|---|---|
| 3.1 | R | Builds list | Production, Staging, Development sections; filters by environment and text |
| 3.2 | R | Build logs | Errors/warnings and full log tabs; level filter; download name |
| 3.3 | R | Roll back… | Only on the newest successful PRD build; preview shows now-running → returns-to and files; "Data is kept"; Cancel |
| 3.4 | C | Roll back (code only) | Rollback commit on PRD, build runs, Production returns to the previous revision |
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

## 6. Logs, Monitor, Mails, Shell, Status
| # | Kind | Case | Expected |
|---|---|---|---|
| 6.1 | R | Logs | "health checks hidden"; no `/web/login?db=odoo` 200 lines; search and level filters |
| 6.2 | R | Monitor | Charts load |
| 6.3 | R | Mails (STG-1) | Lists the digest mail; opens as plain text; links listed; Production has no Mails tab |
| 6.4 | R | Shell | Opens and shows the OdooTec banner; exit without commands |
| 6.5 | R | Status page | Off-site backup storage and Production database wording; no internal IPs or "HMLAB" |

## 7. Settings
| # | Kind | Case | Expected |
|---|---|---|---|
| 7.1 | R | Project Settings | Name, collaborators, SSH, Production size, Odoo workers (worker limits shown), Development settings, delete section |
| 7.2 | R | Branch Settings | Per-branch settings and Inactivity Stop; no save |

## 8. Roles (needs a second GitHub account in another Chrome profile)
| # | Kind | Case | Expected |
|---|---|---|---|
| 8.1 | R | Developer view | Only their Staging; no Production data, Backups, Settings; Mails and Logs for their Staging |
| 8.2 | R | Developer direct URLs | Production API calls refused (403) |

## 9. Odoo 10 (`odoo10-test`)
| # | Kind | Case | Expected |
|---|---|---|---|
| 9.1 | R | History, Logs, Connect | Work as on Odoo 20 |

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

Observations: the merge dialog defaulted the target to PRD even for a Development source; a failing `post-migrate.py`
was reported "while loading e2e_probe/data/probe.xml"; the merge-refused message repeated "review again". All three
fixed in branch `fix/merge-default-and-messages` (pending deploy). Not fixed: a fresh Staging keeps Production's
`database.uuid` (Odoo's neutralization does not change it).
