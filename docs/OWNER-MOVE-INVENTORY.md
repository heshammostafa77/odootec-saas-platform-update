# Owner move inventory: `heshammostafa77` to `heshammostafa07`

**Done 2026-11-22** (`platform-setup` 267, installation 184742503): see CHECKPOINT "Portal owner moved to
heshammostafa07". The rest of this file is the pre-cutover inventory.

Read-only inventory taken 2026-11-22 against the live HMLAB cluster (`platform-setup` revision 265,
catalog primary `platform-db-2`, database `platform`) and the HMLAB GitHub App installation
`184677538`. Nothing was changed. The plan this feeds is the CHECKPOINT pending item
"move the portal owner to the personal account `heshammostafa07`". Retake every count at the cutover.

**Update 2026-11-22:** all managed SaaS clients were retired afterwards (CHECKPOINT "Managed SaaS clients
retired"). The 20 `saas-*` records and repositories stay on `heshammostafa77`; the cutover now covers
only `construction-saas-kit`, `build-e2e-test` and `hmlab-ee20-verify` and their 8 Odoo deployments.
The procedure is [OWNER-CUTOVER-RUNBOOK.md](OWNER-CUTOVER-RUNBOOK.md); it found that Connect v2 (live) does
not check `HMLAB_CONNECT_USER`, so section 3's re-render is not needed.

## 1. Portal settings (`platform-setup` values)

| Value | Now | At cutover |
|---|---|---|
| `github.owner` | `heshammostafa77` | `heshammostafa07` |
| `github.ownerId` | `86922782` | `12446144` |
| `github.allowedUsers` | `[heshammostafa77]` | `[heshammostafa07]` |
| `github.installationId` | `184677538` | new installation on `heshammostafa07` |
| `github.personal` | `true` | `true` (unchanged) |
| `managedSaasReleases.9a9ef4fc-….repository` | `heshammostafa77/construction-saas-kit` | `heshammostafa07/construction-saas-kit` |
| `github.project` (static pilot) | `odoov20` | nothing to move: `heshammostafa77/odoov20` does not exist |

## 2. Catalog records (`portal_catalog.records`)

23 of 25 records name `heshammostafa77`. The other two are the customer project
`gh-heshamoscp-project2` (customer-owned, does not move) and one record without a repository.

Fields that name the owner, with the number of records:

| Field | Records |
|---|---|
| `fullName` | 23 |
| `repository` | 23 |
| `saasUpdate.source` | 5 |
| `saasSeed.repository` | 4 |

The repository ID (`repositoryId`) is permanent and survives a transfer.

**Running (9).** These have Odoo deployments in `hmlab-projects`:

| Project | Host | Notes |
|---|---|---|
| `saas-128174e27d0549b3810e50311` | kfc.dev.odootec.com | **real tenant (KFC)** |
| `saas-786e8cecf4254b169051a3f96` | talabt.dev.odootec.com | **real tenant (talabat)** |
| `saas-ff65dbe7d73943a3a8c09ae46` | aqary.dev.odootec.com | **real tenant (aqary)** |
| `saas-498022f80b204793b944b1882` | mango.dev.odootec.com | managed SaaS: confirm with owner whether a customer |
| `saas-c396a389346f403c90f8dea7a` | comcrete.dev.odootec.com | managed SaaS: confirm with owner whether a customer |
| `saas-4344b48995e142d8ad03cec74` | loadtest1.dev.odootec.com | load test |
| `construction-saas-kit` | construction-saas-kit.dev.odootec.com | SaaS kit (release source) |
| `build-e2e-test` | build-e2e-test.dev.odootec.com | test: **rehearsal candidate** |
| `hmlab-ee20-verify` | hmlab-ee20-verify.dev.odootec.com | test: rehearsal candidate |

**Not running (14).** These are managed SaaS records with no deployment:
- `1abfd22f…`, `1d76ed31…`, `3a94d270…` (repository archived), `3ca1702e…`, `44c960b7…`, `5b2bd1e9…`,
  `7cf5ddbc…`, `86a2c6e4…`, `9b6ce6b8…`, `b7f4a310…`, `d37ca2a5…`, `e20ff335…`, `e8856d72…`;
- `f0c747ac…` has an isolation-test host but no deployment.

Decide before the cutover whether to retire these. Fewer records means fewer transfers.

**Other tables:**
- `portal_catalog.saas_package_repositories`: the package `construction` has
  `source.repository = heshammostafa77/construction-saas-kit`.
- `portal_catalog.github_accounts`: `heshammostafa07` (12446144) has a customer connection row but no
  projects. Remove it at the cutover (Disconnect GitHub).
- `portal_catalog_shadow.records`: 5 rows from the original backfill name deleted repositories. The
  portal never reads this table, so leave it.
- `project_creators`, `saas_subscription_*`, `saas_package_projects`: no mention of the owner.

## 3. Kubernetes objects

| Object | Count | What names the owner | Action |
|---|---|---|---|
| Odoo Deployments in `hmlab-projects` | 15 (Production and Staging deployments of the running projects, plus customer `gh-heshamoscp-project2`) | env `HMLAB_CONNECT_USER` = `config.owner` (project-workload.mjs), checked by Connect (`connect.py`: ticket `sub` must equal it) | **Each must be re-rendered, which restarts its Odoo pod, or Connect from the portal fails after the switch.** Options: roll all of them in the window, or first ship a code change so Connect does not depend on the owner login. |
| Build-record ConfigMaps | 68 | `state.fullName`, previous pod templates, commit authors | History. `builds.mjs` uses `state.fullName` for compare, tarball and branch-head calls, so cut over only with no active or retrying builds. |
| Shell-session ConfigMaps | 11 | `owner` | Short-lived; let them expire. |
| `construction-kit-rollout` ConfigMap | 1 | kit repository | Update with the kit pins. |
| Jobs in `hmlab-projects` | 36 | pod env (finished jobs) | History. |
| `platform-setup` Deployment and ConfigMaps | 4 | rendered values | Rendered by the Helm upgrade. |
| Demos engine (`demos-engine`, `demos-projects`) | 2 ConfigMaps, 1 Deployment, 1 Job | its own App (ID 5838461, installation 183804655 on `heshammostafa77`) | Out of scope unless the owner asks. |

## 4. Repositories on `heshammostafa77` (35 visible to the App)

- **Platform projects (23):** one per catalog record above, all present. Transfer these.
- **Platform source and templates (not catalog projects):**
  - `odootec-saas-platform` (this repository: moving it changes git remotes, PR links and CI runners);
  - `hmlab-odoo-platform`, `odoo-kubernetes-platform`, `hmlab-odoo-modules`;
  - `odootec_hr_demo` (demos template);
  - `talabat` (pre-SaaS);
  - `saas-f325cdbeef7a47d9849566253` (1 KB, no record: orphan).

  Separate decision; none is needed for the portal cutover.
- **Personal (stay):** `agency-recat-project`, `marketing_landing_page`, `Angular-Course-2026` (fork),
  `Angular_2026_assignment`, `eCpmmerce_APP_Assignment`.

## 5. What the cutover must do, from this inventory

1. Window with no builds, deletions or provisioning, and no rollout in progress.
2. Save the 23 records, the package row and the Helm values for rollback.
3. Transfer the 23 repositories (tenants last). Transfer the App to `heshammostafa07`, accept it
   there and install it on All repositories.
4. Rewrite `fullName`, `repository`, `saasSeed.repository`, `saasUpdate.source` and the package
   source in one transaction; update the `construction-kit-rollout` pins.
5. Deploy `platform-setup` with the section 1 values (`--reset-then-reuse-values`).
6. Re-render the 15 Odoo deployments for `HMLAB_CONNECT_USER`, or ship a Connect change beforehand.
7. Disconnect `heshammostafa07`'s customer row; verify builds, webhooks, Connect and managed SaaS.
