# 1D: immutable object-store build snapshots

Implemented for offline development on 2026-11-09. No real databases, Kubernetes
workloads, S3 objects, DigitalOcean resources, DNS or the current portal were
changed. Tests use synthetic bytes, in-memory S3/Kubernetes adapters and mocked
PostgreSQL tools. Production transport and the portal provisioning entry point
remain disabled; this is not provider or disaster-recovery acceptance.

## Storage protocol

The maintained overlay packages `workers/build_snapshot.py` in a project worker
ConfigMap and adds `runtime/cloud-build-snapshots.mjs` to the actual build factory.
Cloud compilation requires explicit `provisioning.buildSnapshots`; it never falls
back to the lab's shared rollback PVC. `examples/build-snapshots.config.json` is a
non-secret placeholder, not an installed/validated image or bucket configuration.

Every snapshot uses a new random attempt key beneath the configured prefix and
cluster UID / project-state UID / database UID / build-record UID / build ID /
snapshot kind. There is no mutable "latest" pointer. The bucket must report
versioning Enabled. The worker captures a PostgreSQL custom-format dump, uploads
it privately, requires a non-null S3 VersionId and reads that exact version back
to verify its full size and SHA-256. ETag and HEAD are not checksum evidence.

Only then does it upload a completion manifest, require its own VersionId and
read back its exact bytes/hash. A bounded completion receipt can then be written
to Kubernetes' termination message. Data or manifest upload/readback failure,
missing version IDs, incorrect size/hash, or ambiguous completion never produces
a successful receipt. Multipart failures abort only outstanding uploads; no
completed object version is deleted. Retries use new keys and preserve old data.

This is application-level/version-pinned immutability, **not S3 Object Lock/WORM**.
DigitalOcean documents partial S3 compatibility and versioning support; this
implementation does not assume conditional PUT headers are supported. Production
IAM must restrict the worker to its owned prefixes and required versioned reads,
uploads, multipart aborts and bucket-versioning inspection. It must not permit
deleting historical versions. Retention/orphan cleanup is a separately reviewed
future operation; no automatic deletion policy was introduced in 1D.

## Endpoint trust and credentials

Configuration permits an exact HTTPS origin, bucket, region, safe prefix, worker
image, bounded archive/scratch sizes and Secret/CA references. Passwords and
access keys are not configuration fields. Runtime credentials use the existing
Secret keys ACCESS_KEY_ID and ACCESS_SECRET_KEY; the arbitrary Odoo build worker
does not receive them. There is no metadata-service credential fallback.

System TLS verification is always enabled. A configured private CA must exist at
the explicit mounted path; absence never falls back to system trust. The CA
Secret/key reference and actual bundle SHA-256 bind the artifact's trust context.
An SDK before-send guard rejects requests/redirects to another HTTPS origin.
Raw SDK errors, authenticated headers, SQL rows and credentials are not printed.
Restore uses the same endpoint/bucket/region/prefix/trust identity and exact
version references; no fallback to the latest object is allowed.

## Database and restore gates

The worker retains the existing exclusive advisory-lock ID 704821914241 for its
operation, including upload/readback. Capture exports a REPEATABLE READ snapshot
for pg_dump and checks client/source PostgreSQL major versions. It rejects
file-backed attachments, disabled PostgreSQL attachment storage and incomplete
attachment/session schema. An entirely uninitialized database is accepted only
with the explicit fresh-build flag. Full database dumps include the shared
attachment/session tables; this is for NEW cloud workloads, not a migration or
backup of existing HMLAB data.

Scratch sizes, available disk space, archive size, metadata size and output files
are bounded. pg_dump and archive-list output have process-level file-size caps.
Existing local recovery files are not deleted to make space. Only this attempt's
dump scratch is removed after its verified remote publication.

