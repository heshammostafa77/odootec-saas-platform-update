# Database network policies (security finding M3)

Before this change no NetworkPolicy selected any PostgreSQL pod, so any pod in the
cluster (registry, Grafana, nginx, another tenant's job) could open a connection to
every database port. Passwords still applied; the network layer did not.

## What is allowed

Every CloudNativePG cluster gets an ingress policy. Since security review N9, each also gets an
egress policy:

- **Project databases** (`project-database-egress`) may reach DNS, the API server and other
  database pods.
- **Platform databases** (`<release>-database-egress`, set with `networkPolicy.database.egress`)
  may reach the same, plus the RustFS object store (`10.0.0.54/32:9000`) for Barman WAL archiving
  and base backups. This covers `platform-db`, `demos-engine-catalog`, `odootec-store-db` and
  `odootec-demos-db`.

| Database | 5432 from | 8000 (instance manager) | 9187 (metrics) |
| --- | --- | --- | --- |
| Tenant `<project>-db` (`hmlab-projects`) | pods labelled `hmlab.io/project=<project>` (Odoo) or `hmlab.io/job-database=<project>` (build, backup, import jobs) | `cnpg-system` | Prometheus in `hmlab-monitoring` |
| `platform-db` (`hmlab-platform`) | `platform-setup` pods (portal and catalog) | `cnpg-system` | not scraped |
| `odootec-store-db` (`odootec-store`) | `app.kubernetes.io/name=odootec-store` (web, worker, schema hook) | `cnpg-system` | not scraped |
| Store kit `kit-<order>-db` (`odootec-construction-pilot`, retired with the pilot in L4) | that order's pods | `cnpg-system` | not scraped |

Each database also accepts all traffic from its own instances (replication and join jobs).
A Staging fork's one-time initdb import gets its own policy, `<staging>-db-import`,
letting only that fork's cluster pods read its Production database.

`hmlab-platform` and `odootec-store` also get a namespace-wide default-deny ingress
policy. Every existing workload there already has its own ingress policy.

## Where it lives

- Tenants: `apps/portal/chart/app/database-policy.mjs`. `provisionProject` creates the
  policy before the Cluster; project deletion removes it after the Cluster is gone.
- Existing tenants: `scripts/database-policies.mjs` prints the same policies for the
  clusters that already exist (read-only).
- Platform and Store: `networkPolicy.database` and `networkPolicy.defaultDenyIngress`
  in each chart (off by default, on in the HMLAB values).
- Store kits: the pilot provisioner, removed in L4 (`docs/LEGACY-PILOT-RETIREMENT.md`).

## Rollout (HMLAB)

1. One tenant first (pick a Staging environment):
   `node scripts/database-policies.mjs --only <project> | kubectl apply --dry-run=server -f -`,
   then apply. Check the Odoo login page, `cnpg` cluster status, the Prometheus target
   `up{job="hmlab-monitoring/odoo-postgres",cnpg_cluster="<project>-db"}`, and that a
   pod without the project label times out on `<project>-db-rw:5432`.
2. All tenants: run the script without `--only`, dry-run, apply, and repeat the checks
   across the board (`count(up{job="hmlab-monitoring/odoo-postgres"} == 1)`).
3. Portal chart (`helm upgrade --reset-then-reuse-values --set networkPolicy.database.enabled=true
   --set networkPolicy.defaultDenyIngress=true`): new tenant code and the platform-db policy.
   Check portal sign-in and the project list.
4. Store chart with the same two settings. Check the Store sign-in and that the
   schema hook Job succeeded.
5. Kit database: apply the policy by hand (same shape as the provisioner's), then
   refresh the provisioner code ConfigMap when the pilot is next updated.
6. Verify an on-demand CNPG backup still completes for `platform-db` and `odootec-store-db`.

## Rollback

Delete the policies; nothing else changed.

- Tenants: `kubectl delete networkpolicy -n hmlab-projects <project>-db`
  (or all: `node scripts/database-policies.mjs | kubectl delete -f -`).
- Platform and Store: `helm rollback` to the previous revision, or upgrade with both
  settings `false`.

## Projects namespace default-deny (security review N9)

`github.provisioning.defaultDenyIngress: true` adds two policies to the projects namespace:

- `project-default-deny-ingress`, which selects every pod;
- `project-placeholder-pages`, which lets the gateway data plane
  (`gatewayDataPlaneNamespace`) reach `build-maintenance`, `staging-stopped` and
  `subscription-expired`/`-suspended` on 8080.

Odoo, database, build, backup and import pods keep their own policies. On 2026-11-21 the live
pods in `hmlab-projects` and `demos-projects` were checked offline: the only pods without an
ingress policy were those four pages, so nothing loses traffic.

The flag is on in the DigitalOcean profile and, since 2026-11-21, on HMLAB as well: portal 249
(`hmlab-projects`) and demos-engine 19 (`demos-projects`). Test pods confirmed that the gateway
data-plane namespace reaches a placeholder page's `/healthz` while `hmlab-platform` is blocked, in
both namespaces. To roll back, upgrade the release with the flag `false`.

## Not covered

- Lab-only namespaces keep open database egress.
- `hmlab-monitoring` workloads (Grafana, Prometheus, operator webhook) have no ingress
  policies yet. They can no longer reach PostgreSQL, but they remain reachable from
  inside the cluster.
- Lab-only namespaces (`hmlab-failover-pilot`, `hmlab-odoov20-restore`,
  `hmlab-restore-test`) are not covered.
