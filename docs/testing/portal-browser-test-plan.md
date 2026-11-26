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
