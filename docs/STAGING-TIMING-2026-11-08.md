# Staging creation timing verification — 2026-11-08

Project: `hmlab-ee20-verify`. Same Production commit/database as the earlier
STG-N-1 test: `edf8a6f0cab60a516ef25546fa2fafe6eb4701de`.
This is a small initialized Odoo database, not an empty PostgreSQL database.

| Measurement | Earlier STG-N-1 | New STG-time-dedup |
|---|---:|---:|
| Reservation to Ready | 146.784 s | 92.825 s |
| Build record to Ready | 143.870 s | 92.811 s |
| Unnecessary Development pipeline | ~78 s | none |
| Staging database Ready after reservation | not measured here | 22.845 s |
| Isolated check Job | 23 s | 20 s |
| Safety backup Job | 5 s | 4 s |
| Upgrade Job | 12 s | 12 s |

Measured end-to-end improvement: approximately 37%. Browser/network and admission
latency before reservation add to the user-visible duration. One warm-cache lab
comparison is not a latency guarantee for all projects or larger databases. Job
runtimes are not additive end-to-end measurements: database readiness, source
packaging, Pod scheduling/startup, maintenance transitions and reconciliation
intervals also contribute.

New reservation: `2026-11-08T18:52:51.155Z`.
Ready: `2026-11-08T18:54:23.980Z`.
Build: `build-f2778c1611617d91b41bc47c668f4345`.
Exactly one Staging record exists for this branch/SHA, with no Development record.
Two subsequent duplicate signed HTTP pushes each returned 202 with this same ID,
without creating another pipeline or changing its successful completion time.

## Data and safety verification

- Production contact and attachment fingerprints were identical before/after.
- Staging copied all seven contacts and 38 stored attachment payloads, totaling
  12,838,807 bytes, with matching aggregate ID/content fingerprints.
- Staging `database.is_neutralized=True`; Production has no neutralized flag.
- The new HTTPS login returned 200 with certificate verification result zero.
- Isolated checks, copy/neutralization, maintenance, backup, bounded upgrade,
  rollback and HTTP readiness stages were preserved.
- The project still has two Staging environments: STG-N-1 and STG-time-dedup.
  Limits remain 2/project and 12/platform.

Under the user's explicit permission, the older STG-project-phases environment
was deleted through the portal to free one slot. Its GitHub branch and repository
were kept. PRD and STG-N-1 were preserved. No existing staging branch was promoted
and no source code was pushed to PRD for this performance test.

## Deployment and cleanup memory issue

Application source `2ec6594` deployed in portal revision 97. Revision 98 retains
that source and raises only the portal request to 128Mi and memory limit to 512Mi;
CPU remains 50m requested. The lab values file records these settings.

Deleting the older environment loaded about 64 MB of retained build ConfigMap
metadata and reproducibly OOM-killed the portal at its original 192Mi limit,
including with the test HTTP client outside its container. Cleanup persisted its
in-progress marker and was resumed safely after the memory correction, finishing
in 4.13 seconds. The new portal pod had no restarts during the subsequent test.
Customer Odoo worker/resource settings were not changed by this adjustment.

Possible future work is metadata-only/paginated cleanup and further measurement
of reconciliation and startup overhead. No safety stage was removed to improve
this timing, and no such follow-up is implicitly deployed.

## Regression validation

68 Node tests and 23 Python tests passed, plus repository guard and Helm lint.
Eight new tests exercise signed reserved-stage webhooks, duplicate orderings,
initial intent before GitHub branch creation, newer pushes, interrupted retry,
non-blocking deferral, genuine Development and pre-fix queued duplicate handling.
Raw operational evidence stays in ignored `artifacts/staging-dedup/`.
