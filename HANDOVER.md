# HMLAB Odoo platform handover

## Isolated Demos .NET pilot (pilot branch, 2026-12-12)

The `codex/demos-dotnet` branch starts the .NET migration in
[`experiments/demos-dotnet`](experiments/demos-dotnet/README.md). The pilot VM
100 runs on `hmlab2` with no Proxmox NIC. The build and synthetic engine
contract check are independent of the serving portal releases. The API, worker,
PostgreSQL and synthetic engine now run inside its own K3s cluster. The worker
now points to the isolated Odoo engine, which provisioned one verified
Odoo 19 Community instance in `demos-odoo`.
The isolated instance has also passed suspend and resume through the .NET
worker, including worker restart and preservation of a test record and attachment.
The fixture-only expiry worker and fake engine passed automatic expiry and
cleanup inside VM 100 in the separate `demos-expiry` namespace. Grace survived
a worker replacement, cleanup removed the target once, and the unscheduled
control stayed ready. Odoo login, the test record and the attachment checksum
matched after the VM restart and expiry run. The QEMU guest agent now provides
offline Proxmox administration. See the
[expiry runbook](experiments/demos-dotnet/kubernetes/expiry/README.md).

The new end-to-end browser pilot in `demos-browser` provisioned a separate
Odoo 19 Community demo through a Chrome portal session. Chrome followed the
launch link and signed in to `odoo_browser`. The original demo passed the
record and attachment check, and VM 100 needed no restart. See the
[browser runbook](experiments/demos-dotnet/kubernetes/browser/README.md).

