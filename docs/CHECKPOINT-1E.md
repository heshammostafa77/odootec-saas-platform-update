# 1E: rollout, recovery and deletion integration

Completed for offline development on 2026-11-09. All operations use injected,
in-memory test transports and synthetic services. No DigitalOcean resources,
Kubernetes workloads, S3 objects, DNS, current portal or existing Odoo data were
changed. No images were copied. This is a tested runtime candidate, not a cloud
release or proof of physical database fencing.

## Build coordination

`simulationLifecycle()` in the maintained workload overlay exposes provisioning,
build and deletion coordinators sharing the installation journal. The actual
packaged build factory executes checks, backup, upgrade, readiness and rollback;
the frozen vendor snapshot remains unchanged. The public portal provisioning
entry point still throws, and only `in-memory-test` transport is accepted.

The coordinator binds each build record to the saved cluster, project-state,
database and build-record UIDs, installation and reservation labels. It never
adopts a foreign queued record. Every mutation checks the held journal token;
state writes and deletions carry UID/resourceVersion preconditions. Created
Jobs/artifacts retain intent hashes and recorded UIDs; a replacement cannot be
accepted by matching its name. The stable health policy belongs to project state
so subsequent owned builds can reuse it.

Isolated checks run before maintenance. Head advancement, deleted branches and
subscription expiry retain the existing source gates. The original serving spec
and source parts are saved before check creation; verified rollback receipt
identity is saved before upgrade creation. Lost create/state-save responses reuse
the original owned Job/evidence instead of creating a second destructive attempt.
Backup/restore require the application stopped, with no unknown mutating workers.
Failed upgrade or candidate readiness stops the candidate, verifies/restores the
snapshot and waits for previous-code readiness before serving again. Failed
restore/readiness retains maintenance, operation ownership and recovery_required.

## Primary changes and recovery

The injected read-only SQL probe must confirm the CNPG primary Pod UID/IP,
postmaster start time and non-recovery state. A pending target-primary change or
uncertain readiness blocks progress. Live operations retain this primary epoch;
a changed epoch or uncertain live API operation enters durable recovery_required,
routes owned traffic to maintenance and stops only proven owned build workers.
No automatic replay, lock expiry takeover or recovery unlock shortcut is provided.
Recovery needs a later reviewed operator procedure with real database evidence.

Remote check capture, backup, upgrade and rollback pin their SQL connection to
the probed primary IP, not a reconnecting rw Service. The packaged Linux primary
guard verifies the lock connection/epoch before and after child execution and
while waiting; detected loss kills that child process group. Upgrade takes the
exclusive advisory lock even when optional manual backups are disabled. Isolated
local check databases keep their original independent path.

These are application safeguards. Session advisory locks end with their session;
polling cannot establish physical fencing, partition safety or zero RPO. Actual
CNPG old-primary shutdown/fencing, network partitions, a stalled SQL connection,
Pod/process termination and storage isolation need real acceptance. No tested
production operator release, SQL-probe transport or Linux worker image is claimed.
Official references: [CNPG failover](https://cloudnative-pg.io/docs/current/failover/)
and [PostgreSQL advisory locks](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS).

## Resumable deletion

Deletion requires confirmation of the original project-state UID and the
immutable CSI receipt with its saved UID, installation, database and state scope.
Before maintenance it rechecks all original storage bindings and reclaim policy.
Active/recovery builds, nonterminal records, Staging children, foreign/rebound or
Retain storage and missing receipts block deletion.

The durable sequence is: maintenance and schedules/workers stopped; application
Deployment and Pods gone; owned CNPG Cluster gone; owned PVC deletion with UID/RV
preconditions; wait for CSI PV and attachment disappearance; owned metadata and
state removed; deleted journal tombstone saved; receipt removed last. Retries
after a lost response resume each stage. The tombstone releases capacity only
after workloads/storage are gone and prevents automatic name reuse.

The executor never creates/patches/deletes PVs or VolumeAttachments, scrubs local
paths, forces detach/finalizers or deletes S3 versions. Missing/unbound receipts
and incomplete provisioning need waiting or reviewed administrative recovery;
there is no forced cleanup fallback. Shared worker/addon resources remain shared.
GitHub branches, DNS and object-version retention are outside this executor and
need their own later reviewed integration. Saved build-object UIDs accumulate in
the bounded journal; oversized state fails closed. Retention/compaction is pending.

## Validation and next laptop

`python scripts/check.py` passed all **253 tests**: 45 local Python, 72 local Node,
88 frozen Node, 35 frozen Python and 13 upstream build tests against the actual
overlay. Publication guard, both Helm lints, portal template and snapshot-worker
ConfigMap rendering passed. The 28 added Node cases/subcases include nine lost
rollout state-save boundaries, five deletion response boundaries, failed checks,
upgrade/restore/readiness failures, primary changes, replacements and a subsequent
commit. Five Python tests cover primary guard rejection/termination behavior.
Fake success does not certify real PostgreSQL, CSI, S3 or provider behavior.

Next: **1F, rendered cloud RBAC and lifecycle regression audit**. Pull clean main,
read AGENTS.md/current checkpoint and run `python scripts/handover.py`. Confirm no
PV/attachment mutations, lab scrub/recycling, static slots or fixed lab addresses
in the rendered cloud chart. Keep portal replicas one and live lifecycle disabled.
Worker/operator/dependency locks, real telemetry/probe, Secrets/egress and actual
failover/restore/CSI/S3 acceptance remain later prerequisites. No cloud-resource
creation is authorized by this checkpoint.
