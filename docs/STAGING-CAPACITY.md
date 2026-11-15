# Staging capacity controls

Enabled lab policy: `environments/hmlab/values-hmlab-capacity.yaml` (applied with Helm reuse-values).

- At most 2 Staging environments per project and 12 across the platform.
  Existing environments are counted, including incomplete reservations.
- One durable build worker already serializes checks and database migrations.
  New Staging forks wait until existing Staging databases/deployments are healthy.
- Creation requires the CNPG operator and source database to be healthy.
- Requires fresh (under 120-second-old) Prometheus disk, available-memory and
  source-database-size samples. Missing telemetry blocks new creation.
- Each new local Staging database and its rollback volume must fit on the same
  eligible Ready worker. Exclude tainted, cordoned or pressured workers and
  volumes already bound/reserved. Bind the rollback PVC to the checked volume;
  select that worker for Staging Odoo and PostgreSQL.
- Leave 20Gi of actual filesystem disk space, 2Gi available/unreserved memory,
  and 500m unreserved CPU beyond the new environment budget (6Gi / 600m).
  Include requested database, backup and 4Gi build workspace in disk admission.
- Source database size is doubled as a conservative copy/upgrade allowance and
  must fit below 80% of database, rollback and test-workspace sizes.
- Local PV capacities remain scheduling declarations, not filesystem quotas.
  This admission check is a snapshot, not protection against unrelated workloads
  or future data growth; continue monitoring worker disks and memory.
- Current local placement policy supports one database instance per environment;
  multi-instance Staging requires a separate multi-node placement policy.

New Staging resources (Production templates remain unchanged):

| Component | CPU request / limit | Memory request / limit |
|---|---|---|
| Odoo and bootstrap | 250m / 2 | 512Mi / 2Gi |
| PostgreSQL | 100m / 1 | 256Mi / 1Gi |
| Gateway | 25m / 250m | 16Mi / 128Mi |

Build jobs retain their existing explicit CPU/memory budgets. Staging checks wait
for database readiness before starting the 900-second Job. Fail after five
minutes of database waiting, with an actionable message. Retained Job conditions
also explain deadline failures after build pods disappear.

## Removing unused Staging

Select the Staging branch, then Settings → Delete Staging. Type its exact branch
name. This deletes that Staging database, volumes and DNS record, retaining
Production and GitHub branches. Active builds/imports block deletion. Cleanup
checks ownership, stops PostgreSQL and verifies scrub Jobs before deleting
retained local volumes. Failed cleanup stays marked deleting and can be retried.

Automatic slot recreation is enabled following the user's explicit approval of
PersistentVolume create permission. Cleanup records an immutable receipt after
verifying the exact scrub Job succeeded. It recreates only that cleared local
directory on an allowed worker, with no former claim reference. Receipts allow
recovery after interruption; an already-rebound slot is never reset or deleted.
Only /var/lib/hmlab-volumes on k8s-w01/k8s-w02 is allowed.
No automatic expiry or background database deletion is enabled.

## Operator recovery

On 2026-11-08, the existing CNPG operator was repeatedly OOMKilled at 200Mi.
Its memory request was changed to 256Mi and its limit to 1Gi, preserving CPU.
The replacement pod became Ready with zero restarts, and the previously missing
STG-2 database became healthy. This operator is managed separately from the
portal Helm chart. Preserve the allocation when upgrading its installation.

## Initial rollout result (historical)

Portal revision 90 deployed the controls. STG-2 retry
`build-31122474073a602b772048971f19a214` passed checks, backup, upgrade and
HTTP readiness; HTTPS login returned 200. All CNPG clusters were healthy.
A live read-only admission test rejected the two-Staging project limit and
confirmed the pool then had no available PV slots (Available count: 0).
The subsequent addition below replenished the pool; actual disk headroom alone
does not make a static PV slot available.

## Additional local slots — 2026-11-08

Eight new empty 10Gi slots were added, four on each worker, after validating
unused PV names/paths, disk headroom and memory. Inventory:
`providers/hmlab/manifests/staging-capacity-slots-20261108.json`. This file records the
one-time addition; do not reapply historical infra directories. Slots are enough
for up to four additional database/rollback pairs, subject to all admission
checks and existing per-project/global limits. Their capacities do not enforce
filesystem quotas or add physical disks.

Live verification exposed a PromQL grouping issue in the original freshness
filter and hostname join: healthy metrics returned no series. Grouping the
filter before the join returns the expected node metrics. The correction is
included with recycling.

## Final verification

Portal revision **94** runs chart source `ad65724fc50c`. The portal service
account can create PersistentVolumes, and local recycling is enabled. All eight
slots are Available (four per worker). A disposable live claim wrote a sentinel,
ran the exact scrub Job, persisted its receipt across interrupted cleanup and
portal restarts, then recreated the same empty directory with a new PV UID.
The test claim, pods, Jobs and receipt were removed; no existing project data
was deleted. Resumed cleanup handles completed Job pods even after their Job
or owner references disappear.

Live admission now allows `hmlab-ee19-verify` to create Staging; Shada remains at
its configured two-Staging limit. Existing database clusters and Odoo workloads
are healthy. Validation: 53 Node tests, 23 Python tests, repository guard and
Helm lint passed. The operator remained Ready with zero restarts after 41 minutes.
