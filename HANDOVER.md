# HMLAB Odoo platform handover

Prepared 2026-11-07 for continued work from either laptop. The private repository
`https://github.com/heshammostafa77/hmlab-odoo-platform` is the shared source of
truth. Start with `docs/TWO-LAPTOP-WORKFLOW.md` and `docs/CHECKPOINT.md`.

**Latest completed task:** larger Production PostgreSQL profile applied to all
five Production environments. PostgreSQL requests 500m CPU / 1Gi memory and has
limits of 2 CPU / 2Gi, with shared_buffers 512MB and effective_cache_size 1GB.
Fresh safety backups, data fingerprints, running settings and HTTP checks passed.
All three Staging environments retain their existing 1Gi PostgreSQL limit and
unchanged Pods/specs. Portal revision **106**, chart/application source `ae2219a`,
activates these defaults for new Production projects. See
`docs/PRODUCTION-POSTGRES.md` and `docs/CHECKPOINT.md`. Odoo and Nginx budgets and
worker counts remain as established by the earlier resource review.

Traffic-flow guide: [Internet to Odoo - architecture and proxy settings](docs/architecture/HMLAB-Odoo-Traffic-Flow.pdf).
The four-page PDF covers component roles, Envoy versus Nginx ownership and deployed
proxy settings at portal revision 105 (2026-11-09).

This repository contains implementation and non-secret configuration, not the full
Codex chat history or a backup of Kubernetes data. The original Mac can be off
when another authorized laptop connects directly to the servers.

## Installer paused during Task 2A — 2026-11-09

The user requested completing installer packages 2A–2F and stopping before Task 3,
then explicitly paused all implementation until tomorrow. Continue only when the
user resumes. The independent installer has saved partial dependency/schema/
Terraform/Linux worker validation and an initial 2B preflight draft. None of Task
2 is marked complete. Read its docs/CHECKPOINT-2A-PARTIAL.md and active checkpoint
before continuing. All 273 installer regressions plus Helm/render audits passed;
that is not live provider acceptance. No HMLAB/cloud/DNS/data changes occurred.

## Active new work: portable cloud installer (2026-11-09)

Continue the independent installer in
https://github.com/heshammostafa77/odoo-kubernetes-platform, not in this lab repo.
On this work laptop it is at
`C:\Users\Hesham.mostafa1.EGIC\Downloads\odoo-kubernetes-platform`.
Installer main `488b5ea` has **1A-1F complete for offline development (6/16)**.
**Next: 2A dependency artifact locks and local Terraform validation.** Read the
installer `docs/CHECKPOINT-1F.md`, 1C-1E briefs and dependency-checked work queue.

1F found inherited lab PV create/delete permissions and local scrub/recycling
paths. The maintained cloud package now replaces them with read-only preview
RBAC: named platform database get, node/Pod/PVC/PV/CSI get/list and kube-system
identity get. No wildcard/aggregated roles, Secret API, exec or mutation grants.
Legacy deletion/admission are disabled, recycler/static prebinding removed,
and Helm/GitHub startup reject legacy enablement. Old manual backup/import
templates remain frozen reference until reviewed portal integration. Portal
replicas stay one with Recreate. The frozen vendor/UI/terminal assets are retained.

All 265 tests passed (54 local Python, 75 local Node, 88 frozen Node, 35 frozen
Python and 13 build tests against the actual overlay), plus publication guard,
both Helm lints, portal/snapshot-worker rendering and rendered RBAC audit. New
tests reject unsafe permissions/configuration and prove legacy entry points stop
before API calls. Existing 1C-1E rollback/recovery/deletion regressions still pass.

These read-only grants intentionally cannot execute live project lifecycle;
namespace writes, operator/probe access, shell and backup/import permissions need
explicit 2B/3B review. No provider resources, current portal, DNS, GitHub App or
existing Odoo data changed. Live transport/lifecycle remain disabled; real CSI,
CNPG fencing/partition/failover, S3/restore and provider acceptance remain pending.
Independent Odoo image copies remain a home-LAN task. No large files transferred.