The same browser flow passed on the new `hmlab-dotnet-dev` K3s cluster
with control plane VM 130 and worker VM 131. Chrome created one fresh demo
and signed in to its `odoo_browser` database through laptop-local port
forwards. VM 100's original demo and live HMLAB passed their baseline
checks. See the
[two-node runbook](experiments/demos-dotnet/kubernetes/browser/README.md#deploy-on-the-isolated-hmlab-dotnet-dev-cluster).

The Next.js App Router milestone passed on `hmlab-dotnet-dev` in
`demos-next`. Chrome requested a fresh demo from a zero-replica slot,
verified the ready status in server-rendered HTML, and signed in to
`odoo_next`. The ASP.NET Core API and separate worker use a dedicated
PostgreSQL queue. See the
[Next.js runbook](experiments/demos-dotnet/kubernetes/next/README.md).

The `demos-consultant` namespace on `hmlab-dotnet-dev` passed the
two-account Chrome test. Each consultant created and opened one fresh Odoo
demo and received HTTP 404 for foreign detail, launch and direct gateway
requests. Both earlier lab demos stayed ready. See the
[consultant runbook](experiments/demos-dotnet/kubernetes/consultant/README.md).

The ERPUnity-themed Next.js consultant portal is published at
[portal.demos.dev.erpunity.com](https://portal.demos.dev.erpunity.com) via
the dedicated FortiGate HTTPS rule on `41.32.30.27`. Both Chrome profiles
verified their own demo logins and cross-account denial from the laptop.
The Let's Encrypt certificate expires March 12, 2027, and renewal is manual.
See the
[direct publication runbook](experiments/demos-dotnet/kubernetes/consultant/README.md#direct-fortigate-publication).

The isolated ERPUnity HTTPS frontend and API now run administrator-capable
images. The protected overview uses password and authenticator sign-in
with PostgreSQL replay protection. Administrator access requires the
owner's first enrollment. The consultant flow continues on the public
hostname. Both Linux worker-metrics tests passed unchanged on VM 131.
See the [enrollment runbook](experiments/demos-dotnet/kubernetes/consultant/README.md#first-erpunity-administrator).

The consultant onboarding candidate passed isolated Next.js, .NET and
PostgreSQL verification with a test mailbox. It adds self-registration,
verification, administrator review and consultant sign-in. Public
activation needs an ERPUnity SMTP sender. New consultant demo provisioning
needs capacity separate from the two fixed slots. See the
[registration runbook](experiments/demos-dotnet/kubernetes/consultant/README.md#consultant-registration-and-approval-candidate).

The private ERPUnity capacity preview provisioned two real Odoo instances
for newly approved consultants on VM 131. Chrome verified sign-in to each
separate database, reciprocal access denial, repeat-request reuse and a
full-pool rejection. See the [capacity preview](experiments/demos-dotnet/kubernetes/consultant/README.md#private-capacity-preview).

The private lifecycle slice added MFA-protected suspend and resume. Chrome
verified the same record, attachment SHA-256 and PVC identities after
resuming real Odoo on VM 131. A separate synthetic automatic expiry and
cleanup regression also passed on VM 131. See the
[parity comparison and verification](experiments/demos-dotnet/kubernetes/consultant/README.md#comparison-with-the-current-demos-portal).

The real Odoo expiry preview on VM 131 verified automatic suspension,
database and filestore retention during grace, removal of both target PVCs
and PVs after grace, and a one-time owner extension that preserved the
control demo. See the [expiry preview](experiments/demos-dotnet/kubernetes/consultant/README.md#real-odoo-expiry-preview).

The private expiry profile adds SMTP warnings, an MFA-protected admin extension
that can restart Odoo during grace, and reuse of cleaned slots with a new order,
volumes and credentials. The public ERPUnity portal and VM 100 use their
existing releases. See the
[reusable expiry profile](experiments/demos-dotnet/kubernetes/consultant/README.md#real-odoo-expiry-preview).

The public ERPUnity Demos admin now runs the Slate design with search, status
counts and separate fixed and expiry pool views. The C/D pool uses a seven-day
lifetime, a 24-hour warning and a 48-hour grace period. Public signup stays
disabled. Before and after the rollout the four fixed StatefulSets, their
pods and PVCs had the same identities. VM 100 and live HMLAB were outside
the rollout. See the [public pool runbook](experiments/demos-dotnet/kubernetes/consultant/README.md#public-expiry-pool).

The first admin parity item adds Activity, richer Overview metrics and All
demos. The expiry pool supports admin Odoo sign-in, diagnostics, retry for
failed provisioning, and confirmed manual deletion. An isolated Chrome
test recovered the same order, signed into its real Odoo database, denied
bootstrap replay and cross-slot access, and deleted both target volumes
while the other slot remained ready. The public rollout kept the fixed
StatefulSets, Pods, PVCs and HTTPS edge at their recorded identities. See the
[parity checklist](experiments/demos-dotnet/kubernetes/consultant/README.md#demos-admin-parity-checklist).

The second admin parity item shipped to public ERPUnity as
`consultant-pool-settings-v3` on December 12, 2026. It adds settings, consultant
status and limits, and administrator CSV export. A private browser test used
both C/D slots and verified policy snapshots, session revocation, expiry, and
re-enabling an account. The public rollout verified the fixed A/B workloads
and HTTPS edge against their baseline. See the [settings runbook](experiments/demos-dotnet/kubernetes/consultant/README.md#settings-and-consultant-administration).

ERPUnity Postfix and Dovecot run on isolated worker VM 131. Private delivery,
IMAPS and the public FortiGate SMTP route passed verification. Cloudflare
has the lab MX. Brevo TLS and SMTP authentication passed from the mail pod.
Private portal verification now works through ERPUnity SMTP. See the [mail server runbook](experiments/demos-dotnet/kubernetes/consultant/mailserver/README.md).

The private registration browser test passed signup, ERPUnity mailbox receipt,
single-use verification, MFA-protected administrator approval and consultant
sign-in. Public signup is still disabled. See the
[registration results](experiments/demos-dotnet/kubernetes/consultant/README.md#consultant-registration-and-approval-candidate).

Updated 2026-11-14 for continued work from either laptop. The private repository
`https://github.com/heshammostafa77/hmlab-odoo-platform` is the shared source of
truth. Pull `codex/proxmox-monitoring` and start with
[the two-laptop workflow](docs/TWO-LAPTOP-WORKFLOW.md) and the
[active next action](docs/CHECKPOINT.md#next-action). The sections below also
preserve historical milestones and their original follow-ups.

**Proxmox two-host cluster (2026-12-02).** HMLAB now runs on the two HP Z6 G4 hosts, `hmlab2` (Gold) and `hmlab3`
(Platinum), as Proxmox cluster `hmlab`. The Mini PC `hmlab` only provides the cluster vote. VMs replicate between the
hosts every 15 minutes, and Proxmox Backup Server on `hmlab3` takes nightly backups, copied to the Gold. `k8s-w02` and
the shared worker `k8s-w03` run on `hmlab3`. Older paragraphs below that place all VMs on one host are
historical. See [handover 18](docs/handover/18-proxmox-two-host-cluster.md).

**SaaS PostgreSQL CPU.** New SaaS instances default to a 1-core PostgreSQL
limit, matching Odoo's CPU limit. All seven running managed SaaS instances
were verified at this limit. PostgreSQL still requests 500m for scheduling. See [the SaaS CPU checkpoint](docs/CHECKPOINT.md#saas-postgresql-cpu-limit)
for the live rollout and verification.

**SaaS Admin operations.** The [SaaS Admin Operations Guide](docs/saas-admin-operations-guide.pdf)
covers subscription requests, customer management, monitoring, Kit upgrades,
backups, and retirement. It includes annotated screenshots and instructions for
restoring both a running subscription's backup and a retired subscription's
verified final backup into a new instance.

**Operation guides (November 2026).** [`docs/guides/`](docs/guides/README.md) holds three
step-by-step PDF guides with real, redacted screenshots of the current UI: the
[SaaS Customer Guide](docs/guides/saas-customer-guide.pdf), the
[SaaS Admin Guide](docs/guides/saas-admin-guide.pdf) (requests, Customers filters, subscription
tabs, restore, Kit updates, Delete retired subscription, SaaS Packages) and the
[Portal Project Guide](docs/guides/portal-project-guide.pdf) (branches, builds, merge, backups,
Production Runtime, Inactivity Stop). Edit the HTML sources and rebuild with `render.mjs`.

**Proxmox monitoring.** Open [Infrastructure Monitoring → Proxmox](https://portal.dev.odootec.com/infrastructure?view=proxmox).
Select a host and time range, then hover over Host load to compare CPU
temperatures and fan speeds at the same time. Both hosts are sampled every
30 seconds; only `hmlab2` reports HP fan RPM. See the
[Proxmox monitoring checkpoint](docs/CHECKPOINT.md#proxmox-host-monitoring)
for deployment, sensor details, and follow-up. This feature is on
`codex/proxmox-monitoring`.

**Control-plane memory.** Proxmox VM 201 (`k8s-cp01`) now has 16 GiB RAM.
Kubernetes readiness and audit logging were verified after the restart.
See the [resize checkpoint](docs/CHECKPOINT.md#control-plane-memory-resize).

**Proxmox cutover complete.** `hmlab2` (`hmpve`) is at `10.0.0.70`. VM 203
(`k8s-w02`) runs there on `hmlab-16tb` with 20 vCPUs and 48 GiB RAM.
VM 202 (`k8s-w01`) has 16 vCPUs and 40 GiB RAM. The control plane and
RustFS backup VM also run on `hmlab-16tb`. The original copies are stopped
with autostart disabled. Live placement data supported 25 additional default
SaaS instances across the two workers (10 on `k8s-w01` and 15 on `k8s-w02`).
See the [migration checkpoint](docs/CHECKPOINT.md#second-proxmox-host-and-worker-migration).

After the cutover, all Kubernetes nodes, project databases, and both Portal
and Store database replicas were Ready. Portal, Store, Talabat, عقارى and
RustFS responded successfully. Kubernetes audit logging continued recording
events.

The [post-cutover health check](docs/CHECKPOINT.md#post-cutover-health-check)
confirmed the four VMs, Kubernetes and application health again. The
isolated Construction Kit build passed 242 Odoo tests. Both November 14
scheduled archives were readable and passed integrity checks on the migrated
RustFS VM. The November 15 automatic run remains the next verification.

**Next on HMLAB.** After 3:00 a.m. Cairo time on November 15, verify the
first scheduled Talabat and عقارى backups since the 2 GiB migration in both
Kubernetes and RustFS. Then review worker disk performance and SaaS resource
usage. The [active checkpoint](docs/CHECKPOINT.md#next-action) has the
verification steps and the remaining security and installer recovery work.

**Portal resource summary.** Open **Infrastructure Monitoring → Running
environments** for a live resource table covering regular projects and
SaaS subscriptions. Filter by project type and environment to see totals
for the matching rows. Each row opens the branch's Monitor tab. See the
[Portal resource summary checkpoint](docs/CHECKPOINT.md#portal-running-environments-resource-summary)
for verification.

Both resource tables show CPU and RAM usage beside Kubernetes requests
and configured limits. Requests and limits are included in filtered totals.

**Store Admin resource summary.** Open **Resource usage** below **Updates**
in Store Admin. The totals row follows package filters and customer search.
The disk column shows allocated space on each instance's
PostgreSQL volume. Disposable
tenant B passed the first live check.
See the [resource summary checkpoint](docs/CHECKPOINT.md#store-admin-running-saas-resource-summary)
for verification and rollback.

**SaaS resources and backups.** Backend 172 and Store 37 add
**New subscription defaults** under **Subscription requests** and
**Resources and backup retention** in subscription details. New reservations
request 2 GiB for PostgreSQL and 2 GiB for rollback staging, with 10-day
backup retention. The shared local pool still contains 10 GiB slots.
Disposable isolation tenant B was retired with a verified final backup,
releasing its two 10 GiB slots. See the
[sizing and storage checkpoint](docs/CHECKPOINT.md#saas-resource-defaults-and-existing-volumes)
for the live controls. Backend 173 fixes the rollback-space checks.
[Disposable tenant C](docs/CHECKPOINT.md#tenant-c-cutover-and-build-on-capped-storage)
runs with both 2 GiB volumes. Its backup restore, Odoo sign-in and automatic
build rollback passed. The
[customer storage migration](docs/CHECKPOINT.md#talabat-and-aqary-2-gib-storage-migration)
records the sizing checks, verified backups and 2 GiB cutovers for Talabat
and عقارى. Their original 10 GiB volumes are reserved for recovery. The
[scheduled backup follow-up](docs/CHECKPOINT.md#first-scheduled-backups-after-the-2-gib-cutover)
records the most recent automatic backups and the first post-cutover run
due November 15 at 3:00 a.m. Cairo time.

The [Disposable Construction restore drill](docs/CHECKPOINT.md#construction-restore-drill-2-gib-cutover)
also runs on two dedicated 2 GiB volumes. The linked HMLAB project's PRD
environment serves the same Odoo instance and database as its SaaS subscription.

**Store Admin backup restore.** **Customers → subscription →
Backups → Restore to new instance** creates a separate subscription under
the original customer account. The administrator reviews the restored
instance and records the agreed monthly USD charge before activation.
HMLAB runs this feature on Backend **178** and Store **40**. Both live
disposable drills passed, covering a running tenant’s RustFS backup and
a retired tenant’s final backup. See the
[restore checkpoint](docs/CHECKPOINT.md#store-admin-restore-to-a-new-instance).

**Store Admin Customers.** Store **41** is live with the Ready default,
instance status tags, and full names. The
[Customers checkpoint](docs/CHECKPOINT.md#store-admin-customers-directory)
records the rollout and the disposable account checks.

**SaaS memory limits.** Store Admin's live defaults set 1 GiB each
for Odoo and PostgreSQL on new reservations. See the
[memory rollout checkpoint](docs/CHECKPOINT.md#saas-memory-limit-rollout)
for the running instances, baseline and monitoring follow-up.

**Odoo CPU and Staging storage.** Backend 174 sets a 1-core Odoo limit
for managed projects and new SaaS reservations. All three existing Staging
environments now use 2 GiB for PostgreSQL and 2 GiB for rollback backups.
New forks use the same sizes. See the
[rollout checkpoint](docs/CHECKPOINT.md#odoo-cpu-and-staging-storage-rollout)
for the live verification and available slots.

**Shared Production sizing.** Backend 177 gives new regular and
default SaaS Production environments 1 core and 1 GiB RAM for Odoo,
2 cores and 1 GiB RAM for PostgreSQL, and separate 2 GiB PostgreSQL and
rollback volumes. Staging uses a 1-core PostgreSQL limit. The five
running regular environments were verified against these profiles. Fresh
provisioning through the Portal and Store also confirmed both sizing paths.
Both disposable environments were removed. The Production pool was then
expanded to 20 available 2 GiB volumes on `k8s-w01` and 30 on `k8s-w02`,
enough storage for 10 and 15 database-and-rollback pairs respectively. CPU and RAM placement checks
still apply when creating an environment.
See the [sizing checkpoint](docs/CHECKPOINT.md#regular-and-saas-production-sizing).

**Pre-launch security review.** Use the
[security checklist](docs/SECURITY-READINESS.md) and the
[exposure and isolation checkpoint](docs/CHECKPOINT.md#public-exposure-and-saas-isolation-review)
to resume. Store and Odoo isolation passed for two running disposable tenants.
Both RustFS backups passed download scope, checksum and isolated PostgreSQL
restore checks. Each also restored through the HMLAB portal into a separate
disposable instance and passed authenticated Odoo and data isolation checks.
The [November 14 follow-up](docs/CHECKPOINT.md#workload-network-isolation)
verified that each disposable Odoo pod reaches its own database and that peer
database connections time out. The build, backup and import apply policies
passed [isolated K3s and Calico rehearsals](docs/CHECKPOINT.md#calico-and-disposable-portal-rehearsal)
on `codex/security-job-network`. The [combined portal rehearsal](docs/CHECKPOINT.md#portal-workflows-with-calico-enforcement)
used a temporary Calico policy scoped to the disposable C jobs.
[Backend 167 enforces per-environment job database access](docs/CHECKPOINT.md#namespace-wide-job-database-enforcement).
All ten scheduled backup templates have matching database policies.
Backend 166 is the compatibility rollback point.
The [WAN and backup follow-up](docs/CHECKPOINT.md#scheduled-backup-and-wan-follow-up)
records the disposable scheduled-template backup and the FortiGate SFTP
source restriction gap. The approved uploader reached SFTP and received the
expected host key. The independent MiFi 4G connection timed out on TCP 2222.
The [WAN management and Kubernetes audit review](docs/CHECKPOINT.md#wan-management-and-kubernetes-api-audit)
found HTTPS management enabled on the public WAN interface, empty custom
IPv4 and IPv6 local-in policy tables, and Kubernetes API auditing disabled.
The initial MiFi 4G check confirmed the FortiGate admin login was reachable
over public IPv4. HTTPS administration was then removed from the public
`wan` interface. LAN administration and sampled HMLAB HTTPS endpoints
responded afterward. The post-change MiFi check confirmed that public IPv4
admin HTTPS timed out while the sampled HMLAB endpoints responded. The
first automatic backup run under enforcement is pending.
The [isolated Kubernetes audit rehearsal](docs/CHECKPOINT.md#isolated-kubernetes-api-audit-rehearsal)
verified metadata capture, log read restrictions, size-based rotation and
count- and age-based retention. The
[live audit preflight](docs/CHECKPOINT.md#live-kubernetes-audit-preflight)
measured request volume and verified host-side rollback access. Live API
auditing is [active on HMLAB](docs/CHECKPOINT.md#live-kubernetes-api-audit-activation).
API readiness and metadata event capture passed after the restart. Measure
log growth and effective retention after a full operating day. The
[saved kubeadm configuration](docs/CHECKPOINT.md#api-audit-follow-up-and-kubeadm-persistence)
includes the seven audit flags and two mounts. A kubeadm dry run matched
the live audit configuration. The API server stayed up and captured a
fresh metadata audit event.
The [early audit baseline](docs/CHECKPOINT.md#api-audit-follow-up-and-kubeadm-persistence)
records log growth before the first rotation. The first full-day review
is due November 15 at 10:53:40 Cairo time.
The [isolated HSTS and Store CSP rehearsal](docs/CHECKPOINT.md#isolated-hsts-and-store-csp-rehearsal)
verified Chrome's HSTS upgrade for both hosts, Store signup and sign-in,
Construction requests, and Admin charts with report-only CSP. It also
found and fixed a Store account-page crash in source. The follow-up
[isolated Envoy Gateway rehearsal](docs/CHECKPOINT.md#isolated-envoy-gateway-header-rehearsal)
verified the Gateway route filters, Portal sign-in with a simulated GitHub
provider, project actions, and Shell through real Kubernetes exec.
The [opt-in header candidate](docs/CHECKPOINT.md#opt-in-header-and-reporting-candidate)
adds Helm settings and an aggregate-only Store CSP receiver. The
[live rollout preflight](docs/CHECKPOINT.md#live-header-rollout-preflight)
found a separate Portal UI route and added its HSTS setting. The
[live header rollout](docs/CHECKPOINT.md#live-hsts-and-store-report-only-csp)
passed the LAN and MiFi checks on backend 168, Portal UI 59 and Store 34. The
[real GitHub OAuth rehearsal](docs/CHECKPOINT.md#real-github-oauth-rehearsal)
passed with a separate private GitHub App and a loopback callback. GitHub
returned the expected identity and the authenticated Projects page loaded.
The [release, RBAC and public header review](docs/CHECKPOINT.md#release-images-rbac-and-public-security-headers)
scanned five live-matched images and one recovery-only worker. It confirmed
cluster-wide Secret reads by Grafana and kube-state-metrics and missing
HSTS on sampled portal and Store responses. The
[isolated monitoring RBAC rehearsal](docs/CHECKPOINT.md#isolated-monitoring-rbac-rehearsal)
removed Secret access from both monitoring accounts and verified Grafana
dashboard provisioning and fresh Prometheus metrics. The live preflight
found no direct Secret-metric references in the provisioned dashboard or
220 loaded Prometheus rules. [Monitoring revision 2](docs/CHECKPOINT.md#live-monitoring-secret-access-restriction)
now enforces the restriction. The Grafana dashboard and fresh Prometheus
data were verified on the replacement pod. Revision 1 is the rollback point.
The [Portal permissions follow-up](docs/CHECKPOINT.md#portal-service-account-permission-follow-up)
records which provisioning, cleanup and Shell paths rely on the remaining grants.
Store passed shared-account company scoping at Review. The checkpoint records
the portal checks and what remains for Ready subscriptions and launch.

**HMLAB recovery image backup.** The external drive `New Volume` holds the
verified backup at `/Volumes/New Volume/HMLAB Image Backup/HMLAB-linux-amd64-2026-11-13`.
It contains 13 Linux amd64 images and the installer source candidate from
revision `31978b4`. The folder includes the image digest inventory, SHA-256
checksums and verification report. See the
[image backup checkpoint](docs/CHECKPOINT.md#verified-external-image-backup)
for the remaining registry import and fresh-cluster restore tests.

**Adding modules?** See [where to put new Odoo modules](#where-to-put-new-odoo-modules).

**Project and build resource usage.** Infrastructure Monitoring → Resource
usage shows CPU, memory, disk and database figures, filtered totals, historical
graphs, and monthly volume estimates. The adjacent **DigitalOcean Cost** tab
contains the adjustable cost calculator, HMLAB worker comparison, estimated SaaS
capacity by worker plan and storage by linked Production project. Enter a target
count to price a worker pool sized for one unavailable worker. Nodes shows
remaining placement headroom before creating a project. Actual local PVC and
build scratch measurements currently cover the Construction Kit disk pilot.
Portal UI **58** introduced target sizing. Open **DigitalOcean Cost**, choose
a preset of 10, 20, 30, 50 or 60 under **Target SaaS instances**, or enter a
custom count. With **Size for one worker unavailable** enabled, the calculator
shows the required worker count and monthly cost for each plan. See the
[rollout checkpoint](docs/CHECKPOINT.md#target-saas-sizing-with-worker-failover)
for assumptions and verification. Portal UI **63** uses an editable 4 GiB
per new SaaS instance for both cost and storage per full worker. The signed-in
portal showed four workers, 16 GiB per full worker and $445/month for ten
instances on the Basic Regular 8-vCPU/16-GiB plan with one worker unavailable.
That plan was also the cheapest for the verified 20- and 30-instance scenarios,
requiring six workers at $641/month and nine workers at $933/month, respectively.
Portal UI **62** is the rollback point.

**Development build checks.** Verified README-only pushes on Development
branches show **Checks skipped** without creating an Odoo test database.
**Run checks** runs the complete check for the current commit before promotion.
The Construction Kit dashboard PDF test limits the renderer to 20 seconds.
See the [development build checkpoint](docs/CHECKPOINT.md#development-build-checks).

**New project deployment progress.** Portal UI **47** tracks the initial
Production build after Deploy and opens the workspace when Production is
ready. Failed deployments show diagnostics and link to Builds. See the
[deployment progress checkpoint](docs/CHECKPOINT.md#project-deployment-progress).

**Worker capacity.** Both Proxmox workers now have 20 GiB of RAM. A
read-only replay passed Production admission on both workers. The
Construction Kit test project was created after the resize.
See the [capacity checkpoint](docs/CHECKPOINT.md#worker-memory-resize).

**Store Admin Customers.** The list uses one row per account email and shows
the company names from its subscriptions. Open the account email to review
the company, package, request date and status for each subscription. The
selected row is highlighted, and its detail card separates overview,
operations and deletion.
The Odoo logs pane opens at the newest entry and offers refresh intervals of
5 seconds, 30 seconds and 1 minute, with 1 minute as the default.
Pause freezes the loaded entries, and Resume fetches immediately
while preserving scrollback if the administrator is reading earlier lines.
Long log lines scroll horizontally inside the pane. Store pages use narrower
side gutters, and the signed-in workspace fills the area beside the sidebar.

**SaaS Kit rollouts.** Store Admin → Updates supports one approval for
selected customers, with **Upgrade now** and **Schedule upgrade**. The
selected package needs a linked and pinned Kit. HMLAB runs customers in
order and pauses the package rollout on the first unsuccessful update.
See the [rollout runbook](docs/CONSTRUCTION-KIT-UPGRADES.md#store-admin-updates)
and [checkpoint](docs/CHECKPOINT.md#scheduled-construction-rollouts).

**SaaS Packages commit picker.** The HMLAB package screen loads GitHub
commit history for the entered branch and shows commit messages. Choose
the exact commit and click Pin and save to publish it. The current pin
was left for the administrator to change. See the
[commit picker checkpoint](docs/CHECKPOINT.md#saas-packages-commit-picker).

**Store Admin Updates.** Choose a SaaS package to filter its managed
subscriptions and review its individual or bulk upgrades.
Open Updates to compare each managed subscription's
installed Construction Kit release against the shared pin. The serving
commit identifies the deployed tenant repository revision. Backend **152** suppresses
older pins. A newer pin showed Review update and upgraded the disposable
tenant successfully to commit `46398ea` with a retained rollback snapshot.
The test pin was cleared, and the shared pin stayed at `aa6e299`. See the
[newer-pin checkpoint](docs/CHECKPOINT.md#newer-construction-kit-pin-verification).

**Construction Kit upgrades.** Use the
[existing-tenant rollout runbook](docs/CONSTRUCTION-KIT-UPGRADES.md). The
simulated addon release passed upgrade and snapshot rollback on the disposable
tenant, then the successful probe was promoted to عقارى and Talabat.
See the [upgrade checkpoint](docs/CHECKPOINT.md#construction-kit-upgrade-and-rollback-drill).

**Construction backup addon.** SaaS Packages pins Kit `main` at
`3ba3d109`. The disposable tenant upgraded successfully through Store
Admin and runs `mdx_backup_lite` `20.0.1.0.0`. The original attachment
fingerprints matched, Odoo responded, and HMLAB retained a rollback
snapshot. See the [verification checkpoint](docs/CHECKPOINT.md#disposable-construction-backup-addon).

**Project Desk release.** Aqary
successfully upgraded through Store Admin on backend **154**, joining
Talabat and the disposable tenant on the corrected Odoo 20 release.
See the [rollout checkpoint](docs/CHECKPOINT.md#project-desk-rollout)
for the build, rollback snapshot and database verification.

**SaaS subscription usage.** Store Admin → Customers → subscription → Usage
offers time ranges from one hour to seven days and refreshes every minute
while the Usage tab is open. It
shows 17 charts covering compute, storage, database activity, request performance
and Odoo log events. The Odoo logs view can filter errors and warnings.
See the [usage checkpoint](docs/CHECKPOINT.md#saas-subscription-usage-and-performance).

**SaaS subscription backups and logs.** Store Admin → Customers → subscription
shows backup history and recent Odoo logs for managed HMLAB subscriptions.
Retired subscriptions show the retained final backup and its verification
details. Backend **145** and Store **18** are live. See the
[verification checkpoint](docs/CHECKPOINT.md#saas-subscription-backups-and-odoo-logs).

**SaaS subscription deletion.** Store Admin → Customers → subscription →
Delete subscription uses separate hostname confirmations to prepare a final
backup and then delete the tenant. HMLAB **144** and Store **17** are live.
The disposable Construction tenant was retired and its final RustFS archive
was verified after cleanup and successfully restored into a separate disposable
Construction tenant. See the
[retirement checkpoint](docs/CHECKPOINT.md#saas-subscription-retirement).

**SaaS customer administration.** Store Admin → Customers lists customer accounts
and opens individual subscription details. Suspend and Resume control Odoo access
on the same managed project. Generic project deletion is blocked for managed
subscriptions and their linked workspaces. Backend **143** and Store **16**
are live from `codex/saas-admin-lifecycle`. See the
[lifecycle checkpoint](docs/CHECKPOINT.md#saas-customer-administration)
for the branch, rollout and disposable-tenant verification.

**Talabat and SaaS login addresses.** Talabat now uses
[talabt.dev.odootec.com](https://talabt.dev.odootec.com/web/login) on its
existing Production database. The former hostname was retired. Platform
backend **142** and Store **15** support customer-selected addresses.
The live signup page accepted an Arabic company name and the availability
button returned the expected results for free and reserved addresses.
Existing customers can enter a company name for a new subscription while
keeping their account name and earlier subscriptions.
The Construction subscription **عقارى** is Ready at
[aqary.dev.odootec.com](https://aqary.dev.odootec.com/web/login) with its own
Odoo 20 Enterprise database.
See the [address checkpoint](docs/CHECKPOINT.md#saas-login-addresses-and-talabat-cutover).

**Managed SaaS provisioning:** Store approval creates and links a standard
HMLAB project for an approved Construction release. The template and legacy
tenants remain separate. See
[the managed provisioning runbook](docs/MANAGED-SAAS-PROVISIONING.md) and the
checkpoint for deployment and smoke-test evidence.

Construction now provisions from the pinned GitHub `main` revision into an
empty database. The legacy HMLAB template project has been retired. See the
[live cutover checkpoint](docs/CHECKPOINT.md#construction-kit-repository-cutover)
for the Talabat replacement and release revisions.

**New Odoo projects:** portal backend revision **130** fixes the first build
for projects whose Odoo image includes all platform modules. See the
[first-build checkpoint](docs/CHECKPOINT.md#first-build-for-new-odoo-projects).

**OdooTec SaaS Store:** the separate React and Node.js pilot is live in public
preview at `https://store.dev.odootec.com` (Helm release `odootec-store`,
revision **14**). It uses a dedicated two-instance PostgreSQL cluster. Signup
and manual request intake are open with the developer pilot banner. The store
administrator account exists. A disposable Construction Kit order passed
approval, provisioning, HTTPS login, and an addon query using the registered
seed and the live HMLAB pilot API. Live provisioning requires manual approval
and is enabled for one designated Construction Kit test order. Other requests
remain in manual review. The ready email links to the signed-in customer portal
to reveal the initial Odoo credentials. The admin request panel shows
provisioning activity, elapsed time, and access email status.
See the [pilot checkpoint](docs/CHECKPOINT.md#odootec-saas-store-pilot). The store
worker uses Google Workspace SMTP relay with `saas@odootec.com`. The store
administrator confirmed that the reset message reached the inbox.
See the [store runbook](apps/store/README.md) on `codex/odootec-store`.
The customer and administrator dashboard redesign is live. See the
[dashboard checkpoint](docs/CHECKPOINT.md#store-dashboard-design) for test scope
and the [release and rollback checklist](apps/store/README.md#dashboard-release-and-rollback-checklist).
The customer Monitoring tab shows 24-hour readiness coverage and charts for CPU,
memory, database size, PostgreSQL-backed filestore size and HTTP responses.
See the [monitoring checkpoint](docs/CHECKPOINT.md#customer-instance-monitoring).
On 2026-11-13, the control plane reported Store revision **14**, platform backend
revision **140**, and portal UI revision **45**. Store chart changes are in
`725e127` on the shared branch, with Store revision **13** as the rollback point.

**SaaS Subscriptions:** the separate menu reads approved customer instances
from the Store, including Talabat. Search by customer or solution. Open a card for the Production workspace,
deployment history, status, and subscription details. Ready SaaS instances have
administrator-only Shell, Monitor, and Odoo Logs in their own workspace. The
Construction Kit template stays outside the tenant runtime resolver. HMLAB administrators
can grant or revoke read-only access by GitHub username. See the
[SaaS reporting checkpoint](docs/CHECKPOINT.md#saas-subscriptions-in-hmlab).
The live subscription list shows one Ready Talabat workspace. The original
order is retired and retained in Store history. See the
[recovery checkpoint](docs/CHECKPOINT.md#saas-subscription-list-recovery).
The Talabat migration rehearsal and its current worker capacity requirement
are recorded in [the migration checkpoint](docs/CHECKPOINT.md#talabat-managed-project-migration-rehearsal).
Talabat's managed PRD and Staging Connect buttons were verified in Chrome after
Envoy access was restored. The [production rehearsal results](docs/CHECKPOINT.md#talabat-production-rehearsal)
record the Enterprise trial, local SMTP test and remaining go-live checks.
The [Talabat cutover checklist](docs/TALABAT-CUTOVER-CHECKLIST.md) covers the
maintenance window and rollback. The checkpoint records the latest
[read-only health check](docs/CHECKPOINT.md#hmlab-read-only-health-check) and
[backup and restore evidence](docs/CHECKPOINT.md#talabat-backup-and-restore-evidence).
The replacement Talabat PRD's first scheduled backup job succeeded on November 13.
[RustFS artifact verification](docs/CHECKPOINT.md#overnight-verification-for-the-replacement-talabat-tenant)
remains pending.

**SaaS package mappings:** live in **Projects → Settings → SaaS Packages**
at portal backend revision **139** and React UI revision **45**. The platform
owner can select a GitHub repository, ref and Odoo runtime. The portal pins
the commit and runtime image in PostgreSQL for future approvals. See the
[repository cutover checkpoint](docs/CHECKPOINT.md#construction-kit-repository-cutover).

**Odoo PostgreSQL failover pilot:** one isolated Odoo pod recovered through
the unchanged CNPG read/write service after automatic replica promotion.
With the pilot-only 15-second shutdown window, sustained writes resumed
in 18.47 seconds and the original session and attachment survived.
See the [failover checkpoint](docs/CHECKPOINT.md#odoo-postgresql-failover-pilot)
for the default-settings trial, failed requests and remaining checks.

**Portal PostgreSQL catalog:** live at backend revision **126**. The portal
uses `platform-db` for project and subscription metadata. The isolated
physical restore and portal rehearsal passed. The first active catalog
backup completed in RustFS.
See the [catalog migration checkpoint](docs/CHECKPOINT.md#portal-postgresql-catalog-migration).

**Platform Odoo modules:** the private
[hmlab-odoo-modules repository](https://github.com/heshammostafa77/hmlab-odoo-modules)
contains Odoo 18/19 and Odoo 20 variants. New projects use digest-pinned images with
bundled platform modules. See the
[platform modules checkpoint](docs/CHECKPOINT.md#platform-odoo-modules)
for the release and deployment state.

## Where to put new Odoo modules

Live portal backend revision **141** supports addon directories at the repository root,
such as `my_module/__manifest__.py`. Existing
`addons/my_module/__manifest__.py` layouts also work. Different modules may
use different layouts. Keep each module in one location. Odoo 20 Staging,
Talabat Development, and fresh SaaS provisioning passed live checks. See
the [rollout checkpoint](docs/CHECKPOINT.md#repository-root-odoo-addons).
Both disposable smoke projects were removed on 2026-11-13. Talabat
Production stayed Ready at `7218320` and its HTTPS login returned 200.

- **Regular HMLAB project.** Use the GitHub repository linked to that
  project. Push the addon to its Staging branch and verify the build and
  module before promoting the code to Production.
- **Existing managed SaaS subscription.** Open the tenant workspace under
  **SaaS Subscriptions** and use its own linked GitHub repository. Test on
  that tenant's Staging branch before promoting the code to its Production
  branch. Each tenant has its own repository and database.
- **Future SaaS subscriptions.** Use the package source repository. For
  Construction, this is `heshammostafa77/construction-saas-kit` on `main`.
  Add the module's technical name to `depends` in the bootstrap manifest
  (`initial_database/__manifest__.py` or `addons/initial_database/__manifest__.py`)
  if every new tenant should have it installed. After pushing, save the mapping
  again under **Projects → Settings → SaaS Packages** to pin the new commit
  for future approvals.

On existing Staging and Production databases, a successful build refreshes
the Apps catalog. Install a new addon from Apps unless an Odoo dependency or
auto-install rule installs it. For an already installed addon, increase its
manifest version to trigger the build's upgrade step. Promote code only
from Staging to Production.

See the [project build rules](README.md#push-builds-and-automatic-production-rollout)
and [package release runbook](docs/MANAGED-SAAS-PROVISIONING.md#publish-a-repository-release).

## HMLAB Odoo domain

The live lab serves Odoo on `*.dev.odootec.com` and the portal at
https://portal.dev.odootec.com. Backend revision **126** and React UI revision
**34** serve the portal. The private image registry is
https://registry.dev.odootec.com, and the portal advertises
`sftp.dev.odootec.com:2222` for backup uploads. See the
[domain cutover checkpoint](docs/CHECKPOINT.md#hmlab-odoo-domain-cutover) for
Gateway, TLS, verification and the remaining dependencies before the
DigitalOcean DNS cutover.

**Production PostgreSQL baseline:** larger Production PostgreSQL profile applied to all
five Production environments. PostgreSQL requests 500m CPU / 1Gi memory and has
limits of 2 CPU / 2Gi, with shared_buffers 512MB and effective_cache_size 1GB.
Fresh safety backups, data fingerprints, running settings and HTTP checks passed.
All three Staging environments retain their existing 1Gi PostgreSQL limit and
unchanged Pods/specs. Portal revision **106**, chart/application source `ae2219a`,
activates these defaults for new Production projects. See
`docs/PRODUCTION-POSTGRES.md` and `docs/CHECKPOINT.md`. Odoo and Nginx budgets and
worker counts remain as established by the earlier resource review.

Traffic-flow guide: [Internet to Odoo - architecture and proxy settings](docs/architecture/HMLAB-Odoo-Traffic-Flow.pdf).
Code diagrams (architecture, modules, flows): [docs/diagrams/](docs/diagrams/README.md).
The four-page PDF covers component roles, Envoy versus Nginx ownership and deployed
proxy settings at portal revision 105 (2026-11-09).

Infrastructure report: [HMLAB Kubernetes infrastructure](docs/reports/hmlab-infrastructure.pdf)
(read-only snapshot 2026-11-18, portal 217 / UI 78 / Store 67). It covers nodes and namespaces,
the communication map with the NetworkPolicy that allows or denies each path, and the portal
Connect, push/build/rollout, managed SaaS lifecycle and tenant browser flows. It ends with a
component table. Graphviz sources and the build script are in `docs/reports/hmlab-infrastructure/`.

This repository contains implementation and non-secret configuration, not the full
Codex chat history or a backup of Kubernetes data. The original Mac can be off
when another authorized laptop connects directly to the servers.

## Public SFTP access for HMLAB

Live portal backend **121**, UI **32**, and SFTP gateway **4**. The gateway
uses the pinned MetalLB address 10.0.0.61:2222 and allows the uploader
46.101.81.178/32. From odootecsrv1, sftp.cloud.odootec.com now resolves to
41.32.30.30 and returns the expected Ed25519 host key on TCP 2222.

The platform administrator can manage Production eligibility and register
account SSH public keys under **Projects → Settings → Production SFTP**.
Eligibility persists on each project record. The installed Helm allowlist
provides the default for projects without a saved choice. Disabling clears
the Production opt-in after active Production uploads finish. Project admins
still select PRD and set the source IPv4 addresses under project SSH Access.
Registered Ed25519 public keys are shared with the account's existing upload
dialog. Live policy verification found five projects and preserved the existing
hmlab-ee20-verify PRD selection. Desktop and mobile Chrome checks exercised
both controls with synthetic data. Live HTTPS assets and anonymous API denial
passed. Repository validation passed with 120 Node, 40 Python and 71 UI tests.

**Project Settings → SSH Access** has a full-width IPv4 field and individual
branch rows. Chrome checked the layout at 1440px and 420px with synthetic data.
The only eligible Production branch is hmlab-ee20-verify PRD. The ZIP limit is
3 GiB. The first real PRD upload from odootecsrv1 passed its SHA-256 check.
Its isolated validation exposed two compatibility issues in the import
worker. Revision 119 skipped standard empty Odoo filestore cleanup markers.
Revision 120 migrated files using the raw attachment field and verified
their checksums after writing. Other unexpected filestore paths still fail.

The first PRD import, `import-hmlab-ee20-verify-mwcjr5ov-4d4c8d`,
passed isolated validation and completed on 2026-11-11 at 22:18 Cairo time
after confirmation and a safety backup. The report counted 5 contacts,
23 installed modules and 13 PostgreSQL-backed attachments. Its safety backup
is recorded as `import-hmlab-ee20-verify-mwcjr5ov-4d4c8d-safety`.

The second PRD upload, `import-hmlab-ee20-verify-mwckl42i-c40ddb`, passed
SHA-256 verification but failed isolated validation at 22:28 Cairo time
because 12 installed custom addons were missing from the target code.
The portal did not enter the replacement workflow for this upload. PRD
Odoo and PostgreSQL were Ready on the handover check, and the live login
returned HTTP 200.

Separate follow-up: obtain the matching Odoo 20 addon revisions, deploy them to
Staging and validate the second backup there before promoting the addon
code to PRD. The exact module names are in the
[SFTP import runbook](docs/SFTP-BACKUP-UPLOAD.md#production-import-results). The public
Staging upload resume test remains the [active next action](docs/CHECKPOINT.md#next-action).

## Completed large backup SFTP VPN pilot

Backups can offer an opt-in Staging upload session tied to a project admin,
branch and registered Ed25519 public key. The private gateway reserves disk
capacity, permits append-only transfer of one ZIP, supports lease renewal and
seals the file before private multipart storage. The portal checks SHA-256
before queueing the existing isolated validation. The existing confirmation,
safety backup and rollback steps remain required for replacement.

See [SFTP-BACKUP-UPLOAD.md](docs/SFTP-BACKUP-UPLOAD.md) for the Windows workflow,
capacity inputs, Secret references and VPN-only gateway chart. On 2026-11-11, the disposable HMLAB Staging pilot resumed a 2.01 GiB synthetic
Odoo 20 backup over VPN at byte 22,806,528. The portal verified SHA-256 and
restored the backup into isolated PostgreSQL with all 14 attachments matching.
A follow-up VPN test verified clean OpenSSH upload and resume exits after fixing
the gateway's subsystem close. The pilot branch, gateway and test storage were
removed. The live portal returned to the pre-pilot configuration at revisions 116 and 29 after the test. See the pilot record for the rebuilt image
and the remaining checks for a persistent private VPN route.

## Branch Logs sources live - 2026-11-11

The React Logs tab offers odoo.log, pip.log and import-database.log. The pip view
shows the latest matching branch build's requirements.txt check. It reports the
outcome with fixed messages. Automatic pip installation remains disabled and
nonempty requirements still require an administrator-built image.

Database import logs record timestamped upload, validation, confirmation, safety
backup, restore, readiness and rollback milestones for recent operations.
Milestones live in the existing import record and follow its retention policy.
Older records show their last recorded phase. Import logs are restricted to
project administrators. Staging Developers can read Odoo and dependency logs for
their assigned Staging environments. The new sources use the existing log API
with an allowlisted source selector and omit raw package or database output.

Repository checks, TypeScript, 70 UI tests, Vite packaging and both Helm lints
passed. The unrelated ConfigMap symlink test was excluded on Windows due to the
account's symlink permission. Local Chrome verified switching among all three
sources with synthetic data.

Live on 2026-11-11 from source `15b9ae4` at backend revision **114** and React UI
revision **27**. Both Deployments rolled out and routes are Accepted/ResolvedRefs.
Installed Helm values match the previous releases. Four installed backend files
match the chart, and the live JS/CSS hashes match the reviewed build. All three
log sources reject anonymous requests. Eight Odoo Deployments and their CNPG
clusters are healthy. Signed-in Logs acceptance remains a user review step.

The first backend attempt, revision 112, encountered CRLF in the Windows
archive of the immutable addon files. Helm restored the prior code as revision
113. The corrected LF archive rendered matching addon data before deployment.
All six shared-state ConfigMap payloads match the previous and current manifests
and live objects. The three immutable v2 ConfigMaps retained their original UIDs.
Git now enforces LF for Helm addon Python files. For a future backend upgrade,
compare rendered immutable data with the live ConfigMaps before applying.

If reverting the feature, roll back UI to revision 26 before rolling back the
backend to revision 113. Verify current revision and active operations first.

## Larger branch Monitor charts - 2026-11-11

The React Monitor now uses taller plots, larger axis labels and legends, and up
to two columns with a one-column layout on narrow screens. Plots and tick labels
resize together. The Windows UI packager now normalizes asset path separators.

Synthetic Chrome previews at 1600px and 480px confirmed the layout. TypeScript,
Vite, UI packaging, both Helm lints and repository checks passed. 69 UI tests
passed with the ConfigMap symlink startup test excluded from the passing run
because this Windows account could not create a symlink.

Live UI revision **26** deploys source `d820bbf` with the installed Helm values
preserved. The UI Deployment rolled out and its HTTPRoute reported Accepted
and ResolvedRefs. Public HTTPS returned 200 for /projects, /infrastructure and
/ui-preview/, and the served JS/CSS hashes match the reviewed build. Backend
revision **111** and registry revision **3** were verified. Signed-in review of
the Monitor layout remains a user acceptance step. UI rollback target is 25.

## History deployment message removed - 2026-11-10

Live React UI revision **25** removes the general “Deployment in progress” message
above branch History. Per-build progress/status, logs and automatic refresh remain.
Backend remains **111**; no Odoo/PostgreSQL deployment or data changes were needed.
UI package checks (70 tests, TypeScript, Vite), repository checks (110 Node and
39 Python tests) and Helm lint pass. Public HTTPS serves the exact packaged JS,
with the banner absent and per-build status retained. Installed UI values were
preserved. Installer/cloud deployment remain disabled/pending as recorded below.
Next action: user acceptance of the simplified History screen.

## Password-independent Connect live - 2026-11-10

Backend **111** enables v2 Connect for all eight existing Odoo environments and
future projects. Human administrator passwords and portal Connect are now separate.
Production passwords were preserved. All eight Odoo Deployments and PostgreSQL
clusters are healthy. Public HTTPS verification passed on Odoo 18/19/20 and
STG-N-1, including records, attachment checksums and WebSocket HTTP 101.

Validation: **110 backend Node + 39 Python + 70 UI = 219 tests**, repository guard,
Helm lint and UI checks pass. React remains **24**, registry **3**, installation
**178586792**. Read [PASSWORD-INDEPENDENT-CONNECT.md](docs/PASSWORD-INDEPENDENT-CONNECT.md) for protocol,
role/MFA scope, rollout/rollback and the disclosed disposable Staging test cleanup
incident. That Staging admin was recovered to its existing bootstrap credential;
all Production passwords were unchanged. No real collaborator was added.

Next action: user acceptance of a test administrator password change followed by
Connect. Password reset/reveal UI is separate future work. Installer authorization
and Connect ports remain pending; cloud resources/live deployment stay disabled.

## Project collaborators live - 2026-11-10

Backend **platform-setup 109** and React **platform-ui-preview 24** deploy source
**7ddec57**. Read [PROJECT-COLLABORATORS.md](docs/PROJECT-COLLABORATORS.md) for the
role matrix, immutable GitHub identity binding, tests and separate OAuth setup.
Admins manage assigned projects. Developers see Staging only: Production and
Development are hidden, including direct API/build-log/Connect/Shell access.
Developer settings, backup/download/import, promotion, retry and deletion are
blocked. No actual collaborator grants were added during implementation/testing.

The owner completed the hidden client-secret handoff for HMLAB Portal Sign-in.
The existing Secret hmlab-platform/portal-github-login is referenced by
`github.login.existingSecret`; no credential content is in Git. The private build
App, its credentials, installation **178586792** and repository permissions stay
unchanged. Live Chrome verified the separate OAuth consent requests **Public data
only**, completes sign-in and lands directly at /projects. Live search finds a
GitHub username and opens the Admin/Developer role dialog; the test was cancelled
without granting access. Synthetic browser evidence confirms a Staging-only
Developer workspace; synthetic server tests verify direct Production denial.

Validation: **108 backend Node + 37 Python + 70 UI = 215 tests** pass, plus
TypeScript/Vite, repository guard and Helm lint. Live/preview HTTPS and all asset
requests pass; anonymous project/access/search/log/terminal requests disclose no
project data. Portal HTTPRoutes remain Accepted/ResolvedRefs. All **32 unrelated
Deployment UIDs/specs** are unchanged; all **8 Odoo pods and 8 PostgreSQL clusters**
are healthy, with no Odoo pod created during this update. Registry remains 3.
There were no active builds/imports at rollout. No application/database data,
project lifecycle or production promotion operations were performed.

Next action: user acceptance with a specifically authorized real collaborator
and project, if requested. Only then grant that account and test its own GitHub
session. Do not infer a grant from screenshots or a username search. The installer
still pins its earlier reviewed backend/UI; port both authorization and UI together
before enabling this feature there. Cloud resources/live deployment stay disabled.

## Installer synchronization published - 2026-11-10

Both repositories are synchronized for the current React implementation. Read
[INSTALLER-REACT-SYNC.md](docs/INSTALLER-REACT-SYNC.md) for exact cross-repository
versions, exclusions, tests and two-laptop steps. Installer main is
767d0c09487a007df038ef11b140cc13c81c8a7d; package 0.4.2-react-preparation pins
HMLAB React source 6017ed578aee7158a32e61b6050d9910892966b8 separately from its
frozen backend. The verified source candidate remains local, outside Git.

Local evidence: 453 installer tests + 67 actual UI tests, TypeScript/Vite, Helm
and locked schemas pass. The portable UI chart is parameterized and inactive.
It is not yet included in native pilot activation; API/backend and real-provider
acceptance remain required. No cloud/HMLAB deployment, image/data transfer or
credential change was performed during repository synchronization.

HMLAB remains live UI release 23 and backend 108 from the authorized cutover.
Next action remains signed-in live acceptance, then administrator Subscriptions
when requested. Keep future cloud resource creation/live deployment disabled.

## React live portal cutover - 2026-11-10

The user authorized making React the live portal. Release platform-ui-preview
retains its historical Helm name but now serves live **/projects** and
**/infrastructure** on https://portal.cloud.odootec.com. Revision **22** pre-staged
the live-capable UI server with routes disabled; revision **23** enabled the exact
GET/HEAD page routes after staging checks. The second stage did not require a UI
Pod restart. The /ui-preview/ entry point and immutable asset prefix remain valid.

Existing root/login pages, GitHub OAuth/callback/webhook, API calls, Shell socket
and terminal assets, subscriptions and setup remain on platform-setup, revision
**108**. GitHub sign-in already redirects to /projects; it now lands in React.
React links retain live /projects URLs and selected branch/tab/page, infrastructure
filters remain on /infrastructure, and preview-only banners are hidden on live
entry points. Subscriptions and Platform setup still use their existing screens.
Anonymous React HTML contains no project data: the unchanged backend session and
administrator checks control every data/mutation endpoint. No new credential,
permission, app installation or database change was introduced.

The chart defaults to live.enabled=false and live.serve=false. The committed
apps/ui/environments/hmlab-live.yaml records the explicit HMLAB live choice.
Use --reuse-values to preserve installed host/Gateway/resources. live.serve=true
allows staging the static server without public routes. live.enabled=true adds
only exact /projects[/] and /infrastructure[/] GET/HEAD matches, never a / prefix
or any API/auth route. Static code cannot proxy or mutate the backend.

Rollback the UI routing without touching the backend or Odoo:
  sudo -n helm --kubeconfig /etc/kubernetes/admin.conf rollback platform-ui-preview 22 --namespace hmlab-platform --wait --timeout 120s
Revision 22 has the same UI server/assets and no live page route overrides, so
/projects and /infrastructure fall back to the original platform-setup handlers.
For future releases, review current revisions before choosing a rollback target.
An equivalent intentional upgrade with live.enabled=false and live.serve=true
removes those routes while retaining the staged server.

Verification: all **67 UI + 97 backend Node + 37 Python = 201 tests** pass, plus
TypeScript/Vite, repository guard and Helm lints. Tests cover opt-in live static
entry points, exact-path boundaries, rejected methods/backend paths, slash query
preservation and live/preview navigation. Synthetic browser checks confirmed live
/projects branch/tab navigation and reload. Real anonymous browser verification
shows the React Projects page and same-tab GitHub sign-in, without a preview banner.
HTTPS live/deep links and referenced assets pass; the live HTTPRoute is Accepted
and ResolvedRefs at its current generation. OAuth still redirects to GitHub; no
OAuth state/cookies were exported. Anonymous catalogue has no projects; Infra and
Shell API requests return 401, terminal assets 403. Existing login/setup/subscription
routes still resolve normally. Signed-in live workflows remain for user acceptance;
no real project creation, merge, deletion, terminal command or database mutation was
performed during cutover.

The staging asset check caught one transient 404 during UI rolling replacement;
three subsequent complete page+asset checks passed before live routing was enabled.
All **33** non-UI Deployment UIDs/specs remain unchanged from before cutover.
Main portal/backend **108**, registry **3**, GitHub installation/configuration and
Odoo/PostgreSQL workloads are preserved. No cloud resources were created.

**Next action:** user refreshes the normal live portal and verifies signed-in
Projects, branch History/drag, Connect, Logs, Monitor, Backups and Shell. Continue
administrator Subscriptions migration when requested. React is now the authorized
live UI; future updates must preserve the live Helm values. DigitalOcean resource
creation and live cloud deployment remain disabled.

## React sidebar drag verified - 2026-11-10

Preview release **21** fixes the previously unverified native HTML drag interaction.
The old draggable button failed to open the merge dialog in IAB. It now uses
captured pointer events, a movement threshold, a floating ≡ + branch-name label,
and the Production section as its only drop target. Dropping elsewhere cancels;
Escape/pointer cancellation clears dragging. A completed drag suppresses click
fallback, so there is one review dialog. Clicking or keyboard-activating ≡ still
opens the same review without dragging. No merge is submitted by dropping.

Synthetic browser pointer tests now pass for Staging → Production and Development
→ Production. Both show the correct source in the existing code-only merge dialog.
An outside drop was ignored. Staging + opened its custom-name form with PRD as
source. Exact reviewed SHA confirmation, backend readiness/checks/backup/rollout/
rollback gates and Production data preservation remain unchanged. No GitHub ref,
Odoo data, merge or branch/environment creation was changed during these UI tests.

Sidebar scope: Production/Staging/Development groups, filtering, selected-branch
navigation, version/readiness indicators, Staging +, and Staging/Development merge
handles are in React. Header Fork/Merge/Delete use the same React dialogs.
Development branches are discovered from GitHub; no new Development creation API
was added. Delete branch removes the GitHub branch and queues cleanup; Branch
Settings > Delete Staging retains its GitHub branch. Production stays protected.

All 64 UI, 97 backend Node and 37 Python tests (198), TypeScript/Vite, repository
guard and Helm lints pass. Preview/deep link and JS/CSS return HTTPS 200. All three
nodes Ready before deployment; all **33** non-preview Deployment UIDs/specs are
unchanged. Main portal **108** and registry **3** are preserved. Only the separate
preview release changed. Signed-in user acceptance remains before any main portal
cutover. Shell acceptance is still pending; native drag now has browser evidence.

**Next action:** user reviews sidebar drag in the signed-in preview, then continue
the existing administrator Subscriptions migration. No cloud resource creation or
DigitalOcean deployment is enabled.

## React Infrastructure Monitoring - 2026-11-10

Separate preview release **20** adds administrator Infrastructure Monitoring at
/ui-preview/?screen=infrastructure. The Projects header opens this React screen.
It reuses only the existing same-origin GET /api/infrastructure endpoint, with
unchanged backend administrator checks and existing read-only RBAC. No Kubernetes
mutation, exec session, Secret read, new permission or backend change was added.

The ten views are Overview, Nodes, Namespaces, Pods, Workloads, PostgreSQL,
Backups, Storage, Networking and Events. They preserve the current plum/teal style,
cluster readiness cards, main platform database, CloudNativePG HA/placement,
archiving/recovery windows, backup schedules/results, PV/PVC information, resource
requests/limits, restarts, Gateway/HTTPRoute/TLS metadata and warning events.
Namespace/search filters and selected view survive reload in URL parameters.
Summary cards remain cluster-wide; Nodes and PV tables explicitly remain visible
with namespace filtering. Tables render at most 200 resources per page. Unknown
metrics remain unknown, partial collection warnings are prominent, and shared
local filesystem statistics are never added as per-project storage totals.
A completed Backup is explicitly distinguished from restore verification.

Data updates every 30 seconds while visible, with pause/resume and retry only on
collection failure. Background refresh preserves the previous snapshot and open
resource details; unmount aborts pending reads. Synthetic development fixtures are
excluded from production assets. The existing portal /infrastructure remains
available independently.

Verification: 64 UI tests, 97 backend Node tests and 37 Python tests pass (198),
plus TypeScript/Vite, repository guard and both Helm lints. Synthetic browser QA
visited all ten views, checked namespace filtering and reload persistence, unknown
volume metrics, partial warnings and open PostgreSQL details across refresh.
Live preview/deep link and JS/CSS assets return HTTPS 200. Anonymous infrastructure
API access returns 401. Signed-in live inventory acceptance remains for the user;
no browser session or credential was exported. Main portal **108**, registry **3**
and all **33** non-preview Deployment UIDs/specs remain unchanged. All three nodes
were Ready before deployment. Only platform-ui-preview was upgraded.

**Next action:** user reviews Infrastructure Monitoring, then migrate the existing
administrator Subscriptions screen. Keep Shell and native branch-drag acceptance
on the signed-in acceptance checklist. Do not replace the working portal without
a complete acceptance pass. DigitalOcean resources and cloud deployment stay disabled.

## React branch controls - 2026-11-10

The separate preview release is now **19**. Fork, Merge and Delete in the branch
header open React dialogs. Staging has a + control for custom branch names, always
forked from the configured Production branch with its data and existing server-side
neutralization/capacity/limit gates. No Development environment provisioning was
added. Both Staging and Development have keyboard/click-accessible ≡ handles and
native drag-to-Production handling; the drag image includes the branch name.

Merge review reads the existing /api/project-merge preview, displays source/target
SHAs, incoming commits, changed files and check eligibility. Confirmation submits
those exact reviewed refs; the unchanged backend rejects stale refs, unhealthy
sources, failed Development checks and conflicts. Promotion changes code only;
Production data is never replaced with Staging data. Existing checks, safety
backup, maintenance, upgrade and rollback gates remain authoritative.

Delete branch requires its exact name and calls /api/project-branch (GitHub branch
removal plus durable environment cleanup). This differs from Branch Settings >
Delete Staging, which retains the GitHub branch. Production deletion is disabled
here, and the server also protects the repository default branch. No backend,
permissions, limits, subscription or cleanup policy was changed.

Requests submit once, block duplicate clicks and never automatically retry.
Ambiguous network/HTML/malformed/5xx outcomes lock branch actions in the current
workspace with guidance to inspect GitHub and Builds. Merge refusal requires a
fresh review. Modal cancellation is blocked while an action is in flight.

Verification: 59 UI tests, 97 backend Node tests and 37 Python tests pass, plus
TypeScript/Vite, repository guard and both Helm lints. Browser QA with synthetic
fixtures verified custom-name validation, code-only merge review for Staging and
Development, sample mutation blocking and exact-name deletion enabling. The native
pointer drag attempt did not open a dialog in IAB; click/keyboard handle access
passed. Drag acceptance remains for the user's browser. No real fork, merge,
GitHub branch deletion, database change or Odoo rollout was submitted during QA.
Live preview/deep link and JS/CSS assets return HTTPS 200. Main portal **108**,
registry **3** and all **33** non-preview Deployment UIDs/specs are unchanged.
All three nodes were Ready before deployment. Only platform-ui-preview changed.

**Next action:** signed-in acceptance of branch dialogs, drag behavior and the
pending Shell flow; then choose the next administrative screen. Keep the working
portal available until a complete signed-in acceptance pass authorizes cutover.
DigitalOcean resource creation and live cloud deployment remain disabled.

## Project hostname field styling - 2026-11-10

Preview revision **18** styles Project Settings > Project Name as a joined URL
control: shaded https:// prefix, flexible editable name and parameterized shaded
domain suffix. An italic note sits beneath, with Save name aligned right. Existing
validation, disabled/busy state and DNS/Gateway/TLS rename behavior are unchanged.
No domain-blocking checkbox or backend behavior was added. Local synthetic browser
QA verified layout and Save enabling on edit; no real DNS rename was submitted.

All 54 UI, 97 backend Node and 37 Python tests pass; TypeScript/Vite and Helm lints
pass. Main portal **108**, registry **3** and all **33** other Deployment UIDs/specs
are unchanged. HTTPS preview/assets pass. Only the separate preview was deployed.
Cloud gates remain disabled. Review this polish, then continue the pending Shell
acceptance/branch-management migration described below; do not replace the portal.

## React administrator Shell - 2026-11-10

Shell is migrated at /ui-preview/?project=NAME&branch=BRANCH&tab=shell.
It retains the dark terminal, useful server-provided command help, explicit
Connect terminal, tab switching/closing and two-session limit. Production/Staging
permission guards remain; Development cannot open a persistent container shell.
Sessions never connect automatically on page load or reconnect after disconnect.

The existing /terminal-assets/{xterm.js,addon-fit.js,xterm.css} resources and
protected /api/project-shell/socket WebSocket are reused unchanged on the same
origin. Compressed apps/portal/chart/terminal assets, lockfile/licences and backend exec/RBAC,
owner/Origin checks, environment readiness/build locks, session limits, expiry,
15-minute idle/one-hour lifetime and server help/command behavior are preserved.
No terminal input/output is persisted in browser storage or Git. No automatic
commands, repository writes or database actions were added.

React cleans up input/resize subscriptions, ResizeObserver, socket and terminal
on close/unmount/project/branch/tab change. Disconnected terminals become read-only.
Resize messages respect backend bounds, oversized paste is refused, and there is
no automatic reconnect. Asset-load failures permit explicit retry. The preview CSP
now allows inline STYLES because existing xterm creates dynamic theme/geometry
style elements. Scripts remain self-only with no unsafe-inline/eval; connections
remain self-only. The main portal policy is unchanged. Local development serves
only the three exact existing compressed terminal resources for QA, with the same
preview CSP. No production asset duplication or CDN dependency was introduced.

Only preview release **17** was upgraded. Main portal **108**, registry **3** and
all **33** other Deployment UIDs/specs remain unchanged. 97 backend Node, 37 Python
and 54 UI tests pass, plus TypeScript/Vite and both Helm lints. Synthetic browser
QA used the real xterm assets under the preview CSP: terminal rendering/help sample,
two tabs/cap, tab close, leaving Shell and returning with no automatic session.
Mocked transport tests cover input/resize, binary/control output, disconnect and
idempotent cleanup/ignored late output. The local sample sends no WebSocket or
container commands. No signed-in live exec, command execution, Odoo restart or
input/output export was performed. Live HTTPS Shell deep link/static assets are verified. Terminal asset URLs return
403 to anonymous clients as before; deployed compressed asset bytes match the
repository through read-only ConfigMap verification. Signed-in Shell/asset delivery
acceptance remains for the user.

**Next action: user reviews Shell, then migrate the remaining branch-management
controls (fork/merge/delete), preserving their existing gates.** Other remaining
administrative screens still open the working portal. Do not replace that portal
before a complete signed-in acceptance pass. DigitalOcean/cloud creation and
deployment remain disabled.

## React Project and Branch Settings - 2026-11-10

Settings now has two explicit scopes matching the user's screenshot distinction:
- Top navigation Settings: /ui-preview/?project=NAME&tab=settings. Project-wide
  page without branch sidebar/header; overview, Production name/HTTPS, existing
  GitHub integration information, Production storage/attachment metrics, Production
  HTTP workers, Staging usage, Development installation policy, activation/expiry
  and Delete Project. Worker counts refer to Odoo processes, not PostgreSQL.
- Branch tab Settings: ?project=NAME&branch=BRANCH&tab=branch-settings. Keeps the
  branch workspace and displays selected environment release, deployed addon SHA,
  HTTPS address and eligible Delete Staging control. Project-wide forms/deletion
  never appear here, and Production cannot be deleted through Staging cleanup.

The existing two-column sections, separators and plum/teal palette are retained.
Production name changes still use existing DNS/Gateway/TLS verification and restart
Production; Staging URLs/repository identifiers are preserved. Workers still target
Production only, regardless of the branch selected before opening Project Settings.
Development policy applies to new isolated check builds only. Existing server-side
Origin/owner/header/build/capacity/maintenance/data/recovery guards are unchanged.

Delete Project requires the exact stable project identifier and retains the GitHub
repository. Delete Staging requires its exact branch name and retains Production
and the GitHub branch. Duplicate submissions are blocked. Ambiguous network/HTML/
malformed/5xx responses are never automatically retried and disable further changes
in the current settings view pending status review. Such dialogs remain closable;
error/recovery guidance remains visible. Backend rename warnings are surfaced.
Drafts remain during background catalogue refresh. Storage refreshes every minute;
unknown values remain unknown and attachments are included in database totals.

This migration does not implement screenshot-only collaborators, public access,
SSH firewalls, PAT entry, submodules, custom domains, base-image revision pinning,
weekly update selection or OS switching. No inert controls pretend those exist.
The existing GitHub App and subscription-management boundaries are retained; no
credentials or subscription codes are exposed by these settings pages.

Only preview release **16** was upgraded. Main portal **108**, registry **3** and
all **33** other Deployment UIDs/specs remain unchanged. 97 backend Node, 37 Python
and 48 UI tests pass, plus TypeScript/Vite and both Helm lints. Synthetic browser
QA verified project versus branch layout/navigation, editable drafts, safe demo
refusal, exact-name deletion gating and project-wide Production scope when entered
from Staging. Mocked API tests cover settings validation, owner headers, scope,
exact deletion confirmations, storage unknown/zero values and no automatic retry.
No real rename, worker restart, policy update, deletion or database modification
was performed. Signed-in live acceptance remains for the user. HTTPS settings deep
links/assets and existing endpoints pass; synthetic fixtures are excluded from
production assets. No cloud resources or DigitalOcean deployment were enabled.

**Next action: user reviews the separated Settings pages, then migrate Shell next,
one screen at a time.** Preserve the working portal, compressed terminal assets,
existing authorization, terminal lifecycle and all destructive-operation guards.

## React Backups screen - 2026-11-10

Backups is migrated at /ui-preview/?project=NAME&branch=BRANCH&tab=backups.
The compact catalogue, plum/teal styling and branch workspace are preserved.
Production lists existing automatic/manual full SQL ZIP archives, daily schedule,
retention, UTC time, database/branch/version/comment/revision/size/status and direct
same-origin downloads for completed archives only. PostgreSQL attachments and
sessions remain included. Staging exposes imports only, with no backup catalogue,
Create Backup action or backup-list polling. Development exposes neither.

Existing owner-only backup/import APIs and server-side capacity, version, code,
backup, maintenance, isolated-validation, neutralization and rollback gates are
unchanged. The React create dialog submits the existing guarded POST once. Import
retains instructions/warnings, server upload limit, binary ZIP upload with progress,
isolated validation, report/history/error details and exact environment-name
confirmation before the separate database-replacement POST. Browser upload does
not itself replace data. No new dump formats or restore modes were introduced.

Catalogues refresh quietly every five seconds while visible and on focus. Forms
and history remain during refresh. Double submission is blocked; uncertain network,
HTML, malformed or server-error mutation responses are never automatically repeated
and keep that action blocked in the current view pending history review. Accepted
requests wait for the corresponding history record/phase before unlocking controls.
Recovery-required imports block further mutations. Pending uploads abort on leaving
the dialog/view; their server-side outcome must be checked in import history.
No backup files, upload payloads, sessions or credentials are logged or committed.

Only preview release **15** was upgraded. Main portal **108**, registry **3** and
all **33** other Deployment UIDs/specs remain unchanged. 97 backend Node, 37 Python
and 41 UI tests pass, plus TypeScript/Vite and both Helm lints. Synthetic browser QA
covered compact catalogue, create dialog/safe demo refusal, import instructions,
disabled empty upload, exact-name confirmation and Staging import-only boundaries.
Mocked contracts cover Production-only backup, download eligibility, POST guards,
ambiguous responses/no retry and binary upload/progress. No real archive upload,
download, backup creation or database replacement was performed for this UI phase;
signed-in end-to-end acceptance remains with the user. HTTPS preview assets and
existing portal endpoints pass; synthetic fixtures are excluded from production.

**Next action: user reviews Backups, then migrate project Settings next, one screen
at a time.** Keep the working portal available and retain all destructive-operation
confirmations. Cloud resource creation and DigitalOcean deployment remain disabled.

## React Monitor screen - 2026-11-10

Monitor is migrated at /ui-preview/?project=NAME&branch=BRANCH&tab=monitor.
The existing dark dashboard, SVG chart colours, branch header/sidebar, collapsible
sections and supported hour/6h/24h/2d/7d ranges are retained. All existing panels
are preserved: System CPU/memory/pod I/O; Storage database/volume/Filestore; HTTP;
Mail; historical Odoo log occurrences and slow route groups. Filestore continues
to mean PostgreSQL attachment payload bytes, already included in database size.

The existing owner-only GET /api/project-monitor contract is unchanged, including
metric queries, units, retention, environment selection and permissions. React
refreshes every 30 seconds while visible and on focus, with 15-second bounded reads,
no overlapping requests, cancellation/isolation on range/branch change, and retained
charts during background refresh failures. Open sections survive updates and range
changes. Missing/nonfinite samples remain unknown; chart paths break on missing
samples/collection gaps and isolated samples have markers. Actual zero remains
measurable. Partial metric-query failures are explicit, including alongside any
successful series. An initial spinner and error-only Retry replace a normal
Refresh button. Development has no persistent Odoo monitoring dashboard.

Only preview release **14** was upgraded. Main portal **108**, registry **3** and
all **33** other Deployment UIDs/specs remain unchanged. 97 backend Node, 37 Python
and 35 UI tests pass, plus TypeScript/Vite and both Helm lints. Synthetic browser
QA verified rendered charts, PostgreSQL filestore values, time-range changes and
preserved section expansion through a range change and automatic refresh. Panel
parity, missing/zero values, units and chart gaps/isolated points are tested.
HTTPS Monitor deep link/assets and existing portal endpoints pass; synthetic
fixtures are excluded from production assets. No signed-in live chart acceptance,
stress test, new metric collection or infrastructure/data mutation is claimed.

**Next action: user reviews Monitor, then migrate Backups next, one screen at a
time.** Preserve the working portal and all existing backup/import/restore guards.
Cloud resource creation and DigitalOcean deployment remain disabled.

## React Odoo Logs screen - 2026-11-10

Odoo runtime Logs is migrated at /ui-preview/?project=NAME&branch=BRANCH&tab=logs.
It retains the dark viewer, existing branch header/sidebar and plum/teal style.
The existing owner-only GET /api/project-logs contract supplies the selected
Production/Staging Odoo pod's latest 500 lines, bounded by the backend to 256KiB.
Development has no persistent Odoo and cannot open runtime logs. Backend ownership,
branch selection and existing session-ID redaction remain unchanged.

The view refreshes every five seconds while visible and on focus, with bounded
12-second requests, no overlap and abort/isolation on branch changes. Pause cancels
an in-flight read and stops log polling; Resume reads again immediately. Existing
rows remain during background refresh/failure; errors and Retry are explicit.
Search and All/Warnings/Errors/Warnings and errors filters retain multiline
tracebacks and classify CRITICAL as error. Logs render only as escaped React text.
Filters survive background updates. Auto-follow only scrolls when already at the
bottom, allowing older rows to be read. Logs selection survives branch navigation,
reload and Back. No ordinary Refresh button or new backend permission was added.

Only preview release **13** was upgraded. Main portal **108**, registry **3** and
all **33** other Deployment UIDs/specs remain unchanged. 97 backend Node, 37 Python
and 30 UI tests pass, plus TypeScript/Vite and both Helm lints. Synthetic browser
QA covered severity/search/tracebacks, Pause, automatic pod/update changes with
filters retained, Staging/Development navigation and reload. HTTPS preview deep
link/assets and existing portal endpoints pass. No signed-in live log acceptance
is claimed; raw customer logs and browser sessions were not exported or committed.
Production assets exclude synthetic fixtures. No Odoo restart or data change.

**Next action: user reviews Odoo Logs, then migrate Monitor next, one screen at a
time.** Keep the working portal available; remaining screens link to it. Cloud
resource creation and DigitalOcean deployment remain disabled.

## React Status screen - 2026-11-10

Status is migrated at /ui-preview/?project=NAME&branch=BRANCH&tab=status.
Project navigation stays in React and preserves the selected project/branch through
reload and Back. The existing illustration, plum header, service tables and uptime
cards are retained. The read-only /api/project-status endpoint supplies Platform,
Production, PostgreSQL and backup-storage availability, database readiness detail
and latest completed backup time. Monitoring semantics and permissions are unchanged.

Reads refresh every minute while visible and on focus. Initial load shows a spinner;
background refresh retains prior measurements and explicitly reports errors/stale
measurements with Retry. Uptime remains unknown below 95% history coverage or for
malformed/out-of-range values. Backup storage has no historical uptime series;
no fake zero/100% values are introduced. No ordinary Refresh button was added.

Only preview release **12** was upgraded. Main portal **108**, registry **3**, and
all **33** other Deployment UIDs/specs remain unchanged. 97 backend Node, 37 Python
and 27 UI tests pass, plus TypeScript/Vite and both Helm lints. Synthetic browser
QA verified the Status layout, partial history, Builds navigation, Back and reload.
Production bundles exclude demo fixtures. Live HTTPS Status deep link/assets and
existing portal endpoints return 200. Signed-in live data acceptance remains for
the user; no failover, data mutation, GitHub push or Odoo restart was performed.

**Next action: user reviews Status, then migrate the Odoo Logs screen next, one
screen at a time.** Keep the working portal available. Other screens retain their
existing portal links. DigitalOcean creation and deployment remain disabled.

## React Builds screen - 2026-11-10

Builds is migrated at /ui-preview/?project=NAME&branch=BRANCH&tab=builds. The top
Builds item now stays in React, preserves refresh/Back navigation and shows all
retained Production/Staging/Development build groups in the existing layout.
Environment/search filters, commit/author/version/timing, coloured outcomes,
errors/full-log dialogs and ready-current-revision Connect are implemented.
Development remains checks-only. Shared build metadata updates silently every 5s
without clearing search/filter state or requiring a Refresh button. The existing
backend's 50-retained-build response limit is unchanged.

Administrator Retry checks uses the existing guarded POST /api/project-builds
contract and only accepts failed check records. Double submission is blocked in
the view. Queued or uncertain responses disable that attempt; lost/HTML responses
never repeat POST automatically. Rolled-back/recovery/active builds cannot issue
retry requests through the new client. Backend ownership, Origin/header, immutable
SHA, check/backup/maintenance/rollout/recovery gates remain authoritative/unchanged.

Only preview release **11** was upgraded. Main portal **108**, registry **3**, and
all 33 other Deployment UIDs/specs are unchanged. 97 backend Node, 37 Python and
24 UI/client-contract tests pass, plus TypeScript/Vite and both Helm lints.
Local browser QA used synthetic data: all groups/filter/search/empty results,
log dialog, non-mutating demo retry and reload-to-Builds passed. No actual live
retry, GitHub push or Odoo rollout was triggered for this UI verification.
Public preview deep link/assets and existing portal endpoints return HTTPS 200.
Actual signed-in acceptance remains for the user. Cloud gates remain disabled.

**Next action: user reviews Builds, then migrate Status next, one screen at a time.**
Other screens/actions continue using existing portal links. Do not replace the
working portal. See apps/ui/README.md for cross-laptop commands and boundaries.

## Branch action toolbar - 2026-11-10

Preview revision **10** replaces the combined branch action label with separate
Clone/Fork/Merge/SSH/SQL/Submodule/Delete items, self-hosted SVG icons, an active
Clone background, and a clipboard control beside the command. Clone selects the
command; copy uses the browser Clipboard API with selection/manual-copy fallback.
Copy feedback resets when switching branch. Local QA observed Command copied;
IAB's separate clipboard readback returned empty, so cross-surface readback is not
claimed. No clipboard data was logged or committed.

Fork/Merge/Delete navigate to existing branch controls in the working portal; they
are not new React mutations. Merge/Delete are disabled for Production, owner and
existing availability guards apply, and SSH/SQL/Submodule remain disabled. Local
synthetic Production/Staging visual and availability checks passed. 18 preview
checks, TypeScript/Vite, both Helm lints and 97 Node/37 Python backend tests pass.
HTTPS assets pass; all 33 other Deployment UIDs/specs are unchanged. Main portal
108/registry 3 and all databases remain unchanged. No cloud deployment is enabled.

**Next action: user reviews the toolbar, then continue the Builds migration.**

## Compact project header - 2026-11-10

Preview revision **9** uses one compact plum project navigation bar, with HMLAB
branding returning to Projects, project/repository identity and signed-in account
on the right. The redundant global header is hidden inside an open project.
Branch name/clone controls and uppercase tabs are compact; the lower strip now
contains the right-aligned GitHub button without the preview helper caption.
Sidebar spacing and active teal accent follow the user's reference. Projects-list
navigation remains unchanged. Other tabs/actions retain their existing portal
links and availability; this layout polish adds no lifecycle functionality.

Local browser visual QA and logo -> Projects -> reopen navigation passed with
synthetic data. 18 preview tests, TypeScript/Vite, both Helm lints and 97 Node/37
Python backend tests pass. HTTPS assets pass and all 33 other Deployment UIDs/specs
are unchanged. Main portal revision 108 and registry 3 remain unchanged. No Odoo
or cloud resources/data/permissions were changed.

**Next action: user reviews the compact preview header; continue Builds next.**

## History initial loading state - 2026-11-10

Preview revision **8** replaces the incomplete Current deployment card during the
first read/page change with an accessible teal spinner and Loading history… .
It waits for initial commits and build metadata; quiet refreshes retain already
loaded rows. Reduced-motion users receive a static indicator. A DEV-only 8-second
fixture verified the spinner then normal History, without the temporary card.
18 preview tests, TypeScript/build, both Helm lints and 97 Node/37 Python backend
tests pass. The slow fixture is absent from production assets. Existing portal
revision 108/registry 3 and all 33 other Deployment UIDs/specs are unchanged.

**Next action: user reviews the History loading polish; continue Builds next.**
No cloud resources/deployment or Odoo data changes are authorized by this polish.

## Silent History refresh - 2026-11-10

Removed the History update-interval text, normal Refresh history button and
subscription-end line requested in the screenshot. Subscription settings and
actual suspension warnings remain functional. Builds refresh quietly every 5s;
new push SHAs invalidate the selected commit history and branch listing promptly.
Phase-only rollout changes do not cause extra GitHub commit requests. The 30s
GitHub fallback remains for missed/unbuilt pushes, and metadata refresh is 15s.
This is bounded background polling of existing endpoints, not a new SSE/WebSocket
backend. Updates follow webhook processing and API response time, not guaranteed
instantaneous delivery.

Old rows remain during background reads; pagination is not disabled by refresh.
Filter, expanded groups, selected page/branch, focus and log dialogs are retained.
Local browser verification simulated an incoming push: the new commit and running
checks appeared without any click/reload while the branch filter and expanded
commit group/focus remained unchanged. Synthetic simulation is DEV-only and was
verified absent from the production bundle. No actual GitHub push/Odoo rollout
was performed for this UI-only change.

Preview release **7**, main portal **108**, registry **3**. All 33 other Deployment
UIDs/specs are unchanged. 97 backend Node, 37 Python and 18 UI tests pass, plus
TypeScript/build and both Helm lints. HTTPS preview/assets pass. Only the preview
was deployed; cloud creation/deployment remains disabled.

**Next action: reload the preview once for the new bundle, review silent History
updates, then continue the planned Builds-screen migration.**
This supersedes the refresh timings in the historical History section below.

## React branch History preview - 2026-11-10

The user accepted Create Project. Project Open and successful creation now enter
React branch History under /ui-preview/?project=NAME&branch=BRANCH&page=N.
Production/Staging/Development sidebar, filter, versions/status dots, clone command,
day-grouped commit timeline, grouped push commits, pagination and diagnostic/full
build-log dialog are migrated. Ready live revisions retain green Connect in a new
tab with Deployment ready below it. Development remains checks-only. Failed latest
builds can coexist with Connect on the prior healthy revision. Project/branch/page
survive refresh and browser Back/Forward without switching to the Projects list.

Metadata refreshes every 15s, builds every 10s, GitHub branches/commits every 30s,
and on return to the tab. Read requests are aborted/isolated on branch changes;
refresh preserves timeline expansion, filter and modal state. GitHub avatars are
restricted to avatars.githubusercontent.com with no referrer. Logs are plain text.
Build/branch/environment status follows the existing portal semantics.

Only platform-ui-preview upgraded to revision **6**. platform-setup **108** and
registry **3** are unchanged. All 33 existing Deployment UIDs/specs are unchanged.
No Odoo data, credentials, GitHub references, provisioning or promotion gates were
modified. This phase adds GETs only; Create Project retains its prior POST contract.
Fork/merge/delete and Shell/Monitor/Logs/Backups/Settings/Builds/Status remain clear
links to the working portal, with the selected project/branch/tab preserved. They
are not migrated React features yet. Do not remove or replace the working portal.

Validation: 97 backend Node tests, 37 Python tests, 17 preview tests, TypeScript,
Vite build and both Helm lints passed. Automated checks cover status parity with
legacy code, environment isolation, grouped commits, safe Connect/clone/URL links
and parsers. Local synthetic browser checks covered Staging selection and refresh,
Development check-only view, pagination/Back, diagnostics filtering and full logs.
Public preview deep links/assets and existing login/Projects/API return HTTPS 200.
Live anonymous browser preserves the deep link through its sign-in screen. The
user's signed-in History/Connect/log acceptance remains pending; no live customer
changes or load/rollout tests were needed for this read-only screen.

**Next action: user reviews branch History in the preview; migrate Builds next.**
Continue one screen at a time. DigitalOcean resources/deployment remain disabled.
See apps/ui/README.md for Windows/Mac commands and rollout boundaries.
This section supersedes the earlier Create Project next action below.

## React Create Project preview - 2026-11-10

The user accepted the Projects preview. Create New now opens the React form at
https://portal.cloud.odootec.com/ui-preview/ with existing/new private repository
choices, disabled ineligible/assigned repositories, repository refresh, subscription
code, available Odoo releases and the production HTTPS address preview. The same
colours, modal and controls are retained. Refresh preserves entered values.

The form uses the existing authenticated same-origin GET repository catalogue and
POST /api/projects contract. Codes stay in the JSON body and component memory,
never browser storage or URLs. Backend authorization, subscription, capacity,
storage, PRD/main creation and deployment gates are unchanged. Confirmed success
opens the existing branch workspace. Lost/HTML responses check Projects once;
there is no automatic POST retry. Errors remain visible with a progress-check link.

Only platform-ui-preview was upgraded, to revision **5**. platform-setup remains
revision **108**, registry **3**. All 33 pre-existing Deployment UIDs/specs are
unchanged. No database, repository, subscription, Odoo or backend was modified.
No DigitalOcean resources/deployment were created or enabled.

Validation: 97 backend Node tests, 37 Python tests, 10 UI/API-contract tests,
TypeScript, production build and both Helm lints passed. Local browser checks used
synthetic repositories for existing/new modes, disabled options, release selection,
URL preview, refresh/draft preservation and safe sample submission. Public HTTPS
HTML/JS/CSS and existing portal/login/API return 200. The live anonymous browser
loads the new bundle. Actual signed-in project creation remains a user acceptance
check; this migration did not consume a code or create disposable cloud/lab data.

See apps/ui/README.md for repeatable Windows/Mac commands. Generated bundles,
local screenshots and test artifacts are ignored/outside Git; package-lock is tracked.

**Next action: user reviews Create Project in the separate preview; migrate the
branch workspace next, one screen at a time.** Do not replace the working portal.
This section supersedes the earlier Projects-only next action below.

## React Projects preview - 2026-11-10

A separate React/TypeScript/Vite Projects catalogue is available at
https://portal.cloud.odootec.com/ui-preview/ . It retains the existing plum/teal
palette and cards and reads the existing authenticated Projects API. Sign in
through the current portal in the same browser, then open the preview. Search,
status cards and refresh are implemented. Open/Create New continue in the existing
portal; no branch or lifecycle screens have migrated yet.

Source and local/Windows commands: apps/ui/README.md. Static generated assets
are ignored and rebuilt from the committed npm lockfile. This is an independent
Helm release; the working portal stays revision 108 and registry revision 3.
No API mutations, RBAC, credentials, database or Odoo workload changes are part of
this UI phase. DigitalOcean creation and deployment remain disabled.

Verification: 97 existing Node tests, 37 Python tests, five preview tests,
TypeScript checking, Vite production build and both Helm lints passed. The
independent preview release is revision 3. HTTPS HTML/JS/CSS return 200; route
Accepted/ResolvedRefs. All 33 existing Deployment UIDs/specs are unchanged.
Browser checks covered synthetic catalogue/search/empty states locally and the
live anonymous GitHub sign-in screen. Signed-in catalogue review remains for the
user in their usual browser. No authenticated browser acceptance is claimed.
The initial preview-only install failed startup through ConfigMap symlinks; the
corrected startup has a regression test. No working portal outage occurred.

**Next action: user reviews the Projects preview; migrate Create Project next,
one screen at a time, after incorporating feedback.** This supersedes the older
await-next-task note below; do not replace the working portal yet.

## Envoy lifecycle rollout complete - 2026-11-10

Portal revision **108**, app source **5893047**, is deployed. Worker settings,
build/import readiness, maintenance/rollback, expiry/renewal, hostname changes and
cleanup support Envoy-only environments. New projects and stages default to direct
Envoy routing. All **eight existing Odoo environments** (five Production, three
Staging) were migrated and verified with actual Connect, existing record access,
attachment checksum, release-specific WebSocket HTTP 101 and protected paths.

Disposable tests covered fresh provisioning, worker 2 -> 0 -> 2, sessions and
attachments across Pod replacements, real PDF, uploads/limits, 125.03s request,
module installation, maintenance, real expiry/renewal, successful GitHub deployment,
failed live upgrade with database/code rollback, recovery push and branch cleanup.
Both disposable environments/branches and their database volumes/policies/DNS are
gone. The real ee20 PRD code stayed at `edf8a6f`.

Final audit passed: five fresh full Production backups in RustFS; original PostgreSQL
Pods/PVCs and Odoo settings/source preserved; eight ready single-container Odoo
workloads; accepted routing policies; all three nodes Ready without pressure.
Existing worker counts, Helm values, GitHub installation and registry revision 3
remain intact. 97 Node / 37 Python tests and Helm lint pass. Compressed terminal
assets were preserved. Private receipts/backups/cookies stay outside Git.

Read `docs/ENVOY-LIFECYCLE.md` for evidence, commands, recovery receipts and limits.
The checks used authenticated HTTPS clients, not a browser installation/banner test.
The old separate 120s body-idle timer is not reproduced; 128Mi normal-request
buffering now uses shared Envoy memory and has not been adversarially load-tested.

**Next action: await the user's next task; no pending HMLAB migration.** DigitalOcean
resource creation, image transfers and deployment remain disabled. This completed
rollout supersedes the earlier pilot-only scope and wait notes below.

## Envoy-only disposable pilot complete - 2026-11-10

The authorized single fresh Odoo 20 Community test passed 31 functional assertions,
including actual portal-issued Connect, protected headers/paths, upload limits,
attachment checksum, real PDF, HTTP 101, 125s request, Contacts install and login/
attachment survival after Pod replacement. Worker and threaded modes passed.
Manual two-route maintenance/expiry transitions passed; the existing automatic
portal helpers were not migrated. The browser check covered public login rendering,
not an authenticated install/offline-banner test.

Read `docs/ENVOY-ONLY-PILOT.md` for evidence, cleanup and remaining integration gaps.
Current worker controls/build/expiry/cleanup assume the Nginx layout; direct-mode
lifecycle integration, timeout/memory review and release parity are required before
any wider rollout. **Existing projects keep Nginx. No global upgrade is authorized
by this test.** The disposable environment/database/volumes/DNS/policies were removed
through checked cleanup. All ten previous Deployment identities/specs were unchanged;
three nodes Ready, portal revision 106 / registry revision 3 preserved.

Next action: wait for the user's decision on the next integration task. DigitalOcean
resource creation and deployment remain disabled. Source scripts and non-secret
handover only are published; private cookies/test artifacts are excluded.

## Installer prepared; waiting for DigitalOcean decision — 2026-11-10

Independent installer source is **29d85f7** in the private repository
https://github.com/heshammostafa77/odoo-kubernetes-platform . All **20/20 source
packages** are complete for preparation. The separate gated pilot workflow now
includes saved-plan Terraform execution, explicit-target resumable bootstrap,
fresh Secret staging and native pilot activation. The default preview stays
disabled; real-provider acceptance and business-production enablement are pending.

**Next action: wait for the user's decision to start DigitalOcean services.**
Read installer docs/CHECKPOINT.md, docs/CHECKPOINT-4.md and docs/LIVE-DEPLOYMENT.md.
Do not execute account discovery, Terraform plan/apply, bootstrap, credentials,
activation, DNS changes or image transfers now. No HMLAB operation was performed.
On the other laptop pull installer main before continuing; this lab repo contains
only a documentation pointer, not a second implementation.

Local installer evidence: **437 tests pass**, both Helm lints and publication/
default read-only RBAC audit pass; cached schemas validate **304 objects**.
Loopback/mocked tests do not certify CSI, cloud networking, restore/fencing or
production safety. Image publication/independent pulls and target acceptance
remain future work. No password, key, kubeconfig, database backup or proprietary
source was added to Git. Private deployment journals stay outside Git and need
secure handover with one operator at a time once deployment is authorized.

This section supersedes the historical Task 3 next action below. Existing lab
revision 106 is a previously recorded baseline, not freshly verified today.

## Installer Task 3 complete — 2026-11-10

Independent installer main is **a278546** in the private repository
https://github.com/heshammostafa77/odoo-kubernetes-platform .
All **16/16** packages (1A–1F, 2A–2F and 3A–3D) are complete for offline development.
The **0.3.0-offline.1** source candidate was built/verified from clean committed
source. No cloud resource creation, live deployment or existing-data migration
was authorized or executed. This lab documentation update deploys nothing.

Continue source work in the installer repository, not this lab chart. On either
laptop pull its main fast-forward, read AGENTS.md / docs/CHECKPOINT.md and run
`python scripts/handover.py`; it reports no pending Task 3 subtask. Mac clone:
`/Users/hmostafa/Downloads/odoo-kubernetes-platform`. Windows may use another path;
the original Mac can be off. Read installer docs/CLOUD-TEST-RUNBOOK.md for exact
Windows/Mac setup/test/package commands and docs/PORTAL-PARITY.md for blocked features.
The installer does not depend on this lab repository's setup-laptop.sh.

Task 3 adds deterministic maintained source packages with unchanged UI/terminal/
addon bytes, fresh selected-target GitHub/registry/domain settings and actual
fake-handler project/staging/build/Connect/shell/log/Monitor/backup/import/code-only
promotion integration. Shared capacity/ownership/primary guards protect manual
operations; versioned archive checks preserve existing rollout/recovery gates.
All **408** local installer tests pass, plus Helm/publication/read-only RBAC audits.
Eight release/environment profiles with real saved operator contracts and **40**
non-Secret workload objects pass locked OpenAPI/CRD schema checks. The entire
frozen baseline also passes. No remote CI execution or live acceptance is claimed.

Remaining gates: actual account catalog/cost/permission review; independent licensed
Odoo image copies and destination pulls; worker image publication/pull; reviewed
live API/SQL/GitHub/S3/DNS/metrics/exec adapters and admission/permission activation;
real browser/TLS/network/CSI/S3/restore/rollback/failover/physical-fencing/RTO/RPO
acceptance. Rename, failed-build Retry, recovery unlock and object-version deletion
remain blocked in the cloud candidate. A later concrete plan/authorization is
required before creating resources or deploying. The four image digests alone are
not an image backup; local ignored archives on this Mac are not cross-laptop recovery.

No HMLAB resources, portal/DNS/App, server settings, databases, attachments, sessions
or backups were read/exported/modified/deleted in this offline continuation. Prior
live baseline below is historical, not a fresh live-state verification today.
This section supersedes earlier Task 3A/3B-next and Task 2 pause descriptions.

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
| Portal | https://portal.dev.odootec.com, `hmlab-platform` | GitHub sign-in, project control plane |
| Projects | `hmlab-projects` | Odoo, project databases, build/check/backup/import Jobs |
| Monitoring | `hmlab-monitoring` | Prometheus/Grafana, kube-state metrics and event collection |
| Registry | https://registry.dev.odootec.com | Private pinned Enterprise images |
| Gateway | `metallb-test/hmlab-gateway` | Existing Envoy Gateway and wildcard TLS |

Observed operators: CloudNativePG 1.30.1, Barman Cloud plugin 0.15.1,
Envoy Gateway 1.8.6, cert-manager 1.20.4. These are lab observations, not a claim
of upstream compatibility/support. The user accepted the CNPG lab compatibility
exception; review supported versions before production use.

## Source layout

| Path | Purpose |
|---|---|
| `apps/portal/chart/app/` | Node.js portal backend, HTML/JS UI, Python build/backup/import workers |
| `apps/portal/chart/modules/` | Odoo 20 and legacy 18/19 shared sessions/attachments and Connect adapters |
| `apps/portal/chart/templates/` | Portal, RBAC, build/provisioning/backup resources and terminal assets |
| `apps/portal/chart/terminal/` | Self-hosted compressed terminal dependencies, lock file and licenses |
| `values-hmlab*.yaml` | Non-secret lab configuration, image digests and Secret references |
| `providers/hmlab/manifests/` | Storage, monitoring, original pilot and historical restore/test manifests |
| `providers/hmlab/registry/` | Private image registry chart and storage configuration |
| `images/odoo-enterprise/` | Image build recipe; no proprietary source archives |
| `apps/portal/tests/` | Node and Python validation tests |
| `scripts/`, `.githooks/` | Local setup, synchronization, test and publication guards |

Historical pilot/restore manifests are reference material. Do not apply the whole
`infra/` directory to the running lab. Some resources were created incrementally;
a clean-cloud bootstrap still needs an explicit inventory and migration plan.

## Current platform behavior

- GitHub account/portal administrator: `heshammostafa07` (ID 12446144) since 2026-11-22; app
  installation ID `184742503` (identifiers, not credentials). The App (ID 5612858) is private and
  owned by `heshammostafa07`; transferring it to another account deletes this installation. See
  CHECKPOINT "Portal owner moved to heshammostafa07". `heshammostafa77` is now an ordinary user and
  keeps the 20 retired `saas-*` repositories. GitHub OAuth callback is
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
  `psql`, `odootec-storage`, `odootec-help`, and confirmed `odoo-restart`. Limits: two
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
The separately reviewed environments/hmlab/values-hmlab-capacity.yaml enables the lab policy.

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
