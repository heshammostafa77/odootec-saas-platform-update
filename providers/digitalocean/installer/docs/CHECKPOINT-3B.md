# 3B — selected-target portal integration (2026-11-10)

Completed for offline development. `portal_config.py` compiles fresh owner/App
installation, registry releases, namespaces, domain/Gateway, storage, operator
contracts, monitoring and HTTPS backup trust from explicit settings/Secret names.
It emits productionTransportEnabled=false/providerAcceptance=false. Destination
image references are relocated inventory, not proof those images were published.

The actual maintained `githubRoutes` handler accepts a branded in-memory harness;
legacy/server startup still refuses lifecycle enablement. No live adapter exists.
Sixteen actual handler tests cover OAuth PKCE/callback, unauthorized accounts,
signed push/dedup, existing and new private repository workflows, PRD from main,
owned CSI/readiness retry, custom staging with Production data source/neutralization,
Connect, commit/log/storage/Monitor endpoints, code-only promotion, manual/daily
backup, version-pinned download, browser import validation/completion/failover,
and the administrator shell. The shell test binds only 127.0.0.1 with fake exec;
no remote socket or real GitHub/Kubernetes/S3/database is used. Tests are synthetic,
including all signing keys, test records and attachment/archive bytes.

Cloud operations use the shared UID-bound coordinator and durable reservations.
Manual backup/import Jobs use bounded emptyDir scratch, destination pull Secret,
selected images/credentials/CA, resource admission and owner UID. Daily UTC Jobs
are explicitly coordinated, one per day after the configured time; native CronJobs
cannot bypass admission. Backup scheduling is Production only. Import's isolated
validation is followed by explicit environment-name confirmation, maintenance and
a fresh full safety backup. Verified source/apply/safety versions bind the worker
reads; changed primary epochs retain maintenance/recovery_required. Builds/deletion
cannot run while import owns the environment. Successful import clears that lock.
Existing versioned objects are retained; no automatic object deletion was added.

Manual worker overlays use pinned-version full archive readback, checksum/size and
HTTPS-origin/custom-CA checks, plus the existing pinned-primary subprocess guard.
Actual PostgreSQL restore, archive payload preservation and physical primary fencing
still require real acceptance. Helper fake-S3 tests are not a database restore test.
Worker Python is delivered in ConfigMaps; this does not publish a new worker image.

`portal_permissions.py` emits a review-only namespace Role proposal, never active
Helm/install RBAC. It explains Secret get/list payload access and exec/Job risks;
Kubernetes RBAC cannot enforce installation labels. Active preview remains read-only.

Known deliberate blocks: production transport, portal live startup, project rename,
manual failed-build retry/recovery unlock, object retention deletion and real-provider
adapters. A new signed push uses the checked pipeline. Source UI remains unchanged,
so blocked controls may report 409 rather than being hidden in this offline candidate.
Manual validation reports/object inventory still depend on the future trusted store
adapter; its real pagination, metadata integrity, origin and byte-stream behavior
must be reviewed/tested before activation. Logs/metrics tests prove routing/scope,
not telemetry collection or dashboard data on a real cluster.

Full scripts/check.py passes 403 tests: 120 local Python, 93 local Node, 88 frozen
Node, 35 frozen Python, 13 actual overlay build and 54 compatible package Node.
Publication guard, Helm lints, actual rendered audit and source parity pass.
No HMLAB/cloud resources, DNS, GitHub Apps, images or existing data changed.

Next: 3C parity/update/resume evidence, then 3D offline candidate/runbook.