2A must select compatible supported DOKS/operator/plugin/Gateway/cert-manager/
monitoring artifacts, validate charts/CRDs and snapshot-worker dependencies, then
run Terraform locally with backend disabled and no provider credentials/API calls.
No DigitalOcean resource creation is authorized; record large downloads deferred
to LAN and keep existing Odoo data excluded from solution recovery.

On either laptop pull main in the installer repo, read its AGENTS.md and
`docs/CHECKPOINT.md`, then run `python scripts/handover.py`. See its
`docs/TWO-LAPTOP-WORKFLOW.md` and `docs/WORK-PACKAGES.json` for the exact next task,
acceptance criteria and publication procedure. Commit/push at each checkpoint.

User authorization: build/test steps 1-3 only; **do not create DigitalOcean
resources**. Keep the live HMLAB portal/DNS/GitHub App unchanged. Assume HMLAB may
be lost, but preserve the solution/Odoo images only; existing databases,
attachments, sessions and their backups are excluded from the cloud rebuild.
No current data was exported or deleted. Image binaries remain a home-LAN task.
This lab repo update is documentation only and does not deploy the installer.

## Verified baseline

Read-only checks on 2026-11-07 confirmed all three nodes Ready, Kubernetes
`v1.37.2`, portal Helm release `platform-setup` revision **89** deployed, and
registry release `hmlab-registry` revision **3** deployed. All listed project and
staging CloudNativePG clusters were healthy. Recheck before making changes;
release numbers and resource state naturally change.

| Component | Address / namespace | Role |
|---|---|---|
| Proxmox | 10.0.0.50, alias `hmlab` | VM host; VM 201 control plane, 202/203 workers, 204 backup |
| Control plane | 10.0.0.51, `k8s-cp01` | Kubernetes/Helm management; SSH user ubuntu |
| Worker 1 | 10.0.0.52, `k8s-w01` | Odoo, PostgreSQL and local storage |
| Worker 2 | 10.0.0.53, `k8s-w02` | Odoo, PostgreSQL, registry and local storage |
| RustFS | https://10.0.0.54:9000 | Private S3-compatible backup service, bucket `hmlab-postgres` |
| Portal | https://portal.cloud.odootec.com, `hmlab-platform` | GitHub sign-in, project control plane |
| Projects | `hmlab-projects` | Odoo, project databases, build/check/backup/import Jobs |
| Monitoring | `hmlab-monitoring` | Prometheus/Grafana, kube-state metrics and event collection |
| Registry | https://registry.cloud.odootec.com | Private pinned Enterprise images |
| Gateway | `metallb-test/hmlab-gateway` | Existing Envoy Gateway and wildcard TLS |

Observed operators: CloudNativePG 1.30.1, Barman Cloud plugin 0.15.1,
Envoy Gateway 1.8.6, cert-manager 1.20.4. These are lab observations, not a claim
of upstream compatibility/support. The user accepted the CNPG lab compatibility
exception; review supported versions before production use.

## Source layout

| Path | Purpose |
|---|---|
| `chart/app/` | Node.js portal backend, HTML/JS UI, Python build/backup/import workers |
| `chart/modules/` | Odoo 20 and legacy 18/19 shared sessions/attachments and Connect adapters |
| `chart/templates/` | Portal, RBAC, build/provisioning/backup resources and terminal assets |
| `chart/terminal/` | Self-hosted compressed terminal dependencies, lock file and licenses |
| `values-hmlab*.yaml` | Non-secret lab configuration, image digests and Secret references |
| `infra/hmlab/` | Storage, monitoring, original pilot and historical restore/test manifests |
| `infra/registry/` | Private image registry chart and storage configuration |
| `images/odoo-enterprise/` | Image build recipe; no proprietary source archives |
| `tests/` | Node and Python validation tests |
| `scripts/`, `.githooks/` | Local setup, synchronization, test and publication guards |

Historical pilot/restore manifests are reference material. Do not apply the whole
`infra/` directory to the running lab. Some resources were created incrementally;
a clean-cloud bootstrap still needs an explicit inventory and migration plan.

## Current platform behavior

