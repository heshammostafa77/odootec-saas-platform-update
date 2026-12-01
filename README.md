# OdooTec SaaS platform

Private source for the OdooTec managed Odoo SaaS platform: the portal and its
build, backup and import workers, the React portal UI, the Store, the SFTP backup
gateway, Odoo shared-state addons, and the deployment code for each environment.

- **HMLAB** (Proxmox home lab): proof of concept and development environment.
- **DigitalOcean Kubernetes**: planned production target, prepared but not yet created.

A push to this repository does not deploy anything. Deployment is a separate,
deliberate operation (see [HANDOVER.md](HANDOVER.md)).

## Layout

| Path | Contents |
| --- | --- |
| `apps/portal/` | Portal Helm chart (`chart/`: backend `app/`, Odoo addons `modules/`, terminal assets, templates) and its tests |
| `apps/ui/` | React portal, its chart and lab routing values |
| `apps/store/` | Store web, worker, PostgreSQL schema and chart |
| `apps/sftp-gateway/` | Resumable backup upload gateway and chart |
| `environments/hmlab/` | HMLAB Helm values (no secrets) |
| `providers/hmlab/` | Lab manifests (storage, databases, backups, monitoring, audit) and the private registry |
| `providers/digitalocean/installer/` | Portable installer for DigitalOcean (offline; cloud creation disabled) |
| `images/` | Odoo Enterprise and portal-catalog image recipes |
| `scripts/` | Checks, migrations and operational helpers |
| `docs/` | Runbooks; [handover pack](docs/handover/00-index.md); [old-to-new path map](docs/REPOSITORY-LAYOUT.md); [post-audit work log 2026-11-16](docs/POST-AUDIT-WORK-2026-11-16.md) |

## Deployed versions

