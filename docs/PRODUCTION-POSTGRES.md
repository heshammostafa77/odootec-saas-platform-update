# Production PostgreSQL profile - 2026-11-09

Status: deployed and live-verified on 2026-11-09. Portal revision 106 runs source ae2219a;
all five existing Production databases and new-Production defaults use this profile.
User approved applying the recommended Production profile and publishing the repo.

## Profiles

| PostgreSQL setting | Production | Staging |
|---|---|---|
| CPU request / limit | 500m / 2 cores | 100m / 1 core |
| Memory request / limit | 1Gi / 2Gi | 256Mi / 1Gi |
| shared_buffers | 512MB | Existing/default 128MB |
| effective_cache_size | 1GB | Existing/default retained |
| work_mem | 4MB | Existing/default 4MB |
| maintenance_work_mem | 64MB | Existing/default 64MB |
| max_connections | 100 | Existing/default 100 |

This is an initial small-Production profile, not a capacity guarantee. At review,
project databases were about 25-56MiB with 2-5 current connections, under light
lab activity. Attachments are disk data, not all permanently resident in RAM.
CPU limits can throttle; exceeding the memory cap can OOM-kill a container.

512MB shared_buffers is 25% of the 2Gi container limit, leaving room for connection
memory, query operations and cache. effective_cache_size is a planner estimate,
not an allocation. Query memory remains conservative because work_mem applies
per operation and can multiply across connections and parallel workers. A raised
container limit alone does not automatically tune PostgreSQL. Existing TLS, WAL,
archive, replication and storage settings are merged/preserved.

References:
- https://www.postgresql.org/docs/18/runtime-config-resource.html
- https://www.postgresql.org/docs/18/runtime-config-query.html

## New environments and admission

With projectCapacity enabled, new Production gets productionResources.database
and productionPostgresParameters from apps/portal/chart/app/staging-capacity.mjs. New Staging
continues using the lighter profile. Helm deployment activates the new defaults;
a Git push alone does not deploy them. Existing CNPG objects need the explicit
administrator migration below; provisioning retries do not overwrite resources.

The lab Production environment CPU admission budget is now 1 CPU instead of the
shared 600m Staging budget. Admission also has a hard floor of the actual profile's
sum of CPU requests (775m for a normal new Production environment). Existing
6Gi environment memory allowance and 2Gi/0.5 CPU node reserves remain. Staging
keeps 600m admission and the existing two-per-project/twelve-total limits.
Odoo/Nginx resources and Odoo worker counts are unchanged by this task.

## Existing Production migration

scripts/apply-production-postgres.py targets only the five known Production
names: hmlab-ee18-verify, hmlab-ee19-verify, hmlab-ee20-verify, hmlab-project-test,
shada-custom-addons. No Staging database or platform-db is a migration target.
The sibling apply-legacy-resource-limits.py provides shared scheduling helpers.
Transfer both committed scripts to the same directory on the control plane.

```sh
sudo -n python3 scripts/apply-production-postgres.py --kubeconfig /etc/kubernetes/admin.conf
sudo -n python3 scripts/apply-production-postgres.py --kubeconfig /etc/kubernetes/admin.conf --apply
```

Default is read-only planning. Preflight requires correct cluster, project
ownership, known old resource profile, single healthy databases, Ready Odoo,
normal serving routes, no operation locks and no active/unrecovered builds or
imports. File-backed attachment references are checked BEFORE any Pod restart.
Node requests and fresh Prometheus available memory must leave 0.5 CPU / 2Gi
headroom. Changed configurations are refused rather than overwritten.

For each Production environment, the script saves a private receipt, acquires the
rollout lock, enables maintenance and stops Odoo. It fingerprints contacts,
PostgreSQL attachments and sessions, then takes a fresh full logical backup with
the existing trusted worker and Secret references. A failed backup stops changes.
It patches CNPG resources plus only the five reviewed parameter keys, waits for
actual Pod resources and running PostgreSQL settings, and verifies unchanged
fingerprints. It restarts the original Odoo Deployment spec, checks Nginx-to-Odoo
HTTP, then restores the exact route and releases its own lock. Brief per-project
interruption is expected for these single-instance databases.

No module installation, database initialization, neutralization or data restore
is part of this migration. Database/PVC identities and existing backup schedules
are retained. The existing 10Gi PVC declarations are storage, separate from RAM;
this change does not expand them or add quotas/HA.

## Recovery and handover

Root-only receipts live at
/var/lib/hmlab-operations/production-postgres-20261109 on the control plane.
Completed receipts are skipped. Incomplete receipts stop a new run for operator
review; maintenance and locks stay in place on failure. Inspect the saved original
CNPG spec, backup Job and data fingerprint before recovery. To undo a resource or
parameter change, restore the original CNPG settings, wait for readiness, verify
data and restore the saved Odoo spec. Enable the serving route and remove only
this operation's lock after HTTP health passes. Do not restore database contents
or delete volumes just to revert memory/CPU parameters.

Helm rollback reverts new-project defaults but does not undo dynamic CNPG updates.
Keep raw receipts, database data, backup archives, kubeconfigs and Secret contents
out of Git. Update docs/CHECKPOINT.md with final release/source and live evidence.


## Completed rollout evidence

VPN access was restored before remote changes. Both workers passed capacity checks
with 0.5 CPU / 2Gi memory reserves. All five existing Production databases passed
fresh full safety backups, exact data fingerprints while Odoo was stopped,
resource/parameter reconciliation and HTTP readiness. SQL verified every running
parameter listed in the profile table. PostgreSQL final Pods had zero unexpected
restarts, and database identities were retained.

Original Odoo specs/routes, images/code, worker counts and Odoo/Nginx resources
were preserved. All five Production login pages returned HTTPS 200 with gzip and
HSTS. All three Staging environments retained exact cluster/deployment specs,
running Pod UIDs and restart counts. The platform PostgreSQL was not changed.

Portal revision 106 uses committed chart/application source ae2219a, preserves
installed settings and GitHub installation 178586792, and activates these defaults
for new Production. Registry remains revision 3. All nodes Ready; portal healthy
with zero restarts; no incomplete operation receipts or resource locks remain.
The private Staging baseline is stored with the root-only recovery receipts.
88 Node and 35 Python tests passed (123 total), repository guard and Helm lint.