- GitHub account/portal administrator: `heshammostafa77`; app installation ID
  `178586792` (identifier, not a credential). GitHub OAuth callback is
  `/github/callback`; signed push webhook is `/github/webhook` on the portal host.
  The app has Contents write for branch/merge operations and was installed on
  All repositories at the user's request. Do not recreate it for another laptop.
- Create Project supports existing/new private repos, single-use platform
  subscription codes, PRD copied from main, main under Development, custom
  staging branches, configurable domains and automatic DNS/HTTPS checks.
- Enterprise 18/19/20 use pinned images in the private registry; Community 20 is
  also available. Enterprise licensing is separate from platform subscription codes.
- PRD/Staging push checks leave new modules uninstalled; installed modules upgrade
  when normalized manifest versions increase. Odoo dependency/auto-install rules
  still apply. Development uses a fresh isolated database and its configured
  module-installation policy; it currently has no persistent Odoo route.
- A passing PRD/Staging build uses maintenance mode, a fresh logical rollback
  snapshot, a bounded upgrade Job and HTTP readiness verification. Failed checks
  preserve the serving build. Failed live upgrade/readiness triggers database/code
  rollback. If recovery fails, maintenance stays enabled for operator intervention.
- Drag/click the branch grip to merge Staging/Development code into PRD after
  reviewing frozen SHAs. This merges code, never staging data. PRD then runs its
  own checks and automatic rollout; production data can still change through
  normal module upgrade migrations, so the backup/rollback gates matter.
- Staging copies Production data and runs native per-module neutralization SQL,
  disables supported mail/integrations and shows the red testing banner. Custom
  integrations require their own neutralization rules. There is no automatic
  staging expiry/deletion policy yet.
- Sessions and binary attachments are stored in PostgreSQL through the shared
  state addon. Existing file-backed attachments must be migrated with original
  bytes; never silently discard missing business attachments. Prior missing seed
  images were recovered with exact original checksums under user approval.
- One-click Connect opens the selected Odoo instance in a new tab using a short,
  single-use signed ticket. Direct URL visits still use normal Odoo login.
- Settings include production name/domain changes, workers, subscription controls
  and confirmed project deletion while retaining the GitHub repository.
- History/Builds expose commits, status and clickable error/warning diagnostics.
  Logs auto-refresh and filter severity. Monitor shows selected project/branch
  metrics, storage/filestore, HTTP, mail and historical log statistics. Historical
  samples accumulate from collection time; missing coverage is not 100% uptime.
- Project Status shows component availability and day/week/month coverage.
  Administrator infrastructure monitoring has cluster-wide read-only metadata access.
- Administrator Shell is enabled, with `pods/exec` scoped to `hmlab-projects`, portal
  owner checks and selected-container restrictions. Helpers include `odoo-bin shell`,
  `psql`, `hmlab-storage`, `hmlab-help`, and confirmed `odoo-restart`. Limits: two
  sessions/project, four total, 15-minute idle / one-hour maximum. No automatic
  module upgrades through the helper.

## Persistent storage and high availability

New Production: one 10Gi PostgreSQL PVC and one separate 10Gi rollout-backup PVC
(default 20Gi declared). Each persistent Staging environment adds another such
pair. Initial check PostgreSQL uses a bounded 4Gi temporary volume; backup/import
scratch is temporary and configured separately. Odoo itself has no persistent
filestore PVC because attachments/sessions reside in PostgreSQL.

`hmlab-project-local` is static local storage with WaitForFirstConsumer and Retain;
its size declarations are scheduling/binding metadata, not filesystem quotas.
Directories share worker root filesystems and cannot move automatically between
nodes. Watch actual worker disk use, free PV slots and PVC binding. Merely changing
Helm defaults does not expand existing volumes. Do not delete a retained directory
or rebind a PV without checking the owning project and recovery needs.

Project PostgreSQL defaults to **one instance: no database HA**. The separate
platform-db has two healthy instances across the workers. Local registry storage
is also single-node. All VMs and RustFS are on one Proxmox host; this is a POC and
not protection against loss of that host. Add independent off-host backups for
production and test restores regularly.

## Backups, exports and imports

