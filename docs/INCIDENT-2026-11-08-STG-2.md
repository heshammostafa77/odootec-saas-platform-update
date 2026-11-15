# STG-2 first-deployment failure — 2026-11-08

Project: `shada-custom-addons`, branch `STG-2`, commit
`aa2e40869861ea0fc470a2d54175803531f3fdb5`.

## Findings

- Failed staging build: `build-ab8f4efcb0240c579eb73f0bba269328`.
- Check Job started at 12:47:25 UTC and failed at 13:02:27 UTC with
  `DeadlineExceeded`: active longer than its 900-second deadline.
- The check Job includes a `snapshot` init container that waits for the staging
  database with `pg_isready` before taking the isolated-check snapshot.
- Its pod has already disappeared. Consequently the portal reports the generic
  "Build job failed; inspect Kubernetes events" message; exact init-container
  progress can no longer be proved from retained pod logs.
- Target CNPG Cluster `shada-custom-addons-stg-ec12e1cc1a2e-db` exists, but has
  no status and no database pod/PVC. Its separate build-backup PVC is Bound.
- CNPG operator deployment `cnpg-system/cnpg-controller-manager` is unavailable,
  with its pod in CrashLoopBackOff (284 restarts observed). Last termination:
  `OOMKilled`, exit code 137. Resources: request 100Mi, limit 200Mi, CPU 100m.
- Operator image is `ghcr.io/cloudnative-pg/cloudnative-pg:1.30.1` on k8s-w01.
  That worker reports about 11.6GiB available RAM; the container limit is the
  immediate observed problem, rather than total node memory exhaustion.
- A separate development-mode build for the same branch/SHA passed isolated
  checks. This is not proof that the persistent staging deployment succeeded.
- Production Odoo is 2/2 Ready and its existing database is running. Daily
  logical backup Job for this project completed. This does not establish the
  health of physical/WAL backups while the database operator is unavailable.

The operator OOM loop is the likely cause of the uncreated staging database and
subsequent check timeout. Retained records confirm both conditions; the removed
check pod limits certainty about exactly where it waited.

## Proposed recovery — not applied

Coordinate one active operator with the other laptop. Recheck cluster context,
current resource settings and live database health before proceeding. This is a
live infrastructure operation, separate from the Windows compatibility commit.

1. Increase only the operator memory request/limit. An initial bounded trial is
   256Mi requested / 1Gi limit; preserve its CPU settings. This is a starting
   allocation to validate, not a measured steady-state requirement.
2. Wait for the operator Deployment to become Available and watch that its
   restart count stays stable. Recheck **all** CNPG clusters and physical backup
   health because the operator manages more than this staging environment.
3. Confirm the STG-2 database is created, its PVC binds and bootstrap completes.
   If it remains pending, inspect current events and local PV availability before
   changing anything else. Do not reapply historical storage/restore manifests.
4. Retry only the failed STG-2 build through the existing portal retry workflow.
   Verify snapshot, checks, backup/upgrade and HTTP readiness gates complete.
   Keep Production data and routing unchanged.
5. Record the final resources, observed memory use, build outcome and live
   revision in the checkpoint. Portal Helm revision is currently 89.

For review, the narrowly scoped command would be run on k8s-cp01:

```sh
sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf patch deployment \
  cnpg-controller-manager -n cnpg-system --type=strategic \
  -p '{"spec":{"template":{"spec":{"containers":[{"name":"manager","resources":{"requests":{"memory":"256Mi"},"limits":{"memory":"1Gi"}}}]}}}}'
```

Verify the live container name is `manager` before using this example; a wrong
name would add an invalid container instead of patching the intended one.
Do not restart/delete database pods or recreate the GitHub App as a workaround.

## Upstream context

The upstream project has reports of operator OOM loops with restrictive example
resource limits: https://github.com/cloudnative-pg/cloudnative-pg/issues/5211 .
The diagnosis here is based on this lab's actual Kubernetes termination status,
not only that report.

## Resolution

The user authorized deployment and retry. Operator memory was increased to
256Mi requested / 1Gi limit. STG-2 database became healthy and retry
`build-31122474073a602b772048971f19a214` succeeded, retaining a rollback
snapshot. Portal revision 91 includes capacity controls. See CHECKPOINT.md
and STAGING-CAPACITY.md for the final live state; the proposed recovery above
is retained as incident history.