| Tag | Commit | Running in HMLAB |
| --- | --- | --- |
| `portal-179` | `c59af69` | Portal backend revision 179 and React UI revision 64 (verified byte for byte) |
| `store-41` | `3579f14` | Store revision 41 (image `sha256:f3ed56d3…`) |
| `portal-182` | `9d9fc74` | Portal backend revision 182: internal API port and NetworkPolicy (H1) |
| `store-43` | `9d9fc74` | Store revision 43 (image `sha256:c0a5872c…`, `store-41` plus the H1 server files) |
| `store-44` | `be39f91` | Store revision 44 (image `sha256:6062af6c…`): administrator sign-in codes (H2) |
| `store-45` | `ff7ce5a` | Store revision 45 (image `sha256:e0191d6a…`): per-visitor and per-account sign-in limits (M2) |
| `portal-183` | `a5dc7fb` | Portal backend revision 183: owner matched by GitHub account id (M1) |
| `portal-184` | `741dc3b` | Portal revision 184: tenant, platform-db and namespace ingress policies (M3) |
| `store-47` | `741dc3b` | Store revisions 46–47 (image unchanged from `store-45`): Store database and namespace ingress policies (M3) |
| `portal-185` | `084e6a1` | Portal revision 185: tenant credentials read from tenant Secrets, dedicated session key (M4) |
| `portal-186` | `aaf4e78` | Portal revision 186: enforced CSP on portal pages (L1); Shell assets in release `hmlab-terminal-assets` |
| `store-48` | `aaf4e78` | Store revision 48 (image unchanged from `store-45`): enforced CSP (L1) |
| `portal-187` | `eb4765e` | Portal revision 187: declared non-root/no-capability tenant pods, unprivileged nginx (L2) |
| `portal-188` | `d9ed772` | Portal revision 188: typed Shell commands recorded in the session audit (L3) |
| `store-49` | `b435fb5` | Store revision 49 (image `sha256:7ba5518e…`): managed API only, pilot path removed (L4) |
| `portal-189` | `b435fb5` | Portal revision 189: package reader removed, 7-day build Job retention (L4) |
| `store-50` | `161cd2c` | Store revision 50 (image `sha256:a6e775da…`): sign-up email verification (L5) |
| `store-51` | `457ba6d` | Store revision 51 (image `sha256:d5a0b978…`): runtime without npm, corepack and yarn; 0 HIGH findings |
| `portal-191` | `c05e265` | Portal revision 191 (image `portal-catalog@sha256:f3136ec2…`): runtime without npm; pilot runtime access removed |
| `sftp-5` | `c05e265` | SFTP gateway revision 5 (image `hmlab-sftp-import@sha256:c92b2143…`, first registry-published build): runtime without npm |
| `portal-193` | `bb40353` | Portal revisions 192–193: finished, unmounted build sources pruned from etcd (metadata-only listing) |
| `portal-194` | `233f234` | Portal revision 194: `discard` retirement for subscriptions that failed during provisioning |
| `store-52` | `233f234` | Store revision 52 (image `sha256:60a0a9e1…`): admin "Retire failed subscription" |
| `portal-195` | `ced23e2` | Portal revision 195: tenant PostgreSQL `smartShutdownTimeout` 15 s |
| `portal-196` | `9e907a9` | Portal revision 196: code default SaaS PostgreSQL CPU limit 2 cores |
| `store-53` | `b776d65` | Store revision 53 (image `sha256:b207bd08…`): OdooTec Console admin redesign (PR #61) |
| `ui-65` | `b776d65` | React UI (`platform-ui-preview`) revision 65: OdooTec Console header, lists and fonts (PR #61) |
| `ui-66` | `05b14f2` | React UI revision 66: dark mode with a moon/sun button (PR #63) |
| `ui-67` | `be8f3f7` | React UI revision 67: OdooTec Cloud Platform landing page for signed-out visitors (PR #65) |
| `portal-199` | `f3e93d7` | Portal revision 199: `POST /github/logout` sign out (PR #70); includes revision 198 (PR #69) |
| `ui-69` | `f3e93d7` | React UI revision 69: account menu and Sign out (PR #70); includes revision 68 (PR #66) |
| `store-54` | `4f34e8c` | Store revision 54 (image `sha256:aed731af…`): public Store, kit pages, pricing and subscription wizard in the odootec.com brand (PR #75) |
| `store-57` | `0ac8dcc` | Store revision 57 (image `sha256:bae0720f…`): Sign in and Admin dashboard links in the phone menu (PR #116); includes revisions 55–56 |
| `ui-75` | `668d977` | React UI revision 75: branch sidebar (+ aligned, selected card), drag-to-merge effects and merge dialog flow (PR #118); includes revisions 70–74 |
| `store-59` | `d5014d1` | Store revision 59 (image `sha256:cdf5cb14…`): admin usage charts two per row, taller plots (PR #122); includes revision 58 |
| `store-60` | `2f5bbd2` | Store revision 60 (image `sha256:f56566ac…`): admin returns to Customers with a notice after deleting a subscription (PR #124) |
| `store-62` | `4e368cb` | Store revision 62 (image `sha256:e05d5fbd…`): Requests list opens on active requests; retired, deleted and declined under All statuses (PR #129); includes revision 61 |
| `store-70` | `d1cde00` | Store revision 70 (image `sha256:61154f4a…`): admin Customers list gives instance status its own column so badges line up (PR #176); includes revisions 63–69 |
| `store-71` | `ff05914` | Store revision 71 (image `sha256:dba719b9…`): stronger developer pilot banner and DEV PILOT corner ribbon on wide screens (PR #181) |
| `store-72` | `cb1e900` | Store revision 72 (image `sha256:a18a6b2d…`): OdooTec tab and home-screen icon (PR #226) |
| `demos-8` | `cb1e900` | Demos revision 8 (image `sha256:cb757cf1…`): OdooTec tab and home-screen icon (PR #226) |
| `ui-82` | `cb1e900` | React UI revision 82: OdooTec tab icon; tab title "OdooTec Projects" (PR #226); includes revisions 76–81 |

## Checks

Node.js 24, Python 3.12 and Helm 4 are required. CI (`.github/workflows/ci.yml`)
runs every check below on each pull request.

```sh
sh scripts/check.sh                                   # repository guard, portal tests, portal chart lint
(cd apps/ui && npm ci --ignore-scripts && npm run package)
(cd apps/store && npm ci --ignore-scripts && npm run build && npm test)
(cd apps/sftp-gateway && npm ci --ignore-scripts && npm test)
(cd providers/digitalocean/installer && python3 scripts/check.py)
```

The Store's PostgreSQL integration tests run when `STORE_TEST_DATABASE_URL` and
`STORE_MANAGED_TEST_DATABASE_URL` point at two empty, disposable databases.

# Historical implementation notes

The Helm chart runs a database-free setup portal. An authenticated administrator
selects a base domain, StorageClass, volume size, and instance count. The portal
creates a single CloudNativePG Cluster in its namespace and shows its status.
Submitted settings live on that Cluster, so a portal restart preserves them.

## Install

1. Select a namespace and create a Secret with key `password`. Use a unique
   strong password for the setup account (`admin`).
2. Provide an HTTPS Gateway listener with a certificate covering the portal
   hostname. Allow routes from the portal namespace and point DNS to the
   Gateway. For a private installation, leave Gateway routing disabled and use
   `kubectl port-forward` locally.
3. Set `baseDomain`, `auth.existingSecret`, and any Gateway and PostgreSQL
   defaults in a values file. Use `environments/hmlab/values-hmlab.yaml` as the HMLAB example.
4. Install with `helm upgrade --install platform-setup ./chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml`.
5. Install a CloudNativePG operator version supported by your Kubernetes
   version, and configure it to watch the portal namespace. Provide a
   StorageClass with working persistent volumes. The setup screen detects the
   operator API and available StorageClasses. Select the desired class and
   initialize.

The bootstrap administrator installs the operator and its cluster-scoped CRDs.
The portal service account can discover StorageClasses and create its database
Cluster in the release namespace. It has no access to database passwords and
does not update or delete database clusters. Repeat submission with the same
settings is safe.

## Provider configuration

- `baseDomain` seeds the setup form and derives the default portal hostname.
  Override the route hostname with `portalHost`. The form saves the Odoo base
  domain independently of the Helm-managed portal route.
- `gateway` accepts an existing Gateway name, namespace, listener names, and
  redirect setting. TLS and DNS are managed outside the chart.
- `postgres` sets the database resource name, instance count, StorageClass,
  volume size, optional pinned PostgreSQL image, and placement topology key.
  Required anti-affinity enforces distinct topology domains. Ensure the requested
  count fits the nodes, topology labels, and storage placement constraints.
- On DigitalOcean, use a Gateway and load balancer configured for that cluster
  and select its installed CSI StorageClass. No HMLAB IP or DNS provider is
  required by the chart.

The Odoo URL on the setup screen is a preview. Odoo provisioning and backup
configuration are separate from this initial database provisioning flow.

## HMLAB PostgreSQL storage

`providers/hmlab/manifests/postgres-storage.yaml` defines two static, retained 10Gi local
volumes. Each worker provides the directory
`/var/lib/hmlab-volumes/platform-db` on its root filesystem. The advertised
capacity is used for Kubernetes binding and does not enforce a disk quota.
Choose `hmlab-postgres-local`, `10Gi`, and two instances in the setup portal.
Each volume stays on its assigned worker. After a claim is deleted, preserve
or recover the retained data before making that volume available to a new claim.

## HMLAB GitHub pilot

Register a private GitHub App under the pilot account. Use the portal URL as
the homepage, `https://portal.dev.odootec.com/github/callback` as the OAuth
callback, and `https://portal.dev.odootec.com/github/webhook` as the active
webhook. Set a random webhook secret, subscribe to Push, and grant Contents
read and Repository creation write. Install on the personal account and select
only repositories used for this pilot. Verify the app can see the new repository
and add it to the installation selection if GitHub requires it.

Create the `platform-github-app` Secret in `hmlab-platform` with the keys
`app-id`, `client-id`, `client-secret`, `private-key`, and `webhook-secret`.
Use protected files and `kubectl create secret generic --from-file`. Keep the
credential files out of the repository and out of Helm values. Then run:

```sh
helm upgrade --install platform-setup ./chart -n hmlab-platform \
  -f environments/hmlab/values-hmlab.yaml -f environments/hmlab/values-hmlab-github.yaml \
  --set-string github.installationId=YOUR_INSTALLATION_ID
```

Open `/projects`, sign in, and create the private pilot repository. Commit an
`odoo-image.txt` file containing one digest reference in the form
`docker.io/library/odoo@sha256:...` to the default branch. The GitHub App
webhook verifies the signature and current branch head before setting the
pilot Deployment to the exact digest. This pilot deploys an existing official
image. Building custom addon images in CI is a separate step.

The password-protected pilot in `providers/hmlab/manifests/odoo-pilot.yaml` runs two Odoo
replicas on separate workers. The `hmlab_shared_state` addon stores sessions
and binary attachments in the pilot PostgreSQL database and handles Odoo 20
asset URLs when the content is in PostgreSQL. Install the addon and migrate
existing filestore attachments before switching a running pilot to this
deployment. The GitHub webhook preserves the replica count when deploying
a new image digest.

The public pilot connects to `odoov20-db-rw`, the read-write service of its
two-instance CloudNativePG cluster. Each PostgreSQL instance uses its own
retained local volume on a separate HMLAB worker. The cluster archives WAL
to RustFS and runs a base backup daily at 00:30 UTC. The database manifest
and backup schedule are in `providers/hmlab/manifests/odoov20-postgres.yaml` and
`providers/hmlab/manifests/odoov20-daily-backup.yaml`.

The separate `odoo_shared` test still uses the original temporary PostgreSQL
deployment and runs without a public route.

The second HMLAB slot links the private `odoov20-addon-test` repository from
Projects → Create New. Its dedicated database and HTTPS route are provisioned
by the HMLAB manifests before linking. The portal accepts a signed push to the
linked default branch, packages the three files under
`addons/hmlab_build_probe` into an immutable ConfigMap named for the commit,
and updates the second workload. The init container checks the addon files
and installs or upgrades the module in that project's database before Odoo
starts. The Projects workspace displays the current deployment and commit.

For the addon test slot, Connect exchanges the authorized owner's GitHub
portal session for an Odoo administrator session using a signed, single-use
ticket that expires in 30 seconds. A direct visit opens Odoo's regular login.
The signing key is stored in `addon-connect` in the platform and addon test
namespaces. Odoo uses the strong password from `addon-web-auth` for the
test administrator handoff.

## Enterprise choices in Create Project

The Create Project form reads its version and edition choices from the server's
administrator-controlled `github.provisioning.odooReleases` catalog. HMLAB offers
Enterprise 18.0, 19.0, and 20.0 alongside the existing Community 20.0 default.
Each catalog entry specifies `id`, `version`, `edition`, a pinned `image`,
`imagePullSecret`, `addonsPath`, and `sharedStateConfigMap`. For another provider,
configure its registry address and create the pull Secret in the project namespace.
The image's repository must also be listed in `github.provisioning.workloadPolicy`. Otherwise
the portal's admission policy (security review N7) refuses its workloads, and `scripts/check.sh` fails.

A project records its release when reserved. Retries must use that release, and
staging environments inherit it. This workflow creates fresh databases; selecting
a different release is not an upgrade or downgrade of an existing database.
Enterprise projects install `web_enterprise` automatically. The portal activation
code controls the platform subscription and is separate from an Odoo Enterprise
license, which customers must supply through Odoo's licensing workflow.

Odoo 18/19 use a compatible PostgreSQL session adapter with their native session
rotation and authentication APIs. Odoo 20 retains its existing adapter. All three
use PostgreSQL attachments. Initialization migrates bootstrap icons and assets
while their files still exist in the init container, before it exits. Published
Enterprise images and source provenance are documented under `providers/hmlab/registry/`.

Validation on HMLAB created `hmlab-ee18-verify`, `hmlab-ee19-verify`, and
`hmlab-ee20-verify` through the portal API with new private repositories, activation
codes, PRD/main branches, separate CloudNativePG databases, and HTTPS routes.
One-click Connect, login assets, record access, and attachment uploads/downloads
passed for every version. The same sessions and byte-identical attachments worked
after all three Odoo pods were replaced. Results without session credentials are
saved in `artifacts/enterprise-portal-validation/`.

## Push builds and automatic production rollout

With `github.provisioning.buildsEnabled: true`, signed GitHub App push deliveries
are persisted as build records before HTTP 202 is returned. Repeated deliveries
of the same environment, branch and commit reuse that record. The worker resumes
its durable phase after a portal restart and serializes builds to limit lab load.
GitHub must deliver the event successfully; failed HTTP deliveries can be
redelivered in GitHub. The Builds tab provides status, logs and Retry checks.

Existing databases must use PostgreSQL attachments; checks reject file-backed
attachment references so a logical snapshot cannot silently omit their bytes.
Migrate those attachments using their original files before deploying.

Repository addons can live directly at `<module>/__manifest__.py` or at
`addons/<module>/__manifest__.py`. Keep each addon's Python, XML, CSV, static
assets and tests together in its module directory. A repository can mix layouts
for different modules. Keep each module in one location. The exact commit archive
is saved as immutable source chunks with a checksum; extraction rejects traversal
and links. Source is packaged
against the selected pinned Odoo base image, rather than building an arbitrary
repository Dockerfile. Repository code runs without a Kubernetes service-account
token or registry credentials. Check jobs cannot reach external services and use
an isolated PostgreSQL sidecar with the project's PostgreSQL image. Production
credentials are confined to the trusted snapshot init container; check code uses
a localhost test database. Development checks use a fresh database.

Configured production/staging branches follow this sequence:

1. Validate source, manifests and XML. Staging/PRD leave new repository modules
   uninstalled and upgrade installed modules only when the normalized manifest
   version increases. Refresh the Apps catalog so users can activate new modules
   manually. Run the selected upgrade tests against a logical copy of the target
   database. Odoo dependency/auto-install rules still apply. Development uses a
   fresh test database and the project Settings installation policy (all repository
   modules, selected technical names, or none; default all). Its activation state
   is never carried into Production.
2. Recheck the GitHub branch head. Superseded or failed builds leave the current
   deployment running. Development branches stop after isolated checks.
3. Show an HTTP 503 maintenance page and stop all Odoo replicas. Take a fresh
   `pg_dump` snapshot after application writes have stopped.
4. Apply the tested addon upgrade with one bounded Job, then start the new code
   and verify an actual HTTP readiness response before removing maintenance.
5. If upgrade/readiness fails, stop candidate pods, restore the snapshot, and
   restart the previous code. A failed recovery keeps maintenance enabled and
   shows `recovery required`; it never resumes old code against an unverified
   partially upgraded database.

Production settings and deletion are blocked during active builds. Rollouts
preserve replica/worker settings. Subscription suspension resumes after the
rollout lock is released. New project/staging provisioning reserves a separate
backup PVC, and the HMLAB storage preflight accounts for it. Project deletion
also scrubs/removes rollout-backup volumes while retaining the GitHub repository.

Current POC limits: compressed repository defaults to 8 MiB (32 MiB on HMLAB,
configurable up to 64 MiB), archive expansion 64 MiB/10000
entries, individual addon file 8 MiB. A non-empty `requirements.txt` at the
repository root is installed automatically, Odoo.sh style, as a cached layer on the
project's Odoo image (docs/PYTHON-REQUIREMENTS.md; PyPI packages only, not for
Odoo 10 or SaaS/Demo projects). Git submodules are not enabled. Installed addons cannot be removed by deleting their source.
Builds have a default 900-second deadline, a 4 GiB temporary test database, and a
10 GiB rollout-backup PVC; configure sizes/timeouts for larger databases. The
logical restore path targets the standard Odoo public schema. Rollout snapshots
are retained on that PVC until project deletion and require storage monitoring;
they are separate from RustFS disaster-recovery backups. Build records/source
artifacts and Job logs currently remain until project deletion.

Validated with real GitHub pushes: isolated Enterprise 18/19/20 checks, a successful
Enterprise 18 PRD deployment, rejection of an invalid Python push without changing
production, and an intentional live-upgrade failure with automatic database/code
rollback. The original login, record and attachment survived; attachment SHA256
was `11e98fc0dca05e3f56985b7c82514bbdab5f0db93cf52c7b4e96d4bd465fb913`.
A clean recovery commit was then deployed. A new private-repository project also
reached Ready and authenticated through Connect using this pipeline; that
throwaway project was removed afterward, keeping its repository. Credential-free
results are in `artifacts/push-build-validation/`.

The project-level Builds view groups the latest project builds into Production,
Staging and Development, independent of the branch selected in the Branches view.
It supports environment and branch/commit/message filters. Each row shows the
commit, branch, version, elapsed time and status. Errors / warnings opens a modal
with date (UTC), severity, build phase/container and traceback; its severity filter
and full-log disclosure help distinguish validation, upgrade and restore output.
Diagnostics are extracted from the retained log tail (up to 1000 lines per
container), and displayed full logs are bounded. Auto-refresh pauses while the
modal is open. Older build records may lack author metadata. Staging and
Development are branches of the project's linked GitHub repository; Development
currently validates a fresh disposable database without a persistent Odoo route.

Staging databases now run Odoo's native per-module `data/neutralize.sql` scripts
on initial provisioning and after staging addon builds. This clears usable
outgoing mail configuration, disables business scheduled actions and supported
integrations, and enables the native red `web.neutralize_banner` plus noindex
metadata. Isolated build-check copies are also neutralized; live production
upgrades never invoke this operation. The dummy invalid SMTP sink is replaced
rather than duplicated on repeated runs. Installed custom integrations need
appropriate module neutralization SQL; the banner alone is not a guarantee
that arbitrary custom code has no external side effects. Existing network
isolation stays in place. No staging expiry/deletion policy is implied.

Verified all four existing staging databases and browser Connect on
`hmlab-project-test` STG-1; evidence is in `artifacts/staging-neutralization/`.

Branch History uses a daily timeline with GitHub avatars, author/time metadata,
short linked SHAs, and 20-commit pages. The currently serving revision keeps its
green Connect button with Deployment ready directly underneath. Build status is
separate: failed/rolled-back statuses open diagnostics, and other builds offer
Errors / warnings and full logs. Older successful deployments are labelled
Previous deployment; commits without a retained build are not assigned a result.
New push records retain up to 100 commit summaries for grouping, with three
visible initially and an expandable remainder. Commits with their own build
stay separate, and pagination never hides commits whose push head is elsewhere.
Browser verification on hmlab-ee18-verify PRD confirmed the layout and that the
failed Python build opens its matching diagnostic traceback. Screenshots:
`artifacts/history-layout/`.

Staging branches have a separate three-line merge grip. Drag it onto the
Production section or click it (keyboard activation also works) to review a
code-only merge. The dialog displays frozen source/target SHAs, incoming commits
and changed files. Confirmation requires an owner session, same-origin request,
current preview SHAs, a configured staging source, active subscription and both
environments Ready at their current GitHub heads. Conflicts/protection failures
stop without force-updating Git. The merge API mutates only GitHub; the normal
PRD pipeline checks the merged code, takes a fresh rollback backup and upgrades
the existing production database. Staging data is never imported into PRD.

Verified promotion on hmlab-ee18-verify using the grip's click alternative and
confirmation: STG-neutralization-test documentation commit ad4d1e6e merged into
PRD as b857cd92. The production pipeline passed checks, created a fresh backup,
upgraded and reached Ready. Production retained its 10 contacts, contact digest,
original validation record, and 68-byte attachment with SHA256
11e98fc0dca05e3f56985b7c82514bbdab5f0db93cf52c7b4e96d4bd465fb913.
A staging-only sentinel remained absent from PRD. Staging retained 11 contacts
and its neutralized flag; PRD remained non-neutralized. Production HTTPS Connect,
record read and attachment download passed. Evidence: artifacts/staging-promotion/.

Development branches also expose the three-line grip, full-row drag preview and
click/keyboard merge dialog targeting Production. They do not need a running
Odoo deployment, but confirmation requires a successful Development build for
the exact reviewed source SHA. Failed, missing or outdated checks cannot be
promoted. The merged PRD commit still runs its own production checks and rollout.

### Production backups and database imports

The branch **Backups** tab provides manual full backups, the production backup catalog,
private authenticated downloads, and a two-step **Import Database** wizard. The
`github.provisioning.backups` Helm values configure the HTTPS S3 endpoint, bucket,
prefix, credential/CA Secrets, schedule, and bounded job/upload sizes. HMLAB uses
RustFS and `0 1 * * *` in UTC. Production CronJobs use `Forbid` concurrency. New
production projects receive their schedule automatically. Staging and Development
have no scheduled portal backup catalog; build/import safety snapshots are separate.

Full backups are Odoo SQL ZIPs (`dump.sql`, `manifest.json`). Attachments and
sessions live in PostgreSQL and are included in SQL rather than a second filestore
folder. These downloads are exact copies and may contain credentials/session data;
keep them private. Application logs are not part of these archives. Automatic
retention keeps 7 daily, 4 earlier weekly, and 3 earlier monthly restore points.
Manual backups and import rollback snapshots expire after 7 days. Existing CNPG
Barman physical backups/WAL remain separate disaster-recovery protection.

Imports support matching-major-version Odoo ZIPs on Production and Staging.
Browser uploads default to 2 GiB; ZIP expansion and scratch/database capacities
are independently bounded and configurable. SSH uploads are not implemented.
Uploads are stored privately and expire after 7 days. Path traversal, symlinks,
encryption, missing SQL/manifests, version mismatch, missing addon code and missing
filestore files reject validation before live database replacement. SQL is restored
with restricted psql client commands in an isolated PostgreSQL sidecar, with no
production database credentials. Traditional ZIP filestore payloads migrate into
PostgreSQL during validation. URLs are reset, custom SMTP/fetchmail servers are
disabled, and Staging is neutralized. The preview reports records and attachment
counts/bytes and binds the candidate to the current deployed Git revision.

Applying requires typing the exact environment name. A durable controller stops
application writes, routes maintenance, makes a fresh full safety backup, restores
the validated SQL, reestablishes platform Connect access and metrics grants, and
checks actual HTTP readiness before reopening traffic. Restore/readiness failures
restore the safety backup. Failed rollback keeps maintenance enabled for recovery.
The import replaces the selected database; it does not upgrade between Odoo majors.
New custom addon code must already exist in the selected deployment.

### Project Status

The project-level Status tab shows the platform portal, production Odoo deployment,
production CloudNativePG cluster, and private backup storage. It refreshes every
minute; the backend caches results for 30 seconds. Day/week/month cards average
readiness-based portal/Odoo and PostgreSQL collector availability sampled every
five minutes. A window needs at least 95% sample coverage to display a percentage;
incomplete windows show collecting history. RustFS is checked live through the
backup catalog; historical storage uptime is not collected. This is observed
service readiness, not an external end-to-end HTTPS availability SLA. Detailed
availability is restricted to the portal administrator's GitHub session.

### Administrator browser shell

Set `github.provisioning.shellEnabled: true` to enable **Shell** for deployed
Production and Staging branches. The chart then grants the portal service account
`get`/`create` on `pods/exec` in the project namespace. Kubernetes grants this at
namespace scope; the application accepts only the configured GitHub owner, checks
the exact portal Origin, resolves the project/branch server-side, and connects only
to its ready Odoo container. It does not accept a client-supplied namespace, pod,
container or initial command. No service account token is sent to the browser.

The self-hosted xterm.js terminal supports ANSI output, resize and two tabs per
project (four sessions total). Sessions close after 15 minutes without input, at
one hour, on owner-session expiry, or when the environment becomes unavailable.
Connection metadata is recorded in project ConfigMaps; raw terminal input/output
is not recorded because it may contain credentials or business data. Shell commands
can modify the project's database and Odoo container. Addon mounts remain read-only;
push code through GitHub and use Builds for controlled module deployments.

Helpers: `odoo-bin shell`, `psql`, `odootec-storage`, `odootec-help`, and
`odoo-restart` (confirmation required, restarts Odoo in the connected pod only).
Live application logs remain available in the Logs tab. Terminal dependencies are
vendored under `apps/portal/chart/terminal` with versions and licenses, so customer browsers
do not load terminal code from a public CDN. They are installed as their own Helm release
(`helm upgrade --install hmlab-terminal-assets apps/portal/terminal-chart -n <portal namespace>`)
before the portal, which mounts ConfigMap `hmlab-terminal-assets`. The same release ships the static portal
pages (`index`, `login`, `infrastructure` page and script, Monitor definitions) as ConfigMap
`hmlab-terminal-assets-pages`, which the portal merges into `/app`; the files stay in `apps/portal/chart/app`
(symlinked into `apps/portal/terminal-chart/pages`). The largest portal modules (`github.mjs.gz`, symlinked into
`apps/portal/terminal-chart/modules`) ship as ConfigMap `hmlab-terminal-assets-modules-<digest>`, which Helm never
deletes, so each portal revision and its rollback mount the module code they were built with
(`apps/portal/chart/app/modules.digest`, written by `scripts/portal-modules-digest.py --write`).