Production full logical backups run daily at **01:00 UTC** to private RustFS under
`portal-project-backups`; no scheduled Staging/Development project backups.
Manual backups, export/download, job status and import are exposed in Backups.
The full database dump includes PostgreSQL attachments and sessions. It is separate
from the CNPG/Barman physical/WAL backup mechanism and rollout-backup PVCs.

Automatic retention: seven recent daily, four earlier weekly and three earlier
monthly selections; manual backups retained seven days. Export options include
neutralized/exact dumps and attachment inclusion. Credentials and exported data
must never enter this source repository.

Browser ZIP import defaults: 2GiB upload, 10GiB expanded, bounded temporary storage
and 1800-second timeout. The validator restores into an isolated database with
matching Odoo code before confirmation. Confirmed replacement takes a fresh safety
backup, enables maintenance, replaces the target public schema and verifies health;
failed replacement invokes recovery. Import resets configured URLs and disables
custom mail; staging is neutralized. This is not a cross-version Odoo migration.

## Secrets and laptop access

No passwords, keys, session cookies, database exports or full Secret manifests are
included. Existing Secrets stay on Kubernetes. Names below are references only:

| Reference | Purpose |
|---|---|
| `platform-setup-auth` | Setup bootstrap credential |
| `platform-github-app` | App ID/client ID and sensitive OAuth, private key, webhook material |
| `project-connect` | Project Connect signing/authentication material |
| `project-cloudflare-dns` | DNS API credential |
| `hmlab-rustfs` | Backup credentials and CA |
| `hmlab-registry-auth`, `hmlab-registry-build`, `hmlab-registry-pull` | Registry authentication and image pulls |
| Generated CNPG application/TLS Secrets | Database accounts and certificates |

Some references also exist in workload namespaces. Provision only through a
trusted, approved channel if rebuilding; do not export them into Git. Do not run
`kubectl get secrets -o yaml` or commit `helm get all` output. The server's existing
`/etc/kubernetes/admin.conf` can be used over authorized SSH without copying it to
a laptop. It has powerful cluster credentials; keep access limited.

## Safe management from the other laptop

After SSH access and LAN/VPN are configured:

```sh
ssh k8s-cp01 'sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf get nodes'
ssh k8s-cp01 'sudo -n helm --kubeconfig /etc/kubernetes/admin.conf list -n hmlab-platform'
ssh k8s-cp01 'sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf get clusters.postgresql.cnpg.io -A'
ssh k8s-cp01 'sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf get pods -n hmlab-projects'
scripts/check.sh
```

A local push to this platform repository **does not deploy the portal**. The app
webhooks build linked customer-project branches, not arbitrary platform source.
For an intentional portal change, coordinate with the other laptop, review the
current remote Helm revision and release values (without logging credentials),
then transfer only the committed chart:

```sh
mkdir -p .local
REV=$(git rev-parse --short=12 HEAD)
git archive --format=tar.gz HEAD chart > ".local/chart-$REV.tar.gz"
scp ".local/chart-$REV.tar.gz" k8s-cp01:/tmp/
```

On the control-plane host, replace `COMMIT` below with that reviewed 12-character
revision. Work in a unique directory; do not overwrite an unrelated checkout:

```sh
mkdir "/tmp/hmlab-platform-COMMIT"
tar -xzf /tmp/chart-COMMIT.tar.gz -C /tmp/hmlab-platform-COMMIT
cd /tmp/hmlab-platform-COMMIT
sudo -n helm --kubeconfig /etc/kubernetes/admin.conf lint ./chart
# Preserve the installed installation ID, enabled features and existing values.
# Apply separately reviewed --set/-f changes only when intended.
sudo -n helm --kubeconfig /etc/kubernetes/admin.conf upgrade platform-setup ./chart \
  -n hmlab-platform --reuse-values --wait --timeout 5m
sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf rollout status \
  deployment/platform-setup -n hmlab-platform --timeout=180s
```

Verify HTTPS sign-in, Projects, selected project History/Connect, Monitor and Shell
before handing over. Helm rollback may revert portal code/templates but does not
reverse arbitrary database/application data changes. Do not use `helm install`,
reinitialize the platform, delete Secrets or reapply PV manifests to update code.
For a brand-new provider, plan prerequisites (operators, CSI storage, DNS, Gateway,
TLS, registry access, backup CA/endpoint and Secrets) before applying the chart.

