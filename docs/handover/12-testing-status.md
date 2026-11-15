# 12 Testing status

[Index](00-index.md) · [Local commands](02-repository-map.md#local-commands)

## Coverage in checked-in source

| Suite | Coverage and evidence |
| --- | --- |
| Portal | **[code]** `c59af69` has 31 Node and 9 Python test files under `tests/`. These cover branch/provisioning/cleanup, catalog, Envoy migration, capacity and deduplication, builds and rollback guards, access and Shell, backups/imports, SaaS package and operations paths. `scripts/check.sh` runs them along with the repository guard and optional Helm lint. Evidence — `git ls-tree -r --name-only c59af69 tests`, `c59af69:scripts/check.sh`. |
| React portal | **[code]** `c59af69` has 15 UI test files. Package workflow includes TypeScript, Node tests and Vite. Fixtures exercise UI and API contracts; these do not authenticate to the deployed backend by themselves. Evidence — `git ls-tree -r --name-only c59af69 ui-preview/tests`, `c59af69:ui-preview/package.json`, `ui-preview/README.md`. |
| Store | **[code]** `3579f14` includes `flow.test.mjs`, `managed-flow.test.mjs`, and `csp-reports.test.mjs`. PostgreSQL integration uses separate disposable database configuration; the provider and mail flows have fixture coverage. `live-managed-smoke.mjs` is separate, can create a live tenant and was not run here. Evidence — `git ls-tree -r --name-only 3579f14 store/tests`, `3579f14:store/README.md`, `store/package.json`. |
| SFTP gateway | **[code]** Gateway package tests run under Node; portal also tests SFTP import and multipart handling. Evidence — `c59af69:sftp-gateway/package.json`, `sftp-gateway/tests/gateway.test.mjs`, `tests/project-sftp-imports.test.mjs`, `tests/import-multipart.test.mjs`. |
| Installer | **[code]** Installer checkpoint `767d0c0` records 453 installer tests and 67 React tests plus TypeScript/Vite, both UI render modes, Helm and locked-schema verification. These numbers are historical and scoped to that checkpoint. Evidence — installer `docs/CHECKPOINT.md` under “React source synchronized”, `scripts/check.py`, `git ls-tree -r --name-only 767d0c0 tests`. |

## Recorded verification and current observations

- **[code]** Previous HMLAB checkpoint records portal source `ee64b31` with 129 JavaScript and 41 Python tests and 71 UI tests. This is a historical source-specific run. Evidence — `f12bd22:docs/CHECKPOINT.md` under “Customer instance monitoring”.
- **[code]** For Store 41 the checkpoint records disposable PostgreSQL integration and local browser checks, plus live Store API/customer-directory acceptance and unchanged sample tenant workloads. Evidence — `f12bd22:docs/CHECKPOINT.md` under “Store Admin Customers directory”.
- **[code]** The November 14 cutover checkpoint records a checks-only Construction Kit build with 242 passing Odoo tests, along with post-cutover HTTP and backup checks. It calls for measurements during overlapping builds and backups. Evidence — `f12bd22:docs/CHECKPOINT.md` under “Post-cutover health check”.
- **[code]** The isolated November 12 HA pilot exercised graceful primary-pod deletion. The tuned test reported 18.47 seconds to sustained writes with session and attachment survival, with some request failures. It did not exercise abrupt loss or asynchronous acknowledged-write durability. Evidence — `066ef8f:docs/CHECKPOINT.md` under “Odoo PostgreSQL failover pilot”.
- **[cluster]** The live handover used read-only Kubernetes, workload and release checks and verified sample deployed source hashes. The failover pilot currently has 1/2 PostgreSQL Ready; all 12 project clusters had their desired Ready count. Two November 15 backup Jobs completed successfully. Evidence — [system overview](01-system-overview.md#scope-and-baseline), [backup job commands](03-infrastructure-inventory.md#i3-backup-objects-and-job-outcomes).

## Unverified

- **[assumed]** No fresh application, CI, signed-in browser, job-isolation, restore or load suite was executed as part of this handover. Coverage at the exact assembled deployed artifact and current test totals are unverified. Evidence — the checked-in suite entry points above and [metadata commands](01-system-overview.md#read-only-evidence-commands).
- **[assumed]** Real cloud-provider acceptance, abrupt worker failure, authenticated production journeys and the latest archive contents need independent evidence. Evidence — installer `docs/CHECKPOINT.md`, `066ef8f:docs/CHECKPOINT.md` failover pilot, `f12bd22:docs/CHECKPOINT.md` “Next action”.
