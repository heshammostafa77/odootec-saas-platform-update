# Legacy Odoo resource budgets - workload review 2026-11-09

Status: implementation prepared; live application and publication pending.
The user authorized workload review, applying the limits and GitHub publication.
Portal Helm revision remains 105. This is an administrator workload migration,
not a portal-code deployment or module upgrade.

## Reviewed workloads

Read-only Prometheus cAdvisor history covered approximately 24 hours for the six
older environments (about 5,740-5,780 memory samples per running container).
These were light lab workloads, not a business-load benchmark. Working-set peaks:

| Environment | Workers | Odoo peak MiB | PostgreSQL peak MiB | Odoo memory limit |
|---|---:|---:|---:|---:|
| hmlab-ee18-verify | 0 | 106.2 | 102.8 | 2Gi |
| hmlab-ee18-verify-stg-2227b1951efc | 0 | 106.2 | 86.9 | 2Gi |
| hmlab-ee19-verify | 0 | 85.1 | 94.5 | 2Gi |
| hmlab-ee20-verify | 0 | 202.1 | 183.7 | 2Gi |
| hmlab-project-test | 4 | 817.3 | 191.6 | 4Gi |
| hmlab-project-test-stg-62c6021d77cd | 0 | 150.9 | 115.7 | 2Gi |

Nginx peaks were 5.0-5.2MiB. PostgreSQL peak five-minute CPU averages were below
0.01 core; Odoo below 0.002 core in these six environments. These samples cannot
predict short CPU bursts or future peak business traffic. At initial review,
workers had about 11.7 and 12.6GiB available memory. Refresh before applying.

## Budgets

| Component/profile | CPU request / limit | Memory request / limit |
|---|---|---|
| Threaded Odoo | 250m / 2 cores | 512Mi / 2Gi |
| Four-worker Odoo (project-test) | 500m / 2 cores | 1Gi / 4Gi |
| Nginx per environment | 25m / 250m | 16Mi / 128Mi |
| PostgreSQL per environment | 100m / 1 core | 256Mi / 1Gi |

The four-worker environment keeps its worker count and gets extra memory headroom.
The two already bounded environments (shada Production and EE20 STG-N-1) are not
migration targets. No namespace-wide defaults are imposed on build/backup jobs.
Requests are scheduling reservations, not dedicated CPU cores; limits are caps.
CPU can throttle and memory-limit breaches can OOM-kill containers. Monitor usage
and revisit budgets for heavier modules, more users or worker-count changes.
New-project defaults remain unchanged; do not assume changing worker count in the
portal automatically resizes its container memory. Existing serving Deployment
resources are retained by normal build rollouts.

## Tools and safety gates

Run the committed scripts on the control plane, using the existing kubeconfig.
Do not export it or Secret contents. The read-only review writes only metrics
and non-secret resource metadata, not application data or credentials:

```sh
sudo -n python3 scripts/review-project-resources.py --kubeconfig /etc/kubernetes/admin.conf --output /tmp/resources-review-FRESH.json
sudo -n python3 scripts/apply-legacy-resource-limits.py --kubeconfig /etc/kubernetes/admin.conf --review /tmp/resources-review-FRESH.json
# After reviewing the plan, the user-authorized application is explicit:
sudo -n python3 scripts/apply-legacy-resource-limits.py --kubeconfig /etc/kubernetes/admin.conf --review /tmp/resources-review-FRESH.json --apply
```

Use a new review output filename when switching its owning account. The migration
requires a review less than an hour old, sufficient per-container samples, limits
at least twice observed peaks, no active/unrecovered builds/imports, Ready nodes,
no pressure, and requests that fit with 0.5 CPU / 2Gi memory reserve per affected
node. It verifies ownership, expected workers, single healthy databases, no
existing resource policies and normal route backends. It refuses unknown cases.

For each of the six named targets, sequentially:

1. Save private recovery state, acquire the existing rollout lock, route to
   maintenance and stop Odoo cleanly. A brief outage is expected for that instance.
2. Fingerprint contacts, stored attachment bytes/content and PostgreSQL sessions.
   Take a fresh logical safety backup with the existing trusted backup worker and
   Secret references; stop if backup fails. Staging gets a one-time manual safety
   backup, not a new schedule. Archive branch metadata is resource-budget-review.
3. Patch only CNPG resource settings and wait for actual PostgreSQL Pod resources
   and readiness. Persistent volumes and database contents are not replaced.
4. Verify unchanged database fingerprints before starting Odoo. Set reviewed
   resources and restart the application, keeping image, code, workers and URLs.
5. Wait for rollout and internal HTTP readiness; restore the original routing and
   release the operation lock only after successful checks.

Three old Deployments still have build-addon bootstrap initializers. The migration
recognizes only the exact generated pattern and replaces its command with the
existing syntax/XML validation line. It does not rerun module installation,
neutralization, password setup, attachment migration or initialization against an
already initialized database. Existing source-extraction startup is preserved.
Validation-only init containers are bounded at 50m/1 CPU and 64Mi/256Mi.

## Recovery and continuity

Private records live on the control plane in
/var/lib/hmlab-operations/resources-20261109, mode 0700. They contain workload
configuration and aggregate fingerprints, never exported database contents or
Secret values. Completed receipts make repeat runs skip completed targets.
An interrupted/incomplete receipt stops a new application run for manual review;
there is no unsafe automatic rollback that reruns legacy bootstrap scripts.

On failure, inspect the recorded phase, operation lock, route and CNPG readiness.
Keep maintenance enabled while reviewing. To undo an insufficient limit, first
restore/revise the CNPG resource object (or remove it if it was originally absent),
wait for database health and verify the recorded fingerprints. Restore application
resources using a startup spec that retains validation-only initialization, then
check HTTP health before restoring the saved route and releasing only this
operation's lock. Do not replay original database bootstrap or restore database
contents merely to change CPU/memory budgets. An actual data recovery requires a
separate restore review and an appropriate verified backup.

Logical safety archives stay in the existing private RustFS backup bucket. The
one-time staging archives are not scheduled backups; review their retention when
no longer needed. Do not commit archives, full workload recovery state or metrics
captures. Current status and final live evidence belong in docs/CHECKPOINT.md.

References:
- https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
- https://cloudnative-pg.io/docs/current/resource_management/