Restore first verifies the immutable completion manifest, archive key/version,
size/SHA-256, trust context and PostgreSQL major. It validates the archive table
of contents before any schema drop. The isolated check creates its own local
database; rollback restores into the quiesced target using the retained original
schema/owner handling. A bad/missing/oversized archive cannot reach schema drop.
Advisory locks are session-scoped and do not establish distributed failover
fencing. Full restart/failover/maintenance/operation-fencing scenarios are 1E work.

## Real Job templates and durable evidence

The actual check/backup/upgrade/restore templates use per-Job emptyDir scratch,
with bounded ephemeral requests/limits; none of the cloud templates uses a PVC.
Check capture and isolated restore share only that Pod's scratch and exchange the
verified receipt locally. Live backup publishes its receipt through the owned
worker's termination message. Rollback receives an immutable receipt ConfigMap.

The overlaid build state machine checks the Job's build-record ownership, exact
parent labels and owned Pod UID chain, then parses one successful worker's
bounded completion message. "Job succeeded" alone is insufficient. Receipt scope
must match all saved UIDs, immutable revision, kind and storage. Rollback evidence
is persisted as an immutable ConfigMap owned by the original build-record UID
before upgrade starts, and its name/UID/content hash is saved in build state.
Retries reuse matching evidence; foreign, replaced or changed evidence is blocked.
Restore rechecks this UID/content before creating its Job. The worker then verifies
the actual remote bytes again before touching the database.

The cloud workload compiler no longer creates/reserves a rollout-backup PVC; only
CNPG database claims count toward storage quota and attachment slots. It derives
all four phase budgets from the actual transformed Job templates, conservatively
holding them together. Current phase Pods replace only their own pending budget
through project-state -> build-record -> Job -> Pod UID ownership. Build-record
inventory is paginated metadata-only, never retained source/secret payloads.
There is no expiry-based release. Full phase transition/failover recovery and
cleanup ordering remain 1E; this is not multi-replica portal coordination.

The original frozen regression path is retained when buildSnapshots is absent
for baseline parity tests. It is not a cloud deployment fallback: the cloud
compiler requires the new setting and the public provisioning gate is closed.
Do not enable GitHub/cloud lifecycle by copying the old lab values.

## Prerequisites still pending

- Package 2A must build/lock/test a Linux worker image with Python, psycopg2,
  boto3/botocore (including the used checksum configuration options), trusted CA
  roots and pg_dump/pg_restore/createdb matching the chosen PostgreSQL major.
  No worker image was built/pulled or dependencies downloaded for this checkpoint.
- Real Spaces versioning, private ACLs, multipart behavior, VersionId responses,
  versioned GET/readback, credential scope and endpoint trust need acceptance.
- Package 1E must wire verified project/database/build identities into the live
  build coordinator and test primary failover, lost responses, interruption at
  every state boundary, recovery_required and CSI deletion/receipt cleanup.
- Package 2D must provide controlled DNS/S3 HTTPS egress for the new Jobs. No
  broad egress exception, lab CA or private lab IP was copied into cloud policy.
- Keep original 1C journals/artifacts for review. A changed storage backend/intent
  is not an automatic resume/update or an instruction to delete existing claims.

Final validation: all 220 tests passed (40 local Python, 44 local Node, 88 frozen
Node, 35 frozen Python and 13 build tests against the actual overlay), plus the
publication guard, both Helm lints and portal/worker ConfigMap rendering.

## Continue from either laptop

Run `python scripts/check.py`, pull/push main using the two-laptop procedure and
run `python scripts/handover.py`. Next is **1E: HA-safe check, upgrade, rollback and
deletion resume**. Keep production transport and portal lifecycle disabled.

Official references reviewed 2026-11-09:

- [Spaces S3 compatibility](https://docs.digitalocean.com/products/spaces/reference/s3-compatibility/)
- [Spaces versioning](https://docs.digitalocean.com/products/spaces/how-to/enable-versioning/)
- [S3 version-pinned GetObject](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html)
- [S3 multipart completion](https://docs.aws.amazon.com/AmazonS3/latest/API/API_CompleteMultipartUpload.html)
- [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html)