## Continuity and limitations

The original historical README contains incremental pilot notes that predate
later behavior; this handover and current source take precedence. Raw screenshots,
load tests and database evidence remain excluded on the original laptop; their
absence does not change the live cluster. Existing registry images remain remote;
rebuilding them needs authorized Enterprise/theme sources separately.

No laptop-independent disaster recovery of GitHub App keys, cluster credentials,
Proxmox configuration or registry images is created by this handover. Maintain
those backups separately through an appropriate secure system.

Update `docs/CHECKPOINT.md` with the current branch/commit, deployment revision,
checks, outstanding issues and next action whenever handing work between laptops.

## Windows laptop validation — 2026-11-08

The Windows clone was synchronized with main at `3754662`. Existing GitHub and
control-plane SSH identities work; the GitHub key's unrelated-account ACL entry
was removed and the clone uses Windows OpenSSH. Git Bash setup/check scripts and
the commit guard now locate a standard Windows Python installation. The shell
module uses native file-URL conversion for its bundled WebSocket dependency.

Validation passed: 34 Node tests, 23 Python tests, repository guard and Helm lint.
Installed local tools: Node 26.3.0 (the original setup recommendation is Node 24),
Python 3.11.2 via the launcher, Helm 3.16.3. All three nodes remain Ready; portal
revision 89 and registry revision 3 remain deployed. The authenticated portal
session works on this laptop. No deployment was performed.

A new `shada-custom-addons` STG-2 build is failed and its CNPG cluster has no
status. Investigation is tracked in the checkpoint; this is separate from the
laptop compatibility changes.

## Staging capacity controls — 2026-11-08

See docs/STAGING-CAPACITY.md for admission limits, staging resource budgets,
confirmed staging cleanup, operator repair and remaining local-volume constraints.
The separately reviewed values-hmlab-capacity.yaml enables the lab policy.

Portal revision **91** now runs source `f434f8b44661`. STG-2 recovered and
passed checks, backup, upgrade and HTTPS verification. No free static PV slots
remain; additional staging requires administrator-provided slots. See the
current checkpoint for the verified state and home-laptop pull instructions.


## Automatic local slot recreation — 2026-11-08

The user explicitly approved portal PersistentVolume create permission.
Cleanup now preserves immutable scrub/ownership receipts and recreates only
verified-cleared slots under /var/lib/hmlab-volumes on the two lab workers.
Eight new 10Gi slots (four per worker) were added using new empty directories.
See docs/STAGING-CAPACITY.md and the current checkpoint for rollout and tests.

Portal revision **94** now runs source `ad65724fc50c`, with user-approved PV
creation and safe local slot recycling enabled. Eight 10Gi slots are Available,
four per worker. Disposable live recycling and allowed staging admission were
verified, and all existing projects remain healthy. See the latest checkpoint.


## Branch status presentation — 2026-11-08

Portal revision **96**, chart source `722d9af5fb01`, adds Odoo versions and status
colors to branch rows, rotating rings during active work, and changing progress
text with a ring in commit history. See docs/BRANCH-INDICATORS.md and the latest
checkpoint. Existing capacity limits, recycling permission, GitHub installation
and customer workload/data configuration are preserved.


## Staging deduplication and timing — 2026-11-08

Reserved staging pushes now persist retry-safe Staging intents, never disposable
Development builds. Pending provisioning does not block other ready environments,
and newer descendant pushes survive an interrupted fork/retry. Existing build
checks and data-safety gates remain intact. See docs/PENDING-STAGING-BUILD-DEDUP.md
(completed) and docs/STAGING-TIMING-2026-11-08.md for regression/live results.

Portal revision 98 preserves the user-approved capacity/recycling policy and all
installed values, including GitHub installation 178586792. The portal alone now
requests 128Mi memory with a 512Mi limit after confirmed cleanup OOMs at 192Mi;
customer workload resources and worker settings were unchanged. The older
STG-project-phases environment was deleted with user authorization to free its
slot; its GitHub branch, Production and STG-N-1 were kept. New STG-time-dedup is
Ready and remains available for review, leaving this project at its two-stage limit.
