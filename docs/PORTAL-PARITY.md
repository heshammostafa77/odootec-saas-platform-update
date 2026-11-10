# Offline feature parity and activation boundaries

Task 3C, 2026-11-10. This is a source/test matrix, not a live acceptance report.
The preserved HTML/addon/terminal assets remain byte-identical. Cloud handlers
are exercised only through the branded in-memory harness; the normal server and
Helm preview cannot activate them. One replica/Recreate remains required.

| Area | Offline evidence | Remaining live gate or deliberate limit |
| --- | --- | --- |
| Sign-in, owner/App, OAuth PKCE, subscriptions | actual handler + compatible subscription tests | fresh App configuration, callback/browser cookies and account permission review |
| Envoy-only routing, workers, expiry | actual packaged 2/0/4 controls, compensation, two-route expiry/renewal, UID guards and schema-checked policies | target compiled gzip, client trust, HTTP 101, memory/upload limits and browser acceptance; see ENVOY-ONLY-INSTALLER.md |
| Existing/new repo, PRD from main, signed push | actual fake GitHub requests and dedup/initial build queue | real App API/webhook delivery, source fetch and registry pulls |
| Enterprise 18/19/20 and Community 20 | all eight Production/Staging profile renders use compiler + saved release operator contracts | independent licensed image publication and destination pulls |
| Staging and development | custom staging fork, own neutralized database spec, bounded admission; preserved development factory and cloud rollout tests | database copy/neutralization and email/network isolation on real Pods; no claim of real data copy from fixtures |
| Promotion | reviewed source/base SHAs, Git merge only, unchanged PRD database object; separate rollout state-machine tests | real checks, verified backup, maintenance, upgrade and recovery acceptance |
| History/Builds/layout | frozen UI byte parity and actual package compatible layout/status tests | real browser acceptance; no new UI deployment occurred |
| Connect and Shell | selected host/serving environment; real localhost WS with fake exec and UID chain | browser/network upgrade/origin and actual scoped exec, explicit namespace permission review |
| Logs/Monitor/status/storage | selected namespace and endpoint, redacted synthetic logs, preserved package tests | collectors, metrics freshness/retention, auth proxy and per-project isolation on real services |
| Manual/daily backups | Production-only API, coordinated bounded Jobs, daily UTC dedup, worker version/readback guards | real versioned S3 metadata/stream/pagination adapter, PG snapshot/attachment/session byte proof and restore |
| Browser import | isolated validation, confirmation, safety backup, success, changed-primary quarantine | real restore/rollback payloads and trusted report metadata, large ZIP upload/SSRF/scratch acceptance; SSH upload not implemented |
| Deletion, repeated creation | existing receipt/UID/CSI disappearance and interrupted cleanup tests | real CSI detach, reclaim, admission and deletion events; object-version cleanup deliberately blocked |
| Repeat install/update/restart | persisted fake-client tests for no-op, update, ownership, crash boundaries and timeouts; smoke simulator | real providers/controllers and server-side validation |
| Project rename / failed-build Retry | unchanged UI returns an explicit blocked error in cloud harness | reviewed cloud DNS/TLS/identity transition and retry protocol still needed |
| Recovery unlock / major upgrades / data migration | fail closed; separate review | no force/finalizer bypass, no automatic unlock, no existing data migration |

`python scripts/check.py` runs local tests, the entire frozen baseline, actual
packaged build tests, compatible maintained-package tests and rendered read-only
RBAC audit. Lab-only placement/recycler tests run only as frozen reference and
are classified explicitly; cloud receipt/admission/deletion suites replace those
execution paths. A passing frozen baseline never certifies a cloud mutation.

`python scripts/portal_parity.py` compiles all selected workloads and audits the
actual packaged Python worker syntax and primary/archive guards. With `--cache`
it also validates the eight workload sets against checksum-verified Kubernetes
1.36.2 OpenAPI and the locked release CRDs. JSON schema does not evaluate Kubernetes
admission/CEL, webhook defaults, scheduling, networking, CSI or actual operator Pods.
The isolated validation-only normalized pg_dump is intentionally local; live dump
and restore subprocess paths use the primary guard. Structural AST checks are
additional regression protection, not a proof of physical primary fencing.

No cloud creation, live deployment, independent Odoo image transfer, real backup,
restore, failover or cluster/browser acceptance has run. See ACCEPTANCE.md before
any future activation. Review-only portal permission proposals are outside the
active Helm/install plans; current preview RBAC cannot execute these workflows.
