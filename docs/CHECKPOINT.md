# Current checkpoint

Start with the [active next action](#next-action). The sections between this
note and that action preserve deployment and verification history.

## Isolated Demos .NET pilot (pilot branch, 2026-12-12)

Created isolated VM 100 on `hmlab2` and initialized the .NET API scaffold and
demo engine contract probe on `codex/demos-dotnet`. The /healthz bootstrap and
offline K3s configuration are documented in the
[pilot runbook](../experiments/demos-dotnet/README.md). The synthetic contract
test passes including retry after the engine accepts a create request and drops
the response. After a reboot, the pilot returned HTTP 200 and the K3s node
and CoreDNS reported ready. Proxmox confirmed the VM has no NIC. Existing
HMLAB Helm release revisions were verified separately.

The next isolated slice deployed the .NET API, separate worker, PostgreSQL
and a synthetic engine inside the VM 100 K3s namespace `demos-pilot`. Verified
a previous ready order after VM reboot, a lost-response worker restart
with two create requests and one synthetic instance, and a terminal 422
without retry. No actual Odoo workload was provisioned.

The next pilot run provisioned exactly one real Odoo 19 Community instance
via the .NET Demos API and worker in VM 100. The typed Odoo engine scaled the
fixed `demos-odoo/odoo-test` slot from zero to one and recorded its order.
The verification checked HTTP 200, successful login to `odoo_pilot`, no
mutation on order replay, and rejection of another order. The workload and
its database remain inside the no-NIC pilot VM.

Browser access was verified separately through a laptop-local SSH tunnel,
a root-only Unix socket on hmlab2, and an authenticated VSOCK relay on VM 100.
The Odoo login page returned HTTP 200 and the guest still had no NIC.

The real .NET lifecycle then passed suspend and resume on VM 100. Suspend
reached zero Odoo pods after replacing the original worker. Resume returned
the same StatefulSet, database volume and filestore volume. Odoo login,
the test record and the attachment checksum matched after resume. A stale
suspend replay preserved the ready state. The lab verification finished with
the Odoo test still available. The Node expiry and cleanup checks used an
offline fake engine and disposable PostgreSQL.

The .NET expiry worker passed on VM 100 in `demos-expiry` with its own
PostgreSQL and a fake engine using synthetic files. The target stayed intact
during grace, a worker replacement and a false 404. Cleanup completed once
and required two absent observations. The unscheduled control stayed ready.
The existing Odoo demo passed login, test record and attachment SHA-256
verification after the VM restart and expiry run. The VM has no NIC and its
offline guest agent responds from Proxmox. Live HMLAB release revisions matched
the baseline. See the
[expiry runbook](../experiments/demos-dotnet/kubernetes/expiry/README.md).

Chrome verified the end-to-end Demos browser flow on VM 100 in the separate
`demos-browser` namespace. The browser signed in, requested Odoo 19 Community,
waited for the ready status, followed the launch link, signed in to
`odoo_browser` and signed out of the portal. The new slot uses its own
PostgreSQL and filestore. The original Odoo record and attachment checksum
matched the baseline, and live HMLAB release revisions matched. No VM restart
was needed. See the
[browser runbook](../experiments/demos-dotnet/kubernetes/browser/README.md).

The separate two-node K3s cluster `hmlab-dotnet-dev` now runs the browser
pilot in `demos-browser`, using VM 130 as its control plane and VM 131 for
all pilot workloads and storage. Chrome requested the first demo from an
empty Odoo slot, opened the launch link and signed in to the fresh
`odoo_browser` database. The order database contained one ready order.
VM 100's configuration, original Odoo login, test record and attachment
checksum matched the baseline. Live HMLAB release revisions matched.
See the
[two-node runbook](../experiments/demos-dotnet/kubernetes/browser/README.md#deploy-on-the-isolated-hmlab-dotnet-dev-cluster).

The `demos-next` namespace on `hmlab-dotnet-dev` runs the Next.js App
Router frontend, ASP.NET Core API and .NET worker on VM 131. Chrome
requested an Odoo demo from an empty slot, verified server-rendered status,
and signed in to `odoo_next` through the laptop forwards. The database
held one ready order. The earlier development-cluster demo, VM 100's
configuration and original Odoo data, and live HMLAB release revisions
matched their baselines. See the
[Next.js runbook](../experiments/demos-dotnet/kubernetes/next/README.md).

The consultant milestone ran in `demos-consultant` on `hmlab-dotnet-dev`.
Separate Chrome profiles requested and opened their own Odoo instances.
Each profile saw one order, received HTTP 404 for the other consultant's
details, launch and direct gateway, and received HTTP 401 on its own
gateway after portal logout. Both Odoo instances have separate credentials,
database PVCs and filestore PVCs. Earlier lab demos, VM 100 and live HMLAB
matched their baselines. See the
[consultant runbook](../experiments/demos-dotnet/kubernetes/consultant/README.md).

The ERPUnity-themed Next.js HTTPS portal is published on the separate
`hmlab-dotnet-dev` cluster. Three exact DNS-only records point to
`41.32.30.27`, and FortiGate policy 19 forwards HTTPS to the lab relay.
Both laptop Chrome profiles passed sign-in, ownership, Odoo access and
logout checks on the public hostname. VM 100's configuration and Odoo
data and the live HMLAB release revisions matched their baselines.
The Let's Encrypt certificate expires March 12, 2027.
See the
[direct publication runbook](../experiments/demos-dotnet/kubernetes/consultant/README.md#direct-fortigate-publication).

The isolated ERPUnity HTTPS frontend and API now run administrator-capable
images. The protected overview uses password and authenticator sign-in
with PostgreSQL replay protection. Administrator access requires the
owner's first enrollment. The consultant flow continues on the public
hostname. Both Linux worker-metrics tests passed unchanged on VM 131.
See the [enrollment runbook](../experiments/demos-dotnet/kubernetes/consultant/README.md#first-erpunity-administrator).

The consultant onboarding candidate passed isolated Next.js, .NET and
PostgreSQL verification with a test mailbox. It adds self-registration,
verification, administrator review and consultant sign-in. Public
activation needs an ERPUnity SMTP sender. New consultant demo provisioning
needs capacity separate from the two fixed slots. See the
[registration runbook](../experiments/demos-dotnet/kubernetes/consultant/README.md#consultant-registration-and-approval-candidate).

The private ERPUnity capacity preview provisioned two real Odoo instances
for newly approved consultants on VM 131. Chrome verified sign-in to each
separate database, reciprocal access denial, repeat-request reuse and a
full-pool rejection. See the [capacity preview](../experiments/demos-dotnet/kubernetes/consultant/README.md#private-capacity-preview).

The private lifecycle slice added MFA-protected suspend and resume. Chrome
verified the same record, attachment SHA-256 and PVC identities after
resuming real Odoo on VM 131. A separate synthetic automatic expiry and
cleanup regression also passed on VM 131. See the
[parity comparison and verification](../experiments/demos-dotnet/kubernetes/consultant/README.md#comparison-with-the-current-demos-portal).

The real Odoo expiry preview on VM 131 verified automatic suspension,
database and filestore retention during grace, removal of both target PVCs
and PVs after grace, and a one-time owner extension that preserved the
control demo. See the [expiry preview](../experiments/demos-dotnet/kubernetes/consultant/README.md#real-odoo-expiry-preview).

The private expiry profile adds SMTP warnings, an MFA-protected admin extension
that can restart Odoo during grace, and reuse of cleaned slots with a new order,
volumes and credentials. The public ERPUnity portal and VM 100 use their
existing releases. See the
[reusable expiry profile](../experiments/demos-dotnet/kubernetes/consultant/README.md#real-odoo-expiry-preview).

The public ERPUnity Demos admin now runs the Slate design with search, status
counts and separate fixed and expiry pool views. The C/D pool uses a seven-day
lifetime, a 24-hour warning and a 48-hour grace period. Public signup stays
disabled. Before and after the rollout the four fixed StatefulSets, their
pods and PVCs had the same identities. VM 100 and live HMLAB were outside
the rollout. See the [public pool runbook](../experiments/demos-dotnet/kubernetes/consultant/README.md#public-expiry-pool).

The first admin parity item adds Activity, richer Overview metrics and All
demos. The expiry pool supports admin Odoo sign-in, diagnostics, retry for
failed provisioning, and confirmed manual deletion. An isolated Chrome
test recovered the same order, signed into its real Odoo database, denied
bootstrap replay and cross-slot access, and deleted both target volumes
while the other slot remained ready. The public rollout kept the fixed
StatefulSets, Pods, PVCs and HTTPS edge at their recorded identities. See the
[parity checklist](../experiments/demos-dotnet/kubernetes/consultant/README.md#demos-admin-parity-checklist).

The second admin parity item shipped to public ERPUnity as
`consultant-pool-settings-v3` on December 12, 2026. It adds settings, consultant
status and limits, and administrator CSV export. A private browser test used
both C/D slots and verified policy snapshots, session revocation, expiry, and
re-enabling an account. The public rollout verified the fixed A/B workloads
and HTTPS edge against their baseline. See the [settings runbook](../experiments/demos-dotnet/kubernetes/consultant/README.md#settings-and-consultant-administration).

ERPUnity Postfix and Dovecot run on isolated worker VM 131. Private delivery,
IMAPS and the public FortiGate SMTP route passed verification. Cloudflare
has the lab MX. Brevo TLS and SMTP authentication passed from the mail pod.
Private portal verification now works through ERPUnity SMTP. See the [mail server runbook](../experiments/demos-dotnet/kubernetes/consultant/mailserver/README.md).

The private registration browser test passed signup, ERPUnity mailbox receipt,
single-use verification, MFA-protected administrator approval and consultant
sign-in. Public signup is still disabled. See the
[registration results](../experiments/demos-dotnet/kubernetes/consultant/README.md#consultant-registration-and-approval-candidate).

## Live: Store sign-in protections, `odootec-store` 91 (2026-12-11, owner approved)

- **PR 786 (`5c730e6`):** brings the Store up to the Demos portal: at most 3 password reset mails per account per hour
  (Forgot password and the admin Reset password button together), at most 3 sign-up confirmation mails per address per
  hour, admin **Block sign-in / Allow sign-in** for customers (`accounts.blocked_at`, `blocked_by`; signs them out and
  voids reset links, subscriptions keep running), and sessions stored as HMAC under `STORE_SESSION_KEY`.
- **Deploy (2026-12-11 19:38:58 UTC, from WIN11-HMLAB):** Secret `odootec-store/odootec-store-session` (key `key`,
  48 random bytes) created; `odootec-store` 90 → **91** with `--reset-then-reuse-values --set image=... --set
  sessionSecret=odootec-store-session`. Image `registry.dev.odootec.com/odootec-store@sha256:3b1f6400d5fc4a85ad9eae9423a555549326f4569caeae8f8febc982b9a929f7`
  (publish run 48859621085). Dry-run diff: only the image and the new web env. Schema job added `accounts.blocked_at`,
  `accounts.blocked_by` and `password_resets.created_at`. Health and `/api/session` OK; every Store user was signed
  out once (expected).
- **WIN11 note:** that checkout uses `core.autocrlf=true`; convert a chart copy to LF before `helm upgrade` or every
  manifest differs by whitespace.
- **Rollback:** `helm rollback odootec-store 90 -n odootec-store` (users sign in again; the new columns are unused by
  revision 90).

## Live: CI runner git fetch retries, VM 210 and VM 211 runner images (2026-12-10, owner approved)

- **Cause:** about 15 jobs from 2026-12-03 to 2026-12-09 failed in `actions/checkout` with curl 28 ("Less than
  100000 bytes/sec transferred the last 30 seconds"). A test on 2026-12-09 from VM 210, hmlab3 and the WIN11 PC at
  the same time showed each new connection to GitHub either runs at 2–7 MB/s or crawls at 30–150 KB/s for its
  whole life, about half crawling (ISP path, AS8452, not the VM). checkout gave up after three crawling tries.
- **Fix (PR 781):** `vm/git-watchdog` retries `fetch` and `ls-remote` on a new connection after a network error,
  up to `HMLAB_GIT_FETCH_ATTEMPTS` (default 4). See [PROXMOX-CI-RUNNERS.md](PROXMOX-CI-RUNNERS.md).
- **Deployed 2026-12-10 03:15 UTC** on VM 210: the live `/etc/hmlab-ci/runner/git-watchdog` matched main's previous
  version (backup `/root/git-watchdog.bak-20261210`); `hmlab-ci-refresh` rebuilt `hmlab-ci-runner:current`
  (created 03:16:26 UTC, wrapper sha256 `e608b025…`). Six real fetches in the new image passed. Runners started
  before the rebuild keep the old image until used. **VM 211 (publish), 03:55 UTC**, same way (owner approved): backup
  `/root/git-watchdog.bak-20261210`, image rebuilt 03:55:30 UTC with the same wrapper, four real fetches passed.
- **Rollback:** copy the backup back to `/etc/hmlab-ci/runner/git-watchdog` and run `hmlab-ci-refresh`.

## Live: phone fixes, `platform-ui-preview` 185 (2026-12-11, owner approved)

- **PR 780 (`1483790`):** Backups list as cards on phones; deployed 183 → **184** on 2026-12-09 ~21:01 UTC.
- **PR 784 (`ae0bf61`, CSS only):** at 640px and below the Infrastructure tables keep words whole and scroll sideways
  in their frame (the shared `.infra-section th, td { overflow-wrap: anywhere }` broke words letter by letter on every
  view); the PRD/STG/DEV row chips from PR 777 are hidden on wide screens (they showed as unstyled italic text).
- **Deploy (2026-12-11 ~18:55 UTC):** `platform-ui-preview` 184 → **185** (`VITE_UI_DESIGN=sh npm run package` on
  k8s-cp01 from `git archive ae0bf61` in `~/deploy-784-ae0bf61`, 248 tests, 339,158 bytes; `--reuse-values`). Render
  diff: JS entry, `sd` and `sh-mobile` CSS, `index.html`. Live pod serves `index-CE5SohVZ.js`. Rollback:
  `helm rollback platform-ui-preview 184`.
- **Live check:** the preview's address is `https://portal.dev.odootec.com/ui-preview/` (not `portal.cloud`). Checked
  in the owner's Chrome on WIN11-HMLAB at 390px: cards with chips, tap opens the project, Connect ▾ bottom sheet,
  Backups cards; chips hidden at desktop width. That Chrome account is not a platform administrator, so the
  Infrastructure views were checked with sample data.

## Live: phone layout Design C, `platform-ui-preview` 183; CI mirror empty-layer fix (2026-12-09, owner approved)

- **CI runner (VM 210):** PR 777's five "Build and scan image" jobs failed in `setup-buildx-action` with "short read:
  expected 3853673 bytes but got 0". Not the network (5–7 MB/s from the VM). The Docker Hub mirror listed layer
  `sha256:881fc932…` (alpine, shared by `moby/buildkit`, `node`, `postgres`) whose file had expired with the postgres
  entry, and served it as 0 bytes. Fixed by hand 20:36 UTC: removed the two stale `_layers` entries and restarted
  `hmlab-ci-mirror`; the layer was fetched again (size and digest checked) and the rerun of run 48397048299 passed.
  Lasting fix: `hmlab-ci-mirror-check` timer (PR 778, `322a720`), installed on VM 210 at 20:50 UTC with the owner's OK
  (script, service and timer copied from `322a720`, `systemctl enable --now hmlab-ci-mirror-check.timer`; first run
  found nothing stale). The cloud-init snippet installs it on a new VM.
- **Code (PR 777, `4816be3`, UI only):** Design C phone layout at 640px and below (cards with PRD/STG/DEV chips, a tap
  opens the project, Connect as a bottom sheet). Desktop unchanged.
- **Deploy (2026-12-09 ~20:41 UTC):** `platform-ui-preview` 182 → **183** (`VITE_UI_DESIGN=sh npm run package` on
  k8s-cp01 from `git archive 4816be3` in `~/deploy-777-4816be3`, 338,573 bytes; `--reuse-values`). The render diff
  touched only the JS bundle (`index-CXQYs1Yq.js`), the new `sh-mobile` CSS and `index.html`; the live pod serves the
  new bundle. Checked at 390px with the same build and sample data. Rollback: `helm rollback platform-ui-preview 182`.

## Live: Demos portal security fixes from the QA test report, `odootec-demos` 21 (2026-12-08, owner approved)

- **Why:** the QA team's black-box test report v2.0 (2026-12-07, 11 defects) for portal.demos.dev.odootec.com. Code check
  and plan: https://claude.ai/artifact/B9NkZXFUHpnk1hbxCFdRfj . D-04 (reset for an unknown address) and D-05 were not
  defects; D-09 (template repository on a personal GitHub account) is the owner's decision.
- **Code (PR 774, `d3a4812`):** D-03 at most 3 password reset mails per account per hour (database count, locked per
  account; new column `password_resets.created_at`, added by the schema Job). D-01 the app page is sent with
  `Cache-Control: no-store`, sign-out uses `location.replace`, and a page restored from the back-forward cache reloads.
  D-02 sign-in returns to `?next=` when the role may open that page.
- **Deploy (2026-12-08 ~08:25 UTC, from WIN11-HMLAB over `ssh k8s-cp01`):** `odootec-demos` 20 → **21**,
  `--reset-then-reuse-values --set image=registry.dev.odootec.com/odootec-demos@sha256:95daca338107f69d0ca75ba4c4642b0968e234ca895d6d3f8a4a4f8e851fc7d9`
  (publish run 48018474834). The render differed from live only in the image of web and worker. After: schema Job
  completed, column present, web and worker 1/1 on the new digest, `/` and `/api/session` 200, `/admin/demos` sends
  `cache-control: no-store`. Rollback: `helm rollback odootec-demos 20 -n odootec-demos` (the extra column is harmless).
- **SonarCloud:** the quality gate condition "Coverage on New Code >= 80%" fails on any PR with 20 or more new lines in
  `apps/`, because the scan uploads no coverage report (PR 768 too). It is not a code finding.

## Live: New project wizard checks the subscription code, `platform-ui-preview` 182 (2026-12-07, owner approved)

- **Why:** step 2 of the New project wizard accepted any code that wasn't empty, while Review needs `SUB-` and 24 hex digits.
  A mistyped code left Deploy greyed out with no message, and no request reached the portal (Hesham, creating
  `odootec-test-project1`).
- **Code (PR 772, `a1e2acb`, UI only):** step 2 checks the format and says what is wrong. Review shows why Deploy is disabled.
  `validSubscriptionCode` now lives in `apps/ui/src/create-project.ts`.
- **Deploy:** `platform-ui-preview` 181 → **182** (`VITE_UI_DESIGN=sh npm run package` on k8s-cp01 from
  `git archive a1e2acb` in `~/deploy-772-a1e2acb`, 248 tests, 336,904 bytes; `--reuse-values`). The render diff
  touched only the JS bundle (`index-BzCTjg36.js`) and `index.html`. The live page serves the new bundle.
  Rollback: `helm rollback platform-ui-preview 181`. The `ui-*` design previews were not updated.
- **Note:** `apps/ui` tests read `apps/portal` and `apps/store` files, so archive the whole repository, not just `apps/ui`.

## Live: smaller Odoo and PostgreSQL memory, raised during imports, `platform-setup` 408 (2026-12-07, owner approved)

- **Deployed from `main` `c0292fc` (PRs 768 and 769), 2026-12-07 11:01–11:04 UTC.** No build or import was active.
  `hmlab-terminal-assets` 31 → **32** first (no installed values; only change: modules ConfigMap
  `hmlab-terminal-assets-modules-236724733449`, now also holding `project-imports.mjs.gz`; the old one is kept).
  `platform-setup` 407 → **408** with `--reset-then-reuse-values` plus the `memory` values below; the render differed from
  live 407 only in the intended modules, the SaaS sizing line and the modules ConfigMap name. Release record about 976 KB
  (93% of the budget). After: pod ready, 0 restarts, log clean; `/healthz` 200, `/projects` 303 and `/github/login` 303
  without a session; smoke test passed; installation ID 184742503 preserved.
- **Rollout to existing environments, 2026-12-07 11:09–11:50 UTC (owner's OK for all three stages):** Staging 26 of 26,
  projects 17 of 17 (waited for a pmv20 build first; skipped odoo19ee-test, Odoo peak 1040 MiB, and the two multi-worker
  projects), SaaS 26 of 26. SaaS plans: Odoo RAM 1024 → 768 MiB on the stored defaults and on all 5 subscriptions through
  the portal's managed-SaaS `sizing` API (called from the Store pod with its own token). Six demo databases were
  hibernated: their request was patched directly (applies when they wake). After: no pod failing, all CNPG clusters
  healthy, no OOM kills. Booked memory in the project namespaces 41.5 → about 27 GiB; `k8s-w01` 61% → 41% requested and
  116% → 88% in limits. Logs: `~/deploy-768-202612071056/stage-*.log` on k8s-cp01.
- **OCI Cost tab (PR 770, `4de198d`):** `platform-ui-preview` 180 → **181** (`VITE_UI_DESIGN=sh npm run package` on
  k8s-cp01, 246 tests, 336,678 bytes; `--reuse-values`). Projects 3.5 CPU · 3.1 GB, SaaS and demo 1.1 CPU · 1.4 GB.
- **Demos engine (owner approved, 2026-12-07 ~11:56 UTC):** `demos-terminal-assets` 7 → **8** first, then `demos-engine`
  44 (code of 2026-12-04) → **45** from `main` `4de198d` with `--reset-then-reuse-values` plus
  `github.demos.sizing.odooMemoryMiB: 768` and `github.provisioning.memory.saas.odoo.request: 256Mi`. No demo build was
  active. Release record about 939 KB (89%). After: pod ready, 0 restarts, `/healthz` 200, log clean.
  Rollback: `demos-engine` 44 (the old modules ConfigMap is kept).
- **Why:** on 2026-12-06/07 the project namespaces reserved 41.5 GiB of memory and used 12.1 GiB (7-day peak 12.3 GiB,
  no out-of-memory kills); `k8s-w01` had 61% of its memory reserved and limits at 116%.
- **Code:** new per-install setting `github.provisioning.memory` (`chart/app/staging-capacity.mjs`) sets the memory
  request and limit of new Production and Staging environments, the SaaS Odoo request (SaaS limits stay with the plan),
  and the limits used during a database import. Without it nothing changes (DigitalOcean/OCI defaults). A Production
  database under 1 GiB gets `shared_buffers` of a quarter of its limit. `chart/app/import-memory.mjs`: an import raises
  Odoo's and its own database's limit after the environment is stopped, puts the database back before Odoo starts, and
  Odoo when the import is completed, failed or rolled back (repeated each pass, so also after a portal restart).
- **HMLAB values to set at deploy** (Hesham, 2026-12-07):
  `memory: {production: {odoo: {request: 384Mi, limit: 768Mi}, database: {request: 512Mi, limit: 768Mi}},
  staging: {odoo: {request: 256Mi, limit: 768Mi}, database: {request: 256Mi, limit: 512Mi}}, saas: {odoo: {request: 256Mi}},
  import: {odoo: 2Gi, database: 2Gi}}`.
- **Existing environments:** `scripts/apply-memory-profile.py --stage staging|project|saas` (read-only plan by default,
  `--apply` one workload at a time). Stages run back to back, each with the owner's OK; no watch gap (owner, 2026-12-07).
  It skips Development instances, environments with several Odoo workers (alfares-custom-addons-test, build-e2e-test)
  and anything whose 7-day peak is above two thirds of the new limit (odoo19ee-test Odoo, 1040 MiB). The shared database
  manifests (`providers/hmlab/manifests/saas/shared-databases.yaml`, `demos/shared-database.yaml`) now say 1Gi/1536Mi.
- **Undo:** remove `github.provisioning.memory`; environments already moved keep their values until patched back
  (the script only lowers).

## Live: k8s-w03 resized and opened for shared clients (2026-12-04, owner approved)

- **Change:** VM 205 on `hmlab3` went from 8 vCPU / 32 GB to 20 vCPU / 48 GB. Its disks moved from `nvme-dedicated` to
  `nvme-fast`, with replication job `205-0` to `hmpve` every 15 minutes. The `odootec.io/pool=dedicated` taint and label were
  removed from the node and from `/etc/default/kubelet`. A test pod with an `hmlab-lvm` volume ran on w03 before it was opened.
- **Undo:** taint and label the node again (`/root/kubelet.default.bak-20261204` on w03). VM config copies are in `hmlab3:/root/`
  (`205.conf.bak-20261204`, `205.conf.bak-20261204-move`); the old disks are kept as `nvme-dedicated/old-w03-disk-0` and `-1`.
- **Shared client limits (PR 726, owner approved):** quota `tenant-capacity` applied on 2026-12-04: 40 CPU, 72 GiB, 200 pods, 120
  claims, 600 GiB (before: 20 CPU, 40 GiB, 100 pods, 60 claims, 300 GiB). It restarted nothing.
- **Planned:** a new k8s-w04 for dedicated hosting.

## Live: Capacity tab plans any client size, `platform-setup` 385 (PR 713, main `e8e18f4`; 2026-12-04, owner approved)

- **Change:** Infrastructure → Capacity no longer applies the ignored `stagingCapacity.maxTotal` (Staging showed 0 fit). The
  calculator takes lines of kind, size (portal default, Small/Medium/Large, planned by Odoo workers, or "Like" a running
  client), database disk, import size and count. New kinds: Development instance and Build or check. A disk-free card, node
  totals split into workers and control plane, nodes not taking environments say why, and "If a worker fails" counts only
  workers taking new environments (never above fit now); the overcommit alert view is shown separately.
- **Deploy:** `platform-setup` 384 → **385** (only `infrastructure.mjs` changed, values unchanged; smoke test passed),
  `platform-ui-preview` 175 → **176**. `hmlab-terminal-assets` stays at 20. Rollback: `platform-ui-preview` 175, then
  `platform-setup` 384.
- **Checked (signed in, no console errors):** fit now 23 Production, 44 Staging, 17 "like Alfares" (0.65 CPU, 2 GiB, 18 GiB
  disk); if a worker fails 0, 1 and 0 (about 1 GiB memory left). Workers taking environments: k8s-w01, k8s-w02; k8s-w03 is
  tainted `odootec.io/pool=dedicated`. Disk free 162 + 274 GiB on hmlab-lvm.

## Live: Running environments shows Odoo and PostgreSQL separately, `platform-setup` 384 (PRs 710, 711, main `5e48032`; 2026-12-04, owner approved)

- **Change:** Infrastructure → Running environments has separate Odoo and database columns for memory and CPU, the database
  volume, the cluster room under the Memory and CPU cards, an Idle CPU booking filter and a PRD/STG badge on each name.
- **Deploy:** `platform-setup` 383 → **384** (only `project-monitor.mjs` changed, values unchanged), `platform-ui-preview`
  174 → **175**. `hmlab-terminal-assets` stays at 20 (pages and modules unchanged). Rollback: `platform-ui-preview` 174, then
  `platform-setup` 383.
- **Checked:** the signed-in page shows all of it for 27 running environments, with no console errors. `scripts/check.sh`
  passed in CI on `5e48032`. On the Mac it fails in `test_worker_metrics.py` (reads `/proc`) and in the CI runner's
  `GitWatchdogTest`, and Helm is not installed there.

## Live: GitHub token refresh at sign-in and 12 GiB backup scratch space, `platform-setup` 383 (PR 708, main `b282ac3`; 2026-12-04, owner approved)

- **Found:** GitHub refused heshammostafa77's saved Connect GitHub token on 2026-12-03 at 20:19 UTC (the cause is not in the
  logs). The first daily backup of `alfares-custom-addons-test` (2026-12-04 01:00 UTC) was evicted twice for exceeding 4 GiB.
- **Change:** a creator's sign-in refreshes the saved token when GitHub grants the same scopes, a disconnected project shows its
  creator **Reconnect GitHub**, and project backups get 12 GiB of scratch space.
- **Deploy:** `hmlab-terminal-assets` 19 → **20** (modules `a2fb87d68d81`), `platform-setup` 382 → **383** (smoke test passed; only
  `scratchSize` changed in the settings), `platform-ui-preview` 173 → **174**. Rollback: `platform-ui-preview` 173, then
  `platform-setup` 382.
- **Backup checked:** `alfares-custom-addons-test-manual-12041100`, made from the daily CronJob, succeeded in about 13 minutes.
  Sampled scratch use peaked at 5.7 GiB. All 14 daily backup CronJobs have the 12 GiB limit.
- **Open:** the limit is fixed, so a much larger database could exceed it. The job's time limit is 30 minutes.

## Not applied yet: failed Odoo upgrade requests no longer e-mail `KubeJobFailed` (2026-12-03)

- **Found:** three failed test requests of `odoo18ee-test` in `odoo-upgrade` e-mailed every 12 hours: `up-mx51ojrm` (SSH key
  path in the runner, fixed in #663), `up-mx52cyee` (Odoo refused the subscription code, since replaced), `up-mx5wfkbv`
  (Odoo does not accept 20.0 yet, refused up front since #676). Their Jobs expire after 7 days (2026-12-08 and 09).
- **Change:** `alerts.yaml` leaves `up-<time>-<random>` Jobs out of `KubeJobFailed`, like build steps. The Upgrade tab keeps
  showing the error. Apply with `kubectl apply -f providers/hmlab/manifests/monitoring/alerts.yaml`; no Helm release changes.

## Live: database imports grow the disks, `platform-setup` 380 (PR 701, main `d0ffa52`; 2026-12-03, owner approved; rollback 379)

- **Rule:** the import check reports the database's real size in PostgreSQL (attachments included). The database disk grows
  to twice that plus 2 GiB, the rollback disk to 3.5 times (a build needs room for twice the database next to the snapshot
  it keeps). Disks never shrink; 200 GiB at most; only on growable storage with free space on its worker.
- **When:** after the user confirms, before the application stops. A database that cannot fit is refused before anything
  changes. Trials and subscriptions keep the disks of their plan. Import scratch space also grows with the upload.
- **Builds:** the snapshot budget was always `buildBackupSize` (2 GiB), even when the disk had grown, so the next Alfares PRD
  build would have been refused. It now follows the disk, and the check database's room follows the database disk.
- **Live (PR 702, main `26dfc9c`, `platform-setup` 381; rollback 380):** a new Staging environment copies a Production database that is too large for the configured disks onto
  larger ones (`stagingDisks`: 2.5 times the database plus 2 GiB, rollback 3.5 times), within the worker's free space. It was
  refused before. Trials and subscriptions are still refused. The first build waits up to 45 minutes for that copy, and
  build Jobs get two more minutes per GiB of a database disk above the default.
- **Live (`vector` in Staging, PR 702):** CloudNativePG 1.30.1 makes `odoo` a superuser during the copy, so `vector` is created, owned by
  `odoo`. `clearSchema` would then drop it and could not create it again; it now keeps every extension only a superuser can
  create. Tested in a throwaway PGlite database.
- **First large copy (2026-12-03):** Staging branch `STG-1` of the Alfares PRD, with 8 GiB database and rollback disks. The
  database copy took 5 min and the first build succeeded 19 min 20 s after the branch was created.
- **Open:** an existing Staging environment does not grow when Production grows, so a later fresh copy may not fit.
- **Found:** `hmlab3`'s network port runs at 100 Mb/s instead of 1000 (checked 2026-12-03). The Alfares restore from `k8s-w02`
  (hmlab3) to its database on `k8s-w01` (hmlab2) ran at about 6 MB/s and took 15 min 20 s. Check the cable or switch port. A build that has to
  restore that database could also pass its 15-minute limit.

## Live: large repositories build without their store media, `platform-setup` 375 (PR 695; 2026-12-03, owner approved)

- **Found:** the first PRD build of `alfares-custom-addons-test` failed with "Compressed repository exceeds the 32 MiB build
  limit" before any check ran. The repository archive is about 250 MiB; almost all of it is videos and GIFs in
  `static/description`. Production never became Ready, so Backups → Upload your Database was refused.
- **Change:** over the limit, `packageSource` downloads the archive again and leaves out files over 100 KiB in
  `static/description`, except the module icon (`source-archive.mjs`, streamed). The build shows a warning. Repositories
  under the limit keep their exact archive. A first Production build does not install custom modules, so module install
  errors do not block it. The import refusal now says when an environment has no successful build yet.
- **Deploy:** main `0593a2d`, `platform-setup` 374 → **375**. Rollback: 374. The PRD retry succeeded in 4 min 56 s and
  the custom modules installed in the check. The PRD database disk was grown from 2 to 5 GiB (owner approved).
- **Live (PR 696, `platform-setup` 376):** imports accept a ZIP without `manifest.json` (Odoo.sh downloads have none).
  The version is then checked on the restored database. Rollback: 375.
- **Live (PR 697, main `78a99a9`, `platform-setup` 377; rollback 376):** the dump uses the `vector` extension (Odoo `ai` module), which the `odoo` role cannot create. Import
  apply and build restores now empty the database without dropping extensions `odoo` does not own (`clearSchema`), and
  skip their comments. Tested in a throwaway PGlite database. Each database that needs `vector` still needs it created
  once by a superuser: `CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public` in database `odoo`. Done for the Alfares PRD.
- **Live (PR 698, main `d7f94e1`, `platform-setup` 378; rollback 377):** the second upload's check failed with "Installed addon code is missing: studio_customization". Odoo
  Studio keeps that module in the database only (`imported` is set on `ir.module.module`). The import check now skips
  imported modules, in both import workers.
- **Live (PR 699, main `bcd7921`, `platform-setup` 379; rollback 378):** the third upload's check ran out of memory (1 GiB limit): the filestore holds 2 GB of attachments and
  the check wrote them through the ORM, which kept them all in memory and indexed the PDFs again. It now copies one row at
  a time in SQL. The import also keeps fewer copies of the dump, so it fits the pod's 10 GiB scratch space.
- **Imported (2026-12-03):** the customer's neutralised dump (8,619 attachments, 2 GB; 295 modules) replaced the PRD
  database. Upload 2 min 45 s, check 9 min 21 s, replacement 16 min 6 s (15 min 20 s of it the restore; the same restore took
  under 2 min in a throwaway database on local disk; the difference is the 100 Mb/s port on `hmlab3`). Odoo is Ready; no mail server
  or payment provider is active. The database uses 2.9 GB of its disk.
- **Open, not tested:** restoring SaaS seeds that contain `vector`. New projects do not get `vector` automatically for that reason.
- **Disks:** the PRD database disk was grown from 2 to 5 and then 10 GiB, the rollback disk from 2 to 5 GiB (owner approved).

## Live: Development database volumes are deleted, not left Released, `platform-setup` 373 (PR 687; 2026-12-02, owner approved)

- **Found:** the Storage page warned "2 logical volume(s) are not Ready, not Bound". Both were Released `hmlab-lvm` PVs on
  `k8s-w02` from `odoo19ee-test-dev-fd91d5952328-devdb`. Switching a Development instance from "Update the existing build"
  back to new builds deleted the `<instance>-devdb` claim, but `hmlab-lvm` retains released volumes.
- **Cleanup (owner approved):** both PVs (`pvc-31c8497d…`, `pvc-047b8724…`) patched to `Delete`. The CSI driver removed
  the PVs and LVMVolumes. No unbound PVs remain.
- **Fix:** `builds.mjs` switches a retained growable (CSI) volume to `Delete` before deleting the claim, the same way
  project deletion does. This is within the existing PV patch policy and RBAC.
- **Deploy:** main `59c76b6` (archive `~/deploy-687-59c76b6` on `k8s-cp01`). The render against live 372 values differed
  only in `builds.mjs.gz` and `checksum/app`. No active build. `helm upgrade platform-setup --reset-then-reuse-values --wait
  --timeout 4m --rollback-on-failure`, guarded on 372 → **373** (20:24:25–20:26:08 UTC). Values unchanged, pod ready with
  0 restarts and no log errors, and the module in the pod carries the fix. `/healthz` 200, `/projects` 200, `/github/login` 303.
  `hmlab-terminal-assets` (18) and `platform-ui-preview` (167, PR 684) unchanged. Rollback: platform-setup 372.

## Live: Proxmox two-host cluster, backups and k8s-w03 (2026-12-02, owner approved each step)

Full record: [handover 18](handover/18-proxmox-two-host-cluster.md). The two HP Z6 G4 hosts `hmlab2` (Gold, node `hmpve`)
and `hmlab3` (Platinum) form cluster `hmlab` with a QDevice on the Mini PC `hmlab`, which is otherwise isolated.
Built-in replication every 15 minutes replaces `pve-zsync`. PBS on `hmlab3` takes nightly backups (21:30; k8s-cp01 at 04:00 on its own; both with fleecing since 2026-12-05), and the Gold
pulls a copy at 06:00. RustFS is mirrored to `hmlab3` at 05:00 (both moved 2026-12-05, Hesham). `k8s-w02` moved to `hmlab3`. The new tainted test node
`k8s-w03` (VM 205) runs on `hmlab3`'s 970 EVO. The cloud-init drives of 201 and 202 were moved to `nvme-fast` at 18:00,
so every k8s VM can now migrate. `openebs-lvm` Helm revision 2 (toleration) is live; repo values are in PR 682. The
RustFS mirror key script is in PR 681.

## Live: Proxmox page for the two-host cluster, `platform-setup` 372, `platform-ui-preview` 164 (PRs 678, 679; 2026-12-02, owner approved)

Owner request: update Infrastructure → Proxmox for the new layout (cluster `hmlab` = Gold `hmlab2`/`hmpve` +
Platinum `hmlab3`, QDevice on the Mini PC, replication, PBS on `hmlab3` copied to the Gold, RustFS mirror).

- **Host collector:** `proxmox/cluster-health-textfile.py` + `hmlab-cluster-health.timer` (every 2 minutes, read-only;
  [README](../providers/hmlab/manifests/monitoring/README.md#proxmox-cluster-replication-and-backups)). Replication
  is read from `/etc/pve/replication.cfg` and the replication state file, not `pvesh` (it waits on the cfs lock).
- **Hosts:** `install-exporter.sh` run on `hmlab3` (new node exporter, disk-health and cluster timers) and rerun on
  `hmlab2` (adds the cluster timer). Both report every part.
- **Cluster:** `proxmox/scrape.yaml` (adds `10.0.0.90:9100`) and `alerts.yaml` (group `hmlab-proxmox-cluster`,
  14 rules) applied.
- **Page:** host picker adds `hmlab3`; a cluster section shows quorum and the QDevice vote, VMs per node, replication
  jobs, the nightly backup and newest backup per VM, PBS datastores and jobs on each host, the RustFS mirror and
  storage. The alerts banner also shows the cluster alerts. UI package budget raised to 336 KiB (PR 679).
- **Deploys:** `platform-setup` 371 → 372 (values unchanged, smoke test passed), `platform-ui-preview` 163 → 164.
  `hmlab-terminal-assets` unchanged. Rollback: ui-preview 163, then platform-setup 371.
- **Open:** the Gold shows no fan readings (`hp-wmi-sensors` probably not loaded; host change not made). Gold NVMe
  warnings are unchanged since 2026-11-27 (nvme1 18 media errors; nvme3 spare 51%, 76 errors); ZFS pools healthy.

## Live-tested: Odoo upgrade end to end, odoo18ee-test Production 18.0 → 19.0 (PRs 663-666, 669; 2026-12-01/02, owner approved)

- **Owner decisions:** Odoo's own upgrade service with the platform's contract (Secret `odoo-upgrade-contract`, entered by
  the owner only); TEST requests on platform test projects (`allowedProjects: [odoo18ee-test]`); production requests built
  but off (`productionRequests: false`, the contract is shared with the owner's Odoo.sh project).
- **Test upgrade and rehearsal (2026-12-01):** #663 (no `--ssh-key`), #664 (Odoo's ERROR line with exit 0 reported), #665
  (Load into rehearsal Staging), #666 (Odoo's `upgraded.zip` has no `manifest.json`). Rehearsal Staging `upgrade-19-0`
  loaded with the upgraded database and confirmed 19:59 UTC.
- **Production upgrade (#669, 2026-12-02):** started by the owner in the Upgrade tab 08:00 UTC; final backup
  `import-odoo18ee-test-mx5u6bg8-14718d-final` (type `upgrade`, 90 days); test request `up-mx5u6ris-7b64faf3` returned in
  69 s; checked on Odoo 19 with the rehearsal's code, applied, Ready; completed 08:03 UTC. Upgrade commit `851cd29` on PRD;
  its build deployed without maintenance (no module changes). Owner checked Odoo 19 with data, project page 19.0, commit on
  GitHub. Production now has crons and mail servers off (test request, neutralized).
- **Deploys:** `platform-setup` 361 (#663), 363 (#664, #665), 364 (#666), 365 (#668), 366 (#669); `platform-ui-preview`
  157, 158, 159; `hmlab-terminal-assets` 13, 14, 15. Rollback of #669: ui 158 → platform-setup 365 → assets 14.
- **Follow-ups:** Rebuild STG-1 of odoo18ee-test for upgraded data; the production-request mode of Odoo's tool with
  `--dump` is untested; confirm with Odoo whether test requests on the shared contract can affect the Odoo.sh project.

## Live-tested: Development Branch Settings on Odoo 18, 19 and 20 EE; fixes deployed (PRs 658, 659, 662; 2026-12-01, owner approved)

- **Test:** branch `dev-bs` on odoo20ee-test, odoo19ee-test and odoo18ee-test with two probe modules and tagged tests;
  `dev-ver` (odoo18ee-test, Odoo 19 then 20) and `dev-def` (odoo19ee-test). Driven from the signed-in Browser pane
  through the portal API, checked in check-pod logs and the instances' databases.
- **Passed:** project defaults; own settings (selected modules, custom test tags with exclusions, no installation, tests
  off), validation (bad tags 422, empty list 422, PRD/STG 409); "Use default settings"; changed project defaults on a new
  branch; "Do nothing" (push shows "No build"); Update existing build (two pushes: manual row kept, module upgraded with
  new field and record, no new demo data); back to new build (volume deleted); per-branch Odoo version (19 and 20 on an
  18 project, merge and Make Production refused, version change removes the instance); demo data, Connect, Logs, Shell;
  3-day removal (built-at annotation backdated: instance and its objects gone within a minute). Capacity cap not
  live-tested.
- **Fixed (deployed):** #658: standard modules on Odoo 19+ (`odoo.__file__` is None), PostgreSQL refusing the kept
  volume (fsGroup, now OnRootMismatch + chmod 0700), Rebuild under "Do nothing" builds the branch head, Development
  settings save while other builds run, Rebuild message after Update mode; gitleaks ignore for #657's squash commit.
  #659: standard modules skip addons with missing external dependencies and their dependents, and hide them as
  not-installable stubs so Odoo cannot auto-install them (788/852/953 addons on 18/19/20). #662: standard builds get
  `developmentInstances.standardTimeoutSeconds` (3600) and `standardMemory` (4Gi) for the check and the install.
- **Deploys:** `hmlab-terminal-assets` 11 → 12 (modules `6e746b68254a`), `platform-setup` 357 → 358 (658 + 657), 359
  (659), 362 (662, after the upgrade-transfer thread's 360/361), `platform-ui-preview` 154 → 155. Rollback per step:
  the previous revision.
- **Standard modules after #662:** Odoo 20: check 24 min, install 25 min, 1009 modules, 434 MB. Odoo 19: 16 + 15 min,
  890 modules, 358 MB. Odoo 18: 22 + 22 min, 825 modules, 314 MB. The global build queue is serial, so such a check
  blocks every project's builds for that long.
- **Gap found:** no way to cancel a build. Deleting a build's check Job leaves it stuck in `checking` (the portal
  throws on the missing Job) and blocks the global queue; on 2026-12-01 one test build record was set to `failed` by
  hand to unblock the rehearsal import. A Cancel action (or treating a missing Job as failed) is a follow-up.
- **Cleanup:** test branches deleted (instances, volumes and branch settings removed with them); project defaults on the
  three projects are back to all modules, module tests, new build, demo data.
- Odoo 20 replaced `ir.model.access` with `ir.access` (CSV `id,name,model_id,group_id/id,operation,domain`); module
  authors moving to 20 need it.

## Built, not deployed: test upgrade transfer to Odoo (2026-12-01, owner approved the network rule)

- Upgrade tab can send a Production backup to Odoo's upgrade service as a TEST request from a locked-down Job in
  namespace `odoo-upgrade` (`docs/BRANCH-ODOO-VERSIONS.md`, "Built, off by default"). Off (`upgradeService.enabled:
  false`) until the administrator sets the reviewed tool checksum, runner image and Odoo host addresses and creates the
  contract Secret and tool ConfigMap by hand. Only `allowedProjects` (odoo18ee-test, odoo19ee-test) may send data.
- Deploy order when approved: `hmlab-terminal-assets` (github.mjs.gz and digest changed), `platform-setup`, `platform-ui-preview`.

## Deployed: Odoo version per Development branch and upgrade rehearsal Staging (2026-12-01, owner "deploy")

- PRs 653, 654, 655 from main `75867ae`: `hmlab-terminal-assets` 11, `platform-setup` 357, `platform-ui-preview` 154
  (rollback: ui-preview 153, platform-setup 355 (or 356 to undo only PR 654), terminal-assets 10; modules ConfigMap
  b6f39d532b2b kept). Signed-in check on odoo18ee-test: version select, upgrade targets and backup line work; the rehearsal
  form appears only after a Development branch on the target version passes checks. A real rehearsal is not tested yet.

## Deployed and live-tested: requirements.txt fixes — `platform-setup` 354 and 355, `hmlab-terminal-assets` 10, `platform-ui-preview` 153 (2026-12-01, owner approved)

- **PR #650** (`87618fa`): the workload admission policy (`templates/workload-policy.yaml`) now admits
  `registry.dev.odootec.com/project-deps/<project>@sha256:…` when `pythonDependencies` is enabled. Found in the first live
  test: the check Job was refused with "may only run allowed images" (422). Deployed as `platform-setup` 353 → **354**.
- **PR #652** (`3ee5acf`): Logs → pip.log for Development branches (it reads the branch's latest Development build, with
  or without a running instance). Deployed 15:43–15:45 UTC: `hmlab-terminal-assets` 9 → **10** (modules ConfigMap
  `b6f39d532b2b`), `platform-setup` 354 → **355** (smoke hook passed), `platform-ui-preview` 152 → **153** (210 UI
  tests; `/projects` serves `index-k5A9PNC0.js`). Portal pages 200, `/login` 303.
- **Live test on `build-e2e-test`** (file: `xlsxwriter==3.2.0`, then also `tabulate==0.9.0`):
  - Development branches (deleted afterwards): the first install took 5–9 s, and a second build with the same file
    reused the image (0 s). The instance runs on `project-deps/build-e2e-test@sha256:…`, imports work, and pip.log and
    the Full log `[pip / requirements.txt]` section show pip's output. Removing the file puts the branch back on
    `odoo-platform@sha256:b88cd281…`. The checks take 2.5–3 min with or without the file.
  - STG-1 (15:52–15:53 UTC) and PRD (15:54–15:55 UTC, the backup gate ran): the image was reused, the rollouts took about
    1 min with no downtime, the `hmlab.io/base-image` annotation stayed on the platform image, both imports worked, and
    pip.log showed the packages. The file was then removed from PRD and STG-1, and both are back on the platform
    image. STG-2 was untouched. Each branch has 2 test commits (add, then remove).
  - Limit: on a Development branch the Logs tab opens only while its instance runs; the build's Full log always has
    the pip section.
- **Rollback:** `helm rollback platform-ui-preview 152`, then `helm rollback platform-setup 354` (or 353 to drop
  #650 as well), then `helm rollback hmlab-terminal-assets 9`, all `-n hmlab-platform`.
- **PR #654** (`75867ae`, deployed by the per-branch versions thread in `platform-setup` 357 with #653/#655): Odoo 18 and older
  Development builds no longer pass `--with-demo`. Retest on `odoo18ee-test` branch `dev-demo18` (demo data on, same
  requirements.txt, cached image): checks passed, instance ready 16:53:34 with `base`/`web` demo data and both imports;
  branch deleted, instance removed 16:54:22. Rollback: `helm rollback platform-setup 356 -n hmlab-platform` (without 654).

## Deployed: Python requirements.txt installs (Odoo.sh style) — `hmlab-registry` 8, `platform-setup` 353, `platform-ui-preview` 152 (2026-12-01, owner approved)

- **What:** PR #648 (`fa5040e`, `docs/PYTHON-REQUIREMENTS.md`): a branch's `requirements.txt` is installed as one
  layer on the project's Odoo image, built in namespace `hmlab-python-deps`, where pip reaches only the PyPI proxy.
- **Registry account (14:58 UTC):** user `hmlab-deps` added to `hmlab-platform/hmlab-registry-auth`: its line appended
  to `htpasswd` and alone in the new key `deps-push-htpasswd`; other keys unchanged. Hash is bcrypt (`$2y$`, cost 05,
  like the existing lines; the registry does not accept apr1). The password exists only in Secret
  `hmlab-python-deps/hmlab-python-deps-push`. The Secret as it was before is in `~/.hmlab/deploy-648/` on k8s-cp01 (0600).
- **Deploy (from k8s-cp01, `git archive fa5040e` in `~/deploy-648-fa5040e`, each guarded on the previous revision,
  server dry-run diff showed only the intended changes):**
  - `hmlab-registry` 7 → **8** (`--reset-then-reuse-values -f providers/hmlab/registry/values-hmlab.yaml --wait
    --rollback-on-failure`, 14:59:15 UTC). It adds the `/v2/project-deps/` nginx location and the ingress rule from `hmlab-python-deps`.
  - `platform-setup` 352 → **353** (`--reset-then-reuse-values -f environments/hmlab/values-hmlab-smoke.yaml` plus a
    values file holding only `github.provisioning.pythonDependencies` from `values-hmlab-github.yaml`, so the installed
    GitHub values stay as they were; `--wait --timeout 5m --rollback-on-failure`, 15:00:28–15:02:11, smoke hook passed).
    It creates namespace `hmlab-python-deps` (PSA restricted), the `pypi-proxy` Deployment and Service, the NetworkPolicies,
    the Role and RoleBinding, and the `python-deps-publisher` ConfigMap.
  - Secrets created by hand in `hmlab-python-deps`: `hmlab-python-deps-push` (`username`, `password`) and a copy of
    `hmlab-registry-pull` from `hmlab-projects`.
  - `platform-ui-preview` 151 → **152** (`VITE_UI_DESIGN=sh npm run package` on k8s-cp01; 210 tests passed;
    314,485 bytes; `--reuse-values --wait --rollback-on-failure`, 15:03:24). `hmlab-terminal-assets` 9 (modules digest
    `86a12510767f` unchanged) and `ui-classic` 1 were not changed.
- **Checked:** through `registry.dev.odootec.com`, `hmlab-deps` gets 202 when starting an upload to
  `project-deps/test` and 401 on `odoo-platform`. A `..%2F` path is redirected by the gateway to `odoo-platform`,
  then refused with 401. Anonymous and `hmlab-pull` uploads get 401. `hmlab-build` still starts uploads to
  `odoo-platform` (202), and pulls with `hmlab-pull` still return 200. All test upload sessions were cancelled
  (DELETE 204), except the first `project-deps/test` session, which the registry's upload purge removes. `pypi-proxy`
  1/1 Ready. The portal pod restarted once; `/healthz` 200, `/projects` 200, `/infrastructure` 200, `/ui-preview/` 200,
  `/ui-classic/` 200 and `/login` 303. `/projects` serves `index-B1t-a-Z0.js`. A throwaway restricted pod labelled
  `hmlab.io/python-deps-builder=true` got 200 from `http://pypi-proxy:8080/simple/requests/` (244 links), and its
  direct request to pypi.org was blocked. The pod was deleted.
- **Live test:** done the same day; see the entry above.
- **Rollback:** `helm rollback platform-ui-preview 151 -n hmlab-platform`, then `helm rollback platform-setup 352 -n
  hmlab-platform`, then `helm rollback hmlab-registry 7 -n hmlab-platform`. The namespace and its Secrets can stay.

## Deployed: Live Development instances (Odoo.sh style) — `platform-setup` 350, `platform-ui-preview` 149 (2026-12-01, owner approved)

- **What:** PR #643 (`c9cff46`): after a Development build's checks pass, the branch runs its own Odoo at
  `<project>-dev-<hash>.<baseDomain>` on a new database with demo data, with Connect, Logs and Shell
  (`docs/ENVIRONMENT-LIFECYCLE.md`). PostgreSQL runs inside the pod (no volume or backup). Running instances count
  toward the Development branch limit until the 3-day expiry and capacity admission land (step 3). Helm
  release-size budget is now 94% (owner's choice); move the largest portal modules out before step 3.
- **Deploy (from k8s-cp01, Kubernetes v1.37.2):** `platform-setup` 349 → **350** (`--reset-then-reuse-values -f
  environments/hmlab/values-hmlab-smoke.yaml --set github.provisioning.developmentInstances.enabled=true --wait
  --timeout 5m --rollback-on-failure`, 13:20:48–13:22:31 UTC, smoke passed first time), then `platform-ui-preview`
  148 → **149** (shadcn package 312,325 bytes, `--reuse-values --rollback-on-failure`, 13:23:01–13:23:09).
  `ui-classic` 1 and `hmlab-terminal-assets` 7 unchanged.
- **Checked signed out:** `/projects`, `/infrastructure`, `/ui-preview/` return 200; portal pods Ready. No live
  Development build tested yet.
- **Rollback:** `helm rollback platform-ui-preview 148 -n hmlab-platform`, then `helm rollback platform-setup 349 -n hmlab-platform`.

## Deployed and tested: Change Production branch, phase 1 — `platform-setup` 349, `platform-ui-preview` 148 (2026-12-01, owner approved)

- **What:** PR #639 (`d8f374a`): Odoo.sh-style Production branch change that keeps Production data
  (`docs/PRODUCTION-BRANCH-CHANGE.md`). Mandatory 90-day `branch-change` backup; the old branch becomes Development.
  The Helm release-size budget is now 93% (owner's choice); the record is ~961 KB (91%). Follow-up: move the largest
  portal modules into their own release.
- **Deploy (from k8s-cp01):** `platform-setup` 348 → **349** (`--reset-then-reuse-values -f
  environments/hmlab/values-hmlab-smoke.yaml --wait --timeout 5m --rollback-on-failure`, 10:51:14–10:52:56 UTC, smoke
  passed), then `platform-ui-preview` 147 → **148** (`--reuse-values --rollback-on-failure`, 10:53:17–10:53:26).
  `hmlab-terminal-assets` stays 7.
- **Live tests on `build-e2e-test` (owner pressed Make Production; all passed, no `recovery_required`):**
  - Failing upgrade (`bc-test-failup`, post-migrate raises only on a non-neutralized database): check passed,
    `branch-change` backup taken, upgrade failed, restore 9 s, build `rolled_back`, record back to PRD, same data.
  - Older module (`bc-test-older`, `e2e_probe` 20.0.1.0.9 → 20.0.1.0.8): refused at the check in 33 s, no backup,
    maintenance or downtime.
  - There and back (PRD → `bc-test-1` → PRD): each ~1.5 min, a `branch-change` backup each way, Development checks
    queued for the old branch, same database uuid, data and address. Test branches deleted afterwards; Production is
    PRD `f75c490`, Odoo revision 37.
- **Notes:** the target needs passed Development checks, so the project's Development branch limit also limits which
  branches can be made Production (the old branch's checks after a change bypass the limit, by design). Deploying
  from the Mac needs its VPN off (it captured the 10.0.0.x routes twice).
- **Rollback:** `helm rollback platform-ui-preview 147 -n hmlab-platform`, then `helm rollback platform-setup 348 -n hmlab-platform`.

## Deployed: shadcn/ui on Create project, Infrastructure and Settings, wider content — `platform-ui-preview` 147 (2026-12-01, owner approved)

- **What:** PR #638 (`103f0e4`, only `apps/ui/src/sh/sh.css`) styles the Create project wizard, Infrastructure and Settings
  screens with shadcn/ui and widens the content area (cap 2200px, 12-24px side padding) in the shadcn build only.
  Package 308,976 bytes (cap 320 KiB).
- **Deploy:** `platform-ui-preview` 146 → **147** with `--reuse-values --rollback-on-failure`; no other release changed.
- **Checked signed out:** `/projects`, `/infrastructure`, `/ui-preview/` return 200 with the new bundle; `/ui-classic/` unchanged; `/login` 303.
  Signed-in screens are for the owner to confirm.
- **Rollback:** `helm rollback platform-ui-preview 146 -n hmlab-platform` (shadcn build of #635); 145 is the old classic design.

## Deployed: shadcn/ui is the live portal UI; old sign-in page retired — `platform-ui-preview` 146, `platform-setup` 348, `hmlab-terminal-assets` 7, new `ui-classic` 1 (2026-12-01, owner approved per step)

- **What:** PR #635 (`14f2149`, shadcn/ui build `VITE_UI_DESIGN=sh`) now serves `/projects` and `/infrastructure`;
  PR #636 (`3d686df`): `/` and `/login` answer 303 to `/projects`, and `login.html.gz` is gone from the portal and the
  page assets. The classic design stays reachable at `/ui-classic/` (release `ui-classic`, no data, `live` disabled).
- **Before:** `platform-ui-preview` 145, `platform-setup` 344, `hmlab-terminal-assets` 4. Workers 15–18 % CPU and
  33–43 % memory requested. Both UI packages built from `3d686df` on a case-sensitive disk image: classic
  283,387 bytes, shadcn 307,999 bytes (cap 320 KiB).
- **Deploy:** `ui-classic` installed with the `ui-sd` values and `--set basePath=/ui-classic` (rev 1, 08:36 UTC).
  `platform-ui-preview` 145 → **146** with `--reuse-values` (08:37), `live.enabled/serve` still true.
- **Incident, 08:39–08:45 UTC (`/login` and `/api` 503; `/projects` stayed up):** the first attempt upgraded
  `hmlab-terminal-assets` to 5 first, then `platform-setup` to 345. The smoke test failed only on "STG-1 can start"
  (409 *Staging changed while resuming. Retry.*; the same flaky check failed 342 on 2026-11-30). `--rollback-on-failure`
  put back the 344 code, which reads `login.html.gz` at startup and crash-looped against the new page assets.
  Restored by `helm rollback hmlab-terminal-assets 4` (→ 6) and `helm rollback platform-setup 344` (→ 347).
  STG-1 of `build-e2e-test` resumed and was left running.
- **Retry (owner chose the order):** `platform-setup` first, `--reuse-values --wait --timeout 5m --rollback-on-failure`
  → **348**, smoke test passed (the 3d686df portal runs with the old page assets, which are a superset). Then
  `hmlab-terminal-assets` → **7**, then `kubectl rollout restart deployment/platform-setup`.
- **After:** `/` and `/login` 303 → `/projects`; `/projects` shows the shadcn landing page with *Sign in with GitHub*;
  `/infrastructure` 200; `/ui-classic/` serves the classic bundle; `/ui-sd/`, `/ui-pb/`, `/ui-cc/`, `/ui-ss/`, `/ui-lp/` 200.
  Signed-in Projects home and project page left to the owner to confirm.
- **Lesson:** when a portal change removes a page file, upgrade `platform-setup` before `hmlab-terminal-assets` (not
  the usual assets-first order), and roll back in the reverse order: assets first, then the portal.
- **Rollback (`-n hmlab-platform`):** UI only `helm rollback platform-ui-preview 145`. Sign-in change:
  `helm rollback hmlab-terminal-assets 4` **first**, then `helm rollback platform-setup 344`. Remove the classic copy:
  `helm uninstall ui-classic`.

## Deployed: Capacity view — `platform-setup` 341, `platform-ui-preview` 143 (2026-11-30, owner approved)

- **What:** PR #624 (`0d7eb1e`): Infrastructure → Capacity (booked vs used per node and area, how many more of each
  environment kind fit now and if the largest node fails, and a calculator). `/api/infrastructure` gains `capacityPlan`.
- **Before:** live `platform-setup` 340 (#623) and `platform-ui-preview` 142; no active Job. The new render (installed
  values) differed from the live manifest only in `infrastructure.mjs.gz` and `checksum/app`; the UI render only in the
  asset bundle. UI packaged on a case-sensitive disk image (`npm ci --ignore-scripts && npm run package`: 200/200 tests,
  280,406 bytes).
- **Deploy:** `--reset-then-reuse-values`, guarded on the previous revision: `platform-setup` 340 → **341**
  (`--wait --timeout 5m --rollback-on-failure`, 16:25:49–16:27:31 UTC; post-upgrade smoke test Job completed),
  `platform-ui-preview` 142 → **143** (`--timeout 4m`, 16:28:22–16:28:31). `ui-cc/ui-pb/ui-ss/ui-sd/ui-lp` not touched.
- **After:** both manifests equal their renders (`--no-hooks`); portal pod 1/1, 0 restarts, clean log; `/healthz`,
  `/projects`, `/login`, `/infrastructure` 200. `/api/infrastructure` (owner session) 200, `errors: []`,
  `capacityPlan.complete: true` with nodes, kinds (projects, staging, saas, demos) and areas.
- **First live figures:** workers k8s-w01 / k8s-w02 each 20 cores and 46.9 GiB allocatable; booked 3.34 / 2.92 cores and
  19.6 / 14.5 GiB, used 0.29 / 0.38 cores and 4.2 / 6.6 GiB (k8s-cp01 not usable for environments). Alert totals:
  7.06 of 42 cores and 33.55 GiB booked. Per environment: Production and SaaS 0.25 cores · 1.5 GiB · 4 GiB disk,
  Staging 0.1 · 768 MiB · 4 GiB (7 of 12 exist), Demo 0.2 · 1.5 GiB · 2 GiB. Fit now / if the largest node fails:
  Production 30/19, Staging 5/38, SaaS 30/19, Demo 39/19.
- **Rollback:** `helm rollback platform-setup 340 -n hmlab-platform`, `helm rollback platform-ui-preview 142 -n hmlab-platform`.

## Post-deploy Projects smoke test live (2026-11-30, owner approved)

- **What:** every `platform-setup` deploy now runs a Helm post-upgrade hook Job (`platform-setup-smoke`) on the test
  project `build-e2e-test`: branches, build history, commit history of PRD and STG-1, and STG-1 can start (stopped
  first if running, then left as found). A failure fails the upgrade, so `--rollback-on-failure` rolls back, and
  `PortalSmokeTestFailed` (critical) e-mails the owner. See [PORTAL-SMOKE-TESTS.md](PORTAL-SMOKE-TESTS.md). PR #620.
- **Alert rule:** `providers/hmlab/manifests/monitoring/alerts.yaml` applied (PortalSmokeTestFailed added; KubeJobFailed
  skips `platform-setup-smoke`).
- **Deploy (owner approved):** `helm upgrade platform-setup apps/portal/chart --reset-then-reuse-values -f
  environments/hmlab/values-hmlab-smoke.yaml --wait --timeout 5m --rollback-on-failure`: 338 → **339**
  (14:29:38–14:31:21 UTC). Also shipped #618 (demo template pins follow the release image), merged earlier, not yet
  deployed until now. Later deploys keep the smoke test through `--reset-then-reuse-values`; use `--timeout 5m`.
- **First run (14:30:15–14:31:18 UTC): pass, 6 of 6.** Branches PRD, STG-1, STG-2, dev-feature, dev-s16, main; 50 builds;
  20 commits each on PRD and STG-1; STG-1 stopped, started in 56 s and left running as found (same image, revision
  93b4c60f, route back on the Odoo Deployment, `/web/login` 200). Portal 1/1, 0 restarts, `/healthz` and `/login` 200.
- **Rollback:** `helm rollback platform-setup 338 -n hmlab-platform`.

## Provisioning failure drill: three ordering bugs found and fixed (2026-11-30, owner approved)

Drill: a test order for the Construction package, then delete its first build pod mid-run and watch the managed SaaS
recovery (`saas-retry.mjs`: automatic retries after 5, 15 and 30 minutes). It found three bugs first; all are fixed
and deployed.

1. **Stale package pin (422).** The Construction pin stored image `1004c6dc…`; `platform-setup` 335/336 (2026-11-29)
   moved `20-enterprise` to `20868b29…`, so every Construction order got 422 "approved SaaS template is unavailable"
   from 2026-11-29 09:03 UTC. Owner re-pinned (same commit `dc82f991…`) at 08:49 UTC. **Fix #614** (owner decision):
   a pin follows its release's current image (`withCurrentImage`, used for new orders and Kit updates).
2. **The Store retried a refusal for hours.** `drill-1130` kept its old template and would have retried 60 times (about
   4–5 hours) and could not be deleted. **Fix #613:** a 422 on a new order is terminal with an admin alert naming the fix;
   failed requests without an instance can be deleted. Checked live: `drill-1130` failed on its next attempt after the
   deploy (09:30:31 UTC, attempt 17) and the alert was sent.
3. **An expired subscription blocked every new environment.** `gh-heshamadminstrator-project1` expired 2026-11-29
   19:53 UTC; its paused Staging (replicas 0, `hmlab.io/subscription-paused`) made admission refuse every new Production,
   Staging and SaaS order ("still starting or needs recovery"), and the managed tick logged only "provisioning will
   retry". **Fix #611:** paused or idle-stopped Staging no longer blocks; the tick logs the error.

Deploys (each owner approved, guarded on the previous revision, manifest equals render, health checks pass):
`platform-setup` 337 (#611, 09:08–09:09 UTC), `odootec-store` 85 (#613, image `85e5b498…`, 09:28–09:29),
`platform-setup` 338 (#614, 09:29–09:30). Rollback: `helm rollback platform-setup 337` / `336`, `helm rollback odootec-store 84`.

**Drill result (`drill-1130b`, order `3f989f1a…`, project `saas-3f989f1a6df14e74b986ca6ba`): pass.**

| UTC | Event |
| --- | --- |
| 08:51:46 | Order accepted by HMLAB; held in `queued` by bug 3 |
| 09:06:48 | 15-minute attempt limit: `failed`, `retryable` |
| 09:11:50 | Automatic retry 1 (on 337): capacity, repository and workload in 24 s |
| 09:13:04 | Drill: first build pod deleted |
| 09:13:42 | `failed`, `retryable` ("Build failed (BackoffLimitExceeded)"), no administrator needed |
| 09:29:06 | Automatic retry 2 |
| 09:33:12 | Portal `ready`; public `/web/login` 200 |
| 09:33:27 | Store `ready` |

Not checked: the customer page wording during the failure (the Store keeps the order in Provisioning while HMLAB
reports `retrying`). Cleanup: owner retires and deletes `drill-1130b` and deletes the failed `drill-1130` in Store Admin.
## Store database restore drill: passed (2026-11-30, owner approved)

- **Why:** the Store database has had WAL archiving and daily base backups since 2026-11-15, but no restore had been
  tried ([doc 15](handover/15-live-verification-2026-11-15.md)). The same CNPG and Barman procedure carries over to OCI.
- **Setup (08:30:56 UTC):** throwaway namespace `hmlab-store-restore-drill` (Pod Security `restricted`, default deny;
  egress only to DNS, the API server, RustFS `10.0.0.54:9000` and CNPG), a copy of the Store's own scoped RustFS key
  (`hmlab-odootec-store`), an ObjectStore **without** `retentionPolicy`, and a one-instance Cluster with
  `bootstrap.recovery` from `odootec-store-db` (base backup `20261130003000` plus WAL), 5 GiB on `hmlab-lvm`, no
  plugin, so it archived nothing. Manifest: `providers/hmlab/drills/store-restore-drill.yaml`.
- **Result:** healthy at **08:32:02 UTC, about 66 s** after the Cluster was created. Promoted to timeline 8. Row counts of
  all **12 tables equal** the live Store primary (counts only, no data read out). The live Store was not touched.
- **Cleanup (08:32:48–08:32:56):** namespace deleted with the key copy; the retained PV
  `pvc-9ffd1757-5e94-4199-b09b-a7644e061723` was set to `Delete`, and its logical volume is gone from both workers.
  As with any deleted `hmlab-lvm` volume, the freed extents are not zeroed (N15, deferred to OCI).

## Customer projects moved to the worker counter images (2026-11-29, owner approved)

- **Image (customer base kept):** `module_layer.py` appended today's `hmlab_shared_state` (`07da11e`: Connect fixes, the
  7-day session check, `worker_metrics.py`) to `odoo-platform@sha256:1004c6dce084…` → tag `20-ee-1004c6dc-workers-07da11e`,
  `odoo-platform@sha256:f42cf7c78a00282ea68fec4ad63bf11d2291720936416a9df0ff68968dfbb3e1`. Enterprise sources stay
  those of 2 November; the old module had the same manifest (`20.0.1.0.0`, no data files), so no database upgrade.
  Push credential from `hmlab-platform/hmlab-registry-build` in a 0600 scratch file, shredded. Not pinned: new projects
  keep the 25 November sources (`20868b29…`).
- **Test:** `images/odoo-enterprise/tests/connect-as/run.sh` (throwaway `hmlab-connect-as-test`, deleted): the new image
  ALL-PASSED (Connect as, refusals, 8-day sign-out, counter 2 HTTP / 1 cron / master / gevent); the old `1004c6dc`
  as a control failed (no Connect version 3).
- **Switched (10:46–10:49 UTC):** idle (no build lock, no active Job), then `kubectl set image deployment/<name>
  source=… odoo=…`, one at a time, Staging first, stopping on any failed check. Each Recreate rollout took 12–14 s.
  - `1004c6dc…` → `f42cf7c78a00…`: Staging `construction-saas-kit-stg-62c6021d77cd`,
    `gh-heshamadminstrator-project1-stg-62c6021d77cd`, `odootec-platform-project-1-stg-532eaabd9574`,
    `saas-42e63b8bfab7432e8c31c675f-stg-62c6021d77cd`; Production `construction-saas-kit`,
    `gh-heshamadminstrator-project1`, `odootec-platform-project-1`, `saas-42e63b8bfab7432e8c31c675f` (kfc),
    `saas-d3d213c289b6496297bd18dfc` (zara).
  - `gh-heshamoscp-project1` (20 Community) `c33c0afe1f42…` → `b88cd2813106…` (module layers only).
- **Checked:** each pod 1/1, 0 restarts, `/web/login` 200, `/hmlab/connect/version` `{"connect":3}`, session lifetime
  check present, no ERROR/Traceback in the log; every public `/web/login` 200 (including kfc and zara). Prometheus
  `odoo-workers` up for all 11; they run threaded, so each shows one `server` process (the Monitor's "Odoo" series).
  Still down, as expected: `hmlab-ee20-verify` and its 2 Staging (`odoo-enterprise`, no module) and
  `build-e2e-test`'s 2 Staging (next build).
- **Sessions:** `construction-saas-kit` held 16 stored sessions (Staging 3), all idle for more than 7 days; the new check
  signs those users out. Other environments had none that old.
- **Rollback:** set both containers of a Deployment back to `1004c6dce084…` (or `c33c0afe1f42…` for
  `gh-heshamoscp-project1`); the old images stay in the registry.

## Deployed: audit run 9 Odoo image pins — `platform-setup` 335 (2026-11-29)

- **What:** the five `odoo-platform` digests from #597 (`environments/hmlab/values-hmlab-platform-modules.yaml`), so new
  projects and SaaS subscriptions start on the images with the 7-day session check (and, on Odoo 10, the Connect checks).
- **Before (owner approved):** live 334 equalled a render of `main` (`ef785f4`) with the installed values; the installed
  `odooReleases` equalled the pin file before #597. The new render differed only in the five images in `github.json`
  and `checksum/app`. `scripts/portal-smoke-start.sh` passed; no active Job in `hmlab-platform` or `hmlab-projects`.
- **Deploy:** `helm upgrade platform-setup apps/portal/chart --reset-then-reuse-values -f
  environments/hmlab/values-hmlab-platform-modules.yaml --wait --timeout 5m --rollback-on-failure`, guarded on 334 →
  **335** (09:03:42–09:04:19 UTC).
- **After:** manifest equals the render; values differ only in the five images; installation ID kept; pod 1/1 with 0
  restarts and a clean log; `/app/github.json` lists the new digests; `/healthz`, `/projects`, `/api/projects` 200,
  `/github/login` 303. Rollback: `helm rollback platform-setup 334`.
- Existing environments keep their images (only `build-e2e-test` and `odoo10-test` were switched, see below).
  `demos-engine` and `platform-ui-preview` were not changed.

## Security audit run 10 (2026-11-29) — no findings; documentation only

- **Scope:** the four units the run 9 critic deferred, at `4b25ba7`: Odoo 10 pod entrypoint and addon packaging,
  the remaining HMLAB manifests and owner helpers (32 files), the CI VM cache-refresh units and 14 owner-run Envoy
  tools. Quick profile, source-only, 4 hunters and 1 critic; ledger (87 units) and findings validators pass.
- **Result:** no findings, nothing deferred by the critic. Summary and 19 hardening notes:
  [AUDIT-2026-11-29-RUN10.md](security/AUDIT-2026-11-29-RUN10.md). The most useful note: portal-created Odoo 10
  pods set `PASSWORD` but not `PGPASSWORD`, so `--db_password` stays in the process arguments (same container only).
- **Not reviewed:** `worker_metrics.py` and its NetworkPolicy (#596, built, not deployed); a candidate for a later run.
- No code, cluster or storage change was made.

## Odoo images rebuilt with the audit run 9 module changes (2026-11-29) — pushed, tested; 4 test environments switched

- **Change:** the Odoo 18/19 copy (`hmlab_shared_state_legacy/session_store.py`) now refuses sessions older than 7 days
  on read, like the Odoo 10 and 20 copies (#584). A source test in `test_connect_tickets.py` covers all three copies.
- **Build (owner approved):** `module_layer.py` appended one module layer to each pinned `odoo-platform` image (push
  credential from `hmlab-platform/hmlab-registry-build` in a 0600 scratch file, shredded). Each old layer was diffed with
  the repository first: only the session check changed (plus the two Odoo 10 Connect checks). Tags `<id>-audit-r9-20261129`:

  | Release | Previous | New `odoo-platform` digest |
  | --- | --- | --- |
  | `20-community` | `sha256:38ebaf648336…` | `sha256:32dbd23476d8a53822df40304813931125fdbcdb7d844e1658cdbdaee3ac1a4f` |
  | `18-enterprise` | `sha256:ff3bba9fe0c9…` | `sha256:bbbb00cbd3cd29509223e2b4d849200d2d41955646e6cc84090a3839be012967` |
  | `19-enterprise` | `sha256:0328a413480f…` | `sha256:2676f245aff14eed30c1aa186a000e0e943696639d88f102239049136ada4036` |
  | `20-enterprise` | `sha256:fb67e53f1d76…` | `sha256:1bf368cb567ff993be848184f2258e031e88704e2b1e0375cdddaf89ee6d1534` |
  | `10-enterprise` | `sha256:3c8526fab8d5…` | `sha256:e4302fd8357abbd818a10c9f8bf0d448dffc16d404e50b975e319124e8750966` |

- **Test (owner approved):** `images/odoo-enterprise/tests/connect-as/run.sh` in the throwaway namespace
  `hmlab-connect-as-test` (restricted Pod Security; deleted afterwards). New checks: a fresh session is kept, a session
  whose `updated_at` is 8 days old is signed out, and (Odoo 10, which now installs `auth_signup`) Connect as the sign-up
  template user is refused. **All 5 new images ALL-PASSED**; the old 20 Community image, run as a control, failed the
  8-day check as expected. On 18–20 the template user exists only with `portal`, which the harness does not install.
- **Not in this build:** root-owned `/etc/odoo/odoo.conf` and the `refresh_sources.py` symlink-chain check apply at the
  next full compose (Odoo 10) or Enterprise source refresh; a module layer does not rewrite those layers.
- **Pinned in this PR:** `environments/hmlab/values-hmlab-platform-modules.yaml`. **Not deployed:** a `platform-setup`
  upgrade with that file makes new projects and SaaS subscriptions use the new images.
- **Existing environments (each a restart, owner's call):** only `build-e2e-test` (PRD and 2 Staging, on `38ebaf648336`)
  and `odoo10-test` (`3c8526fab8d5`) run an image the new one directly replaces (module layer only, no module upgrade).
  The 10 environments on `odoo-platform@1004c6dce084` (older 20 Enterprise) never had the Connect module; moving them
  changes the Enterprise sources too. `odoo-enterprise` images (Demos, `hmlab-ee20-verify`) carry no module.
- **Switched (owner approved, 08:40–08:42 UTC):** idle (no active Job), then `kubectl set image deployment/<name>
  source=… odoo=…` (module layer only, no module upgrade): `build-e2e-test-odoo` and its Staging
  `-stg-62c6021d77cd-odoo` and `-stg-ec12e1cc1a2e-odoo` from `38ebaf648336` to `32dbd23476d8…`; `odoo10-test-odoo`
  from `3c8526fab8d5` to `e4302fd8357a…`. Each rolled out 1/1 with 0 restarts; `/web/login` 200,
  `/hmlab/connect/version` `{"connect":3}`, the new session check is in each pod's module, and no errors in the log. No
  stored session was older than 7 days, so nobody was signed out. Rollback: set both containers back to the old digest.
  `odoo10-test` holds about 21,000 session rows, all younger than 7 days (not investigated).
- **Built before #596:** these images do not contain `worker_metrics.py` (CPU by Odoo worker type, merged later the same
  day). Its step (2) appends the next module layer on top of these digests, which then carries both changes.

## Deployed: worker CPU images for every release — `platform-setup` 336 (2026-11-29, PR #600)

- **Deploy (owner approved):** live **335** (audit run 9 pins) equalled a render of `main` (`ef785f4`). After merging
  #600 (`a222d0d`, 16/16 CI) the render differed only in `github.json` (the five `odooReleases` images; no other
  release field) and `checksum/app`. Smoke start passed; no running Job. `--reset-then-reuse-values -f
  environments/hmlab/values-hmlab-platform-modules.yaml --wait --timeout 4m --rollback-on-failure`: 335 → **336**
  (09:06:33–09:07:10 UTC). Manifest equals render; values unchanged apart from the five images; installation ID kept;
  `/healthz` `/projects` `/api/projects` 200, `/github/login` 303, clean log. Rollback: `helm rollback platform-setup 335`.
  New projects and SaaS subscriptions now start on the counter images.
- **Test projects switched** (`kubectl set image … source=… odoo=…`, idle): `build-e2e-test-odoo` `363d3fba…` →
  `b88cd2813106…` (09:07:20–09:07:35), `odoo10-test-odoo` `e4302fd8357a…` → `236b1a65480a…` (09:07:35–09:07:51).
  Both `/web/login` 200 and `/hmlab/connect/version` 3, no errors. `build-e2e-test`: 2 HTTP, 1 cron, master, gevent;
  Prometheus target up. `odoo10-test` runs threaded: one `server` process (shown as Odoo). Rollback: set both containers
  back to the previous digest. `build-e2e-test`'s Staging environments follow on their next build.

### Build and test

- **Enhancement item 5 done** and removed from `docs/FUTURE-ENHANCEMENTS.md`. Decisions: counters in the platform module
  (not a separate cron container); threaded (non-prefork) environments show as one "Odoo" series (kind `server`);
  Odoo 10 supported.
- **Odoo 10:** `images/odoo-enterprise/odoo10/hmlab_shared_state/worker_metrics.py`, a Python 2.7/3 port (socket passed
  as the metrics process's stdin, `python -E -s`); the same unit tests run on it. Checked under Python 2.7 in
  `odoo10-test` (listener, 404, patches on Odoo 10's real server classes).
- **Images** (`module_layer.py` on the audit run 9 pins, tags `<id>-workers-b348a08`), pinned in
  `environments/hmlab/values-hmlab-platform-modules.yaml`:

  | Release | Base (audit run 9) | New |
  | --- | --- | --- |
  | `20-community` | `32dbd23476d8…` | `sha256:b88cd2813106b431de7569dcda132c5f6a49dad24de1fff48dd93c22f6134357` |
  | `18-enterprise` | `bbbb00cbd3cd…` | `sha256:87dabb9bba3e58bf7a1c11e700b3b5f1bcc651937505013051091af3cf66867a` |
  | `19-enterprise` | `2676f245aff1…` | `sha256:6f6967a12e84754a8461196d393888ca01f15cf712a0b9354883872f3ccdd31f` |
  | `20-enterprise` | `1bf368cb567f…` | `sha256:20868b29274f90ed0675d32373565e79373448202d5393481533814c5cf5ef55` |
  | `10-enterprise` | `e4302fd8357a…` | `sha256:236b1a65480a9fe182673a89239377d877222eb421b5f86957755c391031f6f5` |

- **Isolated test, all 5 ALL-PASSED** (`images/odoo-enterprise/tests/connect-as/run.sh`, now also `metrics.py` with
  `--workers=2 --max-cron-threads=1`; throwaway namespace `hmlab-connect-as-test`, deleted): Connect as checks as
  before; port 9469 free after the `--stop-after-init` runs; counter lists 2 HTTP, 1 cron, 1 master, 1 gevent;
  numbers only; `/`, `/web/login` 404 and POST 501 on 9469.
- **Not covered:** DigitalOcean has no project scrapes yet (no PostgreSQL or Envoy PodMonitors either); add an
  `odoo-worker-metrics` NetworkPolicy and PodMonitor (namespace `odoo-projects`, Prometheus in `monitoring`) with them.
  Customer projects moved later the same day (see the entry at the top).

## Deployed on `build-e2e-test`: CPU by Odoo worker type — `hmlab-terminal-assets` 4 (2026-11-29, PR #596)

- **Deploy (owner approved, test project only):** live 334 / 142 / terminal-assets 3 equalled renders of `0809bc7`;
  after merging #596 (`4b25ba7`, 16/16 CI) only `hmlab-terminal-assets-pages` `project-monitor.json.gz` changed
  (portal and UI renders unchanged, not upgraded). `hmlab-terminal-assets` 3 → **4** (08:39:17–08:39:19 UTC, guarded),
  values unchanged, manifest equals render; portal restarted 08:39:26–08:40:08, `/healthz` `/projects` `/api/projects`
  200, `/github/login` 303, clean log. Rollback: `helm rollback hmlab-terminal-assets 3` and restart the portal.
- **Monitoring:** `kubectl apply -f providers/hmlab/manifests/monitoring/odoo-worker-metrics.yaml` (NetworkPolicy
  `odoo-worker-metrics`, PodMonitor `odoo-workers`).
- **Image:** `module_layer.py` on `odoo-platform@sha256:38ebaf64…` → tag `20-community-workers-4b25ba7`,
  `odoo-platform@sha256:363d3fba4d21fc897efaf79df995ac972af234a10641f0bea4a095aaa3c40018` (module layer only).
  `build-e2e-test` PRD switched 08:44:25–08:44:40 (`kubectl set image … source=… odoo=…`) from
  `32dbd23476d8…3ac1a4f` (set by the owner at 08:40:56). Rollback: set both containers back to that digest.
  Staging environments follow on their next build; customer projects (`1004c6dc…`) unchanged.
- **Checked:** processes named `odoo-http` ×2, `odoo-cron`, `odoo-metrics`; `/metrics` lists http, cron, gevent and
  master; Odoo `/web/login` 200. Port 9469 refused from the portal pod (timeout), unreachable from outside;
  `/metrics` through the gateway 404. Prometheus target `odoo-workers` up for `build-e2e-test` (the other 16 Odoo pods
  are down targets until their images have the counter; no alert uses them). Chrome, Monitor → CPU: Odoo 1.3%,
  PostgreSQL 0.47%, Odoo HTTP workers 0.19%, Odoo cron workers 0%.
- **Open:** images for 18/19 (legacy module), Odoo 10 and customer projects; DigitalOcean manifests.

### Build notes

- **Why:** Monitor → CPU showed Odoo as one series (owner decision of 26 Nov left open: "a split needs per-worker
  counters inside Odoo"). Kubernetes measures the container; all workers share it and the same command line.
- **Design (owner chose a separate metrics port for security):** `hmlab_shared_state/worker_metrics.py` (Odoo 20 and the
  18/19 legacy module, byte-identical; Odoo 10 not yet). On import (server-wide `--load`) it names each worker process
  (`/proc/<pid>/comm` `odoo-http` / `odoo-cron`) and, only in the serving process (prefork master or threaded server,
  never `--stop-after-init`, shell or gevent), starts a fresh `python3 -I` process on port **9469** that answers only
  `GET /metrics`: `hmlab_odoo_process_cpu_seconds_total{kind,pid}`, `..._resident_memory_bytes{kind,pid}`,
  `hmlab_odoo_processes{kind}`. A worker's CPU includes its finished reports; the master's excludes its workers.
- **Security:** port 9469 is not routed by nginx, Envoy or the Service; NetworkPolicy `odoo-worker-metrics`
  (hmlab-projects) lets only Prometheus pods from hmlab-monitoring reach it. Output is numbers only: no database,
  sessions or environment variables are read, and command lines (which can hold the database password) are only
  checked for `gevent`, never output. Standard library only, no per-scrape log, 5 s client timeout, ~10 MB.
  `HMLAB_WORKER_METRICS_PORT=0` turns it off.
- **Monitor:** CPU targets are Odoo (the rest of the container, or all of Odoo without the counter), PostgreSQL,
  Odoo HTTP workers, Odoo cron workers; Odoo and PostgreSQL keep their colours. Queries checked on live Prometheus:
  without the counter they return the same Odoo value as today and empty worker series.
- **Checked:** `apps/portal/tests/test_worker_metrics.py` (fake /proc, the listener, the fresh process, install
  patches), `project-monitor.test.mjs`; the reader run read-only inside `build-e2e-test`'s Odoo 20 container found the
  master and gevent processes; `prctl` naming works there. `scripts/check.sh` passes.
- **To deploy (each step needs owner approval):** (1) `kubectl apply -f providers/hmlab/manifests/monitoring/odoo-worker-metrics.yaml`;
  (2) publish new `odoo-platform` images with `images/odoo-enterprise/module_layer.py` (20 from `hmlab_shared_state`,
  18/19 from `hmlab_shared_state_legacy`) and point the releases at them; Staging follows Production's image on its
  next build, Production needs a platform image update; (3) `project-monitor.json.gz` ships in the pages release:
  upgrade `hmlab-terminal-assets` then restart the portal; the UI demo change goes with `platform-ui-preview`.
  Then check on `build-e2e-test`: targets `odoo-workers` up, Monitor → CPU shows HTTP and cron workers.

## Deployed: Staging follows Production's Odoo platform image — `platform-setup` 334, `platform-ui-preview` 142 (2026-11-28)

- **Why:** the browser retest (R2) found STG-1 still on the pre-25 Nov `odoo-platform` image (no Connect module).
  Builds take the image from the environment's own Deployment, so Rebuild with fresh data and new pushes never moved
  it, and the Connect menu's "arrives with this environment's next deploy" was wrong. PRD was switched by hand on 25 Nov.
- **Change:** a Staging build reads Production's Deployment; when Production runs a different `@sha256` image, the
  checks and the rollout use it (`state.imageFrom` records the old one; `state.previous` keeps it for rollback).
  Production and Development builds are unchanged. The Connect menu note now says Staging gets the module with its
  next build once Production has it, and Production with a platform image update. Tests in `builds.test.mjs`.
- **Deploy (owner approved, PR #594 `7d88538`):** live 333 and UI 141 equalled renders of `main`; the new renders
  differed only in `builds.mjs.gz` + `checksum/app`, and in the UI bundle. Smoke start passed; no active build.
  `--reset-then-reuse-values --wait --timeout 4m --rollback-on-failure`: `platform-setup` 333 → **334**
  (18:32:51–18:33:38 UTC), `platform-ui-preview` 141 → **142** (18:33:56–18:34:04). Values unchanged; manifests equal
  renders; pod ready, clean log; `/healthz`, `/projects`, `/api/projects` 200, `/github/login` 303.
  Rollback: `helm rollback platform-setup 333`, `helm rollback platform-ui-preview 141`.
- **Retest (Chrome):** push `93b4c60` to STG-1 (18:34:25–18:35:23) checked and deployed on PRD's image (`…e9445a337457`,
  was `…2ba9c9e64a64`); `/hmlab/connect/version` 3; Connect as opened Samy Hanafy (uid 6, not admin) with the
  neutralized banner. STG-2 was already on PRD's image. Report Part 5 R2 updated.
## Browser retest after the security fixes: pass, one finding (2026-11-28, no deploy)

- **Run (owner-requested, Claude in Chrome, 17:59–18:21 UTC, portal 333 / UI 141):** pages and Monitor, landing page,
  Connect as (PRD and a new Staging), Shell hidden input, old backups (list, download, load into STG-1), Rebuild with
  fresh data, a push, Delete Staging from branch Settings with a backup and an uploaded import, STG-2 recreated, sign out
  and sign in. All pass. Results: `docs/testing/portal-browser-test-plan.md` and Part 5 of `docs/guides/test-report/`.
- **Finding (fixed in 334, see above):** a Staging keeps the `odoo-platform` image it was created with. STG-1 still runs the pre-25 Nov
  image (no Connect module), and neither Rebuild with fresh data nor a new push changes it (`builds.mjs` takes the image
  from the live Deployment). Its note "Connect as arrives with this environment's next deploy" is therefore wrong. New
  Staging (STG-48, STG-2) start on PRD's current image. Fix options: refresh the image on Staging rebuild, or change the note.
- **State left:** `build-e2e-test` has STG-1 (data = 28 Nov PRD daily, rebuilt) and STG-2 (recreated). STG-48 and its
  GitHub branch are deleted. One README commit `87006d0` added to STG-1 in the test repo.

## Docs: code diagrams in `docs/diagrams/` (2026-11-28) — documentation only, nothing deployed

Mermaid diagrams for the overall architecture, the portal, UI, Store, Demos and SFTP modules, and four
flows: SaaS or demo provisioning, platform push → CI → image → deploy, project push → build → rollout,
and Staging → Production promotion. There are also four offline interactive views made with Archify,
pinned at v3.3.2 (`a0199aa`). Every diagram has a Sources table, and the Archify views cite
`path:line` at `024b153`. See `docs/diagrams/README.md` for how to regenerate them. The active next
action below is unchanged.

## Audit run 9 hardening (2026-11-28) — merged in #584 (`c4ac657`); Demos deployed (`odootec-demos` 19)

Source changes from the run 9 hardening notes ([run 9](security/AUDIT-2026-11-28-RUN9.md)).
- **Deployed:** `odootec-demos` 19 with `odootec-demos@sha256:93238fd4…` from publish run 46173822051. Before: with the
  new image only the container images differ, no active Jobs, upgrade guarded on revision 18. After: manifest equals
  the render, values unchanged apart from `image`, pods on the new digest, `/` and `/api/session` return 200.
- **Pending (owner's call):** the next Odoo image build (Odoo 10 and Odoo 20 addon changes, root-owned `odoo.conf`,
  symlink check) and re-creating the CI runner VMs with their controllers.
- **Images:** `refresh_sources.py` refuses a symlink whose target walks through another symlink (closes the chained-link
  gap in the run 8 check). `compose.py` makes `/etc/odoo/odoo.conf` root-owned. Both apply at the next image compose.
- **Odoo 10 addon** (next Odoo 10 image): the session store refuses sessions older than 7 days on read; Connect also
  refuses archived users and the sign-up template user, as the newer copy does.
- **Newer addon** (`apps/portal/chart/modules/hmlab_shared_state`, Odoo 20): the same 7-day check on read. It is
  baked into the Odoo images by `module_layer.py` (the portal only ships the frozen v1 and v2 copies; the portal
  render equals the live manifest), so it applies at the next image build, not with a portal deploy. The Odoo 18/19
  copy (`hmlab_shared_state_legacy`) does not have the check yet.
- **CI runner** (applies when the VMs are re-rendered and the controllers reinstalled): the VM firewall also drops
  link-local and unique-local IPv6 except ICMPv6; the package cache keys on the raw request URI; the controller's
  GitHub token is an unredirected header. Dependabot now covers `pip`; `CODEOWNERS` names `.github/`, the runner and
  `scripts/ci` explicitly.
- **Demos:** sign-up takes a per-address advisory lock, so concurrent requests cannot pass the 3-mail cap together.
- **Not done:** an explicit Odoo 10 `admin_passwd` (a value in the image would be the same for every customer and
  readable from the image, and generating one per pod needs a writable config; the database manager stays disabled
  by `list_db` off and the `check_super` patch). Checksums for the runner's Python tool cache and GPG for Ubuntu's
  `SHA256SUMS` (no upstream checksum or keyring on the host). Proxmox-level firewall for the CI VMs, split
  controller tokens, removing the first-restore volume and the pilot objects (host or cluster changes, owner's call).

## Security audit run 9: run 8 deferred units and hardening revalidation (2026-11-28) — findings only

- Quick, source-only, at `024b153`: 6 hunters and 1 critic. Summary: [run 9](security/AUDIT-2026-11-28-RUN9.md); run
  files on `k8s-cp01` under `~/security-audit-skill/odootec-saas-platform/run-9`. Both validators pass.
- **No findings.** The Odoo 10 shared-state addon, the CI runner host and VM image, `scripts/ci`, the remaining HMLAB
  manifests, the owner-run tools and SQL files, and the DigitalOcean installer entry points hold. The run 8 hardening
  holds on re-hunt.
- **Hardening noted:** chained-symlink gap in the new `refresh_sources.py` check (owner-supplied source only),
  Odoo 10 session lifetime and master password, Proxmox-level firewall for the CI VMs, split controller tokens.
- **Deferred (critic):** Odoo 10 entrypoint packaging, about 23 HMLAB manifests and helpers, about 14 Envoy
  migration scripts, the CI VM cache-refresh units.

## Deployed: audit run 8 hardening — `odootec-store` 84, `odootec-demos` 18, `hmlab-sftp` 7 (2026-11-28)

Source changes from the run 8 hardening notes ([run 8](security/AUDIT-2026-11-28-RUN8.md)), merged in #581
(`1a9360a`). Images from publish run 46170832815 on `main` (the new digest check passed):
`odootec-store@sha256:c7b2eafb…`, `odootec-demos@sha256:8e834097…`, `hmlab-sftp-import@sha256:db436741…`.
- **Deploy checks:** with the old images, the new charts rendered the same as the live manifests; with the new images
  only the container images differ. No active Jobs. Each upgrade used `--reset-then-reuse-values --set image=…`,
  guarded on the previous revision (Store 83, Demos 17, SFTP 6). After: manifest equals the render, values unchanged
  apart from `image`, pods ready on the new digests, Store and Demos pages and `/api/session` return 200, SFTP
  endpoints on 2222 and 9443.
- The CI, script and installer changes need no deploy; the monthly claims cron picks up its new version from `main`.
- **CI:** the publish job has `if: github.ref == 'refs/heads/main'`, and fails when the pushed image has no digest from
  its own repository. A runner group is not available on a personal-account repository, so the run-id label and the
  main-only `registry-publish` environment remain the controls.
- **Images:** the Enterprise Dockerfile has no mutable `BASE_IMAGE` default (`build.py` passes a digest);
  `refresh_sources.py` refuses symlinks that leave the source tree; the Odoo 17/18 entrypoint quotes `DB_ARGS`.
- **Scripts:** more token shapes in `check-repository.py`; the monthly claims cron runs a private copy of the check and
  alerts when `git fetch` fails; the claims backup check quotes its arguments; the Envoy pilot test streams the repo
  copy of its ops script instead of a `/tmp` file.
- **Store:** invitation accept takes the `admin_team` lock, so a removal in progress is seen.
- **Demos:** a sign-up over the 3-mail cap updates the waiting requests' name and password instead of being dropped,
  so someone else's requests cannot lock the address owner out for the hour.
- **SFTP:** the chart accepts only well-formed IPv4 /16+ and global-unicast IPv6 /48+ sources (refuses
  `::ffff:0:0/96`, `::/80`); `disconnect()` schedules its destroy timer once.
- **DigitalOcean installer:** Terraform directory 0700 and tools run with umask 077; Helm rendering gets a scrubbed
  environment; a portal revision must be an ancestor of `origin/main`.
- **Not done (host or account settings, owner decisions):** pinning the runner and dind images (GitHub refuses
  outdated runners, so `latest` stays and is rebuilt daily), rootless dind, per-controller tokens, a registry login
  rate limit, per-project storage keys, removing the stale pilot manifests, and the remaining installer notes.

## Security audit run 8: CI, images, providers, scripts and fix revalidation (2026-11-28) — findings only

- Quick, source-only, at `7272252`: 6 hunters and 1 critic. Summary: [run 8](security/AUDIT-2026-11-28-RUN8.md); run
  files on `k8s-cp01` under `~/security-audit-skill/odootec-saas-platform/run-8`. Both validators pass.
- **Hold:** every run 5–7 fix (re-hunted), CI and publishing, image builds, HMLAB manifests and storage tools, owner
  scripts, the DigitalOcean installer.
- **Lead (`needs_validation`, DigitalOcean only):** the installer sets no client-address preservation (PROXY protocol)
  on the DigitalOcean load balancers. Validate on a throwaway test cluster before the move.
- **Rejected:** taking over the publish runner with a branch workflow. It needs write access, and the owner is the
  only collaborator (checked live). Hardening noted: a runner group limited to `main` plus a `main` guard.
- **Deferred to a next run (critic):** the Odoo 10 shared-state addon in customer pods, `scripts/ci`, the CI runner
  host install files, about 19 more HMLAB manifests, about 21 more scripts and SQL files, and 3 installer entry points.

## Deployed: audit hardening — `platform-setup` 333, `demos-engine` 31, `odootec-demos` 17 (2026-11-28)

- **Code (owner approved merge and deploy):** PR #578 (`98e2bf9`), the optional hardening from audit run 7:
  Demos sends at most 3 sign-up confirmation mails per address per hour; the portal refuses control characters and
  line breaks in a managed subscription's company name; the SFTP chart refuses source networks wider than IPv4 /16 or
  IPv6 /48 (the live `hmlab-sftp` values render unchanged, so no gateway deploy); the Demos Engine uses
  `scopedJobDatabaseEgress: true`.
- **Portal 332 → 333** (16:42:40–16:43:27 UTC): the render diff was `managed-saas.mjs.gz` and `checksum/app` only;
  smoke start passed (and left nothing running); no active Job. Values are unchanged and the manifest equals the
  render. `/healthz` 200, `/projects` 200, `/github/login` 303, `/api/projects` 200. Rollback: `helm rollback
  platform-setup 332`.
- **Demos Engine 30 → 31** (16:44:00–16:44:36 UTC): `--reset-then-reuse-values --set
  github.provisioning.scopedJobDatabaseEgress=true`. No demo Job or build pod was running. The render diff was
  `github.json`, `managed-saas.mjs.gz`, the checksum and `project-build-isolation`, which now allows build pods DNS only.
  Each demo's own `-job-db` policy covers its database. The pod is ready with a clean log, and the 8 demo pods kept
  running. The setting is also recorded in `environments/hmlab-demos/engine.yaml`. Rollback: `helm rollback
  demos-engine 30`.
- **Demos 16 → 17** (16:45:57–16:46:13 UTC): image `sha256:02f8527c…` (publish run 46166559187); the diff was the image
  only. Pages 200, a clean log, and confirming a sign-up without the password is still refused. Rollback: `helm
  rollback odootec-demos 16`.

## Deployed: SFTP gateway `hmlab-sftp` 6 — silent connections cannot hold the client slots (2026-11-28)

- **Code (owner approved merge and deploy):** PR #573 (`cdb2770`) fixes the run 7 lead
  `sftp-gateway:preauth-ssh-clients-slot-held-after-half-close`. The gateway accepts TCP itself, destroys a socket
  that has not authenticated within 10 s, allows at most 4 pending logins per address (32 in total), destroys a
  disconnected client after 5 s, and its sweep survives a damaged `lease.json`.
- **Deploy:** image `sha256:def76130…` (publish run 46156562425). Live 5 equalled the render of the current chart with
  the installed values; the new render differed only in the image. `/staging` was empty (no upload in progress).
  `helm upgrade hmlab-sftp --reset-then-reuse-values --set image=… --wait --timeout 4m --rollback-on-failure`:
  5 → **6** (14:52:43–14:52:47 UTC). Values are unchanged and the manifest equals the render. The pod is ready, the
  SSH LoadBalancer kept its address, and the running `server.mjs` carries the fix. From the portal pod, with its pinned
  CA, `/healthz` returns `200 {"ready":true}`. The gateway image now comes from the registry, no longer the k8s-w02
  image cache. Rollback: `helm rollback hmlab-sftp 5`.

## Security audit run 7: SFTP gateway and run 5's deferred units (2026-11-28) — findings only, nothing changed

- Quick, source-only, at `6b7098b`: 5 hunters and 1 critic. Summary: [run 7](security/AUDIT-2026-11-28-SFTP-RUN7.md);
  run files on `k8s-cp01` under `~/security-audit-skill/odootec-saas-platform/run-7`. Both validators pass.
- **Hold:** the SFTP gateway (SSH auth, one-file append-only upload, internal API, portal client, chart exposure;
  the FortiGate keeps the source address, so per-upload IP lists work), the portal's handling of Store-supplied
  fields, Demos mail, limits and CSRF, and demo-instance network isolation.
- **Lead (`needs_validation`, low on HMLAB):** silent unauthenticated SSH connections can hold all 32 gateway slots,
  because the login deadline only half-closes the socket. Fix: `client.destroy()` plus a per-address cap (owner
  approval).

## Deployed: audit runs 5 and 6 fixes — `platform-setup` 332, `odootec-store` 83, `odootec-demos` 16, `demos-engine` 30 (2026-11-28)

- **Code (owner approved merge and deploy):** PRs #566 (managed SaaS owner-only for every change and plain Connect),
  #567 (sign-up confirmation needs the chosen password, Store and Demos), #568 (removing a Store administrator
  revokes their pending invitations), #569 (Settings > Delete Staging removes that Staging's backups). All six
  run 5 and 6 leads are closed in code.
- **Portal:** live 330 equalled the render of `475cdfd`. 331 (`cb5587b`, #566) and 332 (`c6de0e1`, #569) each
  differed only in `github.mjs.gz` and `checksum/app`. Smoke start passed for each, and no Job was active.
  `helm upgrade platform-setup --reset-then-reuse-values --wait --timeout 4m --rollback-on-failure`: 330 → 331
  (13:38:52–13:39:39 UTC), 331 → **332** (13:41:46–13:42:32). Values are unchanged and the manifest equals the
  render. The pod is ready with 0 restarts and a clean log. `/healthz` 200, `/projects` 200, `/github/login` 303,
  `/api/projects` 200. The live ConfigMap carries both changes. Rollback: `helm rollback platform-setup 330`.
- **Demos:** image `sha256:1ce07d39…` (publish run 46150153343, `78572bb`). Live 15 equalled the render of
  `475cdfd`, and the new render differed only in the image on web and worker. `--reset-then-reuse-values
  --set image=…`: 15 → **16** (13:40:41–13:40:59). Pages 200, and the live confirm call without a password returns
  "Enter the password you chose…". Rollback: `helm rollback odootec-demos 15`.
- **Store:** image `sha256:53723899…` (publish run 46150160495, `cb5587b`, includes #567 and #568). Live 82
  equalled the render of `475cdfd`, and the diff was only the image on web and worker. 82 → **83**
  (13:43:17–13:43:30). `/`, `/sign-in`, `/account` 200, a clean log, and the live confirm call asks for the
  password. Rollback: `helm rollback odootec-store 82`.
- **Demos Engine (same session, owner approved):** `demos-engine` 29 (2026-11-25 code) → **30** (`c6de0e1`,
  13:47:25–13:48:10 UTC). The render diff against live: app modules (all changes since 11-25, including #566 and #569),
  infrastructure-reader ClusterRole (+ read `local.openebs.io` lvmnodes/lvmvolumes), the demo gateway nginx conf
  (+ `/xmlrpc/(2/)?db` 404), storage-metrics queries (sizes only), and the `/app` projected volume. Before:
  `scripts/session-revocations.psql` and `scripts/audit-log.psql` applied on `demos-engine-catalog-2` (primary,
  database `platform`) at 13:46 UTC, with the same grants as on the platform catalog. `demos-terminal-assets` 1 → **2**
  (adds only `hmlab-terminal-assets-pages`). Smoke start passed with the engine values, and no Job was active. After:
  values are unchanged and the manifest equals the render. The pod is ready with a clean log (no revocation-store
  errors), the 8 demo pods kept running, and the Demos web and worker logs are clean. The live code carries both
  fixes. Demos created before today keep their old gateway conf until they are recreated (defence in depth only;
  Odoo 20 has no database RPC). Rollback: `helm rollback demos-engine 29` (the two new tables are harmless to old
  code).
- **Owner checks still open:** were there non-owner grants on managed SaaS records? Those accounts can now only read.
  Are there orphaned `*-stg-<12 hex>/` backup folders from earlier Delete Staging? They need a one-off cleanup
  decision. Are there pending Store invitations from removed administrators? They are refused now (inviter re-check).
- **Small bug found and fixed (PR #571):** `scripts/portal-smoke-start.sh` left its test portal listening on
  18090/18091 after it exited (`$pid` was the `( … ) &` subshell, so the trap killed it but not its `node` child), so
  a second run failed with `EADDRINUSE`. The subshell now `exec`s node.

## Security audit runs 5 (Store and Demos) and 6 (portal revalidation), 2026-11-28 — findings only, nothing changed

- **Method:** Cloudflare `security-audit` skill, quick, source-only, at `main` `475cdfd`. Run 5: 12 hunters + 1
  critic; run 6: 4 hunters + 1 critic. Summaries: [run 5](security/AUDIT-2026-11-28-STORE-RUN5.md),
  [run 6](security/AUDIT-2026-11-28-PORTAL-RUN6.md). Run files on `k8s-cp01` under
  `~/security-audit-skill/odootec-saas-platform/run-5` and `run-6`, both validators pass. No code, cluster or
  storage was changed. A read-only Store database count was refused by the host's permission policy, so the live
  facts are owner checks.
- **Run 5 leads (`needs_validation`):** removed Store administrators' pending invitations still create
  administrators. Store and Demos sign-up keep the requester's password, so a mailbox owner who opens an
  unrequested verify mail gets an account whose password someone else knows (pre-hijack). Rejected: control
  characters in the company name in the alert mail; Demos quota not counting `removing` demos.
- **Run 6:** all run 4 fixes (330) hold. Leads: managed-SaaS owner-only is a 7-path allowlist that misses plain
  Connect (it opens the tenant's Odoo administrator), collaborator writes, and the cron, code and Staging routes.
  Settings > Delete Staging does not remove that Staging's backups.
- **Fix plan (owner approval per step):** see each summary. In short: revoke a removed admin's invitations and
  re-check the inviter on accept; take the password at verification instead of sign-up; one owner-only guard for
  every mutating route and `/github/connect` on `saasOrderId` records, plus no collaborator writes there;
  `removeExcept` on Delete Staging.

## Deployed: HSTS one year on the React UI releases (2026-11-28)

- **Problem:** `platform-ui-preview`, `ui-cc`, `ui-pb` and `ui-ss` were installed with `gateway.hsts: max-age=300`, so
  `/projects`, `/ui-preview/`, `/ui-cc/`, `/ui-pb/` and `/ui-ss/` sent a 5-minute HSTS header. Report v1.3 (4.1)
  and the landing page promise one year. Browsers keep the latest header for a host, so this weakened the whole
  portal host. The claim check looked only at `/login` (one year, from `platform-setup`).
- **Code (PR #560, `992aa70`, owner approved):** the UI chart refuses `gateway.hsts` shorter than one year;
  `apps/ui/environments/hmlab-live.yaml` records `max-age=31536000`; `scripts/report-claims-check.sh` 4.1 also checks
  the five React pages. Before the fix it failed on all five (23/24).
- **Deploy (values only):** each chart was packaged with the assets from its live ConfigMap. With the installed values
  each render equalled `helm get manifest`; the new render changed only the HTTPRoute HSTS line. Upgraded with
  `--reset-then-reuse-values --set gateway.hsts=max-age=31536000 --wait --rollback-on-failure` (11:56:14–11:56:23
  UTC): `platform-ui-preview` 140 → **141**, `ui-cc`, `ui-pb`, `ui-ss` 3 → **4**. Each manifest equals its planned
  render. All other values are unchanged, and no pod restarted.
- **After:** all five React pages, `/login` and `/github/login` send `max-age=31536000`; `report-claims-check.sh` **24/24**.
  Rollback (restores 300): `helm rollback platform-ui-preview 140`, `helm rollback ui-cc 3` (likewise `ui-pb`, `ui-ss`).
  The chart now refuses the old value on a fresh render, so a rollback is only for an emergency.

## Deployed: `platform-ui-preview` 140 — landing page features and Security section (2026-11-28)

- **From `main` `8fe482c` (PR #558, owner approved merge and deploy).** The signed-out landing page now describes
  the current features (Development branches are checked, not live; neutralised Staging with Mails; merge and roll
  back; backups, restore and import; Logs, Monitor, Shell and Connect as; Admin/Developer roles and Audit Logs;
  Production sizing; managed subscriptions). It also has a new **Security** menu item and section. Every security
  statement maps to report v1.3; roadmap items appear only in a "Planned" note. The owner confirmed the extra line
  "claims re-checked against the live platform every month" (backed by `scripts/report-claims-check.sh`).
  `apps/ui/tests/landing.test.mjs` guards the claims and forbids internal names, addresses and versions.
- **Deploy:** before, live 139 equalled the render of `ef577a1` (only Helm's blank lines differ) and no UI change had
  reached `main` since. The upgrade used `--reset-then-reuse-values --wait --rollback-on-failure`, 139 → **140**
  (11:46:53–11:47:02 UTC). Values are unchanged, live 140 equals the render of `8fe482c`, and only the UI bundle
  changed (277,825 → 281,216 bytes, under the 280 KiB budget). Portal `/projects` 200, `/github/login` 303,
  `/ui-preview/` 200. Checked live: the menu shows Features, How it works, Security and FAQ, and Security scrolls to
  the section. Rollback: `helm rollback platform-ui-preview 139 -n hmlab-platform`.
- **Found after the deploy:** the React routes sent HSTS `max-age=300`, not one year. Fixed the same day; see the
  section above.

## Orphaned import archives of 6 deleted environments deleted (2026-11-28, owner-approved)

- On the owner's decision, the current objects under `portal-project-backups-imports/<env>/` for 6 environments that no
  longer exist (5 retired `saas-*` subscriptions, whose restores use their final backups, and one deleted customer
  project) were deleted with the portal's own credential from inside the portal pod: 34 objects (22 archives and
  their reports). Checked first: no running environment and no import record for any of them. Afterwards only the
  import folders of 6 live environments remain. As with the backups, the old object versions stay until purged with
  the storage admin key. New deletions sweep these folders themselves (330).

## Deployed: `platform-setup` 330 — audit run 4 fixes (2026-11-28)

- **From `main` `46a8e1b` (PR #562).** Before: live 329 equalled the render of `11bdb41`; terminal-assets unchanged
  (live equals render); smoke start passed; no active Jobs; the only Shell record since 11:00 was closed (14 s, internal
  test project). Values unchanged; live 330 equals the render of `main`; only `platform-setup-app` and the Deployment
  changed. After: all portal pages 200, `/github/login` 303; log clean; `scripts/report-claims-check.sh` 24/24.

## Audit run 4 fixes in code (2026-11-28, deployed in 330)

- Deleting an environment also removes its uploaded import archives (`<prefix>-imports/<env>/`); Delete Project
  waits for running imports and removes each Staging's backups, as Delete Staging does.
- The deleted-name guard matches only real Staging folders (`-stg-<12 hex>/`); its message says how to release a name.
- The password hash check reads over stdin (hash stays out of the exec request and API audit log).
- Infrastructure history pod and PVC patterns are anchored like Monitor's.
- The 6 orphaned import folders found live are not touched by this change (owner decision).
## Audit run 4 (2026-11-28, read-only)

- Every change since run 3 holds. One live-confirmed lead: uploaded import archives outlive Delete Project and
  Staging deletion (6 orphaned environment folders under the imports prefix, one a former customer project); not
  reachable through the portal. Summary and hardening list:
  [docs/security/AUDIT-2026-11-28-PORTAL-RUN4.md](security/AUDIT-2026-11-28-PORTAL-RUN4.md).
- **Next:** fix the import sweep and the top hardening items; owner decides on the 6 import folders.

## Orphaned backups of 8 deleted projects deleted (2026-11-28, owner-approved)

- On the owner's decision ("delete them now"), the current objects under `portal-project-backups/<name>/` for the 8
  deleted, claimable names were deleted with the portal's own credential from inside the portal pod: 92 objects (46
  backup archives and their metadata). Checked first: no catalog record and no running environment for any of them.
  Afterwards none of the 8 prefixes lists anything.
- **Not purged:** the bucket is versioned and object-locked, and the portal credential cannot list or delete object
  versions, so each delete left a delete marker; the old versions stay until purged with the storage admin key
  (offline) once their lock has expired, or by a bucket lifecycle rule.
- The 2 Staging folders of deleted projects (`hmlab-ee18-verify-stg-…`, `hmlab-project-test-stg-…`, 1 backup each)
  were deleted the same way afterwards, also owner-approved (4 objects; no record or environment referred to them).
- **Left:** only the 16 retired `saas-*` folders (names creators cannot use; retirement keeps final backups by design).

## Deployed: `hmlab-terminal-assets` 3 and `platform-setup` 329 — audit run 3 hardening (2026-11-28)

- **From `main` `11bdb41` (PR #555).** `hmlab-terminal-assets` 2 → 3: only `hmlab-terminal-assets-pages` changed (new
  Monitor patterns). `platform-setup` 328 → 329: before, live equalled the render of `0f5cb76`, smoke start passed, no
  Jobs or Shell sessions; values unchanged; live 329 equals the render of `main`; only `platform-setup-app` and the
  Deployment changed.
- **After:** `/healthz`, `/projects`, `/api/projects`, `/`, `/login`, `/infrastructure` 200, `/github/login` 303; the
  pod serves the new Monitor patterns; log clean; `scripts/report-claims-check.sh` 24/24.
- **CI note:** three jobs failed once at checkout (`shallow.lock` left on the self-hosted runner); a re-run passed.

## Audit run 3 hardening in code (2026-11-28, deployed in 329)

- **Shell:** `full()` counts lines still waiting for their echo, so one large paste cannot run past the record cap.
- **Tenant password reset:** when Odoo does not confirm, the stored hash is checked read-only first: applied, so keep
  it (200); not applied, so roll the Secret back; unknown, so no rollback and ask for another reset.
- **Monitor:** pod patterns are `<env>-odoo-[a-z0-9]+(-[a-z0-9]{5})?` (Deployment pod names, also truncated ones), so a
  project named `A-odoo-X` no longer shows in project `A`'s charts; all 18 live Odoo pods match only their own project.
- **Managed SaaS:** imports, SSH access, size, runtime and the project-scope Shell are owner-only, like backups.
- **Trials:** a free trial's Admin cannot change its size (409); the owner can.

## Deployed: `hmlab-terminal-assets` 2 and `platform-setup` 328 — portal release room (2026-11-28)

- **From `main` `0f5cb76` (PR #553).** `hmlab-terminal-assets` 1 → 2 first: no installed values; the only rendered
  difference was the new `hmlab-terminal-assets-pages` ConfigMap (the Shell ConfigMap unchanged); 5 files present.
- **`platform-setup` 327 → 328:** before, live equalled the render of `8a2f19b`, smoke start passed, no Jobs or
  Shell sessions. Values unchanged; live 328 equals the render of `main`; only `platform-setup-app` and the
  Deployment changed. After: `/healthz` 200, `/projects` 200, `/github/login` 303, `/api/projects` 200; `/`,
  `/login` and `/infrastructure` byte-identical to before; the pod's `/app` holds both ConfigMaps' files; log clean.
- **Demos Engine:** when it is upgraded, upgrade `demos-terminal-assets` (namespace `demos-engine`) first.

## Portal release room: static pages moved to the terminal-assets release (2026-11-28, deployed in 328)

- The portal release record was 943 684 of 943 718 bytes. The 5 static pages (`index.html`, `login.html`,
  `infrastructure.html`, `infrastructure-ui.js`, `project-monitor.json`, all precompressed) now ship in
  `apps/portal/terminal-chart` as ConfigMap `<terminal.configMap>-pages`; the portal mounts its app ConfigMap and
  that one through a projected volume at `/app`, so `server.mjs` is unchanged. Portal record 907 160 bytes (about
  36 KB free); terminal-assets 410 204 bytes. Rendered pages are byte-identical to the source.
- **Deploy order:** upgrade `hmlab-terminal-assets` first (adds the pages ConfigMap), then `platform-setup`.
  The Demos Engine and the DigitalOcean installer use the same naming (`<terminal release>-pages`), so they
  need only the same order. After a page-only change, restart the portal (it reads `index.html` at start).

## Deployed: `platform-setup` 326 and 327 — sign-in limit sync no longer re-patches (2026-11-28)

- **326 (PR #550, `de6986a`)** ignored `invert:false`, but the portal still logged "Sign-in limit applied to 16
  environment(s)": the API server also returns the policy with sorted keys. **327 (PR #551, `8a2f19b`)** compares a
  canonical form (sorted keys, `invert:false` dropped); its test uses the live shape and fails on the 326 code.
- Both deploys: live matched the previous `main` render, smoke start passed, no Jobs or Shell sessions, values
  unchanged, live equals the render of `main`, portal checks 200/200/303/200. After 327 the sync ran with no patch,
  and `scripts/report-claims-check.sh` passed 24/24.
- **Release budget:** was 943 684 of 943 718 bytes; room made in 328 (now 907 160, see above).

## Deployed: `platform-setup` 325 — deleted-name guard, backup record binding, audit purge (2026-11-28)

- **From `main` `4d7c80a` (PR #548)**, context `kubernetes-admin@kubernetes`. Before: live 324 equalled the render of
  `b1bc03a`; smoke start passed; no active Jobs or Shell sessions. Values unchanged; live 325 equals the render of
  `main`; changed objects: `platform-setup-app`, `project-backup-worker` and the Deployment.
- **After:** `/healthz` 200, `/projects` 200, `/github/login` 303, `/api/projects` 200; no errors. All 9 backup
  CronJobs carry `BACKUP_RECORD_UID`; the backup worker writes `recordUid`.
- **Noticed:** the sign-in limit sync re-patched all 16 policies on start and hourly (fixed in 327, see above).
- **Audit run 3 summary:** [docs/security/AUDIT-2026-11-28-PORTAL-RUN3.md](security/AUDIT-2026-11-28-PORTAL-RUN3.md).

## Audit run 3 finding: a deleted project's backups re-attached to a new project with the same name (2026-11-28, deployed in 325)

- **Finding (audit run 3, confirmed in source and by read-only live checks, not exploited):** Delete Project removes
  the catalog record but keeps the project's backups (`<prefix>/<name>/`) and audit rows, which are keyed only by the
  name. With self-service and customer repositories on, any GitHub account could create a project with a freed
  name and list, download or restore the old project's backups and read its audit rows. Live: 8 deleted
  non-SaaS names (one an old customer project) still had backups and no record; 16 deleted `saas-*` names cannot
  be chosen by creators.
- **Fix (PR):** project creation refuses a name that has stored backups (or Staging backups) but no record, before
  any trial or quota is used; Delete Project removes the project's audit rows; new backups carry the project's
  record uid (`recordUid`), and list, download and restore skip backups with another uid.
- **Owner decision taken:** the 8 orphaned folders were deleted on 2026-11-28 (see above). Release record budget: 943 288 of 943 718 bytes; the next portal feature needs room (split assets).

## Monthly report claim check (2026-11-28)

- `scripts/report-claims-monthly.sh` runs `scripts/report-claims-check.sh` from `origin/main` on the 1st of each
  month at 06:00 UTC (owner's crontab on `k8s-cp01`), logs to `~/report-claims/`, and on any FAIL posts
  `OdooTecReportClaimFailed` (warning) to Alertmanager, which e-mails the owner. Tested with a forced failure and
  `ALERT_DRY_RUN=1` (correct alert text, nothing posted). **Installed 2026-11-28:** owner's crontab on `k8s-cp01`
  (`0 6 1 * *`, the only entry; checkout `~/work/report-claims-main`). A run with cron's bare environment passed
  24/24 on `86bd338`. To stop it: `crontab -e` and delete the two `report-claims` lines.

## Backup object lock confirmed; claim check now automatic for it (2026-11-28, read-only)

- The portal's scoped backup credential is refused for bucket settings (`?object-lock`, `?versioning`: 403), as it
  should be. Read per archive instead (HEAD from inside the portal pod, nothing printed but lock headers): the three
  newest customer backup archives (written 2026-11-28 01:00 UTC) are `COMPLIANCE`, retained until 2026-12-12, i.e.
  14 days. Matches report v1.3.
- `scripts/report-claims-check.sh` now checks this itself (`scripts/report-claims-objectlock.mjs`):
  **24 passed, 0 failed, 0 manual**.

## Demos Engine environments: sign-in limit added by hand (2026-11-28, owner-approved)

- The Demos Engine (revision 29, old portal code) does not run the hourly sign-in limit sync, so its 2 Envoy-only
  environments in `demos-projects` had no limit. With the owner's approval, `kubectl patch` (merge) added the same
  `rateLimit` (POST sign-in paths, 120/min) to `saas-3ad9f98a…-odoo` and `saas-8fc72ff2…-odoo`; both Accepted. Undo:
  patch `{"spec":{"rateLimit":null}}`.
- New Demos environments will not get it until the Demos Engine is upgraded; `scripts/report-claims-check.sh` now
  checks every Envoy-only Odoo Deployment in any namespace (18 of 18 pass), so a new one without it shows as FAIL.

## Pentest P7 passed: a copied session cookie is refused after sign-out (2026-11-28)

- The owner signed in on their own browser, copied `__Host-hmlab_session`, and replayed it with `curl` against
  `/api/projects` (value read with `read -s`, never shown): before sign-out `{"administrator":true,"projects":10}`,
  after sign-out `{"administrator":false,"projects":0}`. CR1 holds live on `platform-setup` 324.
- Report v1.3 Section 6 now cites this live check next to the automated tests.

## Report claim check added; v1.3 claims pass (2026-11-28, read-only)

- `scripts/report-claims-check.sh` re-checks the customer report's testable claims against live HMLAB (see
  `docs/reports/infrastructure-security/README.md`). First run on `platform-setup` 324: **23 passed, 0 failed,
  1 manual** (backup object lock). Run it before each report version and monthly.
- Note: `demos-engine-catalog` and `odootec-demos-db` run 1 instance; the report's "core platform databases are
  replicated" holds for `platform-db` and `odootec-store-db`, which the check covers.

## Customer security report v1.3 (2026-11-28)

- `docs/reports/OdooTec-Infrastructure-Security-Overview.pdf` v1.3 (16 pages): 46 controls (adds server-side
  sign-out, owner-only operations on managed subscriptions, isolated build and maintenance jobs, source-code security
  review), 4 open items, 10 roadmap items (adds per-address sign-in throttling at the edge). Corrects the v1.2 sign-in
  throttling claim in Section 4.4 and updates Sections 5 and 6. No internal names in the text.
- The live browser check P7 (copied cookie refused after sign-out) is still the owner's to run; Section 6 cites
  automated tests for it.

## Deployed: `platform-setup` 324 — Envoy sign-in limit (2026-11-28)

- **From `main` `b1bc03a` (PR #539)**, context `kubernetes-admin@kubernetes`. Before: live 323 equalled the render of
  `86f871e`; smoke start passed; no active Jobs, no Shell sessions. `--reset-then-reuse-values`; values unchanged; live
  324 equals the render of `main`; only `platform-setup-app` and the Deployment changed.
- **After:** `/healthz` 200, `/projects` 200, `/github/login` 303, `/api/projects` 200. The portal logged "Sign-in limit
  applied to 16 environment(s)"; all 16 `-odoo` policies in the projects namespace carry 120/min and are Accepted.
  The 2 Demos Engine environments do not (old code).
- **Live check on `build-e2e-test`:** 125 sequential then 200 parallel sign-in POSTs: 160 of the parallel ones got 429
  once the bucket was spent; `GET /web/login` stayed 200.

## Odoo sign-in throttling was missing on Envoy-only environments; Envoy limit added (2026-11-28, deployed in 324)

- **Found while writing report v1.3:** report v1.2 says Odoo sign-ins are throttled per client address at each
  environment's gateway. That limit lives in the nginx gateway sidecar, and all 18 live Odoo Deployments run
  `envoy-only` (no sidecar, route straight to Odoo; no Envoy policy had a rate limit). Odoo's own per-address
  cooldown (5 failures, then 60 s) still applied. The 2026-11-23 pentest throttling check covered Store and Demos only.
- **Fix (owner's choice: per-environment cap):** each environment's `<project>-odoo` BackendTrafficPolicy gets an
  Envoy local rate limit: POSTs to `/web/login`, `/web/session/authenticate`, `/web/reset_password`, `/web/signup`
  (the nginx paths), 120 a minute per environment (`github.provisioning.proxy.envoySignInPerMinute`, 0 = off). Envoy
  Gateway 1.8's local limit cannot count per client address; that needs its global limit with Redis (planned with
  DigitalOcean). New environments get it at creation; the portal syncs existing ones 20 s after start, then hourly.
- **Tried on `build-e2e-test` only (internal), then removed:** policy Accepted; limit 20: 20 POSTs passed, then 429;
  page GETs and `/web/dataset/call_kw` not limited; `/web/session/authenticate` limited.
- **Demos Engine** (revision 29, old code) does not run the sync; its environments get it when it is upgraded.

## Deployed: `platform-setup` 323 — audit run 2 smaller hardening (2026-11-28)

- **From `main` `fa4328d` (PR #537)**, context `kubernetes-admin@kubernetes`. Before: live 322 equalled the render of
  `f80db19`; portal smoke start passed; no active Jobs. Two Shell records from 7 and 16 November were never marked
  closed (sessions cut by earlier portal restarts; at most 1 h long), so no Shell was open. `--reset-then-reuse-values`;
  values unchanged; live 323 equals the render of `main`; only `platform-setup-app` and the Deployment changed.
- **After:** `/healthz` 200, `/projects` 200, `/github/login` 303, `/api/projects` 200; no errors in the portal log.

## Audit run 2 smaller hardening (2026-11-28, deployed in 323)

- **SaaS backups:** list, download and create of a managed SaaS subscription's backups need the platform owner; a
  project Admin grant no longer reaches them.
- **Managed password reset** (Store) runs under the subscription lock.
- **Shell:** the session ends when its record reaches 500 lines or 64 KB, or when a record save fails (logged and
  written to the project Audit Logs).
- **Per-purpose keys:** assessed, not changed (needs a migration of webhook secrets, trial codes and markers); see the
  run 2 summary.

## Job database egress: already enforced on HMLAB (2026-11-28, read-only check, no change)

- The run 2 note "enable `scopedJobDatabaseEgress`" is already done on HMLAB: `true` since revision 167 and still on 322.
  Live policies: build Jobs reach DNS only; backup and import Jobs reach only their own environment's CNPG cluster on
  5432 (9 of 9 backup CronJob templates labelled, 14 `-job-db` policies, none missing). The DigitalOcean overlay does
  not set it yet (N9).

## Deployed: `platform-setup` 322 — audit run 2 hardening (2026-11-28)

- **From `main` `7021ee4` (PR #534)**, context `kubernetes-admin@kubernetes`. Before: live 321 equalled the render of
  `0eaf88c`; portal smoke start passed; no active Jobs or open Shells. `--reset-then-reuse-values`; installed values
  unchanged; live 322 equals the render of `main`; only `platform-setup-app` and the Deployment changed.
- **After:** `/healthz` 200, `/projects` 200, `/github/login` 303, `/api/projects` 200; no errors in the portal log.
- **Not yet checked in a browser:** Connect as on a v3 environment still opens the chosen user.

## Audit run 2 code hardening (2026-11-28, deployed in 322)

- **Staging resume:** `POST /api/staging-environment?action=resume` checks the session and project Admin itself, not only
  through the scoped gate (behaviour unchanged: Developers could never POST).
- **SaaS Kit updates:** in `promoting`, a subscription being retired or deleted gets `blocked` instead of a queued build,
  also when Production already had the commit. Retirement `prepare` refuses while an update is in flight or needs recovery.
- **Tenant password reset:** if Odoo is not updated, the Secret goes back to the previous `saas-password` (conditional on
  this reset's own `resourceVersion`), so the Store access link keeps the working password.
- **Connect as:** refused (409) unless the environment's module answers `/hmlab/connect/version` with 3; the v1 verifier
  ignores purpose and user and would have opened the administrator. Plain Connect is unchanged.
- **Tests:** webhook signature rejection (before any read or write), installation and repository-ID binding, branch
  deletion; plus tests for each change above.

## Portal security audit run 2 (Cloudflare skill, quick): nothing found (2026-11-28, no deploy)

- **Run (owner-approved, read-only):** 8 of run 1's deferred units at `58507b5`: operation-id endpoints, internal SaaS
  handlers, SaaS runtime Shell, creator/viewer/customer-GitHub routers, Odoo Connect, webhooks, chart RBAC and policies,
  backup/restore workers; plus revalidation of the PR #530 fixes. 14 of 19 agent runs. No confirmed finding and no
  lead needing validation; both fixes hold. Summary and hardening list:
  [docs/security/AUDIT-2026-11-28-PORTAL-RUN2.md](security/AUDIT-2026-11-28-PORTAL-RUN2.md).
- **Next:** hardening items from that list; a run 3 for the 14 deferred units if wanted.

## Audit hardening: owner id checked, DigitalOcean Job egress excludes private ranges (2026-11-28, no deploy)

- **`github.ownerId`:** already set on HMLAB `platform-setup` and `demos-engine` (`12446144`). The DigitalOcean overlay's
  `"0"` is refused at startup until the installer's private values supply it.
- **Job egress:** HMLAB pins `backups.allowedCIDR: 10.0.0.54/32`. New chart value `backups.egressExcept` (used only when
  `allowedCIDR` is unset); the DigitalOcean overlay excludes `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`,
  `100.64.0.0/10` and `169.254.0.0/16` from backup, build-snapshot and import Job egress. `scripts/check.sh` asserts it.
  HMLAB's render is unchanged (live 321 equals the new render), so no HMLAB deploy is needed.
- **Demo engine:** still on the 2026-11-25 portal code (revision 29) with the Shell disabled, so the Shell recorder fix has
  no effect there today. Bringing it to current `main` changes builds, gateways, catalog and RBAC too: a separate,
  owner-approved deploy. If it is upgraded, apply `scripts/session-revocations.psql` to its catalog first or it logs
  revocation-store errors every 15 s.

## Portal security audit (Cloudflare `security-audit` skill, quick scoped run) and two fixes (2026-11-28, deployed in 321)

- **Audit (owner-approved, read-only, no code executed):** Cloudflare's `security-audit` skill (commit `c1c8a8c`),
  `quick` profile scoped to the Projects Portal at `a0f6285`; 15 of 16 agent runs (Sonnet hunters, Opus
  verifiers). No confirmed vulnerability; 2 leads needing validation, 1 rejected; 13 units deferred to a later
  run. Summary: [docs/security/AUDIT-2026-11-28-PORTAL-QUICK.md](security/AUDIT-2026-11-28-PORTAL-QUICK.md).
  Full run files stay outside Git in `~/security-audit-skill/odootec-saas-platform/run-1/` on `k8s-cp01`.
- **Fix 1 (`access.build-retry-rebuild-cross-project-id`):** `/api/project-builds` refuses a request with more
  than one of `build`, `retry`, `rebuild` (400), so the authorized build id is the id acted on. Before, an Admin
  of one project could pair their own build id with another project's id to retry it or rebuild its Staging.
- **Fix 2 (`shell-input/line-cap-4096-silent-truncation-in-audit-record`):** a Shell line over 4,096
  characters is recorded as `~ … [line truncated]` instead of looking complete.
- **Checks:** `scripts/check.sh` 511 passed; smoke start passed on revision 320 values.
- **Deploy (owner approved):** PR #530 (`869b1e0`). Live 320 equalled a render of `a0f6285`; the 321 render differed
  only in `shell-input.mjs`, `github.mjs.gz` and `checksum/app`. Smoke start passed; no active Job; no open Shell.
  `helm upgrade platform-setup --reset-then-reuse-values --wait --timeout 4m --rollback-on-failure`, guarded on
  320 → **321** (02:58:38–02:59:24 UTC). Values unchanged, manifest equals render; pod ready, 0 restarts, no log
  errors; the pod's modules carry both fixes. `/healthz` 200, `/projects` 200, `/github/login` 303, `/api/projects`
  200; a signed-out POST with mixed build ids is refused (403). Sessions were kept (no sign-out this time).

## Deployed: `platform-setup` 320 — server-side sign-out, `__Host-` cookies, Shell hidden input (2026-11-28)

- **Deploy (owner approved):** PRs #527 + #528 (`03983c1`). Live 319 equalled a render of `86f794f` (semantic
  compare); the 320 render differed only in `project-catalog.mjs`, `project-shell.mjs`, `session-revocations.mjs`
  (new), `shell-input.mjs`, `github.mjs.gz`, `server.mjs.gz` and `checksum/app`. Smoke start passed; no active Job;
  no open Shell (two `connected` records from 11-07 and 11-16 are stale).
- **Table:** `scripts/session-revocations.psql` applied on `platform-db-2` (primary, database `platform`) at
  02:19 UTC; `portal_catalog_app` has SELECT, INSERT, UPDATE, DELETE; 0 rows.
- **Upgrade:** `helm upgrade platform-setup --reset-then-reuse-values --wait --timeout 4m --rollback-on-failure`,
  guarded on 319 → **320** (02:19:48–02:20:25 UTC). Values unchanged, manifest equals render; pod ready, 0 restarts,
  no errors in its log. `/healthz` 200, `/projects` 200, `/github/login` 303 setting `__Host-hmlab_oauth`
  (`Path=/; Secure; HttpOnly; SameSite=Lax`), `/api/projects` 200. Everyone was signed out once.
- **Not yet checked live (needs the owner signed in):** pentest P7 (copy the session cookie, sign out, replay:
  refused) and a Shell session showing `? [input not shown on screen; not recorded]` after a hidden prompt.
- **Old records cleaned (owner decision, 02:22 UTC):** the `input` field was removed from the 6 older Shell records
  (`kubectl patch --type=json` remove, contents never read); each now carries `inputRemoved` with the date and
  reason. All 16 records checked: 0 hold `input`. Copies remain in etcd snapshots and VM backups until those expire.
- **Still pending, owner:** change any password ever typed into the Shell.

## Shell records stored hidden-prompt input: fixed in code (2026-11-28, deployed in 320)

- **Finding (read-only HMLAB review, confirmed):** the live Shell on platform-setup revision 319
  (`shellEnabled: true`, code identical to `main`) recorded every keystroke into ConfigMaps
  `hmlab-projects/shell-*`, including answers at hidden password prompts, and never deleted them. 16 records
  (2026-11-07 to 2026-11-26), 6 with an `input` field (759 bytes); contents were not read. Readers: the
  portal account, cluster admins and cluster-wide operators (not tenant Odoo or database accounts); copies
  also sit in etcd snapshots and VM backups.
- **Code fix:** `shell-input.mjs` records a line only after the terminal echoed it, otherwise
  `? [input not shown on screen; not recorded]`; `project-shell.mjs` feeds it the shell output, deletes records
  older than 90 days, and the banner says hidden input is not recorded. See `docs/SHELL-AUDIT.md`.
- **Pending, owner:**
  1. Approve the deploy (guarded platform-setup upgrade; `scripts/portal-smoke-start.sh` passed on the installed values).
  2. Approve removing the `input` field from the 6 existing records, or deleting them. Older etcd snapshots and
     backups keep copies until they expire.
  3. Change any password ever typed into the Shell.

## Pentest CR1 and CR2 fixed in code: server-side sign-out, `__Host-` cookies (2026-11-28, deployed in 320)

- **CR1:** sign-out now records a per-person revocation time and the Projects portal refuses every older
  session of that person, so a copied cookie stops working (it also signs that person out in other
  browsers). Module `apps/portal/chart/app/session-revocations.mjs`; rows in
  `portal_catalog.session_revocations`, refreshed every 15 s, kept 8 hours. Without the table, sign-out
  revokes in memory only until the portal restarts.
- **CR2:** cookies renamed to `__Host-hmlab_session` and `__Host-hmlab_oauth`; sign-out also clears the old names.
- **Deploy (separate, owner-approved):** apply `scripts/session-revocations.psql` to the `platform`
  database first, then the usual guarded platform-setup upgrade (`scripts/portal-smoke-start.sh` passed on
  the installed values of revision 319). **Everyone is signed out once.** Afterwards rerun pentest checks
  P7 and P8a in `docs/security/pentest/CHECKLIST.md`.
- The old `scripts/envoy-*.mjs` helpers already build sessions the pre-M4 way (refused since M4) and were not changed.

## Browser test 4.7 (Staging lifecycle): pass; STG-2 deleted (2026-11-28, no deploy)

- **Owner-approved:** STG-2 of `build-e2e-test` was deleted to free a Staging slot (the project limit is 2). The project
  now has STG-1 only; recreate STG-2 from Production if a later test needs two Staging branches.
- **Run (Claude in Chrome):** created `STG-47` from PRD (built 01:34:51–01:36:20 UTC, data equal to PRD, neutralized,
  own URL), added a manual backup, then deleted it. In 55 s the GitHub branch, all 40 cluster objects, the CNPG
  database, 2 PVs, the backup ZIP/JSON in `portal-project-backups/` and the build records were gone; URL 404.
- Results in `docs/testing/portal-browser-test-plan.md` and the combined report `docs/guides/test-report/` (rebuild
  with `python3 docs/guides/test-report/build_report.py out.pdf`). Remaining in the plan: section 8 (roles).

## NVMe pool `nvme-fast` on hmlab2: mirrors, replication to hmlab, firmware 5B2QGXA7 done (2026-11-27)

Details: [doc 17](handover/17-nvme-card-maintenance.md#protection-work-2026-11-27-evening).

- **Pool:** the 4×2 TB Samsung 980 PRO card was installed and first built as a stripe, then
  converted online to **two mirrors** (17:32–17:35 UTC); 3.43 TB usable. The resilver reported 7
  errors; an immediate scrub found **0**, so the counters were cleared.
- **On it:** VMs 202 and 203 (both disks each, so all CNPG, Odoo and registry PVs), 210 and 211.
  VM 201 stays on `local-lvm`, VM 204 on `hmlab-16tb`.
- **Replication:** `pve-zsync` sends VMs 202 and 203 every 15 minutes to `hmlab:replica/hmpve`
  (BX500 ZFS pool, 24 hours of snapshots). No guest involvement.
- **Two outages 16:52–17:07 and 17:08–17:17 UTC:** a Proxmox Backup Server attempt froze
  `k8s-w01` through the guest agent's `fs-freeze`, and each was cleared by resetting VM 202. PBS is
  removed. **Guest freeze is now off** (`agent: 1,freeze-fs=0`; `freeze-fs-on-backup` is ignored on
  PVE 9.2).
- **hmlab:** the stale copies of VMs 201–204 were destroyed. Template 9000 is saved in
  `/var/lib/vz/dump`.
- **Firmware done 19:50–20:10 EET (owner ran it early):** all four drives 3B2QGXA7 → **5B2QGXA7**,
  active since the 20:01 reboot ([run record](handover/17-nvme-card-maintenance.md#firmware-update-run-2026-11-27)).
  Every `onboot` VM autostarted, which **proves the `hmlab-16tb` boot-race drop-in**. Scrub 0
  errors; 23/23 CNPG healthy; portals and Store 200. Runbook step 3 corrected: install `unzip`,
  disable the storage before export, pause the `pve-zsync` cron, run the `fumagician` binary (not
  `fumagician.sh`). `unzip` stays installed on hmpve.
- **Fleecing leftovers removed** (owner approved): `vm-202-fleece-0/1` destroyed. Both `pve-zsync` jobs synced
  again at 18:15 UTC.
- **Old copies removed:** the stale `unused` disks of VMs 202 and 203 on `hmlab-16tb` (81 GB) and of VMs 210
  and 211 on `local-lvm` (about 57 GB) were deleted. No VM has an `unused` disk left.
- **Watch daily:** baseline after the update is spare 81/79/52/88 % and media errors 18/0/76/0
  (nvme1–4). `S69ENX0RA03020N` (nvme3) is the worst. If spare or media errors still move on
  5B2QGXA7, replace that drive with `zpool replace` (online).
## Browser test section 12 (interface quality) (2026-11-27, read-only)

- **Run (owner-requested, Claude in Chrome, portal 319 / UI 138):** 12.1, 12.3, 12.5 pass; 12.4 pass with notes (only
  content: old commit titles, Odoo's own log lines, odoo10-test's older startup line); **12.2 found two pages too wide
  at 390 px: Audit Logs (844 px) and Status (682 px)**. The live window could not be resized (maximized), so a 390 px
  popup was measured from the page and the screenshots come from demo mode. Your theme was set back to light.
- Results table in `docs/testing/portal-browser-test-plan.md`; PDF addendum "sections 11 and 12".
- **Fixed and deployed:** PR #523 (`ef577a1`): the project pages' grid column is `minmax(0,1fr)`, so wide tables scroll
  inside their boxes. Live UI 138 equalled a render of `c498f23`; diff only the UI bundle. Guarded upgrade
  `platform-ui-preview` **139** (20:13:36–20:13:47 UTC); values unchanged, manifest equals render, portal 200/303/200.
  Checked live at 390 px (popup measured from the page): Audit Logs, Status and History are 390 px wide.

## Browser test section 11 (failure cases) and check-message fixes: `platform-setup` 319 (2026-11-27, deployed)

- **Run (owner-requested, Claude in Chrome, `build-e2e-test` STG-2, portal 318):** 11.2, 11.4, 11.5 pass; 11.6 is
  refused by design (merge waits for the target's build; plan row updated); 11.1 and 11.3 were stopped by the checks
  but named no file; 11.7 not run (needs a trigger). STG-2 ends green: serving = head `a2caa8f`. Results table in
  `docs/testing/portal-browser-test-plan.md`.
- **Fix (PR #519):** `build-runner.py` / `build-runner-10.py` raise "Invalid XML in <module>/<path>: …";
  `failureReason` matches Odoo's bare `Exception:` lines and appends the cause from the next line (checked against
  the real 11.3 log). Deploy changes `platform-setup` only.
- **Deploy (owner approved):** PR #519 (`4be2556`). Live 318 equalled a render of `fceb9bb`; diff only `builds.mjs.gz`,
  `build-runner.py`, `build-runner-10.py` and the checksum (UI unchanged, stays 138); smoke start passed; no build or
  import running. Guarded upgrade **319** (19:34:06–19:34:54 UTC); values unchanged, manifest equals render, portal
  200/303/200. The new messages are covered by tests and the real 11.3 log; not re-triggered live.
- **Note:** the scratchpad holding the push-and-merge PDF generator was cleared; section 11 is delivered as a separate
  PDF addendum.
- **Completed on 319 (19:39–19:48 UTC):** 11.1 and 11.3 re-pushed on STG-2 show the new messages ("Invalid XML in
  e2e_probe/data/probe.xml: …"; "file e2e_probe/security/ir.access.csv could not be processed: No matching record
  found …"). 11.7 on PRD: a migration that raises unless the database is neutralized passed the checks and failed the
  real upgrade; the build restored the pre-upgrade database and previous code ("Rolled back", about 50 s of
  maintenance, data kept). Both test commits reverted (PRD serves its head f75c490, e2e_probe 20.0.1.0.9).
  Section 11 is complete (7/7); the PDF addendum covers all of it.

## Proxmox NVMe and ZFS alerts: rule applied, `platform-setup` 318, `platform-ui-preview` 138 (2026-11-27, deployed)

Owner request (via the nvme-zfs-pool session): be told when a ZFS pool is degraded. Branch
`feat/zfs-pool-alerts`: group `hmlab-proxmox-disks` in `providers/hmlab/manifests/monitoring/alerts.yaml`
(10 rules: pool not ONLINE, data errors, device/scrub errors, scrub overdue, NVMe failing, spare dropped,
media errors rising, NVMe hot warning/critical, readings stale), e-mailed through the existing Alertmanager
route to `hmr@odootec.com`. The Proxmox page shows firing disk alerts in a banner
([README](../providers/hmlab/manifests/monitoring/README.md#proxmox-nvme-and-zfs-alerts)).

- **Validated against live Prometheus:** every expression evaluates; with thresholds flipped each returns the
  expected series and labels. `kubectl apply --dry-run=server` accepts the rule; live `hmlab-capacity` equals
  the repo apart from the new group. `promtool` was not available locally.
- **Will fire on apply:** `HMLABNvmeSpareDropped` for three 980 PROs on `hmlab2`: spare kept falling after
  the 5B2QGXA7 update (serials ending 21598D 82 → 78 %, 3020N 52 → 51 %, 21585D 89 → 87 % today).
- **Deploy (owner approved):** PR #516 merged as `daf9fc0`. Live 317/137 equalled renders of `9df9e80`;
  no Job running; smoke start passed. `kubectl apply` of `alerts.yaml` (from `main`) at 18:42:58 UTC:
  `hmlab-capacity` generation 6 → 7, the other groups unchanged. Guarded upgrades **318**
  (18:43:16–18:44:03) and **138** (–18:44:08); values unchanged, manifests equal renders, portal
  200/303/200, bundle has the banner. Prometheus loaded all 10 rules (health ok).
- **Firing after apply:** `HMLABNvmeSpareDropped` for serials 3020N, 21585D, 21598D, active in Alertmanager
  on receiver `owner-email` (no send errors in its log); the backend returns them for the page banner.
- **`hmlab` covered (owner approved, 2026-11-27 ~19:00 UTC):** the same files installed through hmpve
  (`ssh root@10.0.0.70` then `ssh root@10.0.0.50`, the `pve-zsync` path; `k8s-cp01`'s key is not
  authorized on hmlab and cp01 has no `known_hosts` entry for it). hmlab's host key (ed25519
  `SHA256:cGKjChh9vf+dfgnKc3iUvLpSuHJEEKbRdeEOZ42lZl4`) matched hmpve's `known_hosts`. Old unit saved as
  `/root/hmlab-proxmox-exporter.service.bak-20261127`. Prometheus has 33 health series from hmlab:
  nvme0 (1 TB, 658 h) Healthy; pool `replica` ONLINE, Warning on the page for no redundancy (single-disk
  `pve-zsync` target by design; no alert for that). No new alert fired.
- **Gap:** `replica` sits on a SATA SSD (Crucial BX500, `sda`); the collector reads only NVMe SMART, so
  that drive's own SMART health is not collected. Pool state, errors and scrubs are.

## Proxmox NVMe temperatures and health: `platform-setup` 317, `platform-ui-preview` 137 (2026-11-27, deployed)

Branch `feat/nvme-health-monitoring`. The Proxmox page gains **Current NVMe temperatures** (gauges with
the drives' own High/Critical limits), an **NVMe temperatures** chart, **NVMe drive health** (SMART per
drive) and **ZFS pool health**, each Healthy / Warning / Failing with icon and reasons. Guide:
[monitoring README](../providers/hmlab/manifests/monitoring/README.md#proxmox-nvme-temperatures-and-health).

- **Temperatures need no host change:** `node_hwmon_temp_celsius{chip=~"nvme_.+"}` is already scraped.
- **Host step done on `hmlab2` (owner approved, 2026-11-27 16:09 UTC):** installed
  `/usr/local/lib/hmlab/disk-health-textfile.py`, `hmlab-disk-health.{service,timer}` (every 5 min) and
  the exporter unit with `--collector.textfile` (old unit saved as
  `/root/hmlab-proxmox-exporter.service.bak-20261127`). The node_exporter binary was not re-downloaded.
  Prometheus has 105 `hmlab_nvme_*`/`hmlab_zpool_*` series; `up` is 1 for both hosts. Rollback: restore
  the saved unit, `systemctl disable --now hmlab-disk-health.timer`, `daemon-reload`, restart the
  exporter. **`hmlab` (10.0.0.50) is not done:** SSH from `k8s-cp01` failed host-key verification.
- **Deploy (owner approved):** PR #513 merged as `c32ef2a`. Live 316/136 equalled renders of `713b55a`
  (pre-merge `main`) with the installed values; no Job running. Render diff: only `proxmox-monitor.mjs` +
  `checksum/app`, and the UI bundle. Smoke start passed. Guarded `--reset-then-reuse-values --wait
  --rollback-on-failure` upgrades **317** (16:27:21–16:28:08 UTC) and **137** (16:28:27–16:28:37 UTC);
  values unchanged, manifests equal renders, portal `/api/projects` 200, `/github/login` 303,
  `/infrastructure` 200; the served bundle has the NVMe cards. UI package 277,580 of 286,720 bytes.
  The backend, run against live Prometheus, reads all five drives and `nvme-fast`. Not yet checked
  signed in, in a browser.
- **Live health check (read-only, 2026-11-27):** `nvme-fast` was ONLINE with no errors but a **plain
  stripe** (no redundancy) and never scrubbed. *Superseded the same evening: now two mirrors and scrubbed, see
  the entry above.* All five drives pass SMART, critical warning 0. The four
  980 PROs run firmware `3B2QGXA7` (known spare-loss fault) and show spare 81/82/52/89 %; nvme1 and nvme3
  have 18 and 76 media errors. Details and recommendation: [doc 17](handover/17-nvme-card-maintenance.md).

## External-disk backup: fourth run on both disks (2026-11-30)

`providers/hmlab/ext-backup/run.sh` now also dumps the Billing, Demos and demos-engine databases and
excludes `demos-projects` (demo Odoo instances). Ran onto the **WD My Passport** only, 18:46–18:57 UTC,
**24 GB**, etcd rev 28173415 (418 MB), registry **345/345 tags**, all five dumps read back, VM images
verified, disk unmounted. Then the **Seagate** 19:00–19:13 UTC, **23 GB**, registry 345/345, all checks
passed (`sha256sum -c` re-run on all 2,530 files after an SSH drop), unmounted. Both disks now hold 2026-11-30. Details:
[doc 16, Fourth run](handover/16-external-disk-backup-plan.md#fourth-run-2026-11-30).

## External-disk backup: third run on both disks (2026-11-26)

`providers/hmlab/ext-backup/run.sh` (unchanged) ran onto **both external disks**. Each now
holds `HMLAB-backup/2026-11-19/`, `2026-11-21/` and `2026-11-26/`. Details:
[doc 16, Third run](handover/16-external-disk-backup-plan.md#third-run-2026-11-26).

- **WD My Passport 4 TB:** 20:34–20:48 UTC, **34 GB**, etcd rev 23162649 (376 MB), registry **282/282 tags**.
- **Seagate 2 TB (`Transcend`):** 20:54–21:09 UTC, **33 GB**, etcd rev 23180817 (376 MB), registry **282/282 tags**.
- **Checks passed on both:** platform and Store dumps read back (11 and 12 table-data entries), VM 201 and
  template images decrypted and `zstd -t` tested, `SHA256SUMS` written.
- Both disks unmounted; no temporary files left on `k8s-cp01` or `hmlab2`. Odoo instances still excluded.
  Credential files encrypted with the etcd snapshot key, which is not on the disks.
- **Open:** keep one disk away from the lab.

## Portal outage 2026-11-25 20:53–21:03 UTC: deploy of #456 rolled back (`platform-setup` 292 failed, 293 = 291)

**What happened:** #456 (`0b671ad`) passed CI and `scripts/check.sh`, but the new pod crash-looped:
`ERR_MODULE_NOT_FOUND .../github.mjs` imported from `saas-subscriptions.mjs`. `github.mjs` ships only as
`github.mjs.gz`; only `server.mjs` loads it (its own hook, for its full URL, after its static imports resolve), so any
other static import of `./github.mjs` fails in the pod. Tests import the plain repository copy, so they passed.
The Deployment is `Recreate`, so the portal returned 503 while the new pod crashed (about 10 minutes, until the
upgrade timed out and was rolled back). `platform-ui-preview` went to 118 (bundle with the "health checks hidden"
label only; harmless with 291's API). Owner-visible impact: portal unavailable 20:53–21:03 UTC; tenant Odoo
environments were not affected.

**Recovery:** `helm rollback platform-setup 291 --wait` → revision **293**; `/api/projects` 200, `/github/login` 303.

**Fix, branch `fix/logview-import`:** `logView` moved to `saas-subscriptions.mjs` (plain), and `github.mjs` imports it
from there. New test `no packaged module imports github.mjs statically` (fails on `0b671ad`). Simulated the pod
start from the rendered ConfigMap plus Shell assets: the fix loads every module (stops at `SETUP_PASSWORD is
required`, as expected without secrets); `0b671ad` reproduces the outage error. Release record 943,652.
**Lesson:** a gzip-only module (`github.mjs`) is never a static import target; before a portal deploy, start the
rendered ConfigMap once (as above) — CI does not.

## Cosmetic fixes from the browser run: `platform-setup` 316, `platform-ui-preview` 136 (2026-11-26, deployed)

- **PR #508 (`95d25b4`):** Mails no longer shows Odoo's hidden preview line (display:none block, invisible padding
  characters); Mails From falls back to the author's email or name; Shell helpers renamed `odootec-storage` /
  `odootec-help` (old `hmlab-*` names kept as unlisted aliases).
- **Deploy (owner approved):** live 315/135 equalled renders of `ee04011`; diff only `project-shell.mjs`,
  `staging-mails.mjs`, checksum and the UI bundle; smoke start passed; no build or import running. Guarded upgrade
  **316** and **136** (20:28:34–20:29:26 UTC); values unchanged, manifests equal renders, portal 200/303/200.
- **Checked in Chrome:** STG-1 Mails opens a digest with From "OdooBot <odoobot@example.com>" and no invisible
  characters in the text.

## Browser test batch 2 and fixes: `platform-setup` 315 (2026-11-26, deployed)

- **Run (owner-requested, Claude in Chrome):** test plan 5.9, 5.4, 5.10, 5.8, 7.5 (limit), 6.6, 6.4, 6.7, 2.3, 2.4,
  9.2, 9.3 pass; 4.7 blocked by the 2-Staging limit. Results table in `docs/testing/portal-browser-test-plan.md`.
- **Found and fixed (PR #506, `7908d78`):** (1) Load a Production backup into Staging always failed: the safety
  backup went to `portal-project-backups-import-rollback/`, not allowed by the scoped RustFS key (AccessDenied);
  Staging safety backups now use the normal prefix; the failure text no longer shows a traceback; Import history
  names a safety backup only when it exists. (2) Odoo 10 Logs failed ("Log response exceeded the size limit"): the
  log tail is trimmed to the newest 300,000 characters (`logTail` in `saas-subscriptions.mjs`).
- **Deploy (owner approved):** live 314/135 equalled renders of `57dfb59`; diff only `project-imports.mjs.gz`,
  `server.mjs.gz`, `saas-subscriptions.mjs` and the checksum (UI unchanged); smoke start passed; no build or import
  running. Guarded upgrade **315** (20:07:18–20:07:59 UTC); values unchanged, manifest equals render, portal 200/303/200.
- **Retest on 315:** 5.7 pass (STG-1 loaded from `backup-build-e2e-test-mwxymmp1-c602b5`, 20:15:59–20:17:50,
  neutralized). 9.1 Logs opens (short log after a pod restart; the long-log case is covered by a unit test).
- **Test data left:** `odoo10-test` PRD has the 9.2/9.3 commits (head 9dfcbff, green). STG-1's 6.6 test contact was
  replaced by the 5.7 load.
- **Open:** STG-1 Connect as waits for its next deploy (the three cosmetic findings were fixed in 316/136).

## Code and data rollback tested live: `platform-setup` 314 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #504 (`16f7848`). Live 313/135 equalled renders of `d285f2a`; diff only
  `builds.mjs.gz`, `github.mjs.gz`, `project-rollback.mjs` and the checksum (UI unchanged, so `platform-ui-preview`
  stays 135). Smoke start passed; no build or import running. Guarded upgrade **314** (19:23:41–19:24:23 UTC);
  values unchanged, manifest equals render, portal 200/303/200.
- **Live test (owner-requested, Claude in Chrome, `build-e2e-test` PRD), test plan 10.20 / 3.4a: pass.**
  Pushed e2e_probe 0.9 → 0.10 (50191c6; maintenance 19:26:04–19:26:48, Before update backup
  `update-1a125f4e277dabdfb346a04bf673ffe1`); wrote `odootec.rollback_probe` at 19:27:03; Roll back… → Code and data
  (Code only greyed: modules upgraded). Operation `import-build-e2e-test-mwxy2jnx-2c56f3`: 19:27:34 → completed
  19:29:11 (check 33 s, maintenance 19:28:14–19:29:04, safety backup 12 s, restore 21 s, readiness 9 s, commit 6 s).
  After: PRD served 94fe6e5, e2e_probe 20.0.1.0.9, the probe value back to its 19:06:39 value; GitHub PRD = d2c93d1
  ("Roll back PRD to 94fe6e5 via OdooTec", tree equal to 94fe6e5) whose build rolled out with no module changes and
  no maintenance (19:30:38). Audit Logs and Backups → Import history show it. Report: push and merge tests PDF,
  scenario 20.
- `build-e2e-test` PRD now serves d2c93d1 (branch head) with e2e_probe 0.9; the probe parameter
  `odootec.rollback_probe` remains in its database (test data).
- Audit Logs also shows a refused *Code only* rollback at 19:04:07 (no change); most likely a portal page loaded
  before the 19:01 UI deploy (the old dialog sent no choice).

## Fix: Code and data rollback lost the previous revision's code (2026-11-26, deployed as 314)

- **Found by the first live test** (owner-requested, `build-e2e-test` PRD, 19:07 UTC): the rollback's isolated check
  waited in `Init` because the previous revision's sources (`build-7fc5ad…-src-*`, `-runner`) had been pruned: source
  pruning kept only what the live Deployment and running pods mount. Stopped at 19:17 by deleting its validate Job
  (operation `failed`, nothing changed: PRD kept 94fe6e5 and the probe value written at 19:06:39; probe 0 non-200).
- **Fix:** `pruneSources` also keeps the sources mounted by `previous.template` of each environment's newest
  successful Production build; `rollbackTemplate` checks the sources exist, and the preview offers Code and data only
  then ("The code of <rev> is no longer kept on the platform").
- `build-e2e-test`'s current update keeps its old sources pruned, so its live test needs a new PRD update first.

## Production rollback "Code and data": `platform-setup` 313, `platform-ui-preview` 135 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #502 (`562127e`). Live 312/134 equalled renders of `dd12b32`; diff only
  `builds.mjs.gz`, `github.mjs.gz`, `project-imports.mjs.gz`, `project-audit.mjs`, `project-rollback.mjs`, checksum
  and the UI bundle; smoke start passed; no build or import running. Guarded upgrade: **313** and **135**
  (19:00:36–19:01:28 UTC); values unchanged, manifests equal renders, portal 200/303/200, no errors in the log.
- **Checked in Chrome (preview only, cancelled):** `build-e2e-test` PRD Roll back…: the latest update (94fe6e5, merge
  of STG-1) upgraded modules, so Code only is greyed with the reason; Code and data offers
  `update-ca26ab8cc1d8254f80580923aedeaaea` (taken 14:09:13 UTC) returning to 51b366b; button disabled until the project
  name is typed. Nothing was rolled back.

From `docs/FUTURE-ENHANCEMENTS.md` (was item 1; removed there, 5 items left). Builds → **Roll back…** on the newest
successful Production build now offers **Code only** (unchanged: a rollback commit, data kept, only for updates without
module installs or upgrades) or **Code and data**:

- **Code and data** restores the update's own *Before update* backup (`update-<build>`, must be completed and taken on
  the previous revision) and deploys the pod template that served before the update (`state.previous.template` of the
  build record, `builds.rollbackTemplate`). It reuses the Restore path in `project-imports.mjs` (`rollbackRestore`):
  isolated check of the backup against the **previous** code (`IMPORT_REVISION` = previous revision), no second
  confirmation, maintenance, *Before rollback* safety backup, restore, deploy previous template, readiness; on failure
  the safety backup **and the current template** return. When Ready, phase `committing` adds the rollback commit on
  GitHub (fast-forward only, safe to repeat) and queues its build (same files as what runs, so a code-only rollout).
  A GitHub refusal there is reported on the operation (`gitWarning`), not rolled back.
- **Decisions taken (owner may change):** not offered for SaaS subscriptions (`saasOrderId`); offered while the
  Before update backup exists (pre-update backups are kept 7 days); recorded in Audit Logs as *Roll back* with
  "Code and data" or "Code only"; no member notification. The user types the project name; the dialog says since when
  data is lost.
- Backups → Import history labels the operation *Code and data rollback* with from → to, who, and the commit.
- Tests: `apps/portal/tests/rollback-code-and-data.test.mjs` (preview, refusals, full reconcile run, failure path,
  GitHub refusal, idempotent commit), `apps/ui/tests/project-rollback.test.mjs`. Guide 3.6 and image 46.
- **Not yet tested live.** After deploy: on `build-e2e-test`, push a module version bump to PRD (update with upgrade),
  write a record, then Roll back… → Code and data; expect the record gone, the previous revision served, a
  *Before rollback* backup, and a rollback commit plus its build (test plan 3.4a).

## Project Audit Logs: `platform-setup` 312, `platform-ui-preview` 134 (2026-11-26, deployed)

- **Feature:** PR #500 (`764e608`): Project → Audit Logs (Odoo.sh style). Owner decisions: 90-day retention (30 on
  screen, 90 in the Admin CSV), Developers see only their own entries, refused attempts recorded with the reason, no
  backfill. Details and the action list: `docs/AUDIT-LOGS.md`.
- **Table:** `scripts/audit-log.psql` applied on `platform-db-2` (primary, database `platform`) at 18:30 UTC;
  `portal_catalog_app` has SELECT, INSERT, DELETE only (no UPDATE).
- **Deploy (owner approved):** live 311/133 equalled renders of `main` before #500; the 312 render differed only in
  `project-access.mjs`, `project-audit.mjs` (new), `project-catalog.mjs`, `project-shell.mjs`, `github.mjs.gz`,
  `server.mjs.gz` and the checksum; UI only in the bundle. Smoke start passed; no build or import running. Guarded
  upgrades: **312** (18:31:29–18:32:11 UTC) and **134** (18:33:02–18:33:12); values unchanged, manifests equal renders;
  `/healthz` 200, `/projects` 200, `/github/login` 303, `/api/project-audit` without a session 403; the served bundle
  contains the Audit Logs page. No audit write errors in the portal log.
- **Checked live (owner signed in, 18:38 UTC):** a Production Shell on `build-e2e-test` recorded *Open shell* (pod
  name) and *Close shell* ("disconnected after 1 min"), stage Production `PRD`, user `heshammostafa07`, result done.

## System monitoring like Odoo.sh: `platform-setup` 311, `platform-ui-preview` 133 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #497 (`e90417a`). Live 310/132 equalled renders of `9840b7f`; diff only
  `project-monitor.json.gz`, `project-monitor.mjs`, checksum and the UI bundle; smoke start passed; no build or import
  running. Guarded upgrade: **311** and **133** (16:24:14–16:25:09 UTC); values unchanged, manifests equal renders,
  portal 200/303/200.
- **Checked in Chrome** (after the owner signed in again; portal sessions last 8 hours): `build-e2e-test` PRD Monitor,
  last 2 days: stacked Memory/CPU/IOPS with deploy markers; tiles Read/Write 33.68/29.26 KiB/s, 1.34/0.48 ops/s,
  25.1/60.67 KiB, 5.55/4.82 GiB.

- `project-monitor.json` System row: stacked **Memory** (Odoo, PostgreSQL), **CPU** as % of the environment's CPU limit
  (`kube_pod_container_resource_limits`, Odoo + PostgreSQL), stacked **IOPS**, and four Read/Write tiles (`tile: true`):
  Average IO Throughput, Average IO Operation Rate, Average IO Operation Size, Total IO Throughput.
- The old System panels (Memory working set, CPU usage, Pod disk operations/throughput) join the HTTP ones in
  `titledPanels`, so the store, subscription summary and admin usage view are unchanged.
- No CPU split by HTTP/cron worker: Kubernetes measures per container and all Odoo workers share one (same command
  line); a split needs per-worker counters inside Odoo (owner to decide).
- UI: Read/Write tiles grouped 2×2 beside IOPS; deploy markers on System charts. Queries checked on live Prometheus
  (48 h).

## Storage monitoring like Odoo.sh: `platform-setup` 310, `platform-ui-preview` 132 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #495 (`3a96150`). Live 309/131 equalled renders of `729699d`; diff only
  `github.mjs.gz`, `project-monitor.json.gz`, `project-monitor.mjs`, `storage-breakdown.mjs`, the
  `project-odoo-storage-metrics` queries, checksum and the UI bundle; smoke start passed; no build or import running.
  Guarded upgrade: **310** and **132** (16:09:01–16:09:53 UTC); values unchanged, manifests equal renders, portal 200/303/200.
- **Collector:** `cnpg_odoo_storage_*_bytes` present for all 17 databases a minute later; no collector errors.
- **Checked in Chrome:** `build-e2e-test` PRD Monitor → Storage: donuts (53.26 MiB database; Attachments 3.94 MiB,
  Tables 8.6, Indexes 14.58, TOAST 2.55, System and free space 23.59), Filestore by type, top tables; Storage over time
  starts at the deploy.

- Metrics collector (`project-provisioning.yaml`, CNPG custom query `odoo_storage`): `cnpg_odoo_storage_attachments_bytes`
  (ir_attachment with TOAST and indexes; attachments live in PostgreSQL), `_tables_bytes`, `_toast_bytes`,
  `_indexes_bytes` for the other user tables. Sizes only; checked as `cnpg_metrics_exporter` on `build-e2e-test`.
  History starts at the deploy.
- `storage-breakdown.mjs` (new, in `setup.yaml`): read-only psql on the environment's primary for the Breakdown,
  Filestore (by type from `file_size`, with counts) and Database (top 6 + Other tables) donuts; cached 5 minutes;
  returned as `storage` by `/api/project-monitor` (null if it cannot be read). Reads Production's size metadata too.
- `project-monitor.json`: stacked **Storage over time** (`stack: true`) with deploy markers. UI: stacked areas, donuts
  (validated palette on the dark surface; part colours shared with the stacked chart), Storage open by default.

## HTTP monitoring like Odoo.sh: `platform-setup` 309, `platform-ui-preview` 131 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #493 (`15895de`). Live 308/130 equalled renders of `00085bb`; diff only
  `github.mjs.gz`, `project-monitor.json.gz`, `project-monitor.mjs`, checksum and the UI bundle; smoke start passed; no
  build or import running. Guarded upgrade: **309** and **131** (15:51:09–15:52:00 UTC); values unchanged, manifests
  equal renders, portal 200/303/200.
- **Checked in Chrome:** `build-e2e-test` PRD Monitor (6 h): HTTP open; Requests, Concurrent requests (max), Average
  response time with p95; tiles 21.76 ms / 0.04 req/s / 846 reqs; red dashed markers at the morning restore and the
  PRD deploys of the e2e run; titles readable.

- `project-monitor.json`: the HTTP row is now Requests (Successes / Errors 4xx+5xx minus 429 / Rate limited 429),
  Concurrent requests (max) (`max_over_time` of Envoy's active gauge per step, 30 s scrape), Average response time
  (mean and p95 over max(10 min, 2 steps)) and three range tiles (Average Response Time, Average Request Rate, Total
  Successful Requests). New placeholders `$__interval`, `$__smooth_interval`, `$__range_seconds`.
- The four old HTTP panels stay in `project-monitor.mjs` (`titledHttpPanels`) for callers that ask by title: the
  store's SaaS monitoring (`apps/store/server/monitoring.mjs`) and the admin usage view are unchanged.
- `/api/project-monitor` adds `markers` (`monitorMarkers`): deploys, automatic rollbacks and completed imports or
  restores of that environment; drawn as red dashed lines on the HTTP charts.
- UI: HTTP open by default, Odoo.sh-style tiles, `reqs` unit (38.14k reqs); Monitor card titles were nearly
  invisible in the dark panel (`body.console :is(h1,h2,h3)` won) and are readable again.
- Queries checked read-only against live Prometheus for `build-e2e-test` (6 h and 48 h).

## History density closer to Odoo.sh: `platform-ui-preview` 130 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #491 (`e1d1c47`). Live 129 equalled the render of `18a7802`; diff only the UI
  bundle. Guarded upgrade: **130** (15:34:03–15:34:15 UTC); values unchanged, manifest equals render, portal 200/303/200.
- **Checked in Chrome:** `build-e2e-test` PRD History shows about six cards per screen (four before).

- `styles.css`: commit lines 11.5 px, hashes 11 px in grey, row padding 3 px, avatar 28 px, card padding 12–14 px
  without a minimum height, labels and badges 11 px. Checked on demo data at desktop and phone width.
- `historyTest`: records without phase history get a label only when the outcome is certain ("Checks failed" or
  succeeded); a demo build that failed for another reason no longer shows "Test: Success".

## History cards: Odoo.sh-style test result and GitHub avatars: `platform-ui-preview` 129 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #488 (`8398726`). Live 128 equalled the render of `514dddf`; diff only the UI
  bundle. Guarded upgrade: **129** (14:49:10–14:49:23 UTC); values unchanged, manifest equals render, portal 200/303/200.
- **Checked in Chrome:** `build-e2e-test` PRD History shows Test: Success / Test: Failed beside Running, Replaced and
  Build failed; the portal merge card shows the merging person's GitHub picture.

- `branch-history.ts`: `historyTest` gives **Test: Success / Warning / Failed / Running** from whether the build's
  history reached `checked` (or `succeeded` on Development) and its runner warnings; a later deploy problem keeps the
  checks' result; superseded before checks finished shows none. `commitAvatar`: a portal merge shows the merging
  person's GitHub picture (`avatars.githubusercontent.com/<login>`), other cards the author's; the initial is the
  fallback, also when the picture fails to load. Guide 2.1 updated (and "via HMLAB" → "via OdooTec").

## Merge dialog prefers Staging; clearer failure messages: `platform-setup` 308, `platform-ui-preview` 128 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #485 (`fb90b23`). Live 307/127 equalled renders of `504ed7e`; diff only
  `builds.mjs.gz`, `project-merge.mjs`, checksum, UI bundle (`index-DBOEBYiA.js`); smoke start passed; no build or
  import running. Guarded upgrade: **308** and **128** (14:28:31–14:29:23 UTC); values unchanged, manifests equal
  renders, `/api/projects` 200, `/github/login` 303, `/projects` 200.
- **Checked in Chrome:** merging `dev-s16` now preselects STG-1 (was PRD).
- Fixes from the browser run (test plan section 10): merge target default (`defaultMergeTarget`), a failing
  migration/model names the repository file and line, no doubled "review again".
- A PDF report of the run (diagrams, phase timings, PRD availability, screenshots) was generated outside the repo.

## Code-only pushes now run the changed modules' tests: `platform-setup` 307 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #483 (`09f2aa1`). Live 306 equalled the render of `fe45a33`; diff only
  `builds.mjs.gz`, `build-runner.py`, checksum; smoke start passed; no build or import running. Guarded upgrade:
  **307** (13:44:44–13:45:27 UTC); values unchanged, manifest equals render, `/api/projects` 200, `/github/login` 303.
- **Verified (scenario 7 rerun):** a PRD push that only touched the failing test now fails its checks
  (`BUILD_TESTED_MODULES:["e2e_probe"]`, "TestProbe.test_release_record … AssertionError") in 36 s; PRD kept serving.
- Results of the full push/merge/failure run: `docs/testing/portal-browser-test-plan.md` section 10.

Found by the Chrome end-to-end run on `build-e2e-test` (scenario 7): a push to PRD that only broke a test
(`e2e_probe/tests/test_probe.py`, no version bump) deployed, because the check ran `--test-tags` only for modules
the plan installs or upgrades, and a code-only push has none. Odoo.sh runs the tests of changed modules too.

- `builds.mjs`: for Staging and Production, the queued phase asks GitHub to compare the deployed revision
  (`hmlab.io/git-revision`) with the new commit and passes the top-level module folders that changed (also under
  `addons/`, and renamed-from paths) as `BUILD_TEST_MODULES`. 300+ files or a failed compare gives `["*"]` (every
  repository module). Development is unchanged.
- `build-runner.py` (check only, throwaway database): installed repository modules in that list that the plan does
  not already install or upgrade are upgraded there too and added to `--test-tags`; the build log prints
  `BUILD_TESTED_MODULES:[…]`. The live update still follows the module plan (code-only stays code-only).
- Odoo 10 runner unchanged (it runs no repository tests).

## Browser test findings fixed: `platform-setup` 306, `platform-ui-preview` 127 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #481 (`358662e`). Live 305/126 equalled renders of `9fe4822`; no import or build
  running; smoke start passed. Guarded upgrade with automatic rollback: **306** and **127** (12:46:19–12:47:10 UTC).
  Diff: `builds`/`project-imports` `.mjs.gz`, `public-text.mjs`, checksum, UI bundle (`index-0ca5Ger6.js`).
  Manifests equal renders; values unchanged; `/api/projects` 200, `/github/login` 303, `/projects` 200.
- **Checked in Chrome:** `build-e2e-test` PRD Backups has no "Kubernetes" text (the old import shows "The import
  service could not complete this step."); none of the 20 History commit lines has a `Merged-by:`/`Rolled-back-by:`
  tooltip.

Read-only Claude in Chrome run on `build-e2e-test` (plan `docs/testing/portal-browser-test-plan.md`): navigation,
History, Connect as, Builds, Roll back preview, build logs, Create Staging name checks, merge preview, Backups
(Production and Staging), Restore and Load-a-Production-backup dialogs, Logs (0 probe lines), Mails, Monitor,
Status (no internal addresses/"HMLAB"), Project and Branch Settings all passed; no console errors. Not run: Connect
into Odoo, Shell, Developer role, `odoo10-test`, and every data-changing case. Two findings, fixed here:

1. **"Kubernetes" in user messages.** An old failed import showed "Import job failed. Check Kubernetes events."
   Sources fixed: the import and build job fallbacks now say the job stopped before reporting a result; a build that
   cannot be scheduled no longer shows the scheduler's node/resource text (logged instead). Stored messages: the
   build and import lists pass through `publicMessage` (`internalError` plain wording, then `publicText`).
2. **History trailer.** A merge card's tooltip carried "Merged-by: heshammostafa07"; `commitText` drops the
   platform's `Merged-by:` / `Rolled-back-by:` lines (who merged is already shown as "merged via OdooTec").

Deploy: `platform-setup` (builds, imports, public-text) and `platform-ui-preview`.

## Mails body request loop fixed: `platform-ui-preview` 126 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #479 (`7ac5cdd`). UI only: `platform-setup` render equals live 305 (no change).
  Live UI 125 equalled a render of `37c1a51`. Guarded upgrade: **126** (12:34:03–12:34:10 UTC); manifest equals render;
  values unchanged; `/api/projects` 200, `/github/login` 303, `/projects` 200.
- **Retested in Chrome** (STG-1 → Mails): the message opens (plain text, "Links in this message (10)", "(no
  recipient)"); over 5 s only the list's normal 15 s refresh request, no repeated body requests.
- Noticed: that digest message was copied from Production with the Staging database, so its links point to the
  Production host (`build-e2e-test.dev.odootec.com`). Messages Staging itself creates use the Staging URL.

Found by the first Claude in Chrome test run on `build-e2e-test` (test plan `docs/testing/portal-browser-test-plan.md`):
opening a message in **Mails** never finished ("Loading message…") and Chrome hung until the owner ended it. Cause:
`MailRow` passed `useRemote` an inline parse function; `useRemote` listed `parse` as a dependency, so every render
aborted and restarted the request (each one a read-only database session on the Staging primary). Afterwards the
portal was healthy, no session was left open on STG-1's database, and the portal logged no errors.

- `useRemote` reads `parse` through a ref (no longer a dependency), so no caller can cause this again.
- `Mails.tsx`: stable parser (`useCallback`) and memoized text conversion.
- Test: no screen passes an inline parse function to `useRemote` (flags `main`'s `Mails.tsx`).
- The digest message's empty "To" is real (no `email_to`, no partners); the tab now says "(no recipient)".
- UI only: deploy `platform-ui-preview`.

## Mails tab for Staging: `platform-setup` 305, `platform-ui-preview` 125 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #475 (`3df37fe`). Live 304/124 equalled renders of `b9eef3c`; no import or build
  running; smoke start passed. Guarded upgrade with automatic rollback: **305** and **125** (11:57:35–11:58:25 UTC).
  Diff: `github.mjs.gz`, `project-access.mjs`, new `staging-mails.mjs`, checksum, UI bundle (`index-utkVks2Y.js`).
  Manifests equal renders; values unchanged; `/api/projects` 200, `/github/login` 303, `/projects` 200,
  `/api/project-mails` 403 without a session. **Run in the live portal pod** (its service account, `psqlRead`):
  `build-e2e-test-stg-62c6021d77cd` → 200, 1 message ("My Company: Your Odoo Periodic Digest"), body 200 (27,971
  chars); `odootec-platform-project-1-stg-532eaabd9574` → 200, Mail not installed. Not viewed in a browser yet.

From `docs/FUTURE-ENHANCEMENTS.md` item 3 (Staging part; Development waits for running Development environments).
Owner chose reading Odoo's own queue over an SMTP catcher. Checked live: neutralized Staging databases keep each
outgoing message in `mail_mail` (state `exception`, "Connection refused" to the neutralization server).

- `staging-mails.mjs` (new, plain, in `setup.yaml`): read-only `psqlRead` on the Staging primary; first checks the
  mail tables exist (a list query on a database without Mail does not even parse), then lists the newest 100
  (`mail_mail` + `mail_message`: date, sender, recipients incl. partners, cc, subject, state, failure via `to_jsonb`
  for Odoo 10, record, attachment names). Body on demand by numeric id, capped at 200,000 characters. Ran read-only
  on `build-e2e-test-stg-62c6021d77cd`, `hmlab-ee20-verify-stg-ec12e1cc1a2e` (Odoo 20), `odoo10-test` (Odoo 10)
  and a database without Mail.
- Route `GET /api/project-mails` (Staging only; 404 for Production). Admins, and Developers through
  `developerRequest` for their own Staging.
- UI: **Mails** tab on Staging branches only. Bodies are never rendered as HTML: an inert `DOMParser` document gives
  plain text, scripts/styles dropped, http(s) links listed separately (no images, no tracking).
- Guide 4.5. Tests: server 5, UI 3; access test.

## Manual backups for Staging: `platform-setup` 304, `platform-ui-preview` 124 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #473 (`aecd4aa`). Before it, a read-only listing from the portal pod showed **no**
  stored backups for any of the 8 live Staging environments, so the first pruning run removed nothing. Live 303/123
  equalled renders of `082b74b`; no import or build running; smoke start passed. Guarded upgrade with automatic
  rollback: **304** and **124** (11:39:15–11:40:07 UTC). Diff: `github`/`project-backups` `.mjs.gz`, checksum, UI
  bundle (`index-C-K5aQPZ.js`). Manifests equal renders; values unchanged; `/api/projects` 200, `/github/login` 303,
  `/projects` 200; no backup-scheduler errors after a full reconcile; still 9 daily CronJobs (Production only).
  Not tried on a Staging environment yet.

From `docs/FUTURE-ENHANCEMENTS.md` (removed there; 5 items left). A configured Staging branch's Backups tab lists its
own backups (manual and pre-import safety), with **Create Backup** and **Download**; no daily schedule, no Restore.

- `project-backups.mjs`: `pilotFor` resolves configured, non-legacy Staging environments through a new `stages(parent)`
  dependency (`github.mjs`: `stagingEnvironments` → `stagingPilot`). Jobs, storage prefix and listing use the
  Staging environment (`<project>-stg-<hash>`, its own `-db-rw`); the list says "Staging: no daily backups; manual and
  pre-import backups 7 days".
- **Retention fixed:** the worker prunes only when a new backup of the same environment runs, so an idle Staging kept
  old backups forever (already true for import safety backups). `reconcile()` (every 60 s) now removes Staging
  backups older than 7 days (never `final`).
- **Cleanup fixed:** deleting a Staging branch now also removes its stored backups (`removeExcept(stage, [])` after
  `deleteEnvironment`); before, its import safety backups (Production-derived data) stayed in storage.
- Decided: Admins only (route already requires it); storage quota: none beyond the 7-day expiry.
- UI: list, Create Backup and the retention line for Staging; note that Staging backups hold Production-derived data.
  Guide 5.1. Tests: server 3, UI 1 (and updated).

## Load a Production backup into Staging: `platform-setup` 303, `platform-ui-preview` 123 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #471 (`15b781e`, after #470). Live 302/122 equalled renders of `ac92e4c`; no import
  or build running; smoke start passed. Guarded upgrade with automatic rollback: **303** and **123**
  (11:25:57–11:26:53 UTC). Diff: `github`/`project-imports` `.mjs.gz`, checksum, UI bundle (`index-CGXhUo4P.js`).
  Manifests equal renders; values unchanged; `/api/projects` 200, `/github/login` 303, `/projects` 200; the served
  bundle has the action. No startup errors. Not tried on a Staging environment yet.

From `docs/FUTURE-ENHANCEMENTS.md` (removed there; 6 items left). On a Staging branch, Backups → **Load a Production
backup…** lists the Production backups (Admins); **Check backup** then the existing **Review and import** replace the
Staging database with it.

- `project-imports.mjs` `restoreBackup` accepts a Staging target: the source must be one of its Production's backups
  (`resolve(project, null, 'production')`, a new scope in `github.mjs`, then `restoreSource` on that Production).
  The record carries `restoreBackup.intoStaging`; `IMPORT_RESTORE_BACKUP` is false for Staging, so the Staging import
  path neutralizes it (crons, mail servers off, payment providers in test mode) like a fresh copy.
- Safety backup of the current Staging data first (the Staging `rollback` template), rollback on failure, as for any
  Staging import. The dialog warns that the backup holds Production data visible to everyone with Staging access.
- Decided: Admins only (the imports route already requires a project administrator); no download limit exists, so none
  applies. Guide 5.2. Tests: server 2 (Staging target, `production` scope), UI 1.

## Faster restores and imports: `platform-setup` 302 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #469 (`ecfdac6`; its first CI run failed in "Build and scan image portal-catalog"
  on the self-hosted runner: stale `.git/shallow.lock` from an interrupted checkout; the job rerun passed). Live 301
  equalled a render of `a1cbc06`; no import or build running; smoke start passed. Guarded upgrade: **302**
  (10:55:19–10:56:01 UTC). Diff: `project-import-worker` `import.py`, checksum. Manifest equals render; values
  unchanged; `/api/projects` 200, `/github/login` 303, `/projects` 200; the live import worker has the change.
  The next restore or import shows the real timings.

The owner's restore took 7 min 32 s with Odoo stopped about 4 min 10 s: validate 181 s, safety backup 8 s,
apply 207 s, for a 4 MiB backup (34 MB SQL, about 8,500 statements). Cause: `import-worker.py` `restore()` replays the
dump with `psql -f`, one commit per statement, each waiting for a WAL flush (`WalSync`, seen live).

Measured in a throwaway namespace on the same node (`k8s-w02`), same dump (copied from `build-e2e-test`, deleted after):
per-statement commits 152 s; `synchronous_commit=off` 4.6 s; `--single-transaction` 5.1 s. Chosen:
`synchronous_commit=off` for the replay session only (`PGOPTIONS`). One transaction would hold a lock on every created
relation until commit: `build-e2e-test` already has 1,791 relations against about 6,400 lock slots
(`max_locks_per_transaction` 64 × 100 connections), so a large database could fail with "out of shared memory".
A synchronous commit after the replay flushes it all to disk. The worker's own `restore()`: **167.4 s → 5.8 s**;
both databases dump byte-identical. Applies to the import check and apply steps, uploads and Restore alike.

Not changed: `build-runner.py` restores rollback snapshots with `pg_restore --single-transaction`; that has the same
per-relation lock limit for very large databases (not seen yet).

## Restore report mail flag: `platform-setup` 301 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #468 (`a1cbc06`), after the owner's restore completed and with no import or build
  running. Live 300 equalled a render of `bcbadb8`; smoke start passed. Guarded upgrade: **301** (10:36:33–10:37:15 UTC).
  Diff: `project-import-worker` `import.py`, checksum. Manifest equals render; values unchanged; `/api/projects` 200,
  `/github/login` 303, `/projects` 200; the live import worker has the fix.
- The restore itself (`build-e2e-test` PRD, "Test Backup" of 2026-11-25 12:29) completed at 10:27:41 UTC; Odoo 1/1,
  `/web/login` 200.

The owner's first real restore (`build-e2e-test` PRD, manual backup "Test Backup" of 2026-11-25 12:29) passed
validation in 3 minutes (10:20:09–10:23:14 UTC; 66 attachments, 54 modules) and waits at Review and import. Its
report said `"mailServersDisabled": true`: `import-worker.py` wrote it as a constant for every import. It now follows
`IMPORT_RESTORE_BACKUP` (false for own-backup restores). The job had `IMPORT_RESTORE_BACKUP=true`, so mail settings
were kept; not provable on this project, which has no mail servers. Deploying needs `platform-setup` only
(`project-import-worker` ConfigMap).

## Restore a listed backup (one click to check, then confirm): `platform-setup` 300, `platform-ui-preview` 122 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #466 (`c94442c`). Live 299/121 equalled renders of `5869a21`; no build or import
  running; `scripts/portal-smoke-start.sh` passed. Guarded upgrade with automatic rollback: **300** and **122**
  (09:42:02–09:42:53 UTC). Diff: `github`/`project-imports` `.mjs.gz`, `project-rollback.mjs`, `project-import-worker`
  `import.py`/`import10.py`, checksum, UI bundle (`index-cYKvZwR7.js`). Manifests equal renders; values unchanged.
  `/api/projects` 200, `/github/login` 303, `/projects` 200, `/api/project-imports/restore` 403 without a session;
  the served bundle has the dialog; `hmlab-projects/project-import-worker` has the own-backup mail fix. No startup errors.
  Not tried live yet (suggested: `build-e2e-test` PRD, its latest daily backup).

From `docs/FUTURE-ENHANCEMENTS.md` (was item 2; now removed there). **Restore…** on each completed Production backup
row (project Admins). It reuses the Import Database pipeline with the stored archive as the source, no upload:

- `project-imports.mjs` `restoreBackup`: Production only; `project-backups.mjs` `restoreSource` checks the backup
  (same project, branch and Odoo version, `odoo-sql-zip`, checksum, size). It reserves an import record
  (`restoreBackup:{id,revision}`, `sourceKey` = the backup key, SHA-256 and size; the worker checks the size too).
  The import keeps its own prefix, so cleanup never touches the backup. Route `POST /api/project-imports/restore`.
- Then the existing flow: isolated validation against the current code → `ready` → **Review and import** with the
  typed environment name → stop Odoo, fresh safety backup, apply, readiness, rollback on failure.
- **Own-backup restores keep mail:** validation normally switches off all outgoing/incoming mail servers and removes
  `mail.catchall.domain` (right for a foreign database). With `IMPORT_RESTORE_BACKUP=true` (`import-worker.py` and the
  Odoo 10 `import-worker-10.py`) they are kept; sessions are still cleared.
- UI: Restore… button, dialog (lost-data window, revision mismatch warning, **Check backup**), import rows say
  "Database restored from backup X". Rollback refusal/dialog and guide 3.6 now point to Restore…; guide 5.2 new.
- Checks: new tests (imports 3, UI 2). Not tried live.

## Odoo.sh workflow comparison; restore wording fixed: `platform-setup` 299, `platform-ui-preview` 121 (2026-11-26, deployed)

The owner shared an Odoo.sh environment and workflow reference (Odoo 19.0 baseline) for comparison. Checked in the
code: the Backups tab has **no Restore action** (Create Backup, Download, Import Database). The rollback refusal,
its dialog and guide 3.6 said "restore its pre-update backup from Backups"; they now say to download the *Before
update* backup and bring it back with **Import Database** (isolated validation and a safety backup first).
`docs/FUTURE-ENHANCEMENTS.md` gained items 2-8 from the comparison: one-click Restore, restore a backup into
Staging, running Development environments, a mail catcher, optional approval before Production, business smoke
tests, manual Staging backups.

- **Deploy (owner approved):** PR #464 (`16d82bc`). Live 298/120 equalled renders of `0b21195`; no build running;
  `scripts/portal-smoke-start.sh` passed. Guarded upgrade with automatic rollback: **299** and **121**
  (09:27:22–09:28:13 UTC). Diff: `project-rollback.mjs`, checksum, UI bundle (`index-jm26Gu8U.js`). Manifests equal
  renders; values unchanged. `/api/projects` 200, `/github/login` 303, `/projects` 200; the served bundle has the
  new wording and not the old. No startup errors.

## Production "Roll back this update" (code only): `platform-setup` 298, `platform-ui-preview` 120 (2026-11-26, deployed)

- **Deploy (owner approved):** PR #462 (`0b21195`). Live 297/119 equalled renders of `d3b7ccd`; no build running;
  `scripts/portal-smoke-start.sh` passed. Guarded `--reset-then-reuse-values --wait --timeout 4m` with automatic
  rollback: **298** and **120** (09:12:45–09:13:36 UTC). Render diff: `builds`/`github` `.mjs.gz`, new
  `project-rollback.mjs`, checksum; UI the new bundle (`index-BZIVxN86.js`). Manifests equal renders; values
  unchanged. `/api/projects` 200, `/github/login` 303, `/projects` 200, `/api/project-rollback` 403 without a
  session; the served bundle has the dialog. No startup errors.
- **Suggested first real rollback (owner, in the browser):** `build-e2e-test` PRD. Its newest successful build
  `e8f9603` ("Pre-update backup check: code-only push to PRD", the leftover test commit) is code-only with
  previous revision `b681b7e` (Merge STG-1), so the dialog offers to return to `b681b7e`.

Owner request, after comparing with Odoo.sh 20.0 (Branches/Builds docs): Odoo.sh reverts code and database only
when a Production update fails; a successful update with a bug is left to a manual `git revert` or a backup
restore. Odoo.sh takes its `Update` backup only when a module version or `requirements.txt` changes; here every
Production update gets one. Built: the code-only choice. "Code and data" is recorded as a suggestion in the new
`docs/FUTURE-ENHANCEMENTS.md` (linked from `docs/handover/00-index.md`).

- **Server:** `project-rollback.mjs` (new, plain, in `setup.yaml`); route `GET/POST /api/project-rollback` in
  `github.mjs` (project Admins only; POST needs the portal origin, `X-HMLAB-Project` and
  `X-HMLAB-Confirm-Project`; the Production `envScope` lock). Preview: newest successful Production build, the
  revision that served before it (`previousSha` from the build record's previous pod template), the changed files.
  Confirm: one GitHub commit with the previous revision's tree on top of the branch head
  (`Roll back PRD to <sha> via OdooTec`, `Rolled-back-by:` trailer), fast-forward only, then the build is queued
  like a merge. Refused: a build running, first deployment, Production not running that update, newer commits on
  the branch, a changed preview, a GitHub race (422) or protection (403), and an update that installed or upgraded
  modules (`codeOnly` false: older module code must not run on an upgraded database).
- **Builds list** (`builds.mjs`) now reports `previousSha` and `codeOnly`; the pod template and module plan stay private.
- **UI:** **Roll back…** on the newest successful Production build (Admins); dialog with now-running / returns-to,
  the files, "Data is kept", and the server's reason when refused. Guide 3.6.
- **Checks:** `scripts/check.sh` passes (new tests: rollback module 5, builds listing, access, UI 5);
  `scripts/portal-smoke-start.sh` passed. Release record 858,060 bytes. Not tried in a browser; a real rollback on
  `build-e2e-test` PRD is the suggested live test after deploy.

## Portal outage 2026-11-26 08:27–08:32 UTC: deploy of #459 rolled back (`platform-setup` 295 failed, 296 = 294)

**What happened:** #459 (`7ac13d9`) removed `projects.html.gz` from the release, but `server.mjs` still read it at
startup to build the CSP (`['login', 'projects', 'infrastructure'].map(page => asset(page + '.html.gz'))`; a search
for `projects.html` missed the assembled name). The new pod crashed (`ENOENT projects.html.gz`); the guarded
upgrade timed out after 4 minutes and rolled back automatically to 294's content (revision 296).
`platform-ui-preview` was not upgraded (the script stops after a failed portal upgrade). The smoke start used then
stopped at `SETUP_PASSWORD is required`, before that line, so it could not catch this.

**Fix, branch `fix/csp-projects-page`:** `projects` left the CSP page list (the fallback page has no inline script).
New test `every asset server.mjs reads is packaged` (fails on `7ac13d9`). New `scripts/portal-smoke-start.sh <values>`:
renders the ConfigMap and starts the portal with dummy secrets, stubbed cluster mounts
(`scripts/portal-smoke/mounts.mjs`) and pg 8.23.1, and passes only when `/healthz` answers. It fails on `7ac13d9`
with the outage error and passes on the fix (`/healthz 503`: no database). **Run it before every portal deploy.**

## Create Staging: name messages and duplicate names refused: `platform-setup` 297, `platform-ui-preview` 119 (2026-11-26, deployed)

- **Deploy (owner approved):** #459 + #460 (`d3b7ccd`). Live 296/118 equalled renders of `8e5606b` (294's and 118's
  source); no build running. `scripts/portal-smoke-start.sh` with the live values passed (`/healthz 503`). Guarded
  `--reset-then-reuse-values --wait --timeout 4m` with automatic rollback: **297** and **119** (08:41:33–08:42:34 UTC).
  Render diff: `github`/`server` `.mjs.gz`, `projects.html.gz` removed, checksum; UI the new bundle
  (`index-Xl0sVV1j.js`). Manifests equal renders; values unchanged. `/api/projects` 200, `/github/login` 303,
  `/projects`, `/infrastructure`, `/login` 200; CSP still enforced (`/login`, `/`, `/infrastructure`). The served
  bundle has the new name messages. No startup errors in the portal log. Not tried in a browser by the owner yet.

Owner report: Create Staging gives no message for an invalid name, and a duplicate name is not blocked in the UI.
Findings:

- **UI:** an invalid name only disabled **Create branch**; the dialog compared the name with Production only, never
  with the branch list it already had.
- **Server (`forkStaging`, `github.mjs`):** a name that already exists on GitHub was reserved as a Staging slot first.
  A Development branch ahead of Production was then **turned into Staging (with a Production data copy)**;
  otherwise the fork failed ("does not descend from the reserved Production commit") but **left the reserved slot**
  in the record, counting against the Staging limit.

Fix:

- UI: `stagingNameProblem` (`branch-actions.ts`) explains length, first character, allowed characters, the
  Production name and an existing branch (GitHub branches plus Staging environments, any letter case); shown under
  the field (`role="alert"` when there is a problem), and the button stays off. Workspace passes the branch list.
- Server: before reserving, a name that exists on GitHub is refused (409 "A branch named X already exists"); nothing
  is reserved. A Staging name that differs only in letter case is refused. A repeated fork of the same reserved or
  finished Staging stays idempotent (an uncertain-result retry is safe), as the existing test requires.
- **Release space:** `projects.html.gz` (the old Projects page, 128 KB) left the `platform-setup` release
  (`.helmignore`, `setup.yaml`); `platform-ui-preview` already serves `/projects` (HTTPRoute), and the DigitalOcean
  plan installs `apps/ui/chart` too. `server.mjs` answers `/projects` with a short "temporarily unavailable" page
  if that route is ever missing. The repository copy stays for UI style tests. Release record 850,760 bytes
  (was 943,652; budget 943,718).
- **Checks:** `scripts/check.sh` passes; new tests (server: existing GitHub branch refused with nothing reserved,
  letter-case duplicate; UI: messages, wiring). Smoke start of the rendered ConfigMap reached
  `SETUP_PASSWORD is required`. Not checked visually in a browser.

## Health checks no longer fill odoo.log: `platform-setup` 294, `platform-ui-preview` 118 (2026-11-25, deployed)

- **Deploy (owner approved):** #456 + #457 (`f4253da`). Live 293 equalled a render of `main` before #456 (`727bfef`);
  no build running. Smoke start of the rendered ConfigMap (with Shell assets) reached `SETUP_PASSWORD is required`.
  `helm upgrade platform-setup --reset-then-reuse-values --wait --timeout 4m` with automatic rollback, guarded on
  293 → **294** in 42 s (21:10–21:11 UTC). Render diff: `builds`/`github`/`project-workload` `.mjs.gz`,
  `saas-subscriptions.mjs`, checksum. Manifest equals render; values unchanged. `/api/projects` 200,
  `/github/login` 303. The pod's modules carry the TCP readiness, the build conversion and `logView`.
  `platform-ui-preview` 118 (from the failed attempt) already serves the "health checks hidden" label.
- **Real log:** `build-e2e-test`'s last 3000 lines (about 4 hours) held 34 non-probe lines; the view now shows those
  34 and no probe line. Before, the 500-line window was almost only probes.
- **Existing environments** keep the `/web/login` readiness probe until their next build (by design; no restarts).

Owner report: the health check spams `odoo.log` (`/web/login` every 5 s). Cause: environments behind Envoy (all 19
live) had `readinessProbe` `httpGet /web/login?db=odoo` every 5 s for the pod's life: 720 of 729 log lines an hour
on `build-e2e-test`, each a full login-page render (5 queries). No sessions were stored (3 rows, none anonymous).
Odoo's `/web/health` would not help: Odoo logs it too.

- **Readiness checks the port** (`tcpSocket 8069`, as nginx-mode environments already did); the startup probe keeps
  `/web/login?db=odoo`, so a pod is ready only once Odoo serves pages. New environments: `project-workload.mjs`.
  Existing environments: a build's candidate template (`builds.mjs`) converts the old probe, so each environment
  changes at its next build (Deployments are `Recreate`; changing them by hand would restart them).
- **Logs view** (project and SaaS): reads the last 3000 lines (`limitBytes` 2,000,000; it cuts the newest lines, so
  it stays large), drops successful `GET /web/login?db=odoo` lines and keeps the newest 500 (`logView` in
  `github.mjs`, used by `saas-subscriptions.mjs`). A failing check still shows. Header says "health checks hidden".
- **Release budget:** 943,660 bytes (58 under). Plain-file additions cost ~1.7 record bytes per character, gzip
  twins ~3.5 per compressed byte, so the code is minimal and uncommented; this note is the explanation.
- **Checks:** `scripts/check.sh` passes; new tests in `builds`, `public-text`, `saas-subscriptions`, `project-envoy`.

## CI: stalled git fetches abort after 60 s: branch `ci/git-stall-timeout` (2026-11-25, PR open)

On the HMLAB runners the checkout's git fetch hung on a dead connection in the evening: 9 min 18 s
on 2026-11-24 19:41 UTC (the guard job hit its 10-minute limit and was cancelled) and 6 min 50 s on
2026-11-25 20:12 UTC (chart lint; `RPC failed; curl 92 ... early EOF`, then checkout's retry took
seconds). A normal full-history fetch takes about 40 s. `.github/workflows/ci.yml` now sets
`GIT_HTTP_LOW_SPEED_LIMIT=1000` and `GIT_HTTP_LOW_SPEED_TIME=60`, so git aborts a fetch moving under
1 KB/s for 60 s and actions/checkout retries it. Workflow-only change; nothing to deploy.

## Odoo 10 database manager hole closed: `platform-setup` 291 (2026-11-25, deployed)

Owner request: check `list_db = True` in `odoo.conf` (Database Manager likely exposed). Findings:

- **`list_db` is off everywhere.** All 21 tenant Odoo Deployments run `--no-database-list` (the admission policy
  enforces it), `/web/database*` is 404 at the gateway, and the `; list_db = True` line in
  `images/odoo-enterprise/odoo10/odoo.conf` is a comment. Odoo 20 has no `db` RPC service at all; Odoo 18/19 refuse
  dump/drop/restore while `list_db` is off (no 18/19 environment is live).
- **Odoo 10 was open.** Its `service/db.py` checks only the master password before create, duplicate, drop, dump,
  restore, rename and change_admin_password, never `list_db`, and the master password was Odoo's default `admin`
  (no `admin_passwd` in the image config). From the internet, `POST https://odoo10-test.dev.odootec.com/jsonrpc`
  `db.dump("admin", <bogus name>)` was **accepted** (a wrong password got AccessDenied; probed with a made-up
  database name, nothing dumped). With the real name it would have returned the whole database; `drop` would delete
  it. Only `odoo10-test` runs Odoo 10.

Fix:

- `images/odoo-enterprise/odoo10/hmlab_shared_state/database_manager.py` (new, server-wide): while `list_db` is False
  every master-password check fails (`odoo.service.db.check_super` and the `res_users` copy), as in Odoo 18+.
- New Odoo 10 image (module layer on `c006df1b878b…`, tag `10-enterprise-dbmanager-off-bc006df1b878`):
  `registry.dev.odootec.com/odoo-platform@sha256:3c8526fab8d5a00941f1b321e614efd708c5028a3b469b90e364a67c53733997`,
  pinned for `10-enterprise` in `environments/hmlab/values-hmlab-platform-modules.yaml`.
- Tenant gateway (`project-envoy.mjs` Lua and the nginx template): `/xmlrpc/db` and `/xmlrpc/2/db` return 404.
  New environments only: `add` does not replace an existing EnvoyExtensionPolicy, so the 19 live policies
  (17 `hmlab-projects`, 2 `demos-projects`) need a one-time patch after the deploy.
- `scripts/check.sh` guards the blocks and the module import; the security review records the correction.
- **Tests:** Odoo 10 harness (`images/odoo-enterprise/odoo10/tests/run.sh`, throwaway `hmlab-odoo10-test`, deleted)
  on the new image: 24 PASS, ALL-PASSED, including `db.dump`/`drop`/`change_admin_password`/`duplicate_database`
  with `admin` refused over `/jsonrpc`, XML-RPC `db.dump` refused, `db.list` hidden. Generated Lua run with Lupa:
  `/xmlrpc/db`, `/xmlrpc/2/db` (with query) 404; `/xmlrpc/2/common`, `/xmlrpc/2/object`, `/jsonrpc` pass.

- **Deploy (owner approved):** PR #453 (`c418ace`). Live 290 equalled a render of `main` before it (`8147ce1`); no
  build running. `helm upgrade platform-setup --reset-then-reuse-values -f
  environments/hmlab/values-hmlab-platform-modules.yaml --wait`, guarded on 290 → **291**. Render diff: only the
  `10-enterprise` image in `github.json`, `project-envoy.mjs`, both nginx gateway `default.conf`, `checksum/app`.
  Manifest equals render; values differ only in that image; installation ID kept. `/api/projects` 200,
  `/github/login` 303.
- **`odoo10-test` switched:** `kubectl set image deployment/odoo10-test-odoo source=… odoo=…` from
  `e8d28d13af0e…` to `3c8526fab8d5…` (module layer only on `c006df1b878b`, which adds the Connect as layer too;
  no module upgrade). Rolled out 1/1. Rollback: both containers back to `e8d28d13af0e…`.
- **Live gateway policies:** all 19 EnvoyExtensionPolicies (17 `hmlab-projects`, 2 `demos-projects`) had exactly the
  old Lua; each was patched to the new Lua with its resourceVersion; all Accepted. Every envoy host: `POST
  /xmlrpc/2/db` 404, `GET /web/login` 200.
- **Public probe after:** `odoo10-test` `/jsonrpc` `db.dump`/`db.drop` with `admin` → AccessDenied (Odoo logs
  "Database management refused"), `db.list` AccessDenied, `common.version` and XML-RPC `common.version` work,
  `/web/login` 200. A control run of the harness on the old image failed exactly at the new dump check.
- **Left:** the `demos-engine` release (29) ships its own copy of `project-envoy.mjs`, so demos created before it is
  redeployed get the old Lua (no `/xmlrpc/db` block). Demos run Odoo 20, which has no database RPC service, so this
  is defense in depth only; redeploying `demos-engine` needs owner approval.

## Internal details hidden from users: `platform-setup` 290, `platform-ui-preview` 117 (2026-11-25, deployed)

Owner request: internal information shown to users (backup storage IP 10.0.0.54, "HMLAB" in merge commits, Kubernetes
errors). Findings and fixes, branch `fix/internal-info-for-users`:

- **Storage IP:** every project's Status page showed the backup endpoint's host (`10.0.0.54`) and the database cluster
  name (`<project>-db`); now "Off-site backup storage" and "Production database".
- **Raw errors and log text:** the request error handler sent internal messages ("Backup Kubernetes operation failed
  (403)", "Kubernetes API timed out", "GitHub request failed (502)") to the browser, and job excerpts/logs were unfiltered.
  New `public-text.mjs`: private IPs, `*.svc` names and Kubernetes API paths become `[internal address]`/`[internal
  path]`; plumbing errors become plain wording ("The backup service could not complete this step (code 403). Try again;
  if it keeps happening, contact support (reference <8 hex>).") and the full error is logged as `Request failed
  [<reference>]`. Applied to the error handler, build messages/warnings/full logs/diagnostics, import messages and the
  Odoo log view. Messages written for users pass through unchanged. (No current job log contained an internal address.)
- **Branding:** new merge commits "via OdooTec" (History "merged via OdooTec"); starter module "OdooTec Starter Addon";
  project card Location and header "OdooTec Cloud"; Create Project, landing FAQ, Console KPI, Shell banners ("ODOOTEC
  CLOUD"), sign-in refusal, Store step labels ("Provisioning on OdooTec Cloud"), and a build warning without the HMLAB
  prefix. Kept: the "HMLAB project" marker (recognises repositories created before the OdooTec description), the
  "HMLAB GitHub App" name (the App's real name), owner-only screens, request headers, existing commits/repositories.
- **Checks:** portal 428 (4 new), UI 150. Release record 942,796 bytes (~900 under the 90% budget).
- **Deploy (owner approved):** PR #451 (`74edc1f`; `main` merged in after #450) from 289/116, both equal to renders of
  `main` before #451 (`dc4bbb1`), no build running; `--reset-then-reuse-values --wait`, guarded. Render diffs: portal
  `builds`/`github`/`project-imports`/`project-workload` `.mjs.gz`, `project-merge`/`project-shell`/`project-status`/
  `saas-steps.mjs`, new `public-text.mjs`, checksum; UI the new bundle (`index-BxPmZBQA.js`) and its file list. Both
  manifests equal their renders; values unchanged. `/api/projects` 200, `/github/login` 303; the served bundle says
  "OdooTec Cloud" and "merged via OdooTec". Not yet seen in a browser.

## Build logs: full log tab and a readable viewer: `platform-setup` 289, `platform-ui-preview` 116 (2026-11-25, deployed)

Owner request ("Build logs show errors/warnings only; need the full log; display it pretty"). The dialog opened on the
diagnostics table with the full log in a collapsed section (collapsed when opened from an error), and the server cut each
step to its last 16,000 characters (~150 lines) and the whole log to 60,000.

- **Server (`builds.mjs` `logs`):** up to 5,000 lines and 256 KB per step container (`tailLines=5000&limitBytes=262144`),
  1 MB in total; a cut is marked in the log and as `truncated`.
- **UI (`BuildLogs.tsx`, `build-log-view.ts`):** tabs **Full log** (default; line count) and **Errors & warnings**
  (count, red when errors; first when opened from an error and there are any). The full log is a dark viewer with line
  numbers, red error lines (tracebacks included), amber warnings, blue step headers; search, All / Errors and warnings /
  Errors filters that keep step headers, jump to first error, wrap toggle, Copy and Download (`build-<branch>-<sha>.log`).
- **Checks:** portal 424 (1 new), UI 150 (3 new); release record 938,760 bytes. Branch `feat/build-logs-full`.
- **Deploy (owner approved):** PR #449 (`c0c39b3`; `main` merged in after #448) from 288/115, both equal to renders of
  `main` before #449 (`929f315`), no build running; `--reset-then-reuse-values --wait`, guarded. Render diffs: portal
  `builds.mjs.gz` and the checksum; UI the new bundle (`index-Bxb-JfIE.js`) and its file list. Both manifests equal their
  renders; values unchanged. `/api/projects` 200, `/github/login` 303; the served bundle has the new viewer. Not yet
  opened in a browser.

## Rebuild with fresh data asks for confirmation: `platform-ui-preview` 115 (2026-11-25, deployed)

Owner request ("Rebuild with fresh data has no confirmation"). On the Builds page, **Rebuild with fresh data** on a
Staging build queued at once and replaced the Staging database. It now opens a dialog naming the Staging branch and
Production, saying what is lost (changes in Staging since its last copy) and kept (the rollback snapshot; Production
unchanged); only "Replace <branch> data and rebuild" queues it, Cancel/Escape does nothing. Development **Rebuild**
(a new check database, no data lost) is unchanged. UI only (`Builds.tsx`, `freshDataWarning` in `project-builds.ts`,
1 new test). PR #447 (`9569789`, `main` merged in after #446) deployed (owner approved): `platform-ui-preview`
114 → 115, `--reset-then-reuse-values --wait`, guarded; render diff the new bundle (`index-BsBAJAB_.js`) and its file
list only; manifest equals render; values unchanged. `platform-setup` unchanged (288; its render equals live).
`/api/projects` 200, `/github/login` 303, `/projects` 200; the served bundle has the dialog. Not yet clicked in a browser.

## Create Backup says why it is unavailable: `platform-setup` 288, `platform-ui-preview` 114 (2026-11-25, deployed)

Owner request ("Create Backup gives no feedback when blocked"). The Backups page disabled Create Backup and Import
Database without a reason in six cases (loading, status unavailable, import running, import needing recovery, a backup
running, the owner's own pending request), and a running build was refused only after submitting. Now
`/api/project-backups` returns `building` (from the same check `create()` uses; a failing check reads as false), and
`backupBlockedReason()` puts one note under the buttons (also their tooltip) saying what is happening and what to do.
Tests: portal 423 (1 new), UI 143 (1 new). Branch `feat/create-backup-feedback`.
PR #444 (`14fd6de`; `main` merged in first because #442 touched the checkpoint) deployed (owner approved) from 287/113
(113: another session's #442 UI fix), both equal to renders of `main` before #444 (`682c84e`);
`--reset-then-reuse-values --wait`, guarded. Render diffs: portal `project-backups.mjs.gz` and the checksum; UI the new
bundle (`index-C5e7IpoE.js`) and its file list. Both manifests equal their renders; values unchanged. `/api/projects`
200, `/github/login` 303; the served bundle has the new notes.

## Workspace fits narrow browser windows: `platform-ui-preview` 113 (2026-11-25, deployed)

Owner report (screenshot, ~960 px wide, `build-e2e-test` PRD Backups): the backups table's last cell shrank to one
letter per line ("D o w n l o a d"), and the Clone/Fork/…/Submodule bar, the branch tabs and the top project menu were
cut off: they were scroll areas with no visible scrollbar. PR #442 (`b74810e`) adds `apps/ui/src/console/responsive.css`,
scoped to `data-design="classic"` (ui-pb/cc/ss unchanged): toolbars and tabs wrap; below 1180 px the project menu takes
its own row (below 560 px the project name too); below 1100 px the branch heading stacks; when the backups area is
under 880 px (container query) each backup is a labelled card and Download never wraps. Checked with sample data at
1280/960/800/640/390 px: no horizontal page scroll. `tests/responsive.test.mjs` keeps card labels equal to the table
headers. UI 145 tests; `scripts/check.sh` passed.

**Deploy (owner approved):** from 112 (main's only UI change since 112 was a test), `--reset-then-reuse-values --wait`.
Render diff against 112: asset names only; values unchanged. `/projects`, `/ui-preview/`, `/api/projects` 200,
`/github/login` 303, ui-pb/cc/ss 200; the served CSS has the new rules. Not checked signed in (anonymous sees the
landing page): owner to narrow the window on a project's Backups tab. Rollback: `helm rollback platform-ui-preview 112`. Later UI revisions (114+) are built from `main` and include it.

## Pre-update backup before every Production update: `platform-setup` 287 (2026-11-25, deployed)

Owner request ("No pre-update backup on PRD merges/pushes"). Live check: only module-changing rollouts took the off-site
"Before update" backup; code-only rollouts (no installs/upgrades: most merges and pushes) skipped it by design
(`build-e2e-test`: 1 of its last 6 PRD builds, including today's STG-1 merge, had one). Owner decisions: back up
before **every** PRD update; if the backup fails, stop the rollout. Branch `feat/backup-every-prd-update`.

- **`builds.mjs`:** in `checked`, a code-only Production rollout with backups on creates the `update-<hash>` Job
  (same template, type `update`, "Before update to <sha>") while Odoo keeps serving, and moves to `backing_up` (live);
  the rollout (RollingUpdate, no maintenance) starts only after it passes. A Job that fails or cannot start fails the
  build with Production untouched ("…; Production kept serving the previous revision"). Staging, Development, first
  builds and `preUpdateBackup: false` unchanged.
- **Backups list:** "Before update" backups are system backups (`userBackup` = manual only, from #433), so they stay
  hidden until **Show system backups**; a UI test pins it.
- **Checks:** builds tests 70 (3 new); UI backups test added. Docs: `ENVIRONMENT-LIFECYCLE.md`, guide 3.5 and 5.
- **Release size:** `builds.mjs` grew past the 90% budget (944,112 bytes). `.helmignore` now leaves out
  `modules/hmlab_shared_state/` and `_legacy/`, which no template reads since Connect as ships in the images (the
  immutable bundles read the frozen `*_v1`/`*_v2` copies; the render diff confirms the bundles are unchanged): 937,864
  bytes. (Shipping another module as `.gz` made it larger, because the record already compresses plain text.)
- **Deploy (owner approved):** PR #441 (`101f9b1`; GitHub's API timed out on the merge call but the merge landed)
  from 286 with no build running, `--reset-then-reuse-values --wait`, guarded: render diff `builds.mjs.gz` and the
  checksum only; manifest equals render; values unchanged; `/api/projects` 200, `/github/login` 303. UI unchanged (112).
- **Confirmed live:** code-only push `e8f9603` (`REGRESSION-RUN.txt`) to `build-e2e-test` PRD → build
  `…59042e198339`: queued 15:47:11, checking, **backing_up 15:47:57 "Taking an off-site pre-update backup while Odoo
  keeps serving"**, upgrading 15:48:12, succeeded 15:48:28 "deployed without downtime". Job
  `update-cc4e6b21db89f5ddf8de59042e198339` succeeded: type `update`, "Before update to e8f9603b", no creator (a system
  backup, hidden until Show system backups), a transaction-consistent snapshot of revision `b681b7ea` uploaded to
  private storage. Odoo served throughout (`/web/login` 200).

## Connect as user list fixed: one-line query: `platform-setup` 286 (2026-11-25, deployed)

Owner report: the Connect as menu on `build-e2e-test` PRD showed "Could not list Odoo users". The version probe passed;
the query ran, but `json_agg` prints a line break between elements and `psqlRead` keeps only psql's last line, so any
environment with 2+ listed users failed to parse (502). The phase 2 image test covered Odoo, not the portal's list.
Fix: `jsonb_agg(to_jsonb(r) ORDER BY …)::text` (one line). Run read-only against `build-e2e-test-db-2`: one JSON line,
parsed as `2:admin 5:internal`. The portal service account may `get pods/exec` (WebSocket exec) in `hmlab-projects`.
Release record 943,568 bytes (~150 under budget). PR #439 (`19821d5`) deployed (owner approved) from 285,
`--reset-then-reuse-values --wait`, guarded: render diff `connect-users.mjs` and the checksum only; manifest equals
render; values unchanged; the live ConfigMap has the `jsonb_agg` query. `/api/projects` 200, `/github/login` 303.
UI unchanged (112). Owner to retry Connect ▾ on `build-e2e-test` PRD.

## Odoo worker memory limits count address space: `platform-setup` 285, `platform-ui-preview` 112 (2026-11-25, deployed)

Owner report: `build-e2e-test` logged `psycopg2.OperationalError: cannot allocate memory for output buffer` (500 on
`/web/assets/04b27d3/web.assets_web.min.js`) and `Virtual memory limit (…) reached` after every 2–4 requests. Cause:
its Odoo Workers limits were the portal's suggestion, 288 MiB soft / 352 MiB hard (2 HTTP + 1 cron, 1 GiB). Odoo
applies them to **address space**: idle workers measured ~285 MB address space but ~130 MB resident, so they sat at
the soft limit, and saving the 7 MB bundle into PostgreSQL needed more than the 64 MiB left below the hard limit. The
old formula divided pod memory as if the limits were resident memory. Not caused by Connect as (the image switch
restarted the pod; the limits were older). Only `build-e2e-test` had limits set. Branch `claude/worker-limits-virtual`.

- **`worker-limits.mjs` (+ UI mirror):** soft ≥ 448 MiB; hard ≥ soft + 128 MiB; hard − 160 MiB (address-space overhead)
  ≤ pod − 160 MiB reserve; every worker idle (≈150 MiB) fits the pod. The old "all workers at the soft limit fit"
  rule is gone (workers are replaced when they pass it). Suggestion: soft = max(448, round32(share + 288)), hard =
  max(soft + 128, min(pod, soft + 384)): 1 GiB with 2 HTTP + 1 cron → **576/960 MiB**; every suggestion passes the
  rules (tested for 1/2/4 GiB). Field minimums 448/576; the settings note explains address space.
- **`build-e2e-test` fixed now (owner approved):** guarded JSON patch of the two args 288/352 → 576/960 MiB, rolled out
  1/1. The bundle that failed (`04b27d3`, 7.2 MB) then built and served 200 with no error or recycle; the worker that
  built it reached ~344 MiB address space (above the old soft, at the old hard limit). Until this PR is deployed the
  live portal's old rules flag these values on its Odoo Workers page.
- **Checks:** `scripts/check.sh` passed (portal 419 tests); UI 141 tests. The portal release record is at 943,432
  bytes, only ~290 bytes under the 90% budget: the next portal change must make room first.
- **Deploy (owner approved):** PR #437 (`e6191d9`) from 284/111 (111: another session's Backups list UI), both equal
  to renders of `main` before #437; `--reset-then-reuse-values --wait`, guarded on the revisions. Render diffs: portal
  `worker-limits.mjs` and the checksum; UI the new bundle (`index-BkaPO96V.js`) and its file list. Both manifests equal
  their renders; values unchanged. `/api/projects` 200, `/github/login` 303; the served bundle has the new rules and
  note; the new rules accept `build-e2e-test`'s live 576/960 MiB limits.

## Connect as, phase 2: odoo-platform images pinned: `platform-setup` 284 (2026-11-25, deployed)

Owner approved starting phase 2. The module inside the current images was compared with the repository first: it
equals `main` before #431 (frozen `*_v2` copies), so the new layer adds only the Connect as change.
`images/odoo-enterprise/module_layer.py` (new) appended the module layer to each pinned image, without Docker:

| Release | Previous | New `odoo-platform` digest |
| --- | --- | --- |
| `20-community` | `sha256:c33c0afe1f42…` | `sha256:38ebaf648336a344627a6d89a74ed6f131f019e1db29096706ace9445a337457` |
| `18-enterprise` | `sha256:bf87f0f90347…` | `sha256:ff3bba9fe0c9f0d3ee290df77873f1fffe28d4eda774215f4b178c417dc7d13b` |
| `19-enterprise` | `sha256:eb91b6d9ce05…` | `sha256:0328a413480fd1507331294ef0e5cde8eed92c0c6448072e46bb6a14d9ab9a25` |
| `20-enterprise` | `sha256:b577f368a794…` | `sha256:fb67e53f1d76266a4f473a70c68d3bc4ab2d9219834289b8316774fdfb0f8a1b` |
| `10-enterprise` | `sha256:e8d28d13af0e…` | `sha256:c006df1b878bd98f67a221701cc0be21d5d1ff3e38752bcd51655ba8167ab7e6` |

Isolated test (`images/odoo-enterprise/tests/connect-as/run.sh`, throwaway namespace `hmlab-connect-as-test`,
restricted Pod Security, PostgreSQL 18.6; deleted afterwards), **all 5 images ALL-PASSED**: version route answers
`{"connect":3}`; a v2 ticket opens the administrator; Connect as an internal user and a portal user; a ticket works
once; Connect as the administrator by id; refused: public user, inactive user, unknown user, a v2 ticket naming a
user; (17+) a two-factor user is not opened. Odoo 10 ran the Python 2.7 port for real (uid 105).

PR #434 (`c722421`) pins the new digests in `environments/hmlab/values-hmlab-platform-modules.yaml`. The other
session's Odoo 10 harness (`images/odoo-enterprise/odoo10/tests/run.sh`: Connect, refusals, sessions across a
restart, attachments in PostgreSQL, no `--db_password`) also passed on the new 10 image.

- **Before deploy:** live **283** (14:49, another session: PR #433 Backups list, on `main`) equalled a render of
  `main` before #434 (`a020b78`); the installed `odooReleases` equalled the old pin file.
- **Deploy (owner approved):** `helm upgrade platform-setup --reset-then-reuse-values -f
  environments/hmlab/values-hmlab-platform-modules.yaml --wait`, guarded on 283 → **284**. Render diff: only the
  five `odooReleases` images in `github.json` and `checksum/app`. Manifest equals render; values differ only in the
  five images; installation ID kept. `/api/projects` 200, `/github/login` 303. `platform-ui-preview` unchanged (110).
- **Correction:** existing environments do **not** pick the module up on their next deploy: push builds reuse each
  Deployment's image and new Staging copies Production's (see the Enterprise refresh entry). Only new projects and
  SaaS subscriptions get Connect as now. In `hmlab-projects`: 10 × `odoo-platform` `1004c6dce084` (older 20
  Enterprise), 4 × `c33c0afe1f42` (20 Community, the base of the new 20 Community image: `build-e2e-test` and its 2
  Staging, `gh-heshamoscp-project1`), 1 × `e8d28d13af0e` (`odoo10-test`, base of the new 10 image).
- **Next action (owner decision):** move a disposable environment to Connect as. `build-e2e-test` (c33c0) can switch
  to `sha256:38ebaf64…` with only the module layer changed (no module upgrade, a restart). Environments on
  `1004c6dce084` need a module-only image built on that digest (same tool) before they can switch without an
  Enterprise source change.
- **`build-e2e-test` switched (owner approved):** idle (no build lock or running Job), then `kubectl set image
  deployment/build-e2e-test-odoo source=… odoo=…` from `c33c0afe1f42` to
  `odoo-platform@sha256:38ebaf648336a344627a6d89a74ed6f131f019e1db29096706ace9445a337457` (module layer only; no
  module upgrade). Rolled out 1/1; `/hmlab/connect/version` 404 → 200 `{"connect":3}`; `/web/login` 200; no errors
  in the Odoo log. Its two Staging environments keep `c33c0afe1f42`. Later builds reuse the new image. Rollback: set
  both containers back to `c33c0afe1f42…`. Connect as from the portal not yet tried by the owner.

## Odoo 10 phase 3 tested on `odoo10-test`; import fixes; Backups list: `platform-setup` 279/281/283, `platform-ui-preview` 111 (2026-11-25, deployed)

**Phase 3, live on HMLAB.** The owner did the portal steps; the cluster checks were done from `k8s-cp01`.
- **Project:** `odoo10-test` (account `OdooTec`, Odoo 10 Enterprise). The release is offered only for `OdooTec`
  repositories, as designed.
- **Accounting setup:** installing Sales installed Accounting without a chart of accounts, because Odoo 10 installs
  one automatically only when the company has a country. This is standard Odoo 10 behaviour; the owner set it up
  in Odoo.
- **Attachments and sessions:** a 13,866-byte PDF uploaded through the chatter was stored in PostgreSQL
  (attachment 298; 295 attachments, none on disk, no filestore folder, `ir_attachment.location=db`). After
  `kubectl delete pod` the owner was still signed in and the PDF downloaded.
- **Backup:** `backup-odoo10-test-mww6912l-a33758`, 4.4 MB `odoo-sql-zip`, 295 attachments, taken in the portal
  and downloaded.
- **Import:** a note added after the backup was gone, and the PDF was back with the same checksum. Connect worked
  afterwards. The completed import is `import-odoo10-test-mww7y475-67b74f` (check 2m42s; safety backup, restore and
  Odoo ready in 3 minutes).
- The project is **kept**: the owner will test other Odoo 10 databases on it.

**Imports had been broken for every Odoo version since 2026-11-21. PR 426 (`78b5688`), `platform-setup` 279.**
- **Cause:** `hmlab-projects` began enforcing Pod Security `restricted` (`c60c850`). The import check job's
  temporary `postgres` container wasn't hardened, so Kubernetes refused every validate pod.
- **Seen on:** `odootec-platform-project-1` (Odoo 20, twice), `build-e2e-test`, and `odoo10-test`.
- **Fix:** the same securityContext as the other import containers. A test checks every import-job container
  against the restricted profile. Checked with a throwaway pod in the namespace.

**Odoo 10 imports: the import pod user had no passwd entry. PR 430 (`72540fc`), `platform-setup` 281.**
- **Cause:** the import pod runs as uid 26, and Odoo 10 calls `pwd.getpwuid` (in `check_root_user` and
  `service/db.py`), so it crashed with `KeyError`. Odoo 18-20 use `getpass`, which reads `USER`.
- **Fix:** `import10.py` writes a `sitecustomize` into `/work/hmlab-python` that falls back to `USER`.
- **Checked:** in the Odoo 10 image as uid 26 under `restricted`, `base` installed, the data folder was written
  and an attachment was created through `odoo shell`.

**Backups list. PR 433 (`a020b78`), `platform-setup` 283 and `platform-ui-preview` 111.**
- **Owner request:** show imports in the list, and tell user backups apart from system ones.
- **Imports:** completed and rolled-back imports appear as **Import** rows, for every Odoo version.
- **Taken by column:** the GitHub login from **Create Backup**, stored as `createdBy`. Backups taken before this
  change show *User*.
- **Filter:** by default the list shows user actions; **Show system backups** adds the daily, before-update and
  before-import ones.
- **New type `import`:** the safety backup before a Production import is now type `import` ("Before import";
  7-day retention; restorable). Older ones stored as `manual` are recognised by their comment.
- **Release size:** `main` had only 110 bytes of headroom in the Helm release record. `project-backups.mjs` and
  `staging-capacity.mjs` now ship as `.mjs.gz` twins, leaving about 2.3 KB; the rendered ConfigMap was checked to
  load both from `.gz`.

**Deploys:**
- **Method:** each was approved by the owner and made with `--reset-then-reuse-values`. Before each, the live
  manifest equalled the render of `main` without the PR. After each, the manifest equalled the render,
  `/api/projects` returned 200 and `/github/login` 303.
- **Concurrent deploys:** 276-278, 280 and 282 were deployed from other sessions' work. 284 (Connect as images)
  came after 283.
- **Rollback:** the UI with `helm rollback platform-ui-preview 110`. For the backend, don't roll back to 282:
  that would also undo 284 (the Connect as image pins). Revert the PR on `main` and redeploy instead.

**Not seen signed in:** the new Backups tab (the owner was asked to check `odoo10-test → Backups`).

**Still pending, kept by the owner:** Trivy/SBOM for the 18/19/20 images, a portal Create Project test on them,
and the DigitalOcean installer image lock.

## Connect as, phase 1: code: `platform-setup` 282, `platform-ui-preview` 110 (2026-11-25, deployed; images not yet rebuilt)

Owner request: Odoo.sh-style **Connect as**. Owner decisions: internal **and** portal users; project Admins only;
projects and SaaS (SaaS: platform owner only). Plan: phase 1 code (this PR), phase 2 rollout (rebuild the
`odoo-platform` images with the new module, pin them, deploy, environments pick it up on their next deploy) — each
phase 2 step needs owner approval. Branch `claude/connect-as`.

- **Odoo module** (`hmlab_shared_state`, its 18/19 variant `_legacy`, and the Odoo 10 port in
  `images/odoo-enterprise/odoo10`): ticket purpose `odoo-connect-v3` carries `user` (Odoo user id); v2 stays
  administrator-only and may not carry a user. An older module refuses v3, so a Connect as ticket can never open
  an administrator session by mistake. The controller reads the signed ticket to find the user, refuses inactive
  users and service records (`user_root`, `public_user`, `default_user`, `template_portal_user`; Odoo 10:
  `public_user`, `default_user`), then authenticates; `_check_credentials` validates and consumes the ticket again
  and signs in only as that exact user. MFA stays `default` (two-factor users cannot be opened). New public route
  `GET /hmlab/connect/version` → `{"connect":3}`; no data model change (no module upgrade needed).
- **Bundles:** the immutable `project-shared-state-v2`/`-18-v2`/`-19-v2` ConfigMaps now read frozen copies
  (`modules/hmlab_shared_state_v2`, `_legacy_v2`, identical to before) so they never change. Only 5 deployments
  use a bundle (`-v2`: `hmlab-ee20-verify` and its 2 Staging, 2 demos); every release ships the module in its image,
  so Connect as reaches environments through the phase 2 images. No `-v3` bundle (it pushed the portal release
  record over budget; now 89%, ~1.6 KB under the 90% budget).
- **Portal:** `GET /api/project-connect-users?project=&branch=` (Admins; owner on SaaS) probes
  `/hmlab/connect/version` (cached 5 min / 30 s) and lists up to 500 active users (`id`, `login`, partner name,
  `share`, administrator flag) read-only from the environment's PostgreSQL primary (`connect-users.mjs`,
  `psqlRead` in `tenant-users.mjs`). `/github/connect?as=<id>` signs v3 for Admins (owner on SaaS) and logs
  `Connect as: <github login> opened <environment> as Odoo user <id>`.
- **UI:** `ConnectMenu`: Connect plus ▾ menu with search, Administrator / Internal / Portal tags; on the History
  card, the redesign branch heading and the SaaS workspace (owner). An environment without the new module shows
  "Connect as arrives with this environment's next deploy".
- **Checks:** `scripts/check.sh` passed (module tests: v3 claims, named-user-only sign-in, service accounts refused,
  Odoo 10 port source); 5 portal tests; UI 139 tests. The Odoo 10 port is not executed here (no Python 2.7): test it
  in the phase 2 image test.
- **Before deploy:** live `platform-setup` **281** (14:26, another session: PR #430 `fix/odoo10-import-uid`, on `main`)
  equalled a render of `main` just before #431 (`72540fc`); values unchanged.
- **Deploy (owner approved):** PR #431 (`5b88930`) from 281/109, `--reset-then-reuse-values --wait`, guarded on the
  revisions. Render diffs: portal `github.mjs.gz`, `connect-users.mjs` (new), `tenant-users.mjs`, checksum (module
  bundles unchanged: frozen copies are identical); UI the new bundle (`index-C6Mp-yhZ.js`) and its file list. Both
  manifests equal their renders; values unchanged.
- **After deploy:** both Deployments 1/1; `/api/projects` 200, `/github/login` 303, `/api/project-connect-users` and
  `/github/connect?as=` 403 without a session; the served bundle has the Connect as menu. An existing environment
  answers 404 on `/hmlab/connect/version`, so its menu says Connect as arrives with its next deploy.
- **Next action (phase 2, owner approval per step):** rebuild the `odoo-platform` images (20 Community, 18/19/20
  Enterprise, 10) with this module (coordinate with the odoo-enterprise-images session), test them in isolation
  (including the Odoo 10 port and a two-factor user), pin them in `values-hmlab-platform-modules.yaml`, deploy, then
  redeploy a disposable test environment first.

## Merge any Staging or Development branch into another branch: `platform-setup` 280, `platform-ui-preview` 109 (2026-11-25, deployed)

Owner request: besides Staging→PRD and Development→PRD, merge Staging→Staging and Development→Development, with the
merge UI and locking handled for many developers. Owner decisions: any Staging/Development branch into any other
branch (Staging↔Development included); **Production is never a merge source**; source checks must have passed;
Admins only. Branch `claude/merge-any-branch`.

- **`mergeBranchCode`** takes `target` (default PRD). Into PRD: unchanged gates (Production Ready on its commit;
  Staging source Ready on its commit; Development source checks passed for the exact commit). Into Staging or
  Development: same source rule, and the target must have no build or rollout running (it may be on a failed
  commit, so a merge can fix it). Same branch, `.`/`..`, a deleted GitHub branch (404) or an unconfigured Staging
  are refused. Preview adds `targetType`. Commit message `Merge <source> into <target> via HMLAB` + `Merged-by`.
- **Route** `/api/project-merge?target=` locks the target and source environments (scoped locks) and queues
  the target's build like a push.
- **UI:** drag ≡ onto any other branch (Production column or a Staging/Development entry, highlighted while
  dragging) or click Merge; the dialog "Merge branches" has an **Into** picker grouped by Production / Staging /
  Development, a From → Into diagram coloured by target kind, and a target-specific note. Toolbar: "Merge into
  another branch…".
- **Checks:** `scripts/check.sh` passed (4 new merge tests); UI `npm run package` passed (136 tests).
- **Before deploy:** live `platform-setup` was **279** (13:57, another session: PR `fix/import-postgres-pod-security`,
  `0b69d9a`, on `main`; only `project-imports.mjs.gz` changed and its content equals `main`). Values unchanged.
- **Deploy (owner approved):** PR #428 (`df9f868`) from 279/108, `--reset-then-reuse-values --wait`, guarded on
  the revisions. Render diffs: portal `github.mjs.gz`, `project-merge.mjs` and the checksum (the 279 import fix
  kept); UI the new bundle (`index-BRwB0qem.js`) and its file list. Both manifests equal their renders; values
  unchanged.
- **After deploy:** both Deployments 1/1; `/api/projects` 200, `/github/login` 303, `/api/project-merge` 403
  without a session; the served bundle has "Merge branches" and the new drag hint. Not yet tried in a browser.

## Refused Connect GitHub tokens ask the creator to reconnect: `platform-setup` 278, `platform-ui-preview` 108 (2026-11-25, deployed)

After `platform-setup` 277 the portal logged "Missing-branch audit: … GitHub request failed (401)" every minute for
`gh-heshamadminstrator-project1` (`heshamadministrator`, GitHub 358321907) and `gh-heshamoscp-project1`
(`heshamoscp`, 359612434), both trials in the creators' own accounts. Their saved Connect GitHub tokens (22 and
23 Nov, classic OAuth tokens of "OdooTec Portal Sign-in", which do not expire) are refused by GitHub: revoked on
GitHub or by GitHub. The portal checked only that a token was saved, so it still showed them as connected and
every repository action failed with a bare 401. Branch `claude/github-token-refused`.

- **Fix:** tokens read from `portal_catalog.github_accounts` are remembered in memory. A 401 for one removes
  that row only if it still holds the same sealed token (a reconnect meanwhile is kept), logs once
  ("GitHub refused the saved token of <login> (<id>); they must reconnect GitHub from Projects."), and the
  request fails with 409 "The project owner must reconnect GitHub from Projects." Installation and owner
  tokens are never affected.
- **Then:** the creator's Projects shows Connect GitHub again (`creator.github.connected` false); the
  missing-branch audit logs a disconnected project once and skips it until reconnect; `/api/projects` adds
  `githubDisconnected` for such projects (owner and that creator), shown as "GitHub: Disconnected" on the card.
- **Checks:** `scripts/check.sh` passed (5 new tests); UI `npm run package` passed (134 tests).
- **Deploy (owner approved):** PR #425 (`a41139f`), `--reset-then-reuse-values --wait` from 277/107. Render diffs:
  portal `github.mjs.gz`, `branch-delete.mjs`, `customer-github.mjs` and the checksum; UI the new bundle
  (`index-Dq2QYBA0.js`) and its file list. Both manifests equal their renders; values unchanged.
- **After deploy:** both Deployments 1/1; `/api/projects` 200, `/github/login` 303; the served bundle has the
  disconnected label. Within the first audit the portal logged, once each: "GitHub refused the saved token of
  heshamadministrator (358321907) …" and "… of heshamoscp (359612434) …", then one "must reconnect" line per
  project, and nothing more. `portal_catalog.github_accounts` now holds only `heshammostafa77`. To use the two
  trial projects again, sign in as each test account and click Connect GitHub.

## Concurrent changes: scoped locks replace the portal-wide lock: `platform-setup` 277, `platform-ui-preview` 107 (2026-11-25, deployed)

Owner report: "Another environment is being provisioned. Try again shortly." appeared at random on merges and
project deletion. Cause: one in-memory flag for the whole portal (`provisionOne`), refused at once (no waiting),
and held every 5 s by three background jobs (SaaS provisioning, SaaS retirement, Kit updates) while they walked
every project, and by project deletion clean-up for its whole duration. Branch `claude/scoped-locks`.

- **`project-locks.mjs` (new, in `setup.yaml`):** scopes are the whole project, one environment (project +
  branch), or a named key (`capacity`, `kit-rollout:<solution>`). Different projects never conflict; different
  branches of one project do not conflict. All scopes are taken at once (no lock-order deadlock), the queue is
  first come first served (a whole-project request is not starved), nested calls reuse held scopes, and a
  timeout returns 409 naming the holder ("sara is deleting Staging STG-2").
- **Scopes:** merge = PRD + source branch; Staging delete = that branch; create Staging = new branch + PRD +
  `capacity`; rename and project deletion = whole project; create project = `capacity`; Store/Demos calls = the
  subscription's project (+ `capacity` for reserve, restore, retry, sizing).
- **Waits:** 60 s for browser actions (routes allow 30 min; client 120 s); 30 s for create project (its route
  allows 90 s); 8 s for Store/Demos internal calls (their client gives up at 10 s; Store jobs retry a 409).
- **Background:** SaaS provisioning, retirement, Kit update, branch clean-up and every build-worker step use
  `tryRun` on their own project or environment and skip it while busy; project deletion waits for its own
  project only. Store/Kit/retirement/branch-delete modules take the lock with the subscription or project id.
- **Records:** Staging delete and create retry a record write that lost a version race (other branches of the
  project now write it at the same time). Shared subscription codes were already versioned with retries.
- **UI:** `/api/projects` adds `activity` per project (branch, label, login; build steps omitted). A busy branch
  shows a "busy" tag and a line above the branch; a slow action reads "Waiting for its turn: …".
- **Limits:** state is in memory; the portal runs one replica (Recreate). A multi-replica portal (DigitalOcean)
  needs a shared backend, e.g. Kubernetes Leases, behind the same interface. Create project still holds
  `capacity` for its whole run (tens of seconds); narrowing it to the check-and-reserve step is a follow-up.
- **Checks:** `scripts/check.sh` passed (portal tests include 10 lock tests and wiring checks); UI
  `npm run package` passed (133 tests).
- **Deploy (owner approved):** PR #423 (`bd41bee`), `--reset-then-reuse-values --wait` from 276/106. Render diffs:
  portal `builds.mjs.gz`, `github.mjs.gz`, `saas-updates.mjs.gz`, `branch-delete.mjs`, `saas-retirement.mjs`,
  new `project-locks.mjs` and the checksum; UI the new bundle (`index-ct0ekAy4.js`) and its file list. Both
  manifests equal their renders; values unchanged.
- **After deploy:** both Deployments 1/1; `/api/projects` 200, `/github/login` 303; the served bundle has the busy
  tag and "Waiting for its turn". Portal log after start: only "Missing-branch audit … GitHub request failed
  (401)" for `gh-heshamadminstrator-project1` and `gh-heshamoscp-project1` (branch-audit code not changed here;
  to investigate separately). Concurrent use by several people not yet tried live.

## Branch History merge cards, Odoo.sh style: `platform-setup` 276, `platform-ui-preview` 106 (2026-11-25, deployed)

Owner request (comparing an Odoo.sh screenshot with ours): make History look like Odoo.sh's for merges.
PR #421 (`349226e`).

- **Merged commits grouped:** `/api/project-commits` adds `parents` and, for a merge, `merged` (up to 50,
  newest first) and `mergedTotal` from GitHub `compare/<parent1>...<parent2>`, cached per merge SHA
  (new `project-history.mjs`, registered in `setup.yaml`). Commits listed under a merge on the same page get
  no card of their own; more than 50 links to the GitHub compare page.
- **Who merged:** a portal merge's commit message ends with `Merged-by: <login>` (safe GitHub logins only).
  The API returns `mergedBy` only for commits authored by a GitHub App, so a typed trailer is ignored.
  Merges made before this change still show the App.
- **One status per card:** Running (+ Connect), the build's progress or failure, Replaced, Not running or
  No build, plus one Logs link. Removed: Deployment ready, Errors / warnings, Previous deployment, No
  retained build. Relative times ("12 minutes ago"), exact time on hover; one bordered commit list.
- **Checks:** `scripts/check.sh` passed; UI `npm run package` passed (130 UI tests). Not checked in a browser.
  The guide's History text is updated; its PDF and History screenshot need re-rendering after a deploy.
- **Before deploy:** live `platform-setup` 275 and `platform-ui-preview` 105 (deployed earlier the same day, not
  yet in this checkpoint) each equalled a render of `main` `1ebc67d` with the installed values.
- **Deploy (owner approved):** `--reset-then-reuse-values --wait`. Render diffs: portal `github.mjs.gz`,
  `project-history.mjs`, `project-merge.mjs` and the app checksum; UI the new bundle (`index-DCZ7EwKm.js`,
  `index-BhJFAZLy.css`) and its file list. Both manifests equal their renders; both values are unchanged
  (GitHub installation ID kept).
- **Checks:** both Deployments 1/1; `/api/projects` 200, `/github/login` 303, `/api/project-commits` 403 without
  a session; the served `/ui-preview/assets/index-DCZ7EwKm.js` contains the merge cards. Not yet seen by the
  owner in a browser: the first portal merge after this deploy is the first to show "merged via HMLAB".

## Odoo 10 Enterprise for OdooTec projects: `platform-setup` 275, `platform-ui-preview` 105 (2026-11-25, deployed)

Owner request: an Odoo 10 Enterprise release for OdooTec projects only, then a disposable test project
for PostgreSQL attachments, backup and import. Plan agreed with the owner: (1) images and an Odoo 10
platform module tested in isolation, (2) portal changes, (3) disposable project test.

**Phase 1 done.** Sources: `/home/ubuntu/odoo_enterprise/10/` on `k8s-cp01` (Enterprise `a27e3599eaca`,
2020-11-01; themes `3b950ac178e4`). Base: official `odoo:10.0` from 2019 (Debian jessie, Python 2.7),
copied unchanged; see `providers/hmlab/registry/README.md` for the build and the Odoo 10 differences.

| Image | Digest |
| --- | --- |
| `odoo-enterprise` `10.0-eea27e3599eaca-th3b950ac178e4-b7bbade53c6b-c19d33d8e` | `sha256:4bbfebe58e15139f0af997aa1a18d59ce131ba0a92263b0180fec3557dbd9fa1` |
| `odoo-platform` `10-enterprise-…-mfc5065c5` (with the Odoo 10 `hmlab_shared_state`) | `sha256:95af8f0718af48e20e1eeef92574f7024e95fce6805310fdd8a346c6c1ab0a64` |

Isolated test (throwaway namespace `hmlab-odoo10-test`, deleted; PostgreSQL 18.6 with SCRAM; non-root
under `restricted`), all passed: install of `web_enterprise`, `theme_anelusia` and the module (~35 s);
all 249 attachments in PostgreSQL after install and 0 files at the end; password and Connect sessions
stored in `hmlab_http_session`; Connect 303 to `/web` with a working administrator session; replayed,
wrong-origin, bad-signature, expired and other-database tickets refused with 403; a ticket refused as a
login-form or XML-RPC password; sessions and attachments survive a server restart; logout ends the
session; no process has `--db_password`. Issues found and fixed during the test: Odoo 10 rejects an
empty addons folder; Odoo 10's `force_storage()` skips field attachments; `session_token` must stay a
`str` for Python 2's `compare_digest`; Odoo 10 has no `request.redirect()` and no `make_response(status=)`;
psycopg2 2.5 refuses keyword arguments with a DSN.

Not done: Trivy/SBOM (the jessie base will show many unfixable findings, which is why the release must
stay OdooTec-only). Nothing is configured in the portal; no project can select Odoo 10 yet.

**Phase 2 (portal support) implemented, not deployed** (branch `claude/odoo10-portal`, stacked on the
phase 1 PR): `odoo-runtime.mjs` (per-version Python, runners, user and command line);
`odooReleases[].accounts` (enforced in all three Create Project paths, hidden from creators, trials, SaaS
packages, the Store and Demos; the UI filters by the chosen account); `build-runner-10.py` and
`import-worker-10.py` (Python 2.7); the import's dump/ZIP moved to the PostgreSQL-image publish step for
Odoo 10; pod hardening as 105:109; the Shell's `--no-xmlrpc`; and the `10-enterprise` release
(`accounts: [OdooTec]`) in `values-hmlab-platform-modules.yaml`. `_hmlab_move_to_database()` now verifies
each file's SHA-1 before moving it (Odoo 10 reads a missing file as empty data), so `odoo-platform` 10 is
now `sha256:e8d28d13af0e18adc4061c94f7d1089eadbd7ca5c3a13c9653925d032b44955f`.

Isolated end-to-end test on the real image (PostgreSQL 18.6, all passed): extract and fresh build with a
repository module (247 attachments, all in PostgreSQL; Connect initialized), a version bump upgraded, the
server started with the deployment's arguments, a repository without addons (placeholder), a check build
(neutralized, no crons, "tests are not run" warning), and an import of a filestore-based Odoo 10 database
(247 files verified then moved; a missing file refused before Odoo runs; ZIP made in the PostgreSQL image).

PRs 418 (phase 1, merge `d869b23`) and 419 (phase 2, merge `1ebc67d`) merged with CI green.

**Deployed 2026-11-25 with owner approval**, both with `--reset-then-reuse-values`:

- **`platform-setup` 274 → 275** (11:44 UTC) from `1ebc67d`'s chart plus an override with the full
  `odooReleases` list from `values-hmlab-platform-modules.yaml` (the four existing entries unchanged,
  `10-enterprise` added). Before: the live manifest equalled the render of `93030bb`. After: the manifest
  equals the render, the installation ID is kept, `10-enterprise` is listed with `accounts: [OdooTec]`,
  `/api/projects` 200, `/github/login` 303.
- **`platform-ui-preview` 104 → 105** (11:45 UTC), packaged from `1ebc67d` (account filter in Create Project).
- `demos-engine` was not upgraded (no Odoo 10 for Demos).

Phase 3 (the live test) is recorded in the newer section "Odoo 10 phase 3 tested on `odoo10-test`" above.

## Enterprise 18/19/20 sources refreshed: `platform-setup` 274, `demos-engine` 29 (2026-11-25, deployed)

The owner supplied current `odoo/enterprise` and `odoo/design-themes` checkouts on `k8s-cp01` under
`/home/ubuntu/odoo_enterprise/<major>/` (outside Git; clean, on the `18.0`/`19.0`/`20.0` branches).
`images/odoo-enterprise/refresh_sources.py` (new, no Docker needed) replaced only the Enterprise
and theme layers of the six images in use; every other layer is byte-identical. It pushed with the
existing `hmlab-platform/hmlab-registry-build` Secret (written to a 0600 scratch file, then shredded).

| Release | Enterprise / themes commit | Demos `odoo-enterprise` | Portal and Store `odoo-platform` |
| --- | --- | --- | --- |
| 18 | `e7ac1edf3b16` / `a1176418b72b` | `a53f4fe63ddc` (was `0ad14da5cae3`) | `bf87f0f90347` (was `915d204fe35f`, keeps the N3 entrypoint) |
| 19 | `60a6c38366cb` / `bce0f9715387` | `374001f4b14e` (was `788c57f1cb0f`) | `eb91b6d9ce05` (was `36d40fb7622f`) |
| 20 | `19f40fc55c9e` / `05fb8beb8341` | `7ab45154b232` (was `0874db018c76`) | `b577f368a794` (was `1004c6dce084`) |

Checks: layer sizes match the previous images (Enterprise 72/93/107 MiB, themes 133/103/207 MiB);
the 20.0 Enterprise file list differs from the 2 November layer only by upstream module changes; the
`odoo-platform` 20 digest equals the earlier dry run (deterministic). Not done: Trivy/SBOM (no Trivy
on `k8s-cp01`; the OS and Python layers are unchanged).

Runtime test (2026-11-25, owner-approved, throwaway namespace `hmlab-ee-refresh-test`, deleted
afterwards): one Pod per image, the new image as its non-root user under the `restricted` Pod
Security profile, with a disposable PostgreSQL 18.6 sidecar. Each created a fresh database with
`web_enterprise` and `theme_anelusia` (plus `hmlab_shared_state` from `/opt/hmlab/addons` on
`odoo-platform`), then served `/web/login` 200 and `/web/health` `pass`.

| Image | Init | Installed modules |
| --- | --- | --- |
| `odoo-platform` 18 / 19 / 20 | 69 s / 102 s / 49 s | 50 / 56 / 59 |
| `odoo-enterprise` 18 / 19 / 20 | 52 s / 78 s / 55 s | 49 / 55 / 58 |

The only log line was a docutils "Unexpected indentation" warning from a module description on 18.
Not covered: portal provisioning, Connect, attachments and upgrades of existing databases.

PR 416 (merge `81e9e32`) pins the new digests in `environments/hmlab/values-hmlab-platform-modules.yaml`,
`values-hmlab-github.yaml` and `environments/hmlab-demos/engine.yaml`.

**Deployed 2026-11-25 with owner approval**, both with `--reset-then-reuse-values` plus an override
file holding only the full `github.provisioning.odooReleases` list from those values files:

- **`platform-setup` 273 → 274** (10:21 UTC) from `main`'s chart: before the upgrade, `main` rendered
  with the live values equalled the live manifest. The reviewed diff was only `github.json`
  (`odooReleases[1..3].image`) and `checksum/app`. The deployed manifest equals the reviewed render, the
  installation ID is kept, the new pod's `/app/github.json` holds the new digests, `/api/projects` 200 and
  `/github/login` 303.
- **`demos-engine` 28 → 29** (10:22 UTC) from the chart stored in release 28. `main` carries portal
  changes not yet deployed to the engine, so its chart was not used. The stored chart rendered equal
  to live; the diff was only the three `odooReleases` images and `checksum/app`. The deployed manifest
  equals the reviewed render, the installation ID is kept, and `https://portal.demos.dev.odootec.com/` returned 200.
- Rollback: `helm rollback platform-setup 273` and `helm rollback demos-engine 28`. The old images stay
  in the registry.

Existing workloads were not changed and keep their images: in `hmlab-projects`, 8 × `odoo-platform`
`1004c6dce084`, 4 × Community `c33c0afe1f42` and 3 × `odoo-enterprise` `0874db018c76`; in
`demos-projects`, 3 × `0874db018c76`. Push builds reuse each Deployment's image (`builds.mjs`), and new
staging environments copy it (`project-workload.mjs`), so only new projects and demos get the new
sources. Moving an existing project (new image plus `-u` of its Enterprise modules) is a separate,
per-project decision.

Next action: optional follow-ups. (1) Trivy scan and SBOM of the six new images, from a machine
with Trivy, for example the publishing VM. (2) A portal Create Project test on Enterprise 18/19/20
with the new images (Connect, attachments). (3) Update the DigitalOcean installer lock
(`providers/digitalocean/installer/images/odoo-images.lock.json`), which still lists the old digests.

## CI runners: gitleaks in the runner image (2026-11-23, deployed)

Main's CI run 45251176267 was cancelled: the guard job's gitleaks download from GitHub releases
stalled for 9.5 minutes (10-minute limit); since 17:30 UTC it had taken 4–6 minutes several times.
The runner image (`providers/hmlab/ci-runner/vm/Dockerfile`) now installs gitleaks 8.30.1,
checksum-verified, and `ci.yml` uses it when the version matches, else downloads with a stall
timeout (PR 412). **Deployed 2026-11-23 20:04 UTC** on VM 210: the live
`/etc/hmlab-ci/runner/Dockerfile` matched main's previous version (backup
`/root/runner-Dockerfile.bak-20261123`); `hmlab-ci-refresh` rebuilt `hmlab-ci-runner:current` in
78 s (log `/root/hmlab-ci-refresh-20261123.log`); `gitleaks version` in the image prints 8.30.1,
Trivy is unchanged at 0.70.0, and the package cache was not recreated. Runners started before the
rebuild still download until they are used up.

## CI runners: Alpine packages through the runner VM's package cache (2026-11-23, deployed)

On 2026-11-23 dl-cdn.alpinelinux.org gave HMLAB about 34 KB/s. `apk add git` in the
portal-catalog image build ran past the 20-minute job limit and cancelled main's CI (run
45229346682); the next PR's job took 10 minutes. The package cache (`hmlab-ci-pkg-cache`,
`providers/hmlab/ci-runner/vm/pkg-cache.conf`) now also proxies Alpine (port 8073), and
`scripts/ci/hmlab-buildkit-mirror.sh` passes `ALPINE_MIRROR` to image builds, which
`images/portal-catalog/Dockerfile` uses for its install only. Tested with a throwaway container on
VM 210: 301 s uncached, 3 s cached; the built image keeps the standard repositories (PR 407).
**Deployed 2026-11-23 18:39 UTC** on VM 210, while no job used the cache: the live
`/etc/hmlab-ci/pkg-cache.conf` matched the old template rendered with resolver 169.254.53.53 and
20g, so only the Alpine server was added (backup `/root/pkg-cache.conf.bak-20261123`), then
`hmlab-ci-refresh` recreated `hmlab-ci-pkg-cache` (label `f26df4f505b64ee1-a8b39bd9cf0f`).
Ports 4873, 3141 and 8073 answer 200; a second APKINDEX fetch was a cache HIT. The first CI build
through it (PR 409) installed via the cache (356 s cold). **Side effect:** 11 runners started
just before the swap were attached to the old container; two of their jobs (PR 409) failed with
`Failed to resolve 'pkgcache'` and passed on re-run. `hmlab-ci-refresh` now reattaches a
recreated cache to waiting runner networks (PR 409; installed on VM 210 2026-11-23, sha256
`febbd4bf…`, backup `/root/hmlab-ci-refresh.bak-20261123`). The same
evening hmlab2's DNS (1.1.1.1 only) failed intermittently; with three GitHub 422s before it, the
controller backed off to 10 minutes and the pool sat at 1–2 runners from 18:40 to 19:01 UTC. Rollback: restore
the backup and run `hmlab-ci-refresh`. Publishing (VM 211) has no package cache and still
fetches from dl-cdn (portal-catalog publish took 8.7 minutes that evening). See [PROXMOX-CI-RUNNERS.md](PROXMOX-CI-RUNNERS.md).

## Portal pentest prepared; test VM created, not started (2026-11-23)

[`docs/security/pentest/`](security/pentest/README.md) holds the plan for a
penetration test of the three portals (`portal.dev`, `store.dev`, `portal.demos.dev`): phase A from
an isolated Proxmox test VM, phase B an external edge pass, phase C a third-party pentest on
DigitalOcean before go-live. No scan was run. A read-only Proxmox check found one flat, non-VLAN bridge and the
Proxmox firewall off, so the VM design uses the existing bridge with a Proxmox VM firewall that
allows only the portal Gateway on 80/443 (a cabled spare port to the FortiGate is the stronger
option). Next: the owner approves the rules of engagement, sets
the dates, creates the test accounts and reviews the VM steps.

**Owner-approved, 2026-11-23:** VM 220 `pentest-vm` was created on the Proxmox host as a full clone
of the Ubuntu 24.04 cloud template (4 vCPU, 8 GiB, 60 GiB, `vmbr0` with `firewall=1`, onboot off).
It is **stopped and has never booted**.

**Owner-approved, 2026-11-23:** `TEST-VM.md` steps 2 and 3 applied. The host firewall file is
written disabled, the datacenter firewall is on with ACCEPT policies, and VM 220 has its own
firewall in test mode (out only to the portal Gateway on 80/443, IP and MAC filter, all else
dropped). The Proxmox UI, the three portals, the nodes, the backup storage VM and the CI runners
answered before and after. Bridged traffic now passes iptables, so `INVALID` packets are dropped
for all VMs on `vmbr0`. Rollback: delete `cluster.fw` and `host.fw`, `pve-firewall restart`. Cloud-init
now has the fixed address, user `pentest` and a dedicated VM-only key from `k8s-cp01`. The VM firewall
also allows SSH in from `k8s-cp01` only (applied 2026-11-23). Setup done the same day:
tools installed in setup mode (ZAP from the Snap store, because GitHub release downloads ran at about
3 KB/s), setup rules removed, isolation check passed on every line, snapshot `tools-ready`, VM
**stopped**. Next: the owner's prerequisites (dates, rules of engagement, test accounts).

**2026-11-23, owner-approved, signed-out checks run** (19:20–20:10 UTC, from VM 220):
headers, TLS, 47 unauthenticated paths, cross-site and Shell origin refusals, forged cookies,
unsigned webhooks, ffuf discovery, nuclei (1 524 templates, 0 matches) and sign-in throttling with
made-up addresses. All passed; four Info notes. See
[RESULTS-2026-11-23-signed-out.md](security/pentest/RESULTS-2026-11-23-signed-out.md). VM 220 is
stopped. Next: the owner creates the test accounts; signed-in Phase A, then Phase B.

## Store Updates hide all-retired rollouts: `odootec-store` 82 (2026-11-23)

PR #398 (`d254475`) deployed, image `sha256:171177f4…`. This follows #396 after the owner's feedback.
A finished rollout is shown only while at least one of its customers is still active, and lists only
those. The 13 Nov rollout (Talabat and aqary, both retired) is no longer shown. Single-customer
updates, such as KFC's today, stay in that customer's Status column.

- **Deploy:** the render diff was the image on web and worker, plus the schema hook. The manifest
  equals the render, and only `image` changed in values.
- **Checks:** web and worker 1/1; `/`, `/sign-in` and `/account` return 200; the served bundle
  contains the change.
- **Kit release:** the Kit's PRD is now at `a99cb666` ("Update 2 by HM"). Customers still pin
  `81e5fed2`; the owner pins the new commit in Settings → SaaS Packages to offer it as an update.

## Store Updates show the last rollout as history: `odootec-store` 81 (2026-11-23)

PR #396 (`4977a71`) deployed, image `sha256:c9b3a0ad…`. Store → Admin → Updates had kept showing the
13 Nov rollout `a1b59550` (Talabat, aqary) as if those customers were current. KFC's later update
was done on its own row, not as a rollout, so the old card stayed on top.

- **Now:**
  - a finished rollout is titled "Last rollout · <date>" and folded behind a summary such as
    "2 customers · 2 retired since";
  - customers retired, deleted or gone since then carry a "Retired since" badge (the
    `retired` field from `GET /api/admin/updates/rollout`);
  - scheduled, running and paused rollouts stay open.
- **Deploy:** `--reset-then-reuse-values --set image=…`. The render diff was the image on web and
  worker, plus the schema hook. The manifest equals the render, and only `image` changed in values.
- **Checks:** web and worker 1/1; `/`, `/sign-in` and `/account` return 200 (`/account` returned 503
  once during the restart); the served bundle contains the new card.

## Demos portal shows demo creation time: `odootec-demos` 15 (2026-11-23)

PR #402 (`1bb00e5`) deployed, image `sha256:ce123e0f…` (publish run 45184182981). The time runs
from `created_at` (the consultant's request) to `ready_at`, so it includes any wait in the queue.
No server or schema change; `apps/demos/src/creation-time.js`.

- **Consultant, My demos card:** a "Creation time" row, or "Creating: N so far" while the demo is
  being built.
- **Administrator:** in All demos, "Created in …" under the status; in the Errors dialog, a
  "Creation time" row. A demo that failed before becoming ready shows no time.
- **Deploy:** `--reset-then-reuse-values --set image=…`. The render diff was the image on web and
  worker only, and only `image` changed in values.
- **Checks:** web and worker 1/1; `/`, `/sign-in` and `/api/session` return 200; the served bundle
  contains the new labels. Rollback: `helm rollback odootec-demos 14`.

## Proxmox CPU temperature alerts live: PrometheusRule `hmlab-capacity` (2026-11-23)

New group `hmlab-proxmox-thermal` in `providers/hmlab/manifests/monitoring/alerts.yaml`:
`HMLABProxmoxCPUHot` warning at or above 80 °C for 10 minutes, critical at or above 92 °C for
2 minutes, e-mailed to `hmr@odootec.com`. It uses the existing Proxmox exporters; nothing changed on
the Proxmox hosts. A server-side dry run passed and the live diff showed only the new group.
Applied on November 23 with `kubectl apply -f providers/hmlab/manifests/monitoring/alerts.yaml`
(context `kubernetes-admin@kubernetes`, all three nodes Ready). Prometheus loaded both rules:
`health=ok`, inactive, evaluating `hmlab` 45 °C and `hmlab2` 70 °C/70 °C. To revert, remove the
`hmlab-proxmox-thermal` group and apply the file again.

Readings from Prometheus: `hmlab2` packages at 73 °C and 77 °C (high 85 °C, critical 95 °C), median
66 °C and 71 °C over November 16–23 at about 3 % CPU, with one-minute spikes up to 94 °C and 88 °C;
`hmlab` at 38 °C (critical 100 °C). Replaying that week fired neither alert. `hmlab2` idles warm for its
load: plan cleaning, a BIOS fan-mode check and, if needed, repasting in a maintenance window. Not urgent.
See [monitoring README](../providers/hmlab/manifests/monitoring/README.md#proxmox-cpu-temperature).

## Infrastructure OpenEBS tab and LVM allocate/release check (2026-11-23)

- **Live check of OpenEBS LVM (`hmlab-lvm`)** in a throwaway namespace `lvm-check-poc` (deleted
  afterwards): a 1 GiB claim got a Ready logical volume on k8s-w02; 200 MB written; online growth to
  2 GiB kept the data (md5 OK) and took 2 GiB from the volume group; deleting the claim left the PV
  Released (Retain, data kept); switching it to Delete (the project-deletion step) removed the PV,
  the LVMVolume and the logical volume, and k8s-w02 free space returned to 284668 MiB / 13 LVs.
  Afterwards: 32 LVMVolumes = 32 `hmlab-lvm` PVs, all Ready/Bound, no Released PVs or orphans.
  Controller log errors (48 h) were retried update conflicts and cancelled gRPC calls only.
- **OpenEBS tab** (PR 393, merge `ea75807`): Infrastructure → OpenEBS shows each worker's LVM volume
  group (size, allocated, free, LV count; warn 80 %, bad 90 %), every logical volume joined to its PV
  and claim, and flags LVs without a PV or OpenEBS PVs without an LV. The infrastructure reader
  ClusterRole gained read-only `lvmnodes`/`lvmvolumes`. Without the OpenEBS API (404) the view says
  it is not installed and no collection error is shown.
- **Deployed 2026-11-23:** `platform-setup` 272 → **273** and `platform-ui-preview` 103 → **104**, both
  with `--reset-then-reuse-values`. Before each upgrade the live manifest equalled the render of
  `ea75807^1`; the diffs were the compressed `infrastructure.mjs`, the RBAC rule and app checksum
  (portal) and the main bundle `index-DV_1B6r-.js` plus `index.html` (UI). After: manifests equal the
  renders, the service account can list both resources, `/api/projects` 200, `/github/login` 303.
  Not yet seen signed in: the tab's rendering with live data (an administrator should open
  `/infrastructure?view=openebs`). Rollback: `helm rollback platform-ui-preview 103` and
  `helm rollback platform-setup 272`.

## Settings → Trials: `platform-setup` 272, `platform-ui-preview` 103 (2026-11-23)

PR #392 (`fee411f`) deployed. A new owner-only **Settings → Trials** screen (also in the Studio
sidebar) lists every GitHub account that used its free trial (`trials-<githubId>` in
`subscription-activation-codes`), with its login and each trial project's state: running, ended,
subscribed, being deleted or deleted.

- **Reset trial** replaces the manual SQL reset. It is allowed only when every trial project of
  that account is deleted, and the project list the owner saw must still match (409 otherwise).
  It removes `trials-<id>` and any orphan derived trial code, so the same name can start again.
  Each reset is logged as `Trial reset: github id … by …`.
- **API:** `GET`/`DELETE /api/admin/trials` (owner, origin and `X-HMLAB-Project` checks).
- **Deploy:**
  - portal render diff: `project-creators.mjs`, `subscriptions.mjs`, `github.mjs.gz` and the checksum;
  - UI: the new bundle and its file list;
  - both manifests equal their renders, and both values are unchanged.
- **Checks:** `/api/projects` 200, `/github/login` 303, `/api/admin/trials` 403 without a session;
  the served `index-CTj4pIct.js` contains the Trials screen.

## Projects shows who created each project: `platform-setup` 271, `platform-ui-preview` 102 (2026-11-23)

PR #390 (`693589a`) deployed. The owner's Projects page lists their own projects under **Your
Projects**. Projects that GitHub users created through self-service appear below, under **Projects by
GitHub users (N)**, with a **Created by** row (linked GitHub login) and a **Trial** badge. Search also
matches the creator's login.

- **API:** `/api/projects` adds `createdBy` (from the project record) for the owner session only.
  Creators, collaborators and owner-created projects never receive it.
- **Deploy:** render diffs were `github.mjs.gz` (portal) and the new bundle (UI). Both manifests
  equal their renders, and both values are unchanged.
- **Checks:** `/api/projects` 200, `/github/login` 303; the served `index-DABK5-BQ.js` contains the
  new section.
- **Trial reset, same night:** `heshamoscp` (GitHub ID 359612434) had used its one trial on
  `gh-heshamoscp-project2`, which had already been deleted. The `trials-359612434` key was removed
  from the `subscription-activation-codes` record. Rollback copy:
  `~/.hmlab/trial-reset-heshamoscp-20261123-0117/`.

## Store hides retired subscriptions: `odootec-store` 80 (2026-11-22)

PR #387 (`383cc12`) deployed, image `sha256:b80b5258…`. The customer account's instance picker (My
subscription, Instance health) lists active subscriptions only.

- **Retired, deleted and declined subscriptions:** they appear in a "Retired and closed" group after
  ticking "Show retired subscriptions (N)", or when a link opens one directly. The owner's test
  account has 1 active (`kfc`) and 18 retired.
- **Deploy:** `--reset-then-reuse-values --set image=…`. The render diff was the image only, on web
  and worker, plus the usual schema hook. The manifest equals the render, and only `image` changed.
- **Checks:** web and worker 1/1; `/`, `/sign-in`, `/account` return 200; the served bundle contains
  the new picker.
- **Also today:** the KFC Kit update to `bdd7b2e4` succeeded after the README conflict was removed
  from KFC's PRD (see the `platform-setup` 270 entry).

## Kit updates accept a release merged into PRD: `platform-setup` 270 (2026-11-22)

PR #385 (`5cc4868`) deployed. KFC's update to Kit `bdd7b2e4` was blocked with "No verified common Kit
release". Its installed release `b618f99` had been pinned from `STG-1` and reached the Kit's PRD as
the second parent of *Merge STG-1 into PRD* (`dacb85ad`), while the check searched only the
first-parent line.

- **Fix:** the installed release must be an ancestor of the new one (`git merge-base --is-ancestor`).
  Exit 1 and 128 still refuse.
- **Deploy:** the render diff was `saas-updates.mjs.gz` only; the manifest equals the render, and
  values are unchanged.
- **Checks:** `/api/projects` 200, `/github/login` 303, `kfc` 200.
- **Result:** after the owner removed the conflicting README line from KFC's PRD, the update to
  `bdd7b2e4` succeeded.

## Create Project chooses the account: `platform-setup` 269, `platform-ui-preview` 101 (2026-11-22)

PR #383 (`f994017`) deployed. Signed in as `heshammostafa07`, Create Project shows a **GitHub account**
picker (`heshammostafa07`, `OdooTec`) for existing and new repositories.

- **How it works:**
  - existing repositories are listed from each account's installation;
  - a new repository is created on the chosen account;
  - pushes from those accounts' installations are accepted, but a push still has to match a linked
    project by repository ID.
- **No values change:** it uses `github.packageAccounts`.
- **Render diffs:** `github.mjs.gz` only for the backend, and the new bundle for the UI. Both manifests
  equal their renders, and both values are unchanged.
- **Checks:** `/api/projects` 200, `/github/login` 303, `/api/project-repositories` 403 without a
  session, no installation errors.
- **Same evening, the new `kfc` SaaS client:** a README edit made in the GitHub web editor went to
  `main` (the default branch), not PRD. That build was skipped as README-only, and PRD stayed at the
  seed commit. This is expected behaviour; edits meant for Production go to PRD or are merged from
  the portal.

## SaaS Packages choose the account: `platform-setup` 268, `platform-ui-preview` 100 (2026-11-22)

PR #378 (`63bb4c0`) deployed. SaaS Packages has a **GitHub account** picker (`heshammostafa07`,
`OdooTec`) and a **GitHub repository** picker. A Kit on another allowed account is read with that
account's installation. Git sessions that read a Kit and write a tenant repository send each account
only its own token.

- **`platform-setup` 268:**
  - from `main` `63bb4c0` with `github.packageAccounts: [heshammostafa07, OdooTec]` added;
  - the render diff was #378's modules plus that value, and the values diff is that one key;
  - the manifest equals the render;
  - `/api/projects` 200, `/github/login` 303, `/api/admin/saas-packages/repositories` 403 without an
    owner session; no installation errors.
- **`platform-ui-preview` 100:** the new bundle only; manifest equals render; values unchanged.
- **Owner, same day:** made the HMLAB App (5612858) public and installed it on `OdooTec`, All
  repositories: installation **184758979** (300 repositories; tokens issued from the portal pod). It
  needs no portal setting; the portal finds it from each repository.
- **Pin an OdooTec repository** in SaaS Packages only when a Kit is meant to move there.

## Demos engine owner moved to heshammostafa07: `demos-engine` 28 (2026-11-22)

After the portal owner move, the owner transferred `odootec_hr_demo` (ID 1464487957) to
`heshammostafa07`. The Demos admin Templates page then showed "Could not list GitHub repositories".
The engine's own installation (`183804655` on `heshammostafa77`) no longer existed; the public
"OdooTec Demos" App (5838461) is installed on `heshammostafa07` (**184033635**) and `OdooTec`
(**184034358**).

- **Rollback copies:** `~/.hmlab/demos-owner-cutover-20261122-1850/` on cp01: values, the `hr` template
  row and the running demo's record.
- **Catalog (`demos-engine-catalog`), one transaction:**
  - template `hr` `source.repository` changed to `heshammostafa07/odootec_hr_demo` (new revision UUID);
  - the running demo `mango` (`project-saas-3ad9f98a…`) `fullName` and `repository` changed to match.
- **`demos-engine` 28:**
  - deployed from the chart stored in revision 27, because `main` carries many undeployed portal
    changes for the engine;
  - values changed: `owner heshammostafa07`, `ownerId 12446144`, `allowedUsers [heshammostafa07]`,
    `installationId 184033635`, `demos.accounts [heshammostafa07, OdooTec]`;
  - the stored chart reproduced revision 27 exactly; the manifest equals the render.
- **Verified:**
  - both installations issue tokens: 30 repositories on `heshammostafa07`, including
    `odootec_hr_demo`, and 300 on `OdooTec`;
  - the Demos portal returns 200, and `mango.demos.dev.odootec.com` returns 200.
- `environments/hmlab-demos/engine.yaml` now carries the new owner and accounts.

## Portal owner moved to heshammostafa07: `platform-setup` 267 (2026-11-22)

Followed [OWNER-CUTOVER-RUNBOOK.md](OWNER-CUTOVER-RUNBOOK.md) with the owner, step by step.

- **Before the window:**
  - `platform-setup` **266** deployed `main` `bd36cc2` on its own: #356 (shutdown defaults for newly
    initialized `platform-db` only) and #359 (construction-disk history query). The render diff was
    exactly those plus the checksum; values unchanged.
  - Deleted `heshammostafa07`'s leftover customer row in `portal_catalog.github_accounts`. Its sealed
    token no longer unsealed, so the portal already showed it as not connected and offered no
    Disconnect.
  - The owner postponed archiving the two retired repositories.
- **Window, 18:01–18:30 UTC:**
  - Rollback copies saved in `~/.hmlab/owner-cutover-20261122-1801/` on cp01 (mode 700): 3 records,
    the `construction` package row and the revision 266 values.
  - The owner transferred `build-e2e-test` (1461133477), `hmlab-ee20-verify` (1447511000) and
    `construction-saas-kit` (1455337770) to `heshammostafa07`; IDs unchanged.
  - The owner moved the HMLAB App (5612858) to `heshammostafa07` and installed it on All
    repositories: installation **184742503** (29 repositories; tokens issued from the portal pod).
    Installation `184677538` on `heshammostafa77` is gone.
  - One transaction: `fullName` and `repository` of the 3 records, and `source.repository` of the
    `construction` package (new revision UUID).
  - `platform-setup` **267**: `--reset-then-reuse-values` with `github.owner heshammostafa07`,
    `ownerId 12446144`, `allowedUsers [heshammostafa07]`, `installationId 184742503`,
    `managedSaasReleases.9a9ef4fc-….repository heshammostafa07/construction-saas-kit`. The manifest
    equals the render, and the values diff is exactly those 5.
- **Verified:**
  - `/api/projects` 200, `/github/login` 303, no installation errors in the logs, all Odoo
    deployments ready.
  - The owner signed in as `heshammostafa07` (administrator; the 3 projects listed) and used Connect.
  - Store Admin → SaaS Packages shows `heshammostafa07/construction-saas-kit` with pin `b618f99…`.
  - Test builds `2e0b7f86…` and `8cdbec55…` (check and upgrade) succeeded after the switch.
  - `heshammostafa77` signs in as an ordinary user.
- **No Odoo restarts were needed:** Connect ticket version 2 does not read `HMLAB_CONNECT_USER`, and
  the next build re-renders it.
- **Rollback (until 2026-11-29):** see the runbook. `helm rollback platform-setup 266`, restore the
  saved rows, then transfer the 3 repositories and the App back.

## CNPG old-primary hang reported upstream (2026-11-22)

Owner decision: filed [cloudnative-pg/cloudnative-pg#11982](https://github.com/cloudnative-pg/cloudnative-pg/issues/11982)
from `docs/security/CNPG-OLD-PRIMARY-SHUTDOWN-HANG.md`. Still present in v1.30.2 and on upstream `main`.
Our `stopDelay: 300` mitigation stays until a fixed CNPG release is installed. No cluster change.

## Node inotify instance limit raised to 8192 (2026-11-22)

`kubectl logs -f` failed on k8s-w02 with "too many open files". Cause: Ubuntu's default
`fs.inotify.max_user_instances` of 128 per user. Each containerd shim holds about two instances per
pod, so root used about 126 on k8s-w02 (54 pods), 118 in total on cp01 and 110 on k8s-w01. Watches and
file handles were far below their limits.

- **Applied at about 13:20 UTC** on cp01, k8s-w01 and k8s-w02: `/etc/sysctl.d/99-inotify.conf` with
  `fs.inotify.max_user_instances = 8192`, loaded with `sysctl -p`. No reboot, no pod restart; watch
  limits unchanged.
- **Checks:** the limit reads 8192 on all three nodes; `kubectl logs -f` streams from a k8s-w02 pod;
  all nodes Ready.
- **Source and install steps:** `providers/hmlab/nodes/` (install it on any new or rebuilt node).
  Rollback: delete the file and `sysctl -w fs.inotify.max_user_instances=128`.

## N2 leftovers: Secret copies deleted; test bucket pending (2026-11-22)

- **Deleted:** `~/.hmlab/rustfs-secret-backups/` on cp01 (9 pre-rollout `hmlab-rustfs` Secret copies
  holding the old admin key), shredded at about 13:00 UTC. First checked: the 2026-11-22 scheduled
  backups all succeeded (4 CNPG daily backups, the 10 tenant daily Jobs at 01:00, the 02:30 etcd
  snapshot), no Job failed, and all 20 CNPG clusters report `ContinuousArchiving` True. Rolling back
  a scoped key now means issuing a new key with the admin key, not applying a saved file.
- **Closed 2026-11-28 (owner decision): left in place.** Bucket `hmlab-objectlock-test-compliance` (one 1-byte
  probe, lock expired 2026-11-22 11:03 UTC) is harmless, so it stays. The admin key was not at hand that day; if it is
  needed later, see the recovery note under "RustFS admin key moved off the cluster". Previously pending: The admin key is only in the password manager, so a
  session cannot do this. From a terminal on cp01:

  ```
  read -rs RUSTFS_ADMIN_ACCESS_KEY_ID; read -rs RUSTFS_ADMIN_SECRET_ACCESS_KEY
  export RUSTFS_ADMIN_ACCESS_KEY_ID RUSTFS_ADMIN_SECRET_ACCESS_KEY
  python3 providers/hmlab/rustfs/delete_objectlock_test_bucket.py            # lists only
  python3 providers/hmlab/rustfs/delete_objectlock_test_bucket.py --delete   # probe, then bucket
  unset RUSTFS_ADMIN_ACCESS_KEY_ID RUSTFS_ADMIN_SECRET_ACCESS_KEY
  ```

  The script touches only that bucket, never prints keys, and stops if anything is still locked or
  the bucket holds more than a tiny probe. Afterwards a session can confirm and close this item.

## Tenant Odoo hardening live: `demos-engine` 27, `platform-setup` 264 (2026-11-22)

Follow-up to comparing the tenant setup with Odoo's deployment checklist. #366 (`5baf290`) was deployed
from each release's stored chart, patched with only the PR diff (`--reset-then-reuse-values`). Each
render diff contained exactly the two tenant gateway ConfigMaps and three workload policies, and each
deployed manifest equals the reviewed render.

- **Database manager kept off:** the `*-deployments`, `*-jobs` and `*-cronjobs` policies now refuse an
  Odoo web server without `--no-database-list`. A server dry-run as `platform-setup`'s ServiceAccount
  was refused without the flag and allowed with it. All 16 live Odoo Deployments already comply.
- **Sign-in throttling:** `project-odoo-gateway` and `project-odoo-worker-gateway` in both projects
  namespaces now limit sign-in POSTs to 30 a minute per client address (burst 20, then 429). All four
  live files pass `nginx -t` with the tenant nginx image. nginx reads them only at start, so **each
  environment gets the limit at its next restart**; no tenant pod was restarted by this deploy.
- **Customer report v1.1:** `docs/reports/OdooTec-Infrastructure-Security-Overview.pdf` adds Section 5
  (the Odoo OWASP Top risks and Odoo's deployment checklist) and these controls (42 in total).

## Infrastructure namespaces deny ingress (N9) and every namespace has Pod Security (N8) (2026-11-22)

#363 (`34b19e3`) was applied at about 10:20 UTC, one namespace at a time:

| Namespace | Allowed in | Check |
| --- | --- | --- |
| `openebs` | nothing | test volume provisioned, written, deleted |
| `cert-manager` | API server → webhook 10250 | webhook still rejects a Certificate with no names |
| `cnpg-system` | API server → webhook 9443; operator → Barman plugin 9090 | webhook still rejects a fixed parameter; on-demand backup `odootec-demos/n9i-plugin-check` completed |
| `envoy-gateway-system` | proxies → xDS; API server → topology webhook; anyone → 10080/10443; Prometheus → 19001 | sites answer; Gateway Programmed; Envoy scraped; a proxy-labelled Pod reached xDS, a plain one was blocked |

From an ordinary Pod elsewhere, all five infrastructure ports are blocked. The API-server sources
are `10.0.0.51` and cp01's VXLAN address `192.168.51.0`; update both in
`providers/hmlab/manifests/infrastructure-network-policies.yaml` if the control plane moves.
Rollback: `kubectl delete -f` that file.

`providers/hmlab/manifests/namespace-pod-security.yaml` is also applied: `default`, `kube-public` and
`kube-node-lease` enforce `restricted`, and `kube-system` is `privileged` with `baseline` warn and
audit. Every pod stayed Ready and both files match the cluster.

## Demos admin table fits narrow windows: `odootec-demos` 14 (2026-11-22)

#381 (`1ab31bf`) puts All demos row actions in a two-column grid, moves the template under the demo
name and shows Created under Expires, so Delete is no longer cut off at ~1000px. `odootec-demos`
revision 13 → **14**, image `sha256:d4d40ab47a2c070370401cf43c0203b6def33eed4f2b09088fcb13dbd3369a1c`
(publish run 45060452729). Only the image changed; the installed `gateway` values (`hmlab-gateway`,
HSTS) were kept and are now recorded in `environments/hmlab-demos/portal.yaml`.

## Store and demos survive database restarts: `odootec-store` 79, `odootec-demos` 13 (2026-11-22)

#360 (`16bccb1`) adds a pool `error` listener and a safe `ROLLBACK` to `server/db.mjs` in both apps.
Without them, the Store web, the Store worker and the demos worker each crashed when their
databases restarted earlier today. "Publish images" run 45007858555 built:

- `odootec-store@sha256:c3bde8c6…`
- `odootec-demos@sha256:58b7c689…`

Both releases were upgraded from their stored charts with only `image` changed: `odootec-demos` 12 →
13, then `odootec-store` 78 → 79. Each manifest equals the reviewed render (without hooks; the
schema-migration hook ran with no migrations to apply). The demos portal answered 200. The Store
answered 503 for a few seconds while its single web Pod was replaced, then 200.

- **Also shipped** with the new images: `4160b93` (express 5.3.0, nodemailer 10.6.0, vite 8.3.8), already on
  `main` and through CI.
- **Git pins** (`apps/store/values-hmlab.yaml`, `environments/hmlab-demos/portal.yaml`) now match. The
  Store pin had lagged one build behind the live release.
- **Proof** that the fix works: CI's PostgreSQL integration test terminates a pooled connection
  in each app. It was not re-proved by killing a live connection; the next database restart
  will show it.

## Barman shutdown bounds and N11 image digests deployed (2026-11-22)

**Barman failover hang (#355, #356).** The cause is a CNPG 1.30.1 instance-manager race
([CNPG-OLD-PRIMARY-SHUTDOWN-HANG.md](security/CNPG-OLD-PRIMARY-SHUTDOWN-HANG.md)). The mitigation,
`stopDelay: 300` and `smartShutdownTimeout: 30`, was patched with `kubectl patch` at about 10:00 UTC
on `odootec-demos-db`, `demos-engine-catalog`, `odootec-store-db` and `platform-db`, one at a time.
Each cluster restarted in place in 69–84 s with the same primary, every Pod now has a 300 s grace
period, and each archived a fresh WAL segment. The portal stayed up and did not restart.
The DigitalOcean installer and the portal chart's new-cluster default carry the same values.

**Application finding from that restart:** the demos worker, Store web and Store worker each crashed
once ("terminating connection due to administrator command", an unhandled `pg` pool error) and were
restarted by the kubelet. They recovered, and the Store and demos portal answered 200. Any database
restart does this. The fix (a pool `error` handler and a safe `ROLLBACK`) is #360, deployed as `odootec-store` 79 and
`odootec-demos` 13.

**N11 image digests (#354).**

- **UI previews:** the four releases were upgraded from their stored charts with only `image`
  changed: `platform-ui-preview` 99, `ui-cc`, `ui-pb` and `ui-ss` 3. Each manifest equals the
  reviewed render, and the pods run `node:24-alpine@sha256:116b800c…`.
- **etcd snapshot job:** `kube-system/etcd-offhost-snapshot` is applied with pinned images. This
  takes effect at its next run.
- **`construction-disk`: fixed and deployed (#359).** The first attempt was rolled back: the
  Deployment mounted two `hostPath` directories that no longer exist (`promotion-2` and
  `staging-20261108-2`, retired when the Construction Kit volumes moved to OpenEBS LVM), so a new
  Pod could not start, and the old one reported 0 bytes. The collector now reads
  `hmlab_project_local_disk_bytes` from the kubelet's `/stats/summary`. The mounts and the node pin
  are gone. The script was replaced in the hand-made ConfigMap, keeping `kubelet-ca.pem`, and the
  manifest was applied. The new Pod runs the pinned image on `k8s-w02` and reports
  `construction-saas-kit-db-2` at 233 MiB, the same as `kubelet_volume_stats_used_bytes`, with
  Prometheus `up` = 1. `build-backups` shows only while a backup Job mounts it. The portal history
  query follows `db-[0-9]+` from its next deploy.

## Barman sidecar limits on the Store, demos and catalog databases (N12) (2026-11-22)

PR #352 (`beaf211`) gives the `hmlab-rustfs` ObjectStores in `odootec-store`, `demos-engine`
and `odootec-demos` the same sidecar sizing as `platform-db`: request 10m CPU and 128Mi memory,
limit 512Mi memory. Their 7-day peaks were 135, 105 and 72 MiB. `scripts/check.sh` now fails if any
of the four HMLAB ObjectStores has no sidecar memory limit.

**Applied** at about 06:55 UTC with `kubectl apply` of `apps/store/infra/hmlab-backup.yaml` and
`providers/hmlab/manifests/demos/backups.yaml` from `main`. Before applying, `kubectl diff` showed only the added
`instanceSidecarConfiguration` block, and afterwards it showed no drift.

**Checked:**

- None of the four instance pods restarted.
- `odootec-store-db`, `demos-engine-catalog` and `odootec-demos-db` each archived a fresh WAL segment.
  Their only archive failures date from before 2026-11-22.

**Not yet in effect on the running pods:** the plugin injects the sidecar when a pod is created,
so each pod picks up the limit at its next restart (an upgrade, a node drain or a failover). Nobody
needs to restart them for this.

## Platform database egress policies live (N9) (2026-11-21)

PR #349 (`9a8d9f1`) adds `<release>-database-egress` to the portal, Store and demos charts
(`networkPolicy.database.egress`). `platform-db`, `demos-engine-catalog`, `odootec-store-db` and
`odootec-demos-db` may reach only:

- DNS;
- the API server (`10.96.0.1/32`, `10.0.0.51/32`);
- their replicas (5432/8000);
- RustFS `10.0.0.54/32:9000`.

**Deployed** at about 19:15 UTC:

| Release | Revision |
| --- | --- |
| `odootec-demos` | 11 → 12 |
| `demos-engine` | 25 → 26 |
| `odootec-store` | 77 → 78 |
| `platform-setup` | 262 → 263 |

- Each was upgraded from the chart stored in its release record, with `--reset-then-reuse-values`,
  adding only this PR's template diff (applied as a patch) and the egress values.
- The demo engine's stored `setup.yaml` is older than `main`, so `main`'s file was not copied.
- Before the upgrade, each stored chart re-rendered live exactly. The render diff was the one new
  NetworkPolicy. The portal and demo engine also changed `checksum/app`, which restarts them; the
  Store and demos had no other change.
- The manifests equal the reviewed renders. The installed values are unchanged apart from the
  egress block.

**Live check:**

- After writing WAL and switching, every database archived the segment to RustFS, with no new
  archive failures. Their earlier failures are from before today's deploy (11:18 today, during
  the N2 key swap, and 2026-11-15).
- All four clusters are healthy.
- The portal, demos portal and Store return 200.

**Proof before merging:** `n9p-sandbox`, with bootstrap, replica join, WAL archive, a Barman base
backup, archiving after a failover, and the allow/block probes. Both sandboxes and their volumes
are deleted. Test WAL under `hmlab-postgres/demos-engine/n9p-test/` and `n9c-test/` is kept 14 days
by the object lock.

**Barman shutdown hang (separate, not caused by the policy):** after a failover, the old primary of
a Barman-plugin cluster hangs in Terminating for up to `stopDelay` (1800 s). The control cluster
without a policy did the same. It affects these four databases today; investigate separately.

**Rollback:** set `networkPolicy.database.egress.enabled: false`.

## External-disk backup: second run on both disks (2026-11-21)

After three days of environment changes (including N2 and N9 above), `providers/hmlab/ext-backup/run.sh`
was run again, unchanged, onto both external disks. Each now holds `HMLAB-backup/2026-11-19/` and
`HMLAB-backup/2026-11-21/`. Details: [doc 16, Second run](handover/16-external-disk-backup-plan.md#second-run-2026-11-21).

- **WD My Passport 4 TB:** 18:16–18:27 UTC, 24 GB, etcd rev 16970529 (357 MB), registry 215/215 tags.
- **Seagate 2 TB (`Transcend`):** 18:29–18:41 UTC, 23 GB, etcd rev 16980561, registry 215/215 tags.
- **Checks passed on both:** platform and Store dumps read back (10 and 12 table-data entries), VM 201
  and template images decrypted and `zstd -t` tested, `SHA256SUMS` written.
- Both disks unmounted; no temporary files left on `k8s-cp01` or `hmlab2`. Odoo instances still
  excluded. Credential files encrypted with the etcd snapshot key, which is not on the disks.
- **Open:** keep one disk away from the lab; delete old dated folders by hand when space matters.

## Project database egress policy live (N9) (2026-11-21)

PR #341 (`f35a643`) adds `project-database-egress` to `project-provisioning.yaml`. It is on for
HMLAB and the demo engine through `github.provisioning.databaseEgress`. CNPG pods in the projects
namespace may reach only:

- DNS;
- the API server (`10.96.0.1/32`, `10.0.0.51/32` on 443/6443);
- other database pods in the namespace, on 5432/8000.

**Deployed** at about 18:00 UTC:

- **`platform-setup` 261 → 262** and **`demos-engine` 24 → 25**.
- Each was upgraded from the chart stored in its release record, with `--reset-then-reuse-values`,
  adding only the new `project-provisioning.yaml` and the `databaseEgress` values. Before the
  upgrade, each stored chart re-rendered live exactly, and each stored template equalled `main`
  before #341.
- The render diff was the new NetworkPolicy, plus `github.json` gaining `databaseEgress`, which
  restarts the portal through the config checksum. The manifests equal the reviewed renders.

**Proof before merging,** in `n9-sandbox` (deleted, with its test volumes):

- initdb and a replica join;
- an `initdb.import` staging clone;
- a failover;
- allow and block probes.

**Live check:**

- Probes from `hmlab-ee20-verify-db` (a test project):
  - open: the API server and its own `-rw`;
  - blocked: RustFS, `1.1.1.1:443`, `platform-db`.
- That pod was restarted and came back healthy, with its data, under the policy.
- All 15 `hmlab-projects` clusters and the 1 `demos-projects` cluster are healthy. That includes the
  new `gh-heshamoscp-project2-db`, created at 18:00:16, around the time the policy went live.
- A real build (`build-309666…`) ran its check, backup and upgrade Jobs between 18:00 and 18:01;
  all succeeded.
- The portal, demos portal and Store return 200.

**Rollback:** set `databaseEgress.enabled: false`.

**Still open:** `platform-db` and the Store and demos databases. They archive through Barman to
RustFS, so they need their own policy, which also allows `10.0.0.54/32:9000`.

## RustFS admin key moved off the cluster (N2) (2026-11-21)

- **Where the key is now:** in the password manager, entry **"HMLAB RustFS admin"** (access key and
  secret key).
- **Deleted:** `kube-system/hmlab-rustfs-admin`, at about 17:35 UTC. Before that, no workload, job or
  RBAC rule referenced it.
- **Tool change:** `providers/hmlab/rustfs/scoped_keys.py` (#337) reads the key from
  `RUSTFS_ADMIN_ACCESS_KEY_ID` / `RUSTFS_ADMIN_SECRET_ACCESS_KEY` for each run. It takes only the
  public CA from `kube-system/hmlab-rustfs` and never writes the key into a Secret. Run it with
  `read -rs` from the password manager (see the script header).
- **Checks:**
  - A hash sweep of every Secret finds no copy of the key.
  - `scoped_keys.py check` passes for all six scoped namespaces.
  - ContinuousArchiving is True on `platform-db`, `odootec-store-db`, `odootec-demos-db` and
    `demos-engine-catalog`.
- **Copies left:**
  - ~~`~/.hmlab/rustfs-secret-backups/` on cp01~~: deleted 2026-11-22 after the night's backups succeeded;
  - encrypted external backups on Proxmox taken before today.
- **If the password-manager entry is lost,** the RustFS root credentials in the server's own
  configuration on 10.0.0.54 can create a new admin key (not checked whether this key is that root
  user).

## Limits for platform-db and the subscription placeholders live (N12) (2026-11-21)

PR #333 (`4898b7f`) sets the following:

| What | Resources | 7-day peak |
| --- | --- | --- |
| `subscription-expired` and `subscription-suspended` | request 10m CPU and 16Mi memory, limit 64Mi | 18 MiB |
| `platform-db` PostgreSQL | request 100m CPU and 256Mi memory, limit 1Gi | 90 MiB |
| `platform-db` Barman sidecar | request 128Mi, limit 512Mi | 215 MiB |

A newly initialized platform database also gets the PostgreSQL sizing, through the
`postgres.resources` value.

**Deployed** at 17:05–17:20 UTC:

1. **ObjectStore:** applied `providers/hmlab/manifests/postgres-backup-store.yaml` to
   `hmlab-platform` (only the sidecar block changed; no restart by itself).
2. **`platform-db`:** patched `spec.resources`. CNPG restarted the replica, then the primary in
   place.
   - **The primary was down for about 3 minutes (17:08:22–17:11:32).** CNPG's smart shutdown waits
     up to `smartShutdownTimeout` (180 s by default) for clients to disconnect.
   - The portal stayed up, but its background controllers logged "PostgreSQL catalog query failed"
     in that window, then recovered without a restart.
   - **Next time, schedule a `platform-db` spec change for a quiet time,** or switch over first.
3. **`platform-setup` 256 → 257** and **`demos-engine` 23 → 24**:
   - Each was upgraded from the chart stored in its release record, with `--reset-then-reuse-values`.
   - Only the new `project-provisioning.yaml` and a one-line `server.mjs` edit were added to each
     release's own `server.mjs`. The demo engine's `server.mjs` is older than `main`, so `main`'s
     file was not copied.
   - The render diffs were the placeholder resources, `defaults.json` (portal only), `server.mjs.gz`
     and the portal checksum.
   - The manifests equal the reviewed renders. The installed values are unchanged apart from
     `postgres.resources`.

**Live check:**

- Every running pod in `hmlab-platform`, `hmlab-projects` and `demos-projects` has a memory limit.
- `platform-db` is healthy at 2/2. A forced WAL switch was archived within a second, with
  `failed_count` 0.
- The portal, demos portal and Store return 200.

**Still open:** the Barman sidecars of the Store, demos and catalog databases (each change restarts
that database).

## Portal workload admission policy live (N7) (2026-11-21)

PR #327 (`b3922a5`) adds `apps/portal/chart/templates/workload-policy.yaml`. It renders four
ValidatingAdmissionPolicies plus bindings per portal: Deployments, Jobs, CronJobs and CNPG
Clusters in its projects namespace. Each matches only that release's own ServiceAccount, with Deny
and `failurePolicy: Fail`.

- **Rules:**
  - allowed images only, in init containers too;
  - the default ServiceAccount, with no mounted or projected token;
  - only the `hmlab-registry-pull` pull Secret;
  - Clusters name an allowed PostgreSQL image and no image catalog.
- **Allow list:** `github.provisioning.workloadPolicy` in `environments/hmlab/values-hmlab-github.yaml`
  and `environments/hmlab-demos/engine.yaml`. `scripts/check.sh` fails if an image in those values
  is not listed. **Add a new Odoo or PostgreSQL image there before using it.**
- **Deployed** at about 17:00 UTC:
  - **`platform-setup` 253 → 254** and **`demos-engine` 22 → 23**.
  - Each was upgraded from the chart stored in its release record, with `--reset-then-reuse-values`,
    adding only the new template and the `workloadPolicy` values.
  - Before the upgrade, each stored chart re-rendered live exactly. The render diff was the eight
    new objects, plus `github.json` gaining the `workloadPolicy` key, which restarts the portal
    through the config checksum.
  - The manifests equal the reviewed renders. The installed values are unchanged apart from the new
    key, including the GitHub installation ID.
- **Proof before merging,** in a throwaway namespace that was then removed: 26 admission cases plus
  UPDATE. All 175 live objects passed a server dry-run (41 Deployments, 123 Jobs, 10 CronJobs,
  17 Clusters).
- **Live check:**
  - No type-check warnings.
  - As each real ServiceAccount, a server dry-run of an existing Job was allowed; the same Job with
    busybox was **denied**.
  - The portal, demos portal and Store return 200. No FailedCreate events.
- **Rollback:** set `workloadPolicy.action: Warn`, or remove the values block.
- **Still open:** this does not separate tenants (the portal can read any Secret by name and exec),
  and the DigitalOcean values do not set `workloadPolicy` yet.

## PV patch admission policy live (N1 fully closed) (2026-11-21)

PR #320 (`4b21955`) adds `apps/portal/chart/templates/pv-patch-policy.yaml`. It renders one
ValidatingAdmissionPolicy and binding per release that holds PV `patch`, matched to that release's
own ServiceAccount.

- **Deployed** at 15:47 UTC:
  - **`platform-setup` 249 → 250** and **`demos-engine` 20 → 21**.
  - Each was upgraded from the chart stored in its release record, with only the new template
    added. Before the upgrade, each stored chart re-rendered live exactly. The only diff was the
    policy and its binding; no restart.
  - The manifests equal the reviewed renders.
- **Policies:** `hmlab-platform-platform-setup-pv-patch` and `demos-engine-demos-engine-pv-patch`
  (Deny, `failurePolicy: Fail`). For PV updates by that identity:
  - the reclaim policy may only become `Delete`, and only on an OpenEBS CSI volume;
  - `claimRef`, capacity, access modes, class, mount options, volume mode, node affinity, labels,
    annotations and finalizers must not change.
- **Sandbox test before merging:** a throwaway ServiceAccount and PVs, all removed.
  - Allowed: the CSI reclaim switch to Delete.
  - Denied: Delete on a local PV, a `claimRef` rebind, a resize, a class change, a new label,
    dropped finalizers.
  - An admin label change was unaffected.
- **Live check:** server-side dry-run patches as the real ServiceAccounts on a `loadtest1` PV. For
  both identities, add-label and rebind were **denied** and reclaim→Delete was allowed. The PV was
  unchanged. The portal, demos and tenant sites return 200.
- **Known warning:** the API server's type check reports `spec.capacity` as an undefined field in
  validation 3. This is a CEL schema-conversion gap for the quantity map. At runtime the rule works:
  the sandbox denied a resize, and an erroring rule would deny every match under `Fail`.
  **Fixed the same day:** PR #323 (`39883aa`) stops referencing `spec.capacity`. The whole spec
  must be unchanged unless the reclaim policy changes, and the other fields are still compared
  individually. Deployed at 16:00 UTC as `platform-setup` 252 and `demos-engine` 22 (only the
  policy changed). Both policies report **no type-check warnings**, and real-identity dry runs deny
  label, `claimRef` and capacity changes while allowing reclaim→Delete.
- **Rollback:** `helm rollback platform-setup 249` and `helm rollback demos-engine 20`, or delete
  the two bindings.

## demos-engine 20: no PV create or delete (N1 closed) (2026-11-21)

- `demos-projects` no longer has any local-class PVs. The demo tenant's database, its rollback
  volume and its CNPG cluster are all on `hmlab-lvm`, and growable environments are on. So
  `checkLocalCapacity` and `localVolumeRecycling` did nothing for the engine, as on the portal.
- **`demos-engine` 19 → 20** (15:27 UTC), from its stored chart, which re-rendered live exactly, with
  both flags `false`.
  - The diff was only the `storage-reader` ClusterRole losing PV `delete` and `create` (it keeps
    `get`, `list` and `patch`), the two flags in `github.json`, and the checksum.
  - The manifest equals the reviewed render.
- **Checks:**
  - `kubectl auth can-i` for `demos-engine:demos-engine`: create **no**, delete **no**; patch, get
    and list yes. The engine config shows both flags off.
  - `mango.demos` and `portal.demos` return 200, with no engine log errors.
  - A sweep of every ServiceAccount with a RoleBinding or ClusterRoleBinding finds only
    `kube-system/persistent-volume-binder` and `openebs/openebs-lvm-controller-sa` able to create
    PVs.
- **Repo:** `hmlab-demos/engine.yaml` sets both flags `false`. `scripts/check.sh` fails if the
  demo-engine values grant PV create or delete.
- **Rollback:** upgrade with both flags `true`.
- **Still open from N1:** PV `patch` (claimRef rebinding) for the portal and the engine.

## Projects default-deny ingress enabled on HMLAB (N9) (2026-11-21)

- **`platform-setup` 248 → 249** and **`demos-engine` 18 → 19** (14:58 UTC). Each was upgraded from
  the chart stored in its Helm release record, which re-rendered live exactly, with
  `--reset-then-reuse-values --set github.provisioning.defaultDenyIngress=true`.
  - The diff for each was only the two NetworkPolicies `project-default-deny-ingress` and
    `project-placeholder-pages`, the flag in `github.json`, and the app checksum. The manifests
    equal the reviewed renders.
- **Before:** in `hmlab-projects` (32 running pods) and `demos-projects` (6), the only pods without
  an ingress policy were the four placeholder pages, all covered by the new allow rule. No route
  sent traffic to a placeholder page, and the portal does not connect to them; its health checks go
  to the Odoo services, which have their own policies.
- **Proof:** short-lived restricted test pods fetched a placeholder page's `/healthz`.

  | From | `build-maintenance.hmlab-projects` | `subscription-expired.demos-projects` |
  | --- | --- | --- |
  | `envoy-gateway-system` | ALLOWED | ALLOWED |
  | `hmlab-platform` | BLOCKED | BLOCKED |

  The test pods were removed.
- **After:** all 19 public hostnames return 2xx/3xx/4xx as before. All 15 tenant deployments are
  Ready and every CNPG cluster is healthy.
- **Repo:** `defaultDenyIngress: true` added to `values-hmlab-github.yaml` and
  `hmlab-demos/engine.yaml`. `scripts/check.sh` now requires both policies for HMLAB and the demo
  engine.
- **Rollback:** upgrade with `--set github.provisioning.defaultDenyIngress=false`.

## Public gateway moved from metallb-test to hmlab-gateway (N6) (2026-11-21)

The only public Gateway, its EnvoyProxy (`10.0.0.60`) and both wildcard certificates moved out of
`metallb-test`, which also held a root `nginx:stable` test app on its own LoadBalancer. Manifests:
`providers/hmlab/manifests/gateway/gateway.yaml`. Secrets are not in Git.

0. **Test app removed:** the `nginx` Deployment, the `nginx-lb` Service (`10.0.0.69`) and the
   `nginx-test` route. A backup of every `metallb-test` object was saved first (0600, operator
   scratch).
1. **Parallel gateway:**
   - New namespace `hmlab-gateway`, labelled `restricted`.
   - Copies of the EnvoyProxy (on `10.0.0.62`), both TLS Secrets and Certificates (cert-manager
     adopted them, with no new CertificateRequest), the Gateway (the same listeners, with
     `allowedRoutes` naming `hmlab-gateway` in place of `metallb-test`) and the two redirect routes.
2. **Dual attach:** a second `parentRef` was added to all 39 routes, and the attached counts matched
   on both gateways (3 / 35 / 3). All 19 hostnames returned identical HTTPS and HTTP responses
   through `10.0.0.60` and `10.0.0.62`. No build locks were held.
3. **Address swap** at 14:38:42–45 UTC: the old EnvoyProxy moved to `10.0.0.63`, then the new one
   took `10.0.0.60`.
   - A 0.5 s probe on `10.0.0.60` got 284 × 200 and no failures.
   - Envoy admin stats confirmed that public requests (via `41.32.30.29` and the FortiGate) reached
     the new gateway: +15 on the new one, +0 on the old.
4. **Releases moved**, each upgraded from the chart stored in its own Helm release record (so no
   other change shipped) with `--set gateway.namespace=hmlab-gateway`:

   | Release | Revision |
   | --- | --- |
   | `ui-cc`, `ui-pb`, `ui-ss` | 2 |
   | `platform-ui-preview` | 94 |
   | `hmlab-registry` | 7 |
   | `odootec-demos` | 11 |
   | `odootec-store` | 77 |
   | `demos-engine` | 18 |
   | `platform-setup` | 248 |

   - Each stored chart first re-rendered its live manifest exactly. The Store and demos schema
     hooks were identical to the installed ones.
   - `--force-conflicts` was used for server-side-apply releases. `platform-setup` refused it,
     because it uses client-side apply, so revision 247 is recorded as **failed** with nothing
     applied; 248 succeeded without it.
   - The redirect copies were annotated as owned by `platform-setup` and `demos-engine` so Helm
     adopted them.
   - The 30 portal and engine tenant routes had the old parent removed with a JSON patch that tests
     the namespace first. 0 `parentRefs` name `metallb-test`.
   - The portal and engine config now writes `gatewayNamespace: hmlab-gateway` for new routes.
5. **`metallb-test` deleted** (Gateway, EnvoyProxy, Certificates, Secrets). Envoy Gateway removed
   the old proxy and its `10.0.0.63` service.
- **After:** all 19 public hostnames answer over HTTPS and redirect on HTTP through the public
  address. One Envoy proxy remains, on `10.0.0.60`. Both Certificates are Ready in
  `hmlab-gateway` (renewal through Cloudflare DNS-01, unchanged).
- **Repo:** every `metallb-test` reference outside the docs now names `hmlab-gateway`: chart defaults
  (Store, demos, UI), the HMLAB and demos-engine values, the registry values and the legacy
  manifests.
- **Rollback:** recreate `metallb-test` from the backup, move `10.0.0.60` back, and upgrade the
  releases with `gateway.namespace=metallb-test`.

## Portal 246: no PV create or delete (N1) (2026-11-21)

- **Why not `storage.mode: csi`:**
  - CSI admission (`chooseCsiPlacement` in `staging-capacity.mjs`) skips every worker whose
    `csinodes` entry has no `allocatable.count` for the driver.
  - OpenEBS LVM (`local.csi.openebs.io`) reports none on w01 and w02, so HMLAB would have refused
    every new Production and Staging environment.
  - A code fix that treats a missing count as unbounded (the Kubernetes API meaning) and adds an LVM
    free-space check is possible later. The owner chose the values-only route.
- **Change:** `checkLocalCapacity: false` and `localVolumeRecycling.enabled: false`, with
  `storage.mode` still `local`.
  - With every environment growable on `hmlab-lvm`, both settings already did nothing: the capacity
    and rollback-disk checks return early for growable volumes, the pre-build pool check is skipped,
    and recycling only handles local PVs, of which no tenant has any.
  - Repo values updated: `values-hmlab-github.yaml` and `values-hmlab-capacity.yaml`.
- **Portal `platform-setup` 245 → 246** (14:01 UTC, `--reset-then-reuse-values` plus the two
  `--set`s).
  - Revision 245 was another session's. Its render from main equaled live.
  - The diff was only the two flags in `github.json`, the portal checksum, and the `storage-reader`
    ClusterRole losing PV `delete` and `create`. It keeps `get`, `list` and `patch`.
  - Checks: the manifest equals the reviewed render. `kubectl auth can-i` for
    `system:serviceaccount:hmlab-platform:platform-setup` returns create **no**, delete **no**,
    and patch, get and list yes. The running config shows both flags off. The portal returns 200
    with no log errors.
- `scripts/check.sh` renders the HMLAB values and fails if the portal could create or delete PVs;
  checked by temporarily setting the old value.
- Not changed:
  - `demos-engine` still has PV create and delete, because `demos-projects` uses
    `demos-capped-local` PVs.
  - PV `patch` could rebind a Released PV's `claimRef`. A follow-up admission policy can restrict it
    to `persistentVolumeReclaimPolicy`.
- Not exercised live: creating a new environment under the new flags. The code paths are the
  growable ones in use since #268.
- Rollback: upgrade with both `--set`s back to `true`.

## Portal 261: empty customer repositories and repositories without main (2026-11-21)

- PR #340 merged as `73f4367`. Linking an existing customer repository no longer requires `main`:
  - `main` is used if it exists;
  - otherwise `main` is created from the default branch;
  - a completely empty repository (GitHub 409) gets a first README commit on `main`, only after the
    code is claimed.

  Owner App-installation projects keep their rules.
- **`platform-setup` 260 → 261** (`--reset-then-reuse-values`). The render differed from live only by
  `customer-github.mjs`, `github.mjs.gz` (live equalled `main` before #340) and the checksum. The
  Enterprise trial setting is kept, and nothing was in progress.
- After: the manifest equals the render, the values are unchanged, `/api/projects` returns 200,
  `/github/login` 303 and `/projects` 200. No errors in the logs.
- **Not yet tried with a real account:** deploying the owner's new user's blank repository.

## Portal 258–260 / UI 97–98: expired trials, background deletion, Enterprise trials (2026-11-21)

- **PR #336 (`4ee63d2`) → `platform-setup` 257 → 258 and `platform-ui-preview` 96 → 97.**
  - `maxTrials` now counts only active trials. Before, expired trials held places, so 10 abandoned
    trials would have blocked every new trial.
  - An expired trial without a code is due for removal `trialRetentionDays` (14) after it ended. The
    customer sees the date in Settings → Subscription; the owner sees *Free trial · removal due* in
    Subscriptions.
  - `trialCleanup` is **`list`** (the default): nothing is deleted automatically. `delete` would remove
    due trials hourly through Delete Project, never the GitHub repository.
  - Revision 257 was another session's deploy. The render differed only by #336's files and
    `github.json` gaining the two new defaults.
- **Interrupted deletion seen in testing:** the 258 rollout restarted the portal while the owner was
  deleting `gh-spare-project1`. The environments were removed, but the record stayed `deleting`, and
  repeated clicks got *Another environment is being provisioned* (Delete Project held the provisioning
  lock inside the HTTP request). A later click finished it about 2 minutes later, and the customer
  webhook was removed.
- **PR #338 (`99aaf2d`) → `platform-setup` 258 → 259 and `platform-ui-preview` 97 → 98.**
  - Delete Project marks the record (`deleting`, `projectDeletion: requested`) and returns 202 at once.
    The clean-up runs in the background, waits its turn for the lock, and retries.
  - A second click answers *already being deleted*.
  - A sweep (30 s after start, then every 2 min) resumes deletions a restart interrupted. It covers only
    records carrying `projectDeletion`. Before deploying: no non-SaaS project was deleting or
    provisioning and no build was active; the 14 retired-SaaS `deleting` records carry no marker
    (0 of 14).
- **Settings-only `platform-setup` 259 → 260:** `--set-json
  'github.selfService.trialEditions=["Community","Enterprise"]'` (owner decision). Trials may now pick
  18.0/19.0/20.0 Enterprise; the dialog notes that Enterprise needs the customer's own licence. The
  render differed only by `selfService.trialEditions` and the checksum.
- **After each upgrade:** the manifests equal the renders, and the values are unchanged apart from the
  intended setting. `/api/projects` returns 200 and `/github/login` 303; no errors in the logs.
- **Verified by the owner with a new GitHub account:**
  - first sign-in showed both GitHub authorizations;
  - a new blank repository was listed under Existing repository;
  - the webhook was removed when a project was deleted.
- **Optional, still open:** migrating the owner's projects and managed SaaS to the `odootec`
  organization.

## Portal 256: first sign-in opens Connect GitHub for new creators (2026-11-21)

- PR #332 merged as `d3e5d27`.
  - **Who is prompted:** with customer repositories on, a new creator goes straight from sign-in to
    the repository authorization, as Odoo.sh's "authorize twice" does. A new creator has no project
    role, no SaaS access and no connected GitHub, and is not the owner. Collaborators, SaaS viewers,
    the owner and connected users sign in as before.
  - **Cancel** on GitHub's second screen lands on Projects instead of an error. It sets
    `hmlab_connect_later` for 30 days, so the prompt does not repeat on every sign-in; Connect GitHub
    stays in Create New. A mismatched OAuth state is still refused.
- **`platform-setup` 255 → 256** (`--reset-then-reuse-values`). The render differed from live only by
  `github.mjs.gz` (live equalled `main` before #332) and the Deployment checksum.
- After: the manifest equals the render, the values are unchanged, `/api/projects` returns 200,
  `/github/login` 303 and `/projects` 200; a cancel without a valid state returns 400. No errors in
  the logs.
- **Not yet tried with a real account:** it needs a GitHub account that has never signed in
  (`heshamadministrator` is already connected).

## Portal 255: customer webhook removed on delete; renamed repositories followed (2026-11-21)

- PR #330 merged as `c54b6a1`.
  - **Delete:** deleting a customer project removes only the portal's webhook (matched by URL) from
    the customer's repository, found by repository ID with the creator's token. This is best effort:
    it is logged and never blocks deletion. The repository is never deleted or archived.
  - **Rename or transfer:** when a push's repository name differs from the record, the portal
    confirms with GitHub by repository ID and never trusts the payload. It then records the new
    `fullName` and URL and keeps `previousFullName`, so in-flight builds still resolve the creator's
    token.
- **`platform-setup` 254 → 255** (`--reset-then-reuse-values`). Revision 254 was another session's
  deploy at 16:20. Its live `github.mjs` and `customer-github.mjs` equalled `main` before #330, and
  the render differed only by those two files and the Deployment checksum.
- After: the manifest equals the render, the values are unchanged, `/api/projects` returns 200,
  `/github/login` 303 and `gh-spare-project1` 200. No errors in the new pod's logs.
- The open follow-ups above for webhook removal and renamed repositories are done. Optional, still
  open: migrating the owner's projects and managed SaaS to the `odootec` organization.

## Portal 253 / UI 96: trial projects take a subscription code; friendly repository description (2026-11-21)

- PR #325 merged as `7d75f72`.
  - **Settings → Subscription** (Admins of a free trial project) applies a `SUB-` code.
    `POST /api/project-subscription` swaps the trial's derived code for the sold code in one atomic
    registry update: the trial code is retired, so the trial is never reopened, and a second code
    cannot replace the first.
  - The project then drops `trial`, sets `subscriptionCode`, extends `expiresAt` by the code's months
    from the current expiry, and takes the code's Staging and Development limits. Retrying with the same
    code is safe.
  - New repositories created by the portal are described as `Odoo project hosted by OdooTec · ref <12
    hex>`. The old `HMLAB project <64 hex>` marker is still recognised.
- **`platform-setup` 252 → 253.** Revision 252 was another session's deploy at 16:00; its live
  `github.mjs` and `subscriptions.mjs` equalled `main` before #325. The render differed only by
  those two modules (45 lines in `github.mjs`) and the Deployment checksum.
- **`platform-ui-preview` 95 → 96** (117 tests, 252342 bytes). Only the bundle and its file name in
  the Deployment changed.
- Both upgrades used `--reset-then-reuse-values`. After: both manifests equal their renders and the
  values are unchanged. `/api/projects` returns 200, `/github/login` 303, `/projects` serves
  `index-DWjFIMKL.js`, `/api/project-subscription` without sign-in 403, and
  `gh-spare-project1.dev.odootec.com` 200. No errors in the new pod's logs.
- **Verified end to end by the owner (spare account `heshamadministrator`), 2026-11-21:**
  - **Trial upgrade:** a `SUB-` code applied in Settings → Subscription on `gh-spare-project1` ("Subscription code applied.
    The project is no longer a trial"). The record lost `trial`, and `expiresAt` moved from the trial's
    2026-11-28 to 2026-12-28 15:36 UTC (one month added to the current expiry). The limits became
    Staging 2 and Development 2.
  - **Push builds through `/github/repo-webhook`:**
    - `STG-1` (Staging) 0468a02a at 16:04 and 9d856813 at 16:16
    - `PRD` 593fb9f0 at 16:06 and 8d1df25f at 16:15

    All succeeded and deployed without downtime, with no errors in the portal logs.
  - So the whole Odoo.sh path works for a customer:
    1. sign-in with any GitHub account
    2. Connect GitHub
    3. a repository created on the customer's account
    4. the free trial
    5. build and Production rollout
    6. the code upgrade
    7. Production and Staging push builds
- **Open follow-ups:**
  - remove the customer-repository webhook when a project is deleted
  - follow a renamed or transferred customer repository (by repository ID)
  - optionally, migrate the owner's projects and managed SaaS from `heshammostafa77` to the `odootec`
    organization (a planned migration, not a values switch)

## Portal 251: customer project rollout fixed; first customer project live (2026-11-21)

- **Symptom:** the first customer project `gh-spare-project1` (repository
  `heshamadministrator/gh-spare-project1`, created by the portal on the owner's spare account, private,
  with PRD) passed its checks but stuck at *Checks passed; preparing automatic rollout*. The portal
  logged `Build reconciliation: … GitHub request failed (404)` and `Missing-branch audit: … (404)`.
- **Cause:** `builds.mjs` confirmed the branch head with `installationToken()` and no repository, which
  returns the owner's App installation token; that token cannot see a customer repository.
  `branch-delete.mjs` (3 calls) and `project-merge.mjs` had the same call. #311 had missed these modules.
- **Fix:** PR #321 merged as `f5f13f5` passes `fullName` in all five calls, and a test rejects token
  requests without the repository in those modules.
- **`platform-setup` 250 → 251** (`--reset-then-reuse-values`). Revision 250 was another session's
  deploy at 15:47. The render with the installed values differed from live only by
  `branch-delete.mjs`, `project-merge.mjs`, the one line in `builds.mjs.gz` and the Deployment
  `checksum/app`. After: the manifest equals the render, the values are unchanged, `/api/projects`
  returns 200 and `/github/login` 303.
- **Result:** with no manual retry, the stuck build continued on the next reconciliation.
  `gh-spare-project1-odoo` is 1/1 and `https://gh-spare-project1.dev.odootec.com/web/login` returns 200.
  This verifies end to end: self-service sign-in, Connect GitHub, a repository created on the
  customer's account, a free trial without a code, the build and the Production rollout.
  **Still to verify:** a later push building through `/github/repo-webhook`.
- **Follow-up:** the repository description shows the internal retry marker
  `HMLAB project <hmac>`; replace it with customer-friendly text and keep the marker elsewhere.

## UI 95: creator note explains the free trial and Connect GitHub (2026-11-21)

- PR #318 merged as `20ee8c0`. The note under **Create New** said every project needs a subscription
  code; one shared `creatorNote()` now offers the free 7-day trial while one is left, says when it is
  used, and asks to connect GitHub when customer repositories are on (all UI designs).
- **`platform-ui-preview` 94 → 95** (`--reset-then-reuse-values`), packaged from `git archive 20ee8c0`
  (`apps/portal apps/ui apps/store/src scripts`; 116 tests, 251942 bytes). Packaging from `apps/ui`
  alone fails 5 tests, because they read files outside it.
- Revision 94 was another session's change at 14:44 (the UI route moved from the `metallb-test`
  gateway to `hmlab-gateway`). The render with the installed values differed from live only by the
  bundle, so that change is kept. After: the manifest equals the render, the values are unchanged,
  `/projects` serves `index-DEW3Znri.js`, and `/api/projects` returns 200.
- **End-to-end test in progress (owner, spare account `heshamadministrator`):** self-service sign-in
  works (creator, 0 of 3). Connect GitHub showed "OdooTec Portal Sign-in by OdooTec" and was saved at
  15:34 with scopes `repo`, `admin:repo_hook`, `read:org` (one sealed row). Still to confirm: a trial
  repository created on that account, the deploy, and a push build.

## GitHub login OAuth app moved to the OdooTec organization (2026-11-21)

- The portal's sign-in OAuth app **"OdooTec Portal Sign-in"** (client ID `Ov23li8M4oFrVfpyOx58`,
  callback `https://portal.dev.odootec.com/github/callback`) was transferred by the owner from
  `heshammostafa77` to the **OdooTec** organization. Its description was updated to say that, on Connect
  GitHub, it can create or link a repository in the customer's account and add a deploy webhook.
- The client ID and secret are unchanged; the `github.login.existingSecret` Secret was not touched.
  Checked: `/github/login` still redirects with the same client ID, GitHub accepts it, and the owner
  signed in again and returned to Projects.
- As an app owned by OdooTec, the organization's third-party application restriction no longer
  applies to it. Customer organizations with restrictions must still approve it.
- **Not changed:** the private HMLAB GitHub App and its installation on `heshammostafa77`
  (`github.owner`). Moving the owner's projects and managed SaaS repositories to `odootec` is a planned
  migration, not a values switch: many checks expect `heshammostafa77/...` (managed SaaS tenants,
  the static pilot, webhook routing, release pins). It is not needed for customer repositories.

## Portal 245 / UI 93: self-service sign-up, one-week trials and customer-owned GitHub repositories (2026-11-21)

Owner approved merging and deploying. PRs #304 (self-service and trials) and #311 (Odoo.sh model,
replacing #309, which GitHub closed when its stacked base branch was deleted) merged as `662c884`.

- **What is live (both flags on):**
  - `github.selfService.enabled`: any GitHub account may sign in and is a project creator with the
    default allowance (3 projects, Admin of its own projects only).
    - Without a subscription code a project is a **free trial**: 7 days at most, Community, 1
      Staging and 1 Development branch.
    - Each GitHub account gets one trial ever, and at most 10 trials run at once.
    - A `SUB-` code gives the code's full terms and every edition.
  - `github.customerRepositories.enabled`: creators click **Connect GitHub**, a second OAuth
    authorization (`repo`, `admin:repo_hook`, `read:org`).
    - The portal then creates or links a repository **on the creator's own account or
      organization**, adds PRD and a push webhook on `/github/repo-webhook`, and uses only that
      creator's sealed token for the project.
    - The owner and managed SaaS are unchanged and keep the App installation.
- **Catalog:** `scripts/github-accounts.psql` applied on `platform-db-2` (primary, database
  `platform`) from `662c884`. `portal_catalog.github_accounts` exists and is empty.
  `portal_catalog_app` may write it; PUBLIC may not read it.
- **`platform-setup` 244 → 245** (`--reset-then-reuse-values --set github.selfService.enabled=true
  --set github.customerRepositories.enabled=true`).
  - Before: live `github.mjs` equalled `main` just before #304.
  - The render diff showed only:
    - `customer-github.mjs` (new), `project-catalog.mjs`, `project-creators.mjs`, `subscriptions.mjs`
    - `github.mjs.gz` and `server.mjs.gz` (decompressed: only this work)
    - `github.json` (only `selfService` and `customerRepositories`)
    - the app checksum
  - After: the manifest equals the render (apart from Helm's trailing blank lines). The values
    changed only by the two flags, and the installation ID was kept.
- **`platform-ui-preview` 92 → 93** (`--reset-then-reuse-values`). The UI package from `662c884`
  (115 tests, 251817 bytes) changed only the bundle. The manifest equals the render and the values
  are unchanged.
- **Checks:** `/api/projects` 200, `/github/login` 303, `/github/connect-repositories` 403 without
  sign-in, unsigned `/github/repo-webhook` 401, no errors in the new pod's logs.
- **Not yet verified end to end:** a real Connect GitHub, a customer repository, a trial
  deployment and a push. They need a spare GitHub account of the owner's; never test on real
  tenants.
- **Known limits:**
  - A renamed or transferred customer repository needs re-linking.
  - The webhook stays on the customer's repository after project deletion; its pushes are ignored.
  - Organizations that restrict third-party apps must approve the login OAuth app.
- **Rollback:** `helm rollback platform-setup 244` and `helm rollback platform-ui-preview 92`, or
  upgrade with either flag set to `false`. The new table can stay; it is unused when the flag is off.

## Rehearsal namespaces retired (N5) (2026-11-21)

Owner approved retiring them and wiping their data. Done at 13:47 UTC.

- **Before:**
  - Nothing outside the namespaces referred to them: no NetworkPolicy, HTTPRoute, alert rule,
    monitor or Helm release.
  - In the repo, only `providers/hmlab/ext-backup/run.sh` lists them, as namespaces it *excludes*,
    which is harmless.
  - No other PV used their directories, and their three storage classes had no other PVs.
- **Deleted:**

  | Namespace | Contents |
  | --- | --- |
  | `hmlab-restore-test` | `platform-db-restore`, a copy of the platform DB from 2026-11-04 |
  | `hmlab-odoov20-restore` | `odoov20-first-restore` DB and the `odoov20-restore-odoo` deployment |
  | `hmlab-failover-pilot` | `odoo-pilot-db` (2 instances, synthetic) and the `odoo-pilot` deployment |
  | `hmlab-c-2gi-rehearsal` | only a deny-all NetworkPolicy |

  - PVs `hmlab-postgres-restore-w01`, `hmlab-odoov20-restore-w01` and
    `hmlab-failover-pilot-k8s-w01`/`-w02` were deleted after checking each was `Released` with the
    expected claim.
  - Storage classes `hmlab-postgres-restore-local`, `hmlab-odoov20-restore-local` and
    `hmlab-failover-pilot` were deleted.
  - Removed on disk, each checked as referenced by no PV and not mounted:
    - w01: `/var/lib/hmlab-volumes/{platform-db-restore,odoov20-first-restore,hmlab-failover-pilot}`
    - w02: `/var/lib/hmlab-volumes/hmlab-failover-pilot`

    About 1.7 GB in total. This is not a secure erase (see N15).
- **After:**
  - Every remaining local PV directory exists, and every PV is Bound.
  - All 19 CNPG clusters are healthy and all 15 tenant deployments are Ready.
  - The portal and Store return 200.
- **Not touched:** the live `platform-db`, and the `odoov20-db/` backups in RustFS, which are
  object-locked.
- **Follow-up:** drop the three names from the `EXCLUDED_NS` list in `ext-backup/run.sh`
  (cosmetic).

## openebs and hmlab-monitoring labelled privileged (N8 step 4) (2026-11-21)

Since 13:38 UTC: `enforce=privileged`, `warn=baseline`, `audit=baseline`. Neither namespace is
Helm-owned, and the cluster has no Pod Security defaults, so admission is unchanged. The label
makes the exception explicit.

- The baseline warnings name the pods that need host access:
  - `openebs`: the LVM node plugin, which is privileged and uses hostPath.
  - `hmlab-monitoring`: node-exporter, which uses host namespaces, hostPath and hostPort, and
    `construction-disk`, which uses hostPath.
- New pods that need those rights are warned about and recorded in the API audit log.
- Afterwards: all 3 `openebs` and 10 `hmlab-monitoring` pods are Running, with no `FailedCreate`
  events.
- Pod Security levels now:
  - **restricted:** `hmlab-projects`, `demos-projects`, `hmlab-platform`, `odootec-store`,
    `odootec-demos`, `demos-engine`, `cnpg-system`, `cert-manager`, `envoy-gateway-system`,
    `hmlab-transfer`
  - **privileged:** `openebs`, `hmlab-monitoring`, `calico-system`, `tigera-operator`,
    `metallb-system`
  - **unlabelled:** Kubernetes system namespaces, `metallb-test`, and the rehearsal namespaces
- Rollback: `kubectl label ns <ns> pod-security.kubernetes.io/enforce- pod-security.kubernetes.io/warn- pod-security.kubernetes.io/audit-`.

## Registry declares runAsNonRoot, images digest-pinned (N8, N11) (2026-11-21)

- PR #306 (`bf73dd8`). **`hmlab-registry` 5 → 6** at 13:32 UTC, from `git archive` of `main` with
  `--reset-then-reuse-values`. The Recreate rollout took 13 s.
- The containers already ran as uid 1000 (registry) and 101 (nginx proxy). They now also declare
  `runAsNonRoot`. Images are pinned to the digests running since 2026-11-12, so the bytes are
  unchanged:
  - `registry:3.0.0@sha256:6c5666b8…`
  - `nginx:1.30.6-alpine@sha256:0e52bd05…`
- The render differed from live only by those fields, the manifest equals the reviewed render, and
  both containers report the same image IDs and uids.
- Checks:
  - Unauthenticated `/v2/` returns 401.
  - Pull credential: manifest and layer GET return 200, PUT returns 401.
  - Push credential: re-PUT of `odoo-platform:18-enterprise-n3-b13dcd5` with the same manifest
    returned 201 with the same digest, so storage is still writable.
- Log noise, not caused by this change: registry 3.0's OpenTelemetry exporter fails to reach
  `localhost:4318` every 10 s. Follow-up: set `OTEL_TRACES_EXPORTER=none`.
- **`hmlab-platform` labelled `restricted`** (enforce, warn and audit) at 13:35 UTC. It is not
  Helm-owned, so the label persists.
  - Before: the dry-run was clean. None of its 7 Helm releases has hook Jobs, and there are no
    Jobs or CronJobs; the portal's Role there cannot create pods.
  - After: a deleted `ui-cc` preview pod was recreated and admitted. All 8 pods are Running with no
    `FailedCreate` events, and `platform-db` is healthy and archiving.
  - The portal, `/ui-cc/`, `/ui-pb/`, `/ui-ss/` and `/ui-preview/` return 200, and the registry
    `/v2/` returns 401.
  - Rollback: `kubectl label ns hmlab-platform pod-security.kubernetes.io/enforce-` (and `warn-`,
    `audit-`).
- Rollback: `helm rollback hmlab-registry 5`.

## Infrastructure namespaces enforce Pod Security restricted (N8 step 1) (2026-11-21)

`cnpg-system`, `cert-manager`, `envoy-gateway-system` and `hmlab-transfer` have been labelled
`restricted` for enforce, warn and audit since 13:21 UTC. None of the four namespaces is Helm-owned,
so the labels persist across chart upgrades:

```sh
kubectl label ns cnpg-system cert-manager envoy-gateway-system hmlab-transfer --overwrite \
  pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/warn=restricted \
  pod-security.kubernetes.io/audit=restricted
```

- Before:
  - `kubectl label --dry-run=server … enforce=restricted` warned about no running pod.
  - The charts' hook Jobs, which run only on upgrade, were dry-run under `restricted` and admitted:
    cert-manager `startupapicheck` and Envoy Gateway `certgen`. `hmlab-sftp` has no hooks.
- After:
  - A deleted `cert-manager-cainjector` pod was recreated and admitted.
  - All 7 pods in the four namespaces are Running, with no `FailedCreate` events.
  - Barman archiving reports `ContinuousArchivingSuccess`, the public sites return 200, and all
    Certificates are Ready.
- When upgrading CNPG, cert-manager, Envoy Gateway or the SFTP chart, watch for Pod Security
  warnings: new versions can add pods that need `restricted` settings. The Envoy proxy pods are
  created by the Envoy Gateway controller from the same template as the one admitted today.
- Rollback: `kubectl label ns <ns> pod-security.kubernetes.io/enforce-` (and `warn-`, `audit-`).

## Projects namespaces enforce Pod Security restricted (N8) (2026-11-21)

PR #301 (`71a978f`) makes the projects namespace level the chart value
`github.provisioning.podSecurity`, default `restricted`. `baseline` is the rollback value. Warn and
audit are always `restricted`.

- **Before the change:**
  - Server dry-runs under `restricted` of all 143 Job, CronJob and Deployment templates in
    `hmlab-projects` and `demos-projects` (26 shapes). The only rejects were build Jobs created
    before portal 242: their `database`, `postgres`, `restore` and `snapshot` containers lacked
    `runAsNonRoot`, which #291 fixed.
  - `builds.test.mjs` now checks every Job the pipeline writes against `restricted`. Against the
    pre-#291 code it fails on exactly those containers.
  - A throwaway CNPG cluster (2 instances, `hmlab-lvm`) ran in the restricted namespace
    `hmlab-psa-cnpg-test`. The initdb and join Jobs and both instances were admitted. The
    namespace, its 2 PVs and their LVMVolumes were deleted afterwards, and the LVs are gone on both
    workers.
- **Portal `platform-setup` 243 → 244** (13:12 UTC, `git archive 71a978f`,
  `--reset-then-reuse-values`). The render differed from 243 only by the `hmlab-projects` labels.
  The portal pod was not restarted.
  - Checks: a manual `loadtest1` daily backup Job ran under enforcement and succeeded, with no
    `FailedCreate`. All 15 tenant Deployments are Ready and every CNPG cluster is healthy.
- **`demos-engine` 15 → 17** (owner approved shipping `main`: the N8 build fix, plus the
  production-size and disk-growth changes the portal already ran, including PVC `patch` in its
  Role).
  - Revision 16 **failed** on a server-side apply conflict: `kubectl-client-side-apply` owned the
    `demos-projects` `enforce` label from an earlier manual apply. The Deployment and Role had
    already been applied.
  - Revision 17 used `--force-conflicts`, so Helm took ownership of the conflicting label only. The
    manifest equals the reviewed render, and the engine has no errors.
  - Checks: `mango.demos` and `portal.demos` return 200, and the restricted dry-run is clean. A
    deleted `subscription-expired` placeholder pod was recreated under enforcement.
- Existing pods are not evicted by Pod Security. 4 completed pre-fix build pods in `hmlab-projects`
  disappear with their Jobs.
- **Rollback:** upgrade the release with `--set github.provisioning.podSecurity=baseline`.

## Store 76 and demos 10: one-year HSTS (N10 closed) (2026-11-21)

- From `git archive 3edf862` (main) with `--reset-then-reuse-values --set gateway.hsts=max-age=31536000`:
  - **`odootec-store` 75 → 76** at 12:51 UTC
  - **`odootec-demos` 9 → 10** at 12:51 UTC
- Before each upgrade, the render with the installed values differed from live **only** by the
  HSTS value on the release's HTTPRoute. The `*-schema` pre-upgrade hooks were identical to the
  installed ones and use the image already running.
- After:
  - The manifests equal the reviewed renders.
  - Store and demos web and worker pods were not restarted (same pods before and after).
  - `store.dev.odootec.com` and `portal.demos.dev.odootec.com` return 200 with
    `strict-transport-security: max-age=31536000`. The Store's `/api/health` returns 200.
- All five checked hosts now send one-year HSTS: the portal, Store, demos portal, and the KFC and
  `mango.demos` tenants.
- Rollback: `helm rollback odootec-store 75` and `helm rollback odootec-demos 9`.

## Portal 242: non-root build Jobs (N8) and one-year HSTS (N10) (2026-11-21)

- **Portal `platform-setup` 241 → 242** (12:41 UTC), from `git archive 82aff84` (main with #291, #292
  and #294) with `--reset-then-reuse-values --set gateway.hsts=max-age=31536000`.
- Revision 241 had been deployed by another session at 11:47. Its render from `82aff84` with the
  installed values differed from live in only three places:
  - `builds.mjs.gz`: only the `runAsNonRoot` line, checked by decompressing both versions
  - the portal checksum
  - with the `--set`, the `platform-setup` HTTPRoute, which differs only by the HSTS value on its
    3 rules
- N9's default-deny is **not** enabled: `defaultDenyIngress` is unset in the installed values.
- Checks:
  - The 242 manifest equals the reviewed render, and the pod serves the new `builds.mjs`.
  - The pod still uses the `hmlab-platform` RustFS key. The installation ID and the Odoo 18 image
    (`…e79bb080d954`) are kept.
  - The portal returns 200, with `strict-transport-security: max-age=31536000` on `/`,
    `/api/projects` and the Shell socket route.
- N8 proof without a real build: server dry-runs in `odootec-store` (`restricted`) of a live
  build backup pod's spec. The old spec was **forbidden**; with `runAsNonRoot` it was accepted.
  Nothing was created.
- `kubectl label --dry-run=server … enforce=restricted`: `demos-projects` is clean.
  `hmlab-projects` still warns only about 4 completed pre-fix build backup pods, which disappear
  with their Jobs. Moving both namespaces to `restricted` is a separate, approved step.
- Not yet live:
  - Store and demos HSTS (`max-age=300` until their next upgrade)
  - N9 default-deny on HMLAB
- Rollback: `helm rollback platform-setup 241`.

## RustFS scoped keys per namespace (2026-11-21)

Security review N2 steps 2–4. PR #288 adds `providers/hmlab/rustfs/scoped_keys.py`
(`plan`, `apply <ns>`, `check <ns>`).

- Before: every namespace's `hmlab-rustfs` held the RustFS **admin** key.
- How:
  - RustFS users and policies are created through the admin API (`/rustfs/admin/v3`, plain JSON).
  - Each key goes into the namespace's existing `hmlab-rustfs` Secret, with the same name and
    keys, so no chart or ObjectStore change.
  - The old Secret is saved first to `~/.hmlab/rustfs-secret-backups/` on cp01 (0600).
  - The admin key is kept in `kube-system/hmlab-rustfs-admin`.
  - The Secret is swapped only after the new key passes: own prefix and HeadBucket allowed;
    reading, writing or deleting another prefix, bucket configuration and the admin API denied.
- A throwaway probe user and policy confirmed the scoping, then were deleted. Two tiny locked
  versions under `hmlab-n2-probe/` expire on their own.
- The first `apply` stopped before changing anything: RustFS only allows HeadBucket with an
  unconditioned `s3:ListBucket`, and Barman fails on 403. **Owner decision:** one bucket, with
  bucket-wide listing. Names and sizes are visible, contents are not.
- **Pilot `demos-engine`.** With the policy briefly read-only, WAL `…0026` failed to archive, which
  proves the Barman sidecar uses the scoped key (it reads the Secret through the API, without a
  restart). Restoring write access archived it.
- Rollout, 11:26–11:31 UTC, one namespace at a time:

  | Namespace | User | Verified |
  | --- | --- | --- |
  | `odootec-demos` | `hmlab-odootec-demos` | WAL archived, 0 new failures |
  | `kube-system` | `hmlab-etcd-snapshot` | manual etcd snapshot Job: 223 MB uploaded, 8 kept |
  | `odootec-store` | `hmlab-odootec-store` | WAL archived; on-demand base backup completed |
  | `hmlab-projects` | `hmlab-project-backups` | manual `loadtest1` daily backup; existing backup readable; multi-object delete allowed in its prefix and denied under `hmlab-etcd/`; platform WAL 403 |
  | `hmlab-platform` | `hmlab-platform` | WAL archived; on-demand base backup completed; portal pod restarted (env from the Secret) and now uses `hmlab-platform`; listing backups through the portal's `backupStore` works |

- Deleted the unused copies in `hmlab-restore-test` and `hmlab-odoov20-restore` (saved first).
  Neither cluster archives.
- Afterwards: a sweep of every Secret finds the admin key only in `kube-system/hmlab-rustfs-admin`.
  All four Barman clusters report `ContinuousArchivingSuccess`.
- Left behind: on-demand Backup objects `odootec-store-db-scoped-key-check` and
  `platform-db-scoped-key-check` (records only). The test Jobs were deleted.
- Rollback for one namespace: `kubectl apply -f ~/.hmlab/rustfs-secret-backups/<ns>-hmlab-rustfs-<time>.json`.
  Restart the portal pod for `hmlab-platform`. The backups hold the admin key: delete them once
  tonight's scheduled backups (00:30 Store, 01:00 tenants, 02:30 etcd) have succeeded.
- Follow-ups:
  - per-project keys for tenant backups (portal code)
  - ~~move the admin key off-cluster~~: done the same day (see the entry at the top)
  - etcd has grown to 328 MB, up from 181 MB after the 2026-11-16 cleanup

## RustFS object lock: COMPLIANCE, 14 days (2026-11-21)

Security review N2 step 1, completed. Bucket `hmlab-postgres`, set at **11:03 UTC** on top of
versioning and the 30-day noncurrent lifecycle rule.

- **Throwaway-bucket tests first.**
  - Lock can be enabled at bucket creation and also added to an existing versioned bucket.
  - Uploads without `Content-MD5`, single and multipart, are accepted, so existing clients are
    unaffected.
  - New objects get the default retention.
  - Delete by key returns 204 and leaves a delete marker. This is how Barman, the backup worker,
    the portal and the etcd job delete. Deleting a locked version returns 403.
  - **The shared `hmlab-rustfs` key can bypass GOVERNANCE.** That is why the owner chose
    COMPLIANCE.
  - A 1-day COMPLIANCE bucket refused deleting a version with the bypass header, and refused
    shortening the retention. Delete by key still worked, and the locked version stayed readable.
- **Change:** default retention `COMPLIANCE`, 14 days. Read back intact, lifecycle still present.
- **Checks after:**
  - `platform-db` WAL `000000040000000100000076` archived with 0 failures, locked until
    2026-12-05. All four Barman clusters report `ContinuousArchivingSuccess`.
  - A manual run of the disposable `loadtest1` daily backup CronJob (Job
    `…-daily-objectlock-check`, removed afterwards) uploaded a 4.2 MB backup, locked until
    2026-12-05.
- **Effect:**
  - Every object written from now on cannot be deleted or overwritten for 14 days by anyone,
    including the RustFS root key. Retention deletes still work, and the data stays as
    non-current versions until the lock and the 30-day lifecycle rule both allow expiry.
  - Objects written before 11:03 have no lock. They are protected only by versioning.
  - A mistaken large upload also stays for 14 days, so watch the RustFS disk (100 GiB).
- **Cannot be undone:** object lock cannot be disabled on a bucket. The default retention can be
  removed for future objects, but versions already locked stay locked until their date.
- **Leftover:** bucket `hmlab-objectlock-test-compliance` holds one 1-byte probe locked until
  **2026-11-22 11:03 UTC**. After that, delete the probe version and the bucket. The other two
  test buckets are already deleted.
  Still pending on 2026-11-22: needs the admin key (see the N2 leftovers entry at the top).

## RustFS backup bucket versioning enabled (2026-11-21)

Security review N2 step 1 (`docs/security/HMLAB-SECURITY-REVIEW-2026-11-21.md`). Bucket
`hmlab-postgres` on RustFS `https://10.0.0.54:9000`, which is the only bucket.

- Before: versioning never enabled, no lifecycle rule, no object lock. 2.55 GiB in 1,364 objects:
  - etcd snapshots 1.14 GiB
  - `platform-db` 0.72
  - `portal-project-backups` 0.48
  - the rest under 0.1 each

  About 0.28 GiB was written in the last 24 h, on VM 204's 100 GiB data disk.
- Change, shortly after 10:50 UTC (WAL `…0073`, archived at 10:50:10, still has version `null`).
  Applied with a stdlib SigV4 client and the existing `hmlab-rustfs`
  key, which was never printed.
  1. **Lifecycle first**, rule `hmlab-noncurrent-30d`: `NoncurrentVersionExpiration` 30 days,
     `ExpiredObjectDeleteMarker`, `AbortIncompleteMultipartUpload` 7 days. Read back intact.
  2. Then **versioning `Enabled`**. Read back `Enabled`.
- Checks:
  - Probe `hmlab-versioning-check/probe`: written twice, then deleted, which left a delete
    marker. The current object returned 404, and version 1 was still readable. All three versions
    were removed afterwards, leaving 0.
  - All four Barman clusters report `ContinuousArchivingSuccess`: `platform-db`,
    `odootec-store-db`, `odootec-demos-db` and `demos-engine-catalog`.
  - A WAL switch on `platform-db` after one logical message archived
    `000000040000000100000074` with 0 failures and version ID `1953c4cf…`. Older objects keep
    version `null`.
- Not done:
  - **Object lock**, which would protect versions from deletion by the key itself.
  - Scoped keys (N2 steps 2–4).
- Undo: versioning can only be **suspended**, not removed. Suspending it keeps existing versions
  until the lifecycle rule expires them.
- Expected growth: at most about 30 days of deleted backups and WAL kept as old versions, a few
  GiB at today's rate. Check the RustFS disk when backups grow.

## Odoo database password off the command line: portal 236, demos 14 and all tenants (2026-11-21)

Security review N3 (`docs/security/HMLAB-SECURITY-REVIEW-2026-11-21.md`, PR #270); see
[TENANT-POD-HARDENING.md](TENANT-POD-HARDENING.md#database-password-not-on-the-command-line-security-review-n3).

- PR #272 merged as `3f12f30`. `hardenOdooPod()` adds `PGPASSWORD` (same `secretKeyRef` as
  `PASSWORD`) to Odoo-image containers. The image entrypoint then stops passing
  `--db_password`.
- **Portal `platform-setup` 235 → 236** (09:43 UTC), from `git archive 3f12f30` with
  `--reset-then-reuse-values`.
  - 235 was #271 (`51b886a`), deployed at 09:39 by another session.
  - The render with the installed values differed from 235 only by `pod-hardening.mjs` in
    `platform-setup-app` and the Deployment's `checksum/app`. The 236 manifest equals that render.
  - Checks: the pod is Ready and serves the new module, with no errors in its log. Portal `/`,
    `/api/projects` and the Store return 200.
- **Canary `build-e2e-test-stg-62c6021d77cd-odoo`** (Staging, disposable), 09:44 UTC.
  - The Deployment was saved first. The patch came from `scripts/odoo-pod-hardening.mjs` and
    added only `PGPASSWORD` (server dry-run on `build-e2e-test-odoo` beforehand).
  - Recreate rollout in 13 s.
  - Processes with `--db_password`: 1 before, 0 after.
  - `/web/login` and `/web/health` returned 200, and the report.url sync logged no warning.
  - Connect was not exercised in a browser.
- **Step 3, 09:47–09:50 UTC**, one at a time. Each Deployment was saved first, the patch added
  only `PGPASSWORD`, and every check passed: password arguments → 0, `/web/login` and
  `/web/health` 200, no Odoo errors, no report.url warning. Restarts took 8–19 s.

  | Environment | Password arguments before | Restart |
  | --- | --- | --- |
  | `build-e2e-test-stg-ec12e1cc1a2e` | 1 | 19 s |
  | `build-e2e-test` | 5 | 17 s |
  | `construction-saas-kit-stg-62c6021d77cd` | 1 | 18 s |
  | `construction-saas-kit` | 1 | 18 s |
  | `hmlab-ee20-verify-stg-ae045e64479e` (Enterprise) | 1 | 9 s |
  | `hmlab-ee20-verify-stg-ec12e1cc1a2e` (Enterprise) | 1 | 9 s |
  | `hmlab-ee20-verify` (Enterprise) | 1 | 8 s |
  | `saas-4344…` `loadtest1` (disposable SaaS) | 1 | 17 s |

- **Step 4, customer tenants, 10:09–10:10 UTC**, one at a time, with the same checks, all passed.
  Login returned 200 for all five before starting.

  | Tenant | Password arguments | Restart |
  | --- | --- | --- |
  | `saas-4980…` `mango` | 1 → 0 | 17 s |
  | `saas-c396…` `comcrete` | 1 → 0 | 18 s |
  | `saas-1281…` KFC | 1 → 0 | 18 s |
  | `saas-786e…` talabat | 1 → 0 | 14 s |
  | `saas-ff65…` aqary | 1 → 0 | 13 s |

- Final sweep: all 14 tenant Deployments in `hmlab-projects` report 0 processes with the
  password argument. The saved pre-patch Deployments are in the operator's scratch area only.
- **Step 5, demos, 10:12 UTC.**
  - `demos-engine` was already at revision 14 (09:45, deployed with the demos `hmlab-lvm` move).
    Its render from `main` (`3358254`) equals the live manifest, and the pod serves
    `passwordFromEnvironment`.
  - `saas-3ad9…` (`mango.demos`) was patched once its database was healthy on `hmlab-lvm`: 1 → 0
    password arguments, restart 25 s, login and health 200, no Odoo errors.
- **N3 is closed on HMLAB** for all 15 tenants on Odoo 20 images.
  - new environments and every build rollout already get the fix from portal 236
- **Odoo 18 release image, 10:40 UTC.** Upstream 18.0's entrypoint always passed
  `--db_password`. PR #281 (`b2b1230`) added `images/odoo-entrypoint`: upstream 18.0 plus a
  `PGPASSWORD` check, published as one layer on the unchanged `@95657447…` image.
  - The new image is `odoo-platform@sha256:915d204fe35fea6b0bdbe312da54ee3e6b77a7fcb92beb8e1950e79bb080d954`.
  - Runtime test in a throwaway namespace: the new image had 0 password arguments, the old one
    had 1. Both served `/web/login` and `/web/health` with 200, and `odoo shell` read the database.
  - **Portal `platform-setup` 237 → 238**, from `git archive b2b1230` with
    `--reset-then-reuse-values` plus an override file holding the full installed `odooReleases`
    list with only the `18-enterprise` image changed. Helm replaces lists wholesale, so `--set`
    on one index would have dropped the other entries.
    - 237 was deployed by another session at 10:22. Its render from `main` equaled the live manifest.
    - The diff against 237 was only `github.json`, where `odooReleases[1].image` changed, and the
      portal checksum.
    - The 238 manifest equals the reviewed render. The other three releases are unchanged and the
      installation ID is kept. Portal and Store return 200.
  - No tenant runs Odoo 18. New Odoo 18 projects get the fixed image.
  - Rollback: `helm rollback platform-setup 237`.
- Rollback: `helm rollback platform-setup 235` and re-apply the saved canary Deployment. Leaving
  `PGPASSWORD` in place is harmless.

## Portal redesign preview: Sidebar Studio at /ui-ss/ (deployed 2026-11-21)

- PR #265 merged as `6c47951`. It added build variant `VITE_UI_DESIGN=ss` (Sidebar Studio):
  - a persistent berry sidebar with the portal and administration pages, the user's projects
    with status, and the account; it becomes a drawer below 900 px
  - a slim top bar with the jump box, bell and theme
  - a greeting hero and cards with Production / Staging / Development lanes
  - branch cards with status in words
  - Create project as a single-page side sheet
  - Settings cards with the description beside the controls
- The classic build and the chart are unchanged. I checked in a browser that the classic build has
  no redesign markup.
- New release **`ui-ss` revision 1** in `hmlab-platform`, built from `git archive 6c47951` with
  `UI_BASE=/ui-ss/ VITE_UI_DESIGN=ss npm run package` (109 tests passed, package 248872 bytes).
  - Values: those of `ui-pb`, with `basePath: /ui-ss`.
  - It created only the `ui-ss` NetworkPolicy, Service, Deployment and HTTPRoute (PathPrefix
    `/ui-ss`), plus ConfigMap `ui-ss-assets`.
- Unchanged: `platform-setup` 233, `platform-ui-preview` 88, `ui-pb` 1 and `ui-cc` 1.
- Checks:
  - `/ui-ss/` 200 (assets `index-Dz9WbKn1.js`) and `/ui-ss` 308.
  - `/ui-cc/`, `/ui-pb/`, `/projects` and `/ui-preview/` 200.
  - `/api/projects` 200, `/github/login` 303.
  - Anonymous headless render: `data-design=ss`, sign-in landing, no console errors.
- All three design previews (`/ui-pb/`, `/ui-cc/`, `/ui-ss/`) are now live, with real data and
  real actions. The user's signed-in comparison is pending. Making one of them the live
  `/projects` design is a separate, approved step.
- Remove: `helm uninstall ui-ss -n hmlab-platform` (no data).

## Portal redesign preview: Command Console at /ui-cc/ (deployed 2026-11-21)

- PR #262 merged as `433a49b`. It added build variant `VITE_UI_DESIGN=cc` (Command Console):
  - top bar with a Cmd/Ctrl+K jump box (projects and Staging branches from the loaded catalogue)
  - health KPIs, filter chips and a project table, shown as cards on phones
  - a branch rail plus a branch card with Clone and an Actions menu (Fork, Merge, Delete)
  - a 4-step Create project wizard
  - Settings with a section list
- Rules shared with Pipeline Board moved to `apps/ui/src/redesign.css`. The classic build and
  the chart are unchanged.
- New release **`ui-cc` revision 1** in `hmlab-platform`, built from `git archive 433a49b` with
  `UI_BASE=/ui-cc/ VITE_UI_DESIGN=cc npm run package` (109 tests passed, package 245348 bytes).
  - Values: those of `ui-pb`, with `basePath: /ui-cc`.
  - It created only the `ui-cc` NetworkPolicy, Service, Deployment and HTTPRoute (PathPrefix
    `/ui-cc`), plus ConfigMap `ui-cc-assets`.
- Unchanged: `platform-setup` 233 (deployed by another session before this install),
  `platform-ui-preview` 88 and `ui-pb` 1.
- Checks:
  - `/ui-cc/` 200 (assets `index-DTddL42i.js`) and `/ui-cc` 308.
  - `/ui-pb/` 200, `/projects` 200, `/ui-preview/` 200.
  - `/api/projects` 200, `/github/login` 303.
  - Anonymous headless render: `data-design=cc`, sign-in landing, no console errors.
- Real data and real actions, as with `ui-pb`. The user's signed-in acceptance is pending.
- Remove: `helm uninstall ui-cc -n hmlab-platform` (no data). `ui-ss` (Sidebar Studio) is not
  built yet.

## Portal redesign preview: Pipeline Board at /ui-pb/ (deployed 2026-11-21)

- Three redesign directions were proposed (Command Console, Sidebar Studio, Pipeline Board). The user
  chose to test each in its own release before any goes live: `ui-cc`, `ui-ss`, `ui-pb`. Pipeline
  Board first.
- PR #258 merged as `4385c3a`. It added a build-time design variant (`VITE_UI_DESIGN=pb`) and a base
  path (`UI_BASE`, chart `basePath`). The default build, which `platform-ui-preview` uses, is
  unchanged: its render with the installed values had the same structure as `helm get manifest`.
  The chart refuses `live.enabled` with any other `basePath`. See `apps/ui/README.md`
  ("Separate design previews").
- New release **`ui-pb` revision 1** in `hmlab-platform`, from `git archive 4385c3a` with
  `UI_BASE=/ui-pb/ VITE_UI_DESIGN=pb npm run package` (106 tests, 240626 bytes). Values: host
  `portal.dev.odootec.com`, `basePath: /ui-pb`, listener `https-dev`, hsts `max-age=300`,
  live off. It created only `ui-pb` NetworkPolicy, ConfigMap `ui-pb-assets`, Service, Deployment
  and HTTPRoute (PathPrefix `/ui-pb`).
- Unchanged: `platform-setup` 232, `platform-ui-preview` 88. Checks: `/ui-pb/` 200 (assets
  `index-C7Gw5yiH.js`), `/ui-pb` 308, `/projects` 200 (classic), `/ui-preview/` 200,
  `/api/projects` 200, `/github/login` 303. Anonymous headless render: `data-design=pb`, sign-in
  landing, no console errors.
- It uses real data and the same backend: every action there is real. Signed-in acceptance by the
  user is pending, including the creator "Waiting for GitHub access" banner and the owner bell
  (neither shows in sample mode).
- Remove: `helm uninstall ui-pb -n hmlab-platform` (no data). Going live later is a separate,
  approved step.

## Provisioning recovery: automatic and administrator retries (deployed 2026-11-20)

- A customer's order must finish without them. Each portal failure now records `saasFailure`:
  - `retryable`: the 15-minute window, a new 20-minute readiness deadline after a successful
    first build, superseded builds, and builds that failed on infrastructure (timeouts, evictions,
    5xx). The portal retries these itself after 5, 15 and 30 minutes (`saas-retry.mjs`, managed tick).
  - `needs-admin`: the Kit's code (Odoo, Python or test errors), repository or source verification,
    a release that is no longer offered, restores, and `recovery_required`.
- `POST /api/internal/managed-saas/managed-<uuid>/retry` (`mode: same|release`) restarts from the
  failed step and keeps the finished ones. A failed or rolled-back first build runs again for the
  same commit (`builds.retry(id,{firstBuild:true})`). `release` first promotes the current Kit pin
  onto PRD with `prepareKitPromotion`, as Kit updates do. Each attempt gets a fresh 15-minute window
  (`saasAttemptAt`), and the retry history is kept in `saasTimeline.retries`.
- Store: while HMLAB reports `failed` with `retrying: true`, the order stays Provisioning and the job
  keeps polling (up to 720 polls; HMLAB owns the deadlines). When a person is needed, every
  administrator gets an `admin-alert` email (action `provisioning`). **Retry provisioning** and
  **Retry with the current Kit release** in the step log reopen the job. The customer never sees
  "failed": their page says it is taking longer than usual and that they will be emailed.
- Screenshots: `docs/guides/images/store-admin/provisioning-retry-*.png`.
- PR #247 merged as `3223cd8`. Before the deploy no order was provisioning or failed (5 ready,
  9 retired). Older failed records have no `saasFailure`, so they count as `needs-admin` and never
  retry on their own.
- `platform-setup` 229 → **230** (`--reset-then-reuse-values`). The render diff showed `saas-retry.mjs`
  added, `saas-steps.mjs`, four `.mjs.gz` files and the app checksum. The manifest matches the render
  and the values are unchanged. `/api/projects` 200, `/github/login` 303.
- `odootec-store` 73 → **74**, image `sha256:c08a35c625a210eef501cac275a4b1d59f97997d073a7bfbedf4e1a945d4eea1`
  (publish run 44766997729). Only the two images changed. The Store answered 503 for a few seconds
  while its single web pod was replaced, then 200.
- Verified from the Store web pod on the test subscription Mango: `/steps` reads with no retry state,
  `/status` has no failure fields, and `/retry` on a ready subscription returns 409. Not yet run
  against a real failure: next, force a timeout and a broken-module build on a test subscription.
- Rollback: `helm rollback platform-setup 229 -n hmlab-platform` and `helm rollback odootec-store 73 -n odootec-store`.

## Store admin: step-by-step provisioning log (deployed 2026-11-20)

- Requests → a subscription now shows a step log in place of the three milestones. It covers Store
  steps (request, receipt email, approval, provisioning job, HMLAB call, ready, access email, access
  resets, retirement jobs) and HMLAB steps (reservation, capacity, repository, workload, PostgreSQL
  ready, the first build's phases, restore import and activation, DNS/HTTPS readiness, access link),
  plus the latest Kit update and retirement. Each step has a status, start and end times, a duration
  and, when it failed, one redacted reason line. The page refreshes every 5 s while anything runs.
- Portal: `GET /api/internal/managed-saas/managed-<uuid>/steps` (`saas-steps.mjs`). It uses existing
  data plus two small additions. The reservation record gets `saasTimeline`, the first time each step
  finished (stamped by `saveManaged`), and build records get `history`, each phase with its start time
  (at most 24). Older records show steps without times. Repository failures now set `saasError`.
- Store: `server/provisioning-steps.mjs` re-validates the HMLAB response (known fields only, ISO
  times, single lines). Screenshots with sample data: `docs/guides/images/store-admin/provisioning-steps-*.png`.
- PR #245 merged as `9a950c5`. CI on the PR first failed because four portal `.mjs.gz` files were
  stale. Regenerating them showed `saas-steps.mjs` was missing from the ConfigMap list in
  `templates/setup.yaml`; both are fixed in `d0d8047`.
- `platform-setup` 228 → **229** (`--reset-then-reuse-values`). The render diff showed only
  `saas-steps.mjs` added, four `.mjs.gz` files and the app checksum. The deployed manifest matches
  the render and the values are unchanged. `/api/projects` 200, `/github/login` 303.
- `odootec-store` 72 → **73**, image `sha256:876c06c4dc5373f1f5a0d2824ecab2832899d71ed0d42b9679d352b4b5be8ad2`
  (publish run 44763253863). Only the two images changed (the schema Job is a hook); other values unchanged.
- Verified end to end from the Store web pod on the test subscription Mango (read-only `/steps`):
  every section and step came back `done`. Records created before this deploy have no
  `saasTimeline` or build `history`, so most of their steps show no times.
- Not verified in a browser (admin needs MFA). Rollback: `helm rollback platform-setup 228 -n hmlab-platform`
  and `helm rollback odootec-store 72 -n odootec-store`. Data added by 229 is harmless to 228.

## Monitoring: KubeContainerWaiting skips finished build pods (2026-11-20)

- Hand tests on `build-e2e-test` that pushed a Python syntax error failed at the check, as they
  should. The failed pod stays `Init:Error` with its Odoo containers "waiting: PodInitializing" for
  the 7 days its Job is kept, so the chart's `KubeContainerWaiting` e-mailed a warning (4 pods).
  The four failed check Jobs (test project only) were deleted to clear it.
- Fix (PR 237, merge `8f6f03c`): an HMLAB `KubeContainerWaiting` in `alerts.yaml` (group
  `hmlab-jobs`) leaves out `build-<id>-(copy|check|backup|refresh|upgrade)-*` pods, like
  `KubeJobFailed`; the chart rule is disabled in `values.yaml`. Restore pods and all other pods
  still alert. Over 3 days of live data, 56 build pods matched before and one restore pod after.
- **Deployed 2026-11-20:** `kubectl apply -f alerts.yaml` (PrometheusRule `hmlab-capacity`, generation
  5), then `hmlab-monitor` revision 6 (from 5) with the repo `values.yaml`. Before the upgrade the live
  values equalled the repo's; the rendered diff removed only the chart rule. The Grafana admin
  Secret is unchanged; Prometheus loads only the HMLAB rule. Rollback: `helm rollback hmlab-monitor 5`.

## CI runners: idle runners retired before the 6-hour limit (2026-11-20)

- CI run 44720883616 on `main` (10:38 UTC) failed: image jobs `portal-catalog`, `odootec-demos`
  and `odootec-store` were assigned to VM 210 runners started at 04:38 UTC, which hit the unit's
  `RuntimeMaxSec=6h` seconds later ("The self-hosted runner lost communication with the
  server"). The VM and the line were fine; the failed jobs were re-run.
- Fix (`providers/hmlab/ci-runner/controller.py`, pool mode): once a runner is
  `RECYCLE_SECONDS` old (default 18000, 5 h), online and not busy, the controller removes it
  on GitHub, stops its unit and starts a replacement; one per 20 s pass, oldest first. Age comes
  from the runner name's local MMDDHHMMSS. The publish controller (on-demand) is unchanged.
- **Deployed 2026-11-20 12:24 UTC** (PR 225, merge `31fdf08`): `controller.py` (sha256
  `a67fe0a8…`) installed on hmlab2 as `/usr/local/lib/hmlab-ci/controller.py`, used by both
  `hmlab-ci-controller` and `hmlab-ci-publish-controller`; both restarted and active. The old
  file (repo commit `711d651`) is kept as `/root/controller.py.bak-20261120`; rollback is copying
  it back and restarting both. `controller.env` is unchanged (default `RECYCLE_SECONDS`).
- **First night failed (2026-11-21 00:42-01:42 UTC):** VM 210 still had the original
  `/usr/local/sbin/hmlab-ci-launch` from 2026-11-18 (commit `125f70f`), which accepts only
  `status` and `start`. Each retirement removed the runner on GitHub, then `stop` failed with
  exit 64, so 10 runners were deregistered while their units kept running and counting as the
  pool (4 usable runners until the units hit 6 h). No job was queued in that window.
- **Fixed 2026-11-21 07:38 UTC:** VM 210 now has the `main` launcher (sha256 `7a9fdc72…`, the
  same file VM 211 runs; adds `stop` and `hmlab-pub-` names). The old file is
  `/root/hmlab-ci-launch.bak-20261121` on VM 210. Tested with the controller key as `hmlab-ci`:
  `status` lists 14, `stop` of an unknown valid name exits 0, a bad command exits 64.
- **Unlisted units (PR for `ORPHAN_SECONDS`):** the controller now also stops a unit at least
  10 min old whose runner GitHub no longer lists, so a failed stop cannot keep shrinking the
  pool; the next pass retries it.
  Deployed 2026-11-21 07:51 UTC (PR 257, merge `c898d44`): hmlab2's
  `/usr/local/lib/hmlab-ci/controller.py` is sha256 `2be2f98d…`, both controllers restarted and
  active. The previous file (PR 225, `a67fe0a8…`) is `/root/controller.py.bak-20261121`.
- **Confirmed 2026-11-22 00:31-00:46 UTC:** after CI was idle since 19:32 UTC, the
  controller retired all 14 idle runners, one about every 65 s, oldest first, with no
  `VM command failed`; the pool was back at 14 online at 00:47. A VM rebuilt from the template
  gets the current launcher.
- Expected log noise: `stopped runner unit … not registered on GitHub` a few seconds after a
  job ends (the single-use runner is already removed while its unit shuts down). The jobs had
  finished; cleanup still runs.

## OdooTec Demos stack: installed on HMLAB (2026-11-19)

**Live** at `https://portal.demos.dev.odootec.com` (HTTP 200, title "OdooTec Demos"; HTTP redirects
to HTTPS). Releases are:
- `demos-engine` revision 13 (GitHub accounts heshammostafa77, heshammostafa07 and the OdooTec organization; `maxRunning: 16`) and `demos-terminal-assets` 1 in `demos-engine`, values
  `environments/hmlab-demos/engine.yaml` with `--set-string github.installationId=183804655`;
- `odootec-demos` revision 9 in `odootec-demos` (image `75d7dea…` from `main` 6c61ce9), values
  `environments/hmlab-demos/portal.yaml`.

**Demo sizing (2026-11-20):** `github.demos.sizing` in `environments/hmlab-demos/engine.yaml` gives
each new demo a 1 GiB database volume, a 1 GiB build-backup volume and PostgreSQL limited to 1 core.
Odoo keeps 1 core and 1 GiB. PostgreSQL on a volume of 1 GiB or less gets `max_wal_size` 256MB. Past
HR demos used at most 268 MiB of their database volume and none of the backup volume. Managed SaaS on
the dev portal is unchanged: its minimum stays 2 GiB. Engine revision 10 (from `main` b0a750f).

**Pool rebuilt (2026-11-20):** with `pool-worker.sh 8 1 --rebuild` over SSH from `k8s-cp01`, each
worker now has `demos-capped/pool-01..08`, 1 GiB each (958 MiB usable), and the 16 PVs
`hmlab-demos-<worker>-pool-01..08` are 1 GiB and Available. Disk use is unchanged (8 GiB per worker);
the pool then held 8 demos (4 per worker).

**Capacity 16 (2026-11-20):** `pool-worker.sh 16 1` added `pool-09..16` on each worker (16 GiB of
files per worker; over 100 GiB still free), the 32 PVs are 1 GiB, and `maxRunning` is 16 (8 demos
per worker). At 8 demos a worker reserves about 6 cores and 12 GiB more; k8s-w01 had about
9.6 cores and 27 GiB unreserved, k8s-w02 about 16.7 cores and 40 GiB. The template test `test-hr-17e7` was deleted first so `k8s-w02` was empty.

**Failure reasons (#219, 2026-11-20):** when a demo fails, the engine returns a one-line,
redacted `error` (for a failed first build, the Odoo module error). The portal stores it in
`last_error`; consultants see it under Problem, and admins see it under Failed in Admin → Demos.
Failed demos are not resumed: fix the template, test and pin the new commit, delete the failed
demo, and create a new one.

**Address change (2026-11-20):** the stack moved from `*.demos.odootec.com` to
`*.demos.dev.odootec.com` (portal `portal.demos.dev.odootec.com`). The existing
`*.dev.odootec.com` DNS wildcard already resolves the new names, so no DNS record was added.
Certificate `hmlab-demos-wildcard` was reissued for `*.demos.dev.odootec.com`, the `https-demos`
listener hostname was changed in place, and both releases were upgraded (engine revision 8,
portal revision 5). The old addresses no longer answer. The only demo from before the change,
`test-hr-4424`, was removed.
Envoy picks the more specific `https-demos` filter chain over `https-dev` for these names.
The app's built-in fallbacks (`apps/demos/server/app.mjs`, `src/admin.jsx`) still say
`demos.odootec.com`, but the chart always sets `DEMOS_DOMAIN`, so they are never used.

**Rollout 2026-11-20:** PRs #207, #208, #209 and #212 are merged and deployed:
- the engine offers Odoo Enterprise 18, 19 and 20 only;
- the first build waits for the demo database;
- status answers always include `host`;
- the portal allows two minutes for a removal;
- Prometheus allows the engine (worker disk check);
- a demo's first build names the Odoo company after the prospect (#212).

Test demo `test-hr-4424` (built before #212) reached Ready with Enterprise, the HR apps, the 10 sample
employees and no mail servers. Its company is still "My Company". Afterwards the four protected
releases were unchanged, and kfc and aqary answered 200.

**Mail (2026-11-20):**
- Secret `odootec-demos-smtp` (key `SMTP_URL`) holds the Gmail app password for `demos@odootec.com`; its source is
  `~/demos-smtp/smtp-url` on `k8s-cp01`.
- `secrets.smtp` is set, so the worker sends mail.
- A test email from the worker pod to `hmr@odootec.com` was accepted (`250 2.0.0 OK`).
- Demo Odoo instances still cannot send mail.

**Consultant invitations (#215, 2026-11-20):**
- Admin → Consultants → **Invite consultant** sends a 72-hour link to any email address.
- Accepting creates an approved consultant account.
- Sign-up without an invitation still needs `@odootec.com`.
- Stored in `admin_invitations` with `role='consultant'` (column added by the schema hook).

**Admin:** `hmr@odootec.com` was created with `server/create-admin.mjs` and has Google
Authenticator enrolled.

**Engine:**
- It has no public route; the only HTTPRoute is `demos-https-redirect` in `metallb-test`.
- From `odootec-demos`, a wrong token gets 403 on its internal API.
- **HR Demo** (`hr`) is pinned to `odootec_hr_demo@0701197` on `20-enterprise`; that pin
  went through the **OdooTec Demos** GitHub App.
- Running demos are capped at 4, the size of the pool.

**Shared Gateway:** listener `https-demos` (`*.demos.dev.odootec.com`, Secret
`hmlab-demos-wildcard-tls`) was added, and all listeners are Programmed. Afterwards
`portal.dev`, the Store, kfc, aqary, construction-saas-kit and mango still return 200. The
releases `platform-setup` 223, `platform-ui-preview` 81, `hmlab-terminal-assets` 1 and
`odootec-store` 71 are unchanged.

**Fixes found during the install** (PR #205):
- the engine needs its own terminal-assets release, because `project-shell.mjs` always loads
  `ws.cjs`;
- `postgres.clusterName: demos-engine-catalog` is needed for the database NetworkPolicy;
- `demos-projects` belongs to the engine release (it was adopted with Helm labels);
- the catalog role Secret is `demos-engine-catalog-portal`.

**Open:**
- **Company name check:** run **Test this commit** for HR in Admin → Templates. Check that the
  Odoo company is "Template test", then remove the demo and check that its two pool volumes are freed.
- **Engine contract follow-ups** from PR #201: Connect ticket, a separate prospect login,
  `language` on create, and status `url` versus `host`.

### Build history

**Install progress (2026-11-19, evening):** PRs #198–#201 and #204 are merged, and
`odootec_hr_demo` #1 makes the HR repository a minimal Odoo 20 template.

- **GitHub:** the App **OdooTec Demos** is installed as `183804655` with Contents read on
  `odootec_hr_demo` only. Its credential files are on `k8s-cp01` in `~/demos-github-app`
  (mode 600, not in Git). DNS `*.demos.dev.odootec.com` → `41.32.30.29` resolves.
- **Worker pool:** the owner ran the runbook script from the MacBook. Each worker has
  `demos-capped/pool-01..04`, 2 GiB each, mounted at boot.
- **Created on the cluster** (new objects only):
  - namespaces `demos-engine`, `demos-projects` and `odootec-demos`;
  - both StorageClasses, plus 8 pool PVs and the 2 app-database PVs;
  - the Certificate `hmlab-demos-wildcard`;
  - copies of `hmlab-rustfs` and `hmlab-registry-pull`;
  - the Secret `demos-engine-catalog-portal`;
  - CNPG `demos-engine-catalog` and `odootec-demos-db`, both healthy, with daily backups;
  - the catalog schema, from `platform-catalog-fresh.psql` and `demo-templates.psql`.
- **Not done yet:**
  - the `https-demos` Gateway listener;
  - the remaining Secrets;
  - the `demos-engine` and `odootec-demos` installs;
  - the Demos portal image.
- **Unchanged:** `platform-setup` 223, `platform-ui-preview` 81, `hmlab-terminal-assets` 1
  and `odootec-store` 71. The demo cap is set to 4 to match the pool.

The owner approved a **fully separate** demos stack. Plan, mockups and decisions are in
PR #198 (`docs/demos-portal/PLAN.md`). The engine contract is `docs/demos-portal/ENGINE-API.md`.
**Nothing is deployed yet.**

- **Shape:** a single address, `portal.demos.dev.odootec.com`, for consultants and the
  admin `hmr@odootec.com`.
  - It is backed by an internal-only second install of the portal chart, the
    **demo engine** (`demos-engine`).
  - Demos run in `demos-projects` at `<name>.demos.dev.odootec.com`.
  - A new read-only GitHub App, **OdooTec Demos**, reads the templates.
  - The stack runs on HMLAB now and moves to DigitalOcean later.
  - The Store is not connected.
- **Decisions:**
  - templates HR, Construction, Property Management and Fund Management (Odoo 19.0 EE);
  - 3 demos per consultant, a 10-day life, one extension of up to 5 days, a warning
    2 days before, then stop and delete 2 days later;
  - a cap of 20 running demos;
  - sign-up for `@odootec.com` emails only, with optional consultant TOTP;
  - outgoing mail off;
  - repository updates reach new demos only;
  - sender `demos@odootec.com`.
- **Build PRs:**
  - PR #199 adds **demo engine mode** (`github.demos.enabled`): templates table,
    read-only builds of the pinned commit with no per-demo repository, `remove`,
    `gateway.portalRoute`, `gateway.projectRedirectRoute`, and an overlap check against
    `platform-setup`.
  - The infra PR adds `providers/hmlab/manifests/demos/` with its runbook.
  - The `apps/demos` consultant app is proposed as a separate session.
- **Next action:** review and merge the PRs (owner approval). Then follow
  `providers/hmlab/manifests/demos/README.md` step by step, with each step approved.
  - The user registers the GitHub App and creates the `*.demos` DNS record.
  - The worker volume pool needs 40 GiB per worker for 20 demos (10 pairs of 2 GiB).

## Required status checks on `main` (GitHub setting)

2026-11-19, with the owner's approval. `main` had no branch protection and no rulesets, so PR #193
merged before its CI finished. A repository ruleset, **"main: CI must pass"** (id `27662539`), now
targets the default branch. It requires all 13 `CI` jobs from GitHub Actions: the guard, portal, UI,
Store, SFTP, installer, chart lint, three npm audits and three image scans. The policy is
non-strict (no rebase required), with no bypass actors. Every job runs on every PR, with no path
filters or skip conditions. Direct pushes to `main` are now refused as well. None had been made
since the repository started. Renaming a CI job means updating the ruleset in the same change, or
merges block. Change it under Settings → Rules → Rulesets, or with
`gh api repos/heshammostafa77/odootec-saas-platform/rulesets/27662539`.

## External-disk backup: first copy taken (2026-11-19)

Plan: `docs/handover/16-external-disk-backup-plan.md`. Odoo instances are excluded by owner decision.
The owner's 4 TB WD My Passport (exFAT, existing data kept) was attached to `hmlab2`. 20 GB were written to
`HMLAB-backup/2026-11-19/`: host config, etcd and `/etc/kubernetes`, Secrets and Helm (these
encrypted with the etcd snapshot key), Kubernetes objects, `platform`/`odootec_store` dumps
(encrypted), registry 142/142 tags, Git mirrors, and VM 201 (encrypted) and 9000 images. All checks
passed and the disk was unmounted. Read-only on the cluster except `kubectl exec pg_dump` on the two
platform primaries and a vzdump snapshot of VM 201. The second disk (2 TB Seagate,
exFAT `Transcend`) was filled by `providers/hmlab/ext-backup/run.sh` end to end in 9 min, with
the same checks (19 GB), then unmounted. Next: keep one disk offsite and repeat with the script. Open: DNS/FortiGate
exports, Barman mirror, decisions in the plan.

## GitHub repository cleanup (GitHub only)

2026-11-19. The 24 `heshammostafa77` repositories that no platform uses were archived with
`gh repo archive`, with the owner's approval. Nothing was deleted, and the cluster and code were
not changed. The same day all 24 were transferred, still archived, to the owner's organization
[`heshammostafa77-archive`](https://github.com/heshammostafa77-archive), so the personal account
lists 33 repositories. GitHub redirects the old URLs. To restore one, unarchive it with
`gh repo unarchive heshammostafa77-archive/<name>`, transfer it back to `heshammostafa77`, and
reconnect it to the portal if needed.

- Disposable test repositories (1-4 KB): build-e2e-test2, hmlab-auto-start-test,
  hmlab-cycle-test, hmlab-delete-smoke, hmlab-ee18-check, hmlab-ee19-check, hmlab-ee20-check,
  hmlab-install-timeout-check, hmlab-lifecycle-check, hmlab-modules-addon-test,
  hmlab-new-repo-test, hmlab-prd-start-test, hmlab-root-addon-check, hmlab-timeout-test,
  hmlab-webhook-startup-check, sizing-regular-1114, lotfy-custum-addons, titi-custom-addons.
- Removed projects (not in `portal_catalog.records`, no workload): hmlab-ee18-verify,
  hmlab-ee19-verify, hmlab-project-test, shada-custom-addons, odoov20, odoov20-addon-test.
  Stale ConfigMaps still name them (`hmlab-projects/project-*` for the first four,
  `hmlab-platform/platform-setup-project[-addon]` for the odoov20 pair); the portal no longer
  reads them. They were left in place.

Kept: odootec-saas-platform, construction-saas-kit (Kit release, `platform-setup` values),
build-e2e-test and hmlab-ee20-verify (catalog, live workloads), hmlab-odoo-modules (platform
modules source), every `saas-*` repository (live and retired tenants; `saas-3a94…` was already
archived), `talabat` (customer source), and the smoke tenant `saas-f325cdbe…` (retained on
2026-11-13). Not archived by owner choice: the predecessors hmlab-odoo-platform and
odoo-kubernetes-platform (archive only, never delete; old docs link them) and five personal
course/landing-page repositories. The GitHub App installation's repository list could not be read
with the user token and was not checked.

## Small plan capacity test (records only)

2026-11-19. `loadtest1` was temporarily set to Odoo 0.5 CPU / 768 MiB and PostgreSQL 1 CPU / 768 MiB
(`shared_buffers` 192 MB) with direct patches to the deployment and the CloudNativePG cluster, then
reverted (both verified identical, `shared_buffers` back to 512 MB, test records removed). 0 errors to
30 users; p95 120-160 ms to 10 users, 900 ms at 30. About 10 concurrent people smoothly. Every
instance Small on one s-8vcpu-16gb cluster: 10+10 = 5 nodes, $583.10/month; 50+50 = 21 nodes,
$2,206.70. With Small reservations the 15-volumes-per-node limit, not memory, sets the node count.
Report: `docs/odoo-small-plan-capacity-and-digitalocean-sizing.pdf`. Not built: plan sizes in the
Store and portal. Nothing deployed.

## Large plan capacity test (records only)

2026-11-19. `loadtest1` was temporarily raised to Odoo 2 CPU / 2 GiB (direct `kubectl patch`,
reverted; containers verified identical to before, `report.url` back on 8069, test records
removed). Threaded: 0 errors to 200 users, p95 190 ms at 150; 4 HTTP workers about the same.
About 75 concurrent people smoothly per Large instance (Standard about 25). Every instance Large on
one s-8vcpu-16gb cluster: 10+10 = 7 nodes, $775.10/month (Standard 6, $679.10); 50+50 = 32 nodes,
$3,262.70. Report: `docs/odoo-large-plan-capacity-and-digitalocean-sizing.pdf`; numbers in
`scripts/loadtest/README.md`. Not built: a Large size in the Store and portal (SaaS instances have no
size or worker setting today). Nothing deployed.

## HTTP workers: PDF deadlock fixed (deployed)

A load test on the disposable `loadtest1` SaaS instance (2026-11-18) showed that with 2 HTTP
workers two simultaneous PDF prints stop Odoo: wkhtmltopdf fetches report CSS from
`report.url` (`http://127.0.0.1:8069`), and no worker is free to answer, until
`limit_time_real` kills them after 120 s (503 meanwhile). Pointing `report.url` at the evented
port (8072) removed it: 0 failures in 175 PDF prints at 10-20 users. The Odoo container now
starts through `reportUrlStart` (`apps/portal/chart/app/project-workload.mjs`), which sets the
in-pod `report.url` to 8069 or the `--gevent-port` from its own arguments, then runs
`/entrypoint.sh` unchanged; the portal's worker switch adds it to older deployments. Threaded mode
(every SaaS instance) was never affected. Existing Production pods pick it up when rebuilt or when
their worker setting is changed.

- PR #161 (merge `c413ca8`). Deployed 2026-11-18: portal `platform-setup` revision 221 → **222**
  from a clean export of `c413ca8` with `--reset-then-reuse-values`.
  - Before: the live manifest matched the `c413ca8^1` render (trailing blank lines only); the render
    diff showed only `project-workload.mjs`, `github.mjs` and `checksum/app`. No build was running.
  - After: user values unchanged (installation ID included), the live ConfigMap files equal the
    merged files, `/healthz` returns `{"ok":true}`.
- Not checked: switching workers through the portal UI after the rollout (the start step itself was
  verified on `loadtest1` before merge).
- Rollback: `helm rollback platform-setup 221 -n hmlab-platform`.

## Store admin: reset a customer's Odoo password (deployed)

2026-11-18. PR #154 (merge `49c3938`). The customer's **Odoo** login (`base.user_admin`, login = their
email), not the Store sign-in from #152. Details: `docs/MANAGED-SAAS-PROVISIONING.md`, "Reset a
customer's Odoo password".

- Store Admin → Customers → subscription → **Reset Odoo password** (ready subscriptions). Store
  `POST /api/admin/subscriptions/:id/odoo-password` → portal `POST /api/internal/managed-saas/managed-<order>/password`.
- Portal (`tenant-password.mjs`): refuses during builds, restores or imports; writes a new `saas-password`
  to `<project>-connect` first, then Odoo's `pbkdf2_sha512` hash (600 000 rounds) via `psql` over exec
  stdin in the tenant primary. Hash format checked against the live Odoo 20 passlib. The projects Role
  gained `patch` on secrets.
- Store: `subscriptions.access_reset_at` and job kind `odoo-access` (email with a new 24-hour access link;
  earlier links stop working). The customer panel now says "Show Odoo sign-in".
- Deployed: portal `platform-setup` revision **221** (from 220; live manifest matched `f41e524` before,
  the diff was only these files, the Role and the checksum). Store revision **69** (from 68), image
  `sha256:3e36ab38abc39c605dac96cc70862efc6fda723698670e4bd593bf1cc42a9189`, after on-demand backup
  `odootec-store-db-pre-odoo-password-reset` (completed). Schema checked: column present, constraint
  includes `odoo-access`.
- Verified: portal `/healthz` 200, `can-i patch secrets` yes; the Store route answers 403 without an
  admin; the portal route with the integration token answers 404 for an unknown order. The served bundle
  has the button. **Not run against a tenant**: the only SaaS tenants are real customers.
- Rollback: `helm rollback odootec-store 68 -n odootec-store` and
  `helm rollback platform-setup 220 -n hmlab-platform`. The added column and job kind are harmless to
  the previous code.

## Store admin: email a customer a password reset link (deployed)

2026-11-18. PR #152 (merge `f0d0387`).

- Store Admin → Customers → a customer now has **Reset password**. After a confirm step that names the
  email, `POST /api/admin/customers/:id/password-reset` (administrators only, `role='customer'` only)
  queues the same 30-minute reset email as Forgot password (shared `sendPasswordReset`). The response
  carries only the email address. The administrator never sees or sets the password; the old one works
  until the customer sets a new one, which also clears a sign-in lock and signs out other sessions.
- This is the Store sign-in password only. The customer's Odoo tenant password is not touched.
- Deployed: Store revision **68** (from 67, whose image `68faebed…` was built from `318cb34`, already in
  this merge), image `sha256:b2eb13ae4426cba6b977a06c7ac46e0d7ed6049d06999f377dcdb58c5918f73a`, with
  `--reset-then-reuse-values --set image=…`. Web and worker pods run the new digest.
- Verified: without a session the route answers 403 (an unknown route answers 404); the served bundle
  `index-r-IEttiB.js` contains the button. Not clicked live (it would email a real customer); the
  managed-flow CI test covers 403/404/200, the queued token and the delivered reset email.
- Rollback: `helm rollback odootec-store 67 -n odootec-store`.

## Merge dialog explains why promotion is blocked (deployed)

2026-11-18. PR #148 (merge `945a3b2`). Found by a hand-made test on `build-e2e-test`. `STG-1`'s latest
commit `6c380ac` failed its check with an `IndentationError`, so Staging kept serving `e084ed0`.
**Merge into PRD** was correctly blocked, but the dialog only said "Wait until Production and
Staging are Ready at their current GitHub revisions".

- `notReadyReason` in `apps/portal/chart/app/project-merge.mjs` now names the environment and
  branch and gives the reason:
  - the latest commit failed its build (first line of the build message)
  - still building (with its phase), or not deployed
  - a build in progress
  - stopped (0 replicas), or not Ready (`n of m replicas available`)
- The rules for blocking a merge are unchanged.
- Deployed: portal `platform-setup` revision 219 → **220**, upgraded from a clean export of
  `945a3b2` with `--reset-then-reuse-values`.
  - Before the upgrade, the live manifest matched the `945a3b2^1` render exactly, and the render diff
    showed only `project-merge.mjs` and `checksum/app`.
  - No build was active, and the user values were unchanged, including the installation ID.
- Verified:
  - The live ConfigMap file equals the merged file, and `/healthz` returns `{"ok":true}`.
  - Run against the live `STG-1` deployment and build records, the function returns: `Staging
    (STG-1) is still running e084ed0; its latest commit 6c380ac failed its build (Checks failed:
    IndentationError: unexpected indent in e2e_probe/models/probe.py line 8). Fix STG-1 and push again.`
- Not checked: the message in a signed-in browser dialog.
- `build-e2e-test` `STG-1` was left on the broken commit for the owner's test; fix it before the next
  `scripts/build-regression.py` run.
- Rollback: `helm rollback platform-setup 219 -n hmlab-platform`.

## Store email failure alerting (deployed)

2026-11-18. PR #137 (merge `c650c11`) and #138 (merge `318cb34`). After the silent relay outage (revision 65):

- The worker logs every failed job (`Store job failed <kind> attempt <n> Email delivery failed: <code>`)
  and `Store job gave up` at the end; `jobs.error` keeps the same code. Codes only, no recipients.
- Admin pages show an "Emails are not being delivered" banner while an email is being retried or was
  given up in the last 24 hours (`mail` in `/api/admin/requests`).
- Prometheus: Store database exporter query `store_jobs` (`apps/store/infra/monitoring-queries.yaml`),
  PodMonitor `odootec-store-postgres` (`scrapes.yaml`), alerts `StoreJobsRetrying`, `StoreJobsGaveUp`,
  `StoreJobMetricsMissing` (`alerts.yaml`, group `odootec-store`). Store values open port 9187 to
  Prometheus (`networkPolicy.database.metrics`).
- PR #138: CloudNativePG runs custom queries as `cnpg_metrics_exporter`, which could not read `jobs`;
  the schema now grants it `SELECT (kind, completed_at, error)` only (payloads stay unreadable).
- Deployed: Store revision **66** (image `sha256:e7571ab2b35ca8986ee0b8540dc9beb7e62750eb631c499d6fc72c8637c0607e`,
  `--set networkPolicy.database.metrics.namespace=hmlab-monitoring`; the dry run showed the image and
  the port 9187 rule only), then revision **67** (image
  `sha256:68faebed47c4088d8b6b9d311f64e73f7b01c6e01e88ae45e8ce74e4f1a1ac60`, image only; pre-migration
  backup `odootec-store-db-pre-metrics-grant`, `20261118T115500`). Between them: ConfigMap
  `odootec-store-monitoring` applied and the Cluster patched (`customQueriesConfigMap`; no database pod
  restarted, same primary); `scrapes.yaml` and `alerts.yaml` applied after `kubectl diff` showed
  additions only.
- Verified: both database pods are scrape targets (up); `cnpg_store_jobs_retrying` and
  `cnpg_store_jobs_failed_24h` cover all 9 job kinds, all 0; `StoreJobsRetrying`, `StoreJobsGaveUp`
  and `StoreJobMetricsMissing` loaded and inactive; exporter errors stopped at the upgrade; the grant
  covers exactly the three columns. The web pod is a single replica, so each upgrade gives a few
  seconds of 503.
- Not tested live: an alert actually firing and its e-mail (would need a real failing email).
- Rollback: `helm rollback odootec-store 65 -n odootec-store` closes port 9187 again (the alerts then
  report `StoreJobMetricsMissing` after 30 minutes; delete the `odootec-store` rule group or silence
  it). The grant and ConfigMap are harmless to leave.
- Checked: Alertmanager's own e-mail through the relay works (15 sent, 0 failed), but it shares the
  relay, so the banner is the fallback when the relay refuses everything.

## Store email delivery fixed: SMTP greeting name (deployed)

2026-11-18. PR #135 (merge `3b2fef0`). No Store email was being delivered: `smtp-relay.gmail.com`
refused the worker with `421 4.7.0 Try again later` at EHLO. The egress IP was unchanged
(`41.32.30.30`). Without a `name` option nodemailer greets with `[127.0.0.1]` when the pod hostname
has no dot, and Google now refuses that greeting. `requireTLS` and the timeouts were also passed as
message defaults (createTransport's second argument), so they were ignored.

- Fix: `smtpOptions(env)` in `apps/store/server/mail.mjs` passes `url`, `name` (the `STORE_ORIGIN`
  hostname), `requireTLS` (production) and the timeouts as transport options.
- Deployed: Store revision **65** (from 64, whose code this merge includes), image
  `sha256:ad3bee7eb329b7750822161a52bfbe0a252565562bf28df486c393b192923e3d`; the dry-run diff showed
  only the image; no schema change, so no backup was needed.
- Verified: the shipped transport verifies against the relay from the worker pod; both queued
  invitation jobs completed without error (the worker skips the link replaced by Resend);
  `/api/health` 200. Rollback: `helm rollback odootec-store 64 -n odootec-store` (mail stops again).
- If Google changes relay rules again, the worker logs nothing about failed sends; check
  `jobs.error` and run a transport `verify()` from the worker pod.

## Store administrator invitations (deployed)

2026-11-18. PR #131 (merge `e08e52e`). A new **Administrators** page
(`/admin/administrators`, under Configure) lets an administrator invite another administrator by
email. All administrators have the same rights.

- Invitation: one-time link `/accept-invitation#<token>`, valid 72 hours. Only the token hash is
  stored (`admin_invitations`). Resend makes a new link; revoke stops it. At most 10 pending.
- Accepting creates an `admin` account (name and password chosen by the invitee). The new session
  must set up an authenticator before any admin page opens, as for every administrator.
- Inviting and removing an administrator need a current sign-in code (step-up), reusing the
  existing TOTP check and its 15-minute lock. An email that already has a customer account cannot
  be invited: customer and administrator accounts stay separate.
- Removing administrator access turns the account into a customer account and signs it out
  everywhere. Nobody can remove themselves, so at least one administrator always remains.
- Every administrator except the one who acted gets an email when someone joins or is removed (the
  removed person too). Changes are listed under **Recent changes** (`admin_events`).
- Schema (additive): `admin_invitations`, `admin_events`, job kinds `invite` and `admin-alert`.
- Tests: `tests/admin-invitations.test.mjs` (own throwaway database, because it drains the email
  queue and test files run in parallel).
- Deployed: Store `odootec-store` revision **63** (from 62, `4e368cb`, already in this merge), image
  `sha256:24eca7ee628b8428612cc62d57cb44632a5ba9b5e78ef4eba62c9f469e4c96dd` (Publish images run for
  `e08e52e`), `--reset-then-reuse-values`; the dry-run render diff showed only the image.
  Pre-migration backup `odootec-store-db-pre-admin-invitations` (`20261118T102537`).
- Verified: web and worker run the new digest; the schema hook created both tables and the job kinds;
  accounts unchanged (1 administrator, 10 customers, 1 authenticator); `/api/health` 200; the live
  bundle serves the Administrators and invitation screens; `/api/admin/administrators` 403 without a
  verified admin session; no web or worker errors after the rollout.
- Not yet checked live: a real invitation (send, accept, authenticator setup, alert email). Rollback:
  `helm rollback odootec-store 62 -n odootec-store`; the new tables are unused by the older code.

## Store Profile page and optional customer sign-in codes (deployed)

2026-11-18. PR #126 (merge `a0fe2f8`). Customers and administrators get a
**Profile** page (`/profile`, `/admin/profile`; a Profile link in both sidebars) with name,
company (editable), email and role (read-only), created date and previous sign-in.

- Two-factor authentication reuses the admin TOTP code and storage (`server/account-mfa.mjs`,
  renamed from `admin-mfa.mjs`; tables `admin_mfa` and `admin_recovery_codes` now hold both roles,
  sealed with the same `STORE_MFA_KEY`). **Optional for customers:** they turn it on from the
  profile (QR code, setup key, a first 6-digit code, 10 recovery codes) and off with a current or
  recovery code. Once on, every sign-in asks for a code before any customer API answers.
  Administrators stay required: they cannot turn it off, but can move to a new device after a
  current code. Same limits as before: 12 attempts a minute per address, 15-minute lock after five
  wrong codes.
- Schema (additive): `accounts.created_at` (empty for existing accounts, shown as "Not recorded"),
  `last_sign_in_at`, `previous_sign_in_at`, `admin_mfa.pending_secret_enc`.
- `server/reset-admin-mfa.mjs <email>` now also resets a customer who lost their device.
- Tests: `tests/profile-mfa.test.mjs` (profile edits, enable, confirm, sign-in with a code, new
  device, disable, lockout, administrator cannot disable).
- Deployed: Store `odootec-store` revision **61** (from 60, which was `2f5bbd2`, already in this
  merge), image `sha256:99c4a4d24a865af69842d4d900b2f237c78e03a30ff0c7d7929b95cd7cf275d5`
  (Publish images run for `a0fe2f8`, Trivy gate passed), `--reset-then-reuse-values`. The dry-run
  render diff showed only the image. Pre-migration backup `odootec-store-db-pre-profile-mfa`
  (`20261118T094405`).
- Verified: web and worker run the new digest; the schema hook added the four columns; 11 accounts
  and the one administrator authenticator are intact; `/api/health` 200; `/profile` and
  `/admin/profile` serve the new bundle; `/api/profile` and `/api/mfa/setup` return 401 without a
  session; no web errors after the rollout.
- Not yet checked live: a signed-in walk-through (turning codes on for a disposable customer, and
  the administrator Profile page). Rollback: `helm rollback odootec-store 60 -n odootec-store`; the
  added columns are unused by the older code.

## Subscriptions page, environment limits and SaaS Connect (deployed)

2026-11-18.

**Subscriptions (PR #143, merge `9f5c88c`): portal `platform-setup` revision 218, UI `platform-ui-preview` revision 79.**
- **Settings → Subscriptions** is now a React screen (`/projects?screen=subscriptions`); `/subscriptions`
  redirects there and the static `subscriptions.html` was removed.
- New codes carry 1–24 months, 0–5 Staging and 0–10 Development (defaults 1 / 2 / 2), stored as
  `terms-<hash>` in the `subscription-activation-codes` registry and applied on activation
  (`expiresAt`, `stagingLimit`, `developmentLimit`). Projects without stored limits use 2 / 2.
- Staging forks stop at the project limit. The **platform-wide count cap (`maxTotal`, 12) was removed** at
  the user's request; per-project limits plus the live CPU, memory and disk admission decide.
- A push to a new Development branch is refused (recorded as a failed build with the reason) once the
  project has its limit of existing, built Development branches; `main` counts.
- Live registry cleanup before the PR, with approval: the 5 unused and 24 retired codes were deleted;
  3 active project codes and 4 claimed entries remain. Deleted projects' codes are now removed, not retired.
- Verified: the page loads with all 6 projects and no console errors. Not yet exercised live: generating a
  code, saving limits, a refused Staging fork or Development push.
- Follow-ups, verified in the browser:
  - PR #144 (merge `a5f5a19`), UI revision 80: the Staging "in use" note moved below the limit fields;
    Staging, Development and expiry fields now line up in every row.
  - PR #145 (merge `866bb75`), portal revision 219 and UI revision 81: SaaS instances have no
    subscription code (the Store creates them), so their row shows **Store subscription `<saasOrderId>`**,
    linked to the instance's SaaS Subscriptions page. `/api/subscriptions` returns it as `order`.
- Registry after cleanup: only the 3 portal projects' codes remain (build-e2e-test, construction-saas-kit,
  hmlab-ee20-verify). The fourth non-link entry counted earlier is a settings value, not a code.

**SaaS Connect (PRs #140 and #141): UI revision 78.** Connect and Open Odoo on the SaaS Subscriptions
pages used the tenant address directly (Odoo login page). For the portal owner they now use
`/github/connect?project=<saas-…>` (single-use ticket, signs in as the tenant administrator). UI 76
(#140) blanked the subscription page because the hostname was parsed from the relative link; it was
rolled back to 75 (revision 77) within minutes, fixed in #141 and verified on the KFC tenant.

## One backup policy for SaaS tenants (deployed)

2026-11-18. PR #120 (merge `8df48b1`) removed the per-subscription **Backup retention** field.
Every SaaS tenant now uses the portal project policy: daily backups kept 7 daily, 4 weekly and
3 monthly; manual, update and rollback backups kept 7 days; final retirement backups are never
pruned by the schedule (deleting a retired subscription still keeps three for 12 months).

- Deployed: portal `platform-setup` revision **216**, Store `odootec-store` revision **58**
  (image `sha256:f48e47d28fdf36e7709404c0a543017e84ec1328c94f88f02afba70dfbb42258`). Render diffs
  showed only this change; `/healthz` 200; the admin Defaults page shows Compute and Storage only.
- Backup Jobs no longer receive `BACKUP_RETENTION_DAYS`, and a stored `saasRetentionDays` or
  `saasSizing.retentionDays` value is ignored. `saas-7cf5…` and `saas-5b2b…` (created with 10 days)
  switch to the GFS policy at their next backup. No catalog data was changed.
- Not yet checked: the first 01:00 UTC backup run after the deploy. The PDF guides in PR #115 may
  still show the removed field.

## Operation guides with screenshots (docs only)

2026-11-20: guides refreshed for PRs #176–#242 and a new **Demos Guide** (`docs/guides/demos-guide.html`,
consultants and administrators of `portal.demos.dev.odootec.com`). Portal guide: subscription code
with an existing repository (1.3), new 1.5 for project creators (new repositories only, allowance,
Waiting for GitHub access, Clone locked), GitHub-outage retry in 3.2. Admin guide: Customers Status
column (3.1), new 8.4 Settings → Project creators and the owner notification bell. Customer guide:
Developer pilot band on the Store home. All new screenshots come from locally built UIs with
fictional data; nothing was created or granted on the live portals. PDFs re-rendered.

2026-11-18 (night): SaaS guides cover the two password resets (PRs #152, #154). Admin guide: new
4.8 (Reset password emails the Store reset link; Reset Odoo password sets a new random Odoo password,
24-hour link, refusal and retry rules) and the subscription header. Customer guide: 3.3 now says
"Show Odoo sign-in" / "Password", new 4.3 on resets done by OdooTec. Screenshots come from the local
Store build with fictional data; no reset was run on a real customer. Branch built on PR #147.

2026-11-18 (evening): guides refreshed for PRs #120 and #140–#145. Portal guide: subscription
codes set 1–24 months and the environment limits (1.2), new step 2.2 on per-project Staging and
Development limits with the refused-push build, Staging limit wording in 4.1 and 7.4. Admin guide:
Connect and Open Odoo sign the portal owner in automatically (8.1), new 8.3 Settings → Subscriptions
(codes, Save limits, Extend, enforcement), and the 12-month retention after deleting a retired
subscription in the 4.3 note. Customer guide: backup policy note (3.2) and the Retired status row.
New screenshots come from the locally built React portal in demo mode with fictional projects and a
fictional code; no code was generated and no limits were saved on the live portal. PDFs re-rendered.

2026-11-18 (later): both SaaS guides now cover the Store features merged since they were written
(PRs #116–#135). Admin guide: Active requests default (2.1), licence columns and the Licence issues
filter (3, 3.4), the Overview Licence panel, enforcement modes, grace extension and Resume access
(4.1, 4.7), one backup policy with no retention field (4.3, 4.5, 9), return to Customers after a
deletion (7.2), and a new section 10 (Profile, moving sign-in codes, inviting, resending, revoking and
removing administrators). Customer guide: active users and expiry on My subscription, licence
warnings (3.4), and a new section 5 (Profile, optional sign-in codes, recovery codes, sign-in with a
code, new phone, turning off, lost phone). Live admin screenshots were retaken with real names
renamed in the page; licence and customer Profile screens come from the locally built Store UI with
fictional data. PDFs re-rendered.

2026-11-17. Repository only; nothing deployed or changed on HMLAB.

`docs/guides/` adds three A4 PDF guides built from HTML sources with real screenshots
(customer Store, Store Admin, portal project). Screenshots use disposable projects and tenants;
real customers were blurred or renamed before capture, and no dialog was confirmed.
`scripts/check-repository.py` now allows PDFs and JPEG/PNG images only under `docs/guides/`.
Rebuild instructions: `docs/guides/README.md`. Refresh the screenshots when the UI changes.
The admin guide's section 6 (2026-11-18) also explains how to prepare a Kit release (diff review,
version bumps, migrations, rehearsal), the `initial_database` bootstrap module, and adding a new module.
Its training video (`saas-kit-updates-simulation.mp4`, 9.4 MiB) is attached to the private GitHub
release `guide-video-2026-11-18`, because MP4 files are blocked in the repository; the guide and
`docs/guides/README.md` link to it with download steps.

2026-11-21 (docs only): the portal, admin and customer guides and PDFs cover the features merged
since PR #244. Portal: Production Size and growable disks, Odoo Workers with worker limits,
Outgoing Mail, Staging Disks, self-service free trials with your own GitHub account, the trial
Subscription section and background Delete Project (images `portal/26`–`30`; `18-settings-runtime-dev.jpg`
removed). Admin: 2.3 step-by-step provisioning log, 2.4 automatic and administrator retries (images
`admin/57`–`59`, cropped from `images/store-admin/`), growable volumes in 4.5 (new `admin/10`), and 8.5
self-service, trial clean-up and customer repositories. Customer: the "taking longer than usual"
message. All new shots use sample data from a local UI and Store build; the Demos Guide is unchanged
because the Demos UI did not change.

2026-11-23 (docs only): all four guides and PDFs cover the features merged since PR #347. Portal:
the owner's "Projects by GitHub users" group and the GitHub account picker in Create New (images
`portal/31`, `32`). Admin: SaaS Packages account and repository pickers (new `admin/50`), merged Kit
releases accepted in Updates, the folded "Last rollout" history (`admin/61`) and Settings → Trials
with Reset trial (`admin/60`). Customer: the "Show retired subscriptions" toggle (`customer/18`) and
the Odoo sign-in rate limit. Demos: the compact All demos table (new `demos/14`). Sample data only;
the OpenEBS Infrastructure tab is not covered because no guide documents Infrastructure.

2026-11-26 (docs only): the Portal Project Guide gains numbered how-to steps with new sample-data
screenshots for Connect as, Build logs (Full log and Errors & warnings), Roll back Production,
Create Staging name checks, Rebuild with fresh data, Merge into any branch, the busy tag, Staging
Mails, the Backups list with Taken by, Restore… and Load a Production backup (images
`portal/33`–`45`; `04`, `06`, `10`, `11`, `12` removed) and an Odoo 10 note. Admin: Connect as on
tenants (8.2). Demos: the creation time from `creation-time.js` (new `demos/03`, `14`). Customer:
unchanged content, PDF re-rendered. Found while capturing: the Staging Mails message body never
loads and re-requests `/api/project-mails?id=` hundreds of times a second (`MailRow` passes an inline
parse function to `useRemote`); the screenshot was taken with that fixed in a scratch copy only.

## DigitalOcean: cost report and one portal for both environments (repository only)

2026-11-17. No DigitalOcean resource exists.

**Status: parked.** The user has not decided when to move to DigitalOcean, so the remaining
DigitalOcean work is pending until they pick a start date. Do not create resources, run Terraform
against an account, copy images or change DNS. When work resumes:

1. **Decisions (user):** starting size (for example estimate B, 10 portal projects + 10 SaaS
   instances), region, domain and DNS provider.
2. **Prerequisites (user, never pasted into chat):** DigitalOcean account, scoped API token and
   Spaces keys as environment variables, a Terraform remote-state workspace, `doctl`, Terraform,
   Helm and kubectl on the management machine, a new GitHub App installation, SMTP relay settings.
3. **Code still to do before a first install** (none of it touches HMLAB):
   - HMLAB parity: capacity alert rules, Alertmanager mail through the relay, Grafana dashboards and
     the event collector (`providers/hmlab/manifests/monitoring`); the installer's Alertmanager
     default discards alerts. The `tenant-capacity` ResourceQuota and LimitRange
     (`providers/hmlab/manifests/project-limits.yaml`).
   - Portal catalog (`catalog.enabled` on HMLAB) and the managed SaaS release definitions
     (`managedSaasReleases`).
   - 6d: hide the Proxmox view when no Proxmox host is configured (React UI release); DNS provider
     once the domain plan is decided.
   - Copying the Odoo images into the new registry (the installer only prints a plan:
     `platform.py image-plan`).
4. **Deployment**, one approved step and grant at a time (`providers/digitalocean/installer/docs/LIVE-DEPLOYMENT.md`):
   Terraform plan (show cost) → apply → bootstrap → credentials → images → `portal-plan` →
   `portal-install` → smoke tests on disposable projects → any tenant move, decided per tenant.
   The installer has passed offline tests and Helm renders but has never run against a real account.

**HMLAB:** portal Helm revision 213 (deployed 2026-11-17 21:18) already runs phases 2–5. Phases 6a
(#103) and 6b (#104) merged afterwards and are not live yet; neither changes HMLAB behaviour (they act
only in `objectStore`/`csi` mode), so they can ride along with the next normal portal rollout.

- **Cost report** [digitalocean-cost-report.pdf](digitalocean-cost-report.pdf): portal projects
  (Production + 2 Staging + development branches) and SaaS instances at 10–50 units, with the
  HA control plane, a CloudNativePG standby per Production database and backups in two regions.
  Estimate A (separate clusters, build backups on volumes): $53.55 → $39.97 per project, $38.35 →
  $23.73 per SaaS instance. Estimate B (one cluster, build backups in Spaces): $41.98 → $35.59 and
  $25.93 → $21.98. Prices read from DigitalOcean's pages on 2026-11-17. The user has not yet chosen
  a starting size or region.
- **Per-scenario estimates** [digitalocean-estimates/](digitalocean-estimates/): one PDF each for
  10+10 … 50+50 on one cluster (estimate B), with the bill line by line, monthly and yearly, and the
  CPU, memory and volume working that sets the node count. 10+10: 6 × s-8vcpu-16gb, $679.10 a
  month; 50+50: 28 nodes, $2,878.70. Memory is the limit in every scenario.
- **Installer portal copy retired by design.** The installer's frozen `vendor/hmlab` copy (old repo
  `4422beb`) and its text patches could not follow main (17 of the first 49 patch anchors fail on main, then the render aborts). The user
  chose to move the cloud differences into `apps/portal` as settings: [PORTAL-PROVIDERS.md](PORTAL-PROVIDERS.md)
  has the 7-phase plan. Phase 1 adds `environments/digitalocean/values-digitalocean.yaml` (placeholders,
  no secrets) and lints/renders it in `scripts/check.sh`. HMLAB render unchanged (no chart change).
  Phase 1 merged as PR #95 (`9330460`).
- **Phase 2, storage mode** (merged, PR #96 `b139f4d`): `github.provisioning.storage.mode: local | csi`, default
  `local`. `csi` refuses node-local settings in the chart and at portal start-up, and Staging
  admission keeps its limits and readiness checks without node-local placement. The DigitalOcean
  profile now uses `csi` and the Staging limits (2 per project, 12 in total). HMLAB render: only the
  new code and the app checksum change (portal restart on the next rollout); behaviour unchanged.
- **Phase 3, CSI admission** (merged, PR #98 `6b277bc`): in csi mode a new Staging or Production environment must
  fit in node allocatable minus pod requests, a per-node reserve and the CSI attach slots, with each
  database instance on its own worker; no node pinning. HMLAB render: app code and checksum only.
- **Phase 4, Production database HA** (merged, PR #100 `d2b0a7a`): Staging copies default to one instance;
  Production with 2+ instances replicates synchronously ('preferred' durability). Builds record the
  primary before the rollback snapshot, and on a failover keep the database unchanged (snapshot) or
  restore it (upgrade). The DigitalOcean profile uses 2 instances. HMLAB (1 instance): app code and
  checksum only.
- **Phase 5, build backups in object storage** (merged, PR #101 `b274395`): `buildBackups.target: objectStore` keeps
  rollback snapshots and fresh Staging copies in the backup bucket (`build-snapshots/<environment>/`)
  instead of a `-build-backups` volume per environment, as in cost estimate B. The DigitalOcean profile uses
  it; HMLAB stays on `volume` (render: app code and checksum only).
- **Phase 6a, snapshot cleanup** (merged, PR #103 `62d3ba5`): deleting an environment removes its object-stored build
  snapshots. HMLAB: no effect (volume mode).
- **Phase 6b, permissions** (merged, PR #104): the audit found the portal's Roles already scoped to what it
  needs. csi installs now refuse the legacy HMLAB pilot settings.
- **Phase 6c, backup bucket versions** (merged, PR #105 `4605593`): installer Terraform only. The versioned Spaces bucket
  expires old versions after 30 days and incomplete uploads after 7; plan review enforces both. No portal
  change: archive reads are already SHA-256/size verified.
- **Phase 7, installer switch-over** (merged, PR #107 `3ed4bea`): user chose Helm install, runtime retired. The installer
  installs `apps/portal` and `apps/ui` with Helm (`portal-plan` / `portal-install`, exact grant, re-render
  check). The frozen portal copy, overlays, cloud runtime, workers and pilot activation are removed.
- **Store and SFTP gateway in the installer** (merged, PR #109 `29eec06`): bootstrap adds Store and transfer namespaces and the
  Store database (2 instances, WAL/daily backups to Spaces); new credential kinds (Store SMTP/MFA/tenant key,
  SaaS report, managed SaaS token, SFTP token, host key, API TLS and CA); `portal-plan` installs five releases
  (Shell assets, portal, Store, SFTP gateway, React UI). The bootstrap's database readiness now checks each
  cluster's own instance count (it assumed 3). Still open: 6d, the portal catalog and managed SaaS release
  definitions on DigitalOcean. No DigitalOcean resource exists.

## Monitoring namespace network policies (deployed)

Live on 2026-11-16 in HMLAB (audit follow-up to M3). `providers/hmlab/manifests/monitoring/network-policies.yaml`,
applied with `kubectl apply` (the monitoring stack is not one of this repo's charts).

- `hmlab-monitoring` denies ingress by default. Explicit rules: Prometheus 9090 from Grafana,
  itself, the portal (`platform-setup`) and the nodes (API server proxy); reloader 8080 from
  Prometheus. Operator 10250 from Prometheus and the nodes (admission webhook). Grafana 3000,
  kube-state-metrics 8080/8081 and Alloy 12345 only from Prometheus. Node addresses are the three
  LAN IPs plus each node's Calico VXLAN tunnel address. Node exporters use the host network and
  `construction-disk` keeps its own policy.
- Applied in four stages with checks after each: all 37 Prometheus targets stayed up (10 in the
  namespace). Grafana through `kubectl port-forward` answered `/api/health`, and its Prometheus data
  source passed its health check. The operator webhook still rejected an invalid PrometheusRule
  with its own parse error (its failure policy is Ignore, so only a rejection proves it is reached).
  The portal still queries Prometheus. A Store pod, which could reach Prometheus before, is now blocked.
- Rollback: `kubectl delete -f providers/hmlab/manifests/monitoring/network-policies.yaml`.

## SFTP gateway and portal images without npm (deployed)

Live on 2026-11-16 in HMLAB (audit follow-up, PR #35 `c05e265`). Same fix as the Store.

- **SFTP gateway.** The old image `localhost/hmlab-sftp-import@sha256:dd40…` existed only in
  `k8s-w02`'s containerd (known handover issue: not in any registry). Rebuilt from the repo on
  the pinned `node:24-alpine` without npm/npx/corepack/yarn and published as
  `registry.dev.odootec.com/hmlab-sftp-import@sha256:c92b214358ede527e2f006d1b5bf0aaad66144c7f4c47817cee25766de4bdada`
  (tag `nonpm-1ecf28d`). The app files matched the running pod's `/app` apart from Windows line
  endings, and `node_modules` matched apart from npm's lock metadata. `hmlab-registry-pull` was copied into
  `hmlab-transfer`; Helm revision **5** sets the image and `imagePullSecrets` (render diff: only
  those two). Pod Ready on `k8s-w02` as uid 1000, Node 24.22.3, npm absent. The control
  health check returned 200; with the portal's token, an unknown upload returned 404, and a wrong
  token 403.
- **Portal (portal-catalog).** `registry.dev.odootec.com/portal-catalog@sha256:f3136ec24a9903f6d68757be1d381622f8006dc2c80d6531dbd336a62a950c23`
  (tag `nonpm-1ecf28d`): the live `03491bcc…` image plus one whiteout layer; `/opt/portal-catalog`
  was identical, and the only differences were the eight removed paths.
- Portal revision 190 **failed without changing anything**: the release still had
  `saasRuntimeNamespace: odootec-construction-pilot` (an L4 leftover), so Helm could not recreate
  its Role in the deleted namespace. Revision **191** set the new image and cleared
  `saasRuntimeNamespace`/`saasRuntimeShell`, removing the pilot runtime Role, RoleBinding and the two
  env variables. Afterwards: login 200, `/healthz` ok (catalog database), Connect and
  `/api/projects` 200, managed access unchanged (4/4), and portal → SFTP control working.
- Trivy for both images: 6 HIGH, 13 MEDIUM and 1 LOW before; one MEDIUM after (Alpine `zlib`
  1.3.2, fixed in 1.4-r0, not yet in the base digest).
- Rollback: `helm rollback hmlab-sftp 4 -n hmlab-transfer` (the old local image is still on
  `k8s-w02`); `helm rollback platform-setup 189 -n hmlab-platform` would bring back the pilot runtime
  setting and fail the same way, so roll the image back with `--set catalog.image=…03491bcc…` instead.

## Store runtime image without npm (deployed)

Live on 2026-11-16 in HMLAB (audit follow-up, PR #33 `457ba6d`).

- The six HIGH findings carried by every Store image (brace-expansion 5.0.9, undici 6.28.0)
  came from the npm bundled in `node:24-alpine`. The current `node:24-alpine` (24.22.3) and
  `node:26-alpine` (26.13.1) bundle the same versions, so a base bump would not clear them.
- The Dockerfile's runtime stage now deletes npm, npx, corepack and yarn, and both stages pin
  `node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5`
  (amd64 `sha256:d8d97e47…`, the layers the live image already used).
- Image `registry.dev.odootec.com/odootec-store@sha256:d5a0b97809e1adfb2beab76933d498071c35b46347136505965fa59bc2c91ff1`
  (tag `nonpm-161cd2c`): `store-50`'s image plus one whiteout layer for the same eight paths.
  `/store` was identical to `store-50`, and the only filesystem differences were the removed paths.
  Trivy: 0 HIGH/CRITICAL, one MEDIUM (Alpine `zlib` 1.3.2, fixed in 1.4-r0, not yet in the
  base digest).
- Store Helm revision **51** (image only). Web and worker run without restarts on Node 24.22.3
  with npm absent; the schema hook completed; pages, assets and `/api/session` returned 200;
  managed access was unchanged (4/4 by hash); no errors were logged.
- Rollback: `helm rollback odootec-store 50 -n odootec-store`.

## Registry build credential re-keyed and rotated (deployed)

Live on 2026-11-16 in HMLAB (audit follow-up). Cluster-only change; no chart or code involved.

- `hmlab-platform/hmlab-registry-build` was keyed to the retired `registry.cloud.odootec.com`
  (no DNS), so every image push re-keyed a copy by hand. Only manual image pushes use it; no
  workload references it.
- The `hmlab-build` push password was replaced with a new random value (bcrypt `$2y$`) in both
  `htpasswd` and `push-htpasswd` of `hmlab-registry-auth`; `hmlab-pull` is unchanged.
  `hmlab-registry-build` now holds that login under `registry.dev.odootec.com` only. Both
  Secrets were written with `kubectl replace`, and the `last-applied-configuration`
  annotation, which held a base64 copy of the old login, was dropped.
- No registry restart: the proxy reads its password files on every request, and the new files
  reached the pod in about 20 s.
- Verified: the new login reads the catalog and can open (then cancel) an upload; the old login
  gets 401 for both. `hmlab-pull` still reads tenant images and cannot push. No proxy 5xx and
  no pod in `ImagePullBackOff`. Local test copies and pre-change backups were deleted.
- Image builds now use the Secret's `.dockerconfigjson` as `DOCKER_CONFIG` directly (mode-600
  file, deleted after the push); no host rewriting.

## Store sign-up email verification (deployed)

Live on 2026-11-16 in HMLAB (security finding L5, PR #30 `161cd2c`); see
`docs/STORE-SIGNUP-VERIFICATION.md`. With this, every finding of the 2026-11-15 audit is closed.

- Pre-migration backup `odootec-store-db-pre-l5-signup` (`20261116T131925`).
- Store image `registry.dev.odootec.com/odootec-store@sha256:a6e775dad900805b8453ca6d91c7e37a12e14c6df9e717cc67c75881f59d3502`
  (tag `l5-161cd2c`): `store-49`'s image plus one layer replacing `dist/`, `server/` and `db/`
  with a fresh production build of `161cd2c` (opaque whiteouts). The flattened image was
  identical to the build. Trivy showed the same six base-image findings.
- Store Helm revision **50** (image only). The schema hook created `pending_signups` and
  extended `store_job_kind_check` with `verify` and `exists`; all 10 existing accounts were intact.
- Live probe through the gateway: an existing test account and a new `example.test` address
  both received `202 {"status":"verify"}` with no session. Only the new address got a pending
  sign-up, and only the existing one got a notice. The worker sent both emails and cleared their
  tokens, and the probe's pending row was removed.
- The owner signed up with a real inbox: the confirmation email arrived, the link created
  the account and signed in, and a repeat sign-up gave the same answer and the notice email.
  Afterwards: 11 accounts, no pending sign-ups, all `verify`/`exists` jobs delivered, no CSP
  violations.
- Rollback: `helm rollback odootec-store 49 -n odootec-store`. The extra table and constraint
  values are unused by the older code.

## Construction pilot retired and leftovers removed (deployed)

Live on 2026-11-16 in HMLAB (security finding L4, PR #28 `b435fb5`); see
`docs/LEGACY-PILOT-RETIREMENT.md`.

- Store image `registry.dev.odootec.com/odootec-store@sha256:7ba5518eeee6cbf2520200bf5af054fbd7c6c2e648c5000d700cd90bae6032d3`
  (tag `l4-b435fb5`): `store-48`'s image (`e0191d6a…`) plus one layer replacing `server/`
  with a fresh production build of `b435fb5` (opaque whiteout). The live image and the build
  differed only in `server/` (`app.mjs`, `hmlab.mjs`, `jobs.mjs`, and `csp-reports.mjs` from
  L1). The flattened image was identical to the build. Trivy showed the same six base-image
  findings.
- Store Helm revision **49** (`--set image=… --set hmlabApi.storeUrl=null --set hmlabApi.packageUrl=null`):
  only the image and the two pilot URL variables changed. Pages and `/api/session` returned 200,
  and managed access was unchanged (4/4 by hash). `/__csp-report` now accepts enforced reports.
- Portal Helm revision **189**: `saas-packages.mjs`, `server.mjs.gz`, `builds.mjs.gz` and the
  checksum changed. `/api/saas-packages/source` returns 404 on the internal port and 401 on the
  public port.
- Namespace `odootec-construction-pilot` (provisioner and synthetic test kit `kit-54a52f46-…`)
  deleted after a backup outside Git; PVs `hmlab-project-local-w01-14` and
  `hmlab-staging-k8s-w02-20261108-4` stay `Released` (Retain). The kit host returns 404.
- Orphans of deleted project `saas-f0c747aceabc4922864a02608` (`-odoo` NetworkPolicy, `-connect`
  Secret) deleted. Pilot keys (`HMLAB_STORE_API_*`, `HMLAB_PACKAGE_*`, `STORE_PILOT_EMAIL`)
  removed from `odootec-store/odootec-store-live-pilot`; `STORE_TENANT_ACCESS_KEY` kept, and
  web and worker restarted.
- 136 finished build Jobs patched with `ttlSecondsAfterFinished: 604800`; 13 older than 7 days were
  removed. The five failed Jobs from Nov 13–14 age out on Nov 20–21, which clears `KubeJobFailed`.
- `metallb-test/hmlab-gateway` (not managed in Git) listener `https-dev`: allowed namespaces
  reduced from `metallb-test, hmlab-platform, hmlab-odoo-pilot, hmlab-odoo-addon-test,
  hmlab-projects, odootec-store, odootec-construction-pilot` to `metallb-test, hmlab-platform,
  hmlab-projects, odootec-store` (JSON patch with a `test` guard; owner approved). The listener
  stayed Programmed with 28 routes, no route lost acceptance, and the portal, the Store, the
  registry (`/v2/` 401) and all 12 tenant logins answered as before.
- Rollback: `helm rollback odootec-store 48 -n odootec-store`, `helm rollback platform-setup 188
  -n hmlab-platform`; reapply the saved namespace, gateway, Secret and orphan manifests if needed.

## Shell input audit (deployed)

Live on 2026-11-16 in HMLAB (security finding L3, PR #26 `d9ed772`); see `docs/SHELL-AUDIT.md`.

- Portal Helm revision **188**. The render differed from 187 only by `project-shell.mjs`,
  the new `shell-input.mjs` and the checksum.
- Live check: a real Shell session on Staging `STG-2` (`hmlab-ee20-verify-stg-ec12e1cc1a2e`)
  opened through the gateway as the owner. The banner showed the recording notice, and audit
  record `shell-9d75b055c22b23817ce7e562` held the session fields plus
  `+3s $ echo l3-check-one`, `+4s $ hostname` (typed with a Backspace correction),
  `+5s $ sleep 30^C`, `+5s ~ ` (history recall) and `+8s $ typed but not sent [not submitted]`.
- Rollback: `helm rollback platform-setup 187 -n hmlab-platform`.

## Tenant pod hardening (deployed)

Live on 2026-11-16 in HMLAB (security finding L2, PR #24 `eb4765e`); see
`docs/TENANT-POD-HARDENING.md`.

- Before: all 5 Odoo release images (and the live `odoo-enterprise` image) were checked to run
  as `uid=100(odoo) gid=101(odoo)`. `nginx-unprivileged` was tested with the live
  `build-maintenance` config and the new security context (uid 101, CapEff 0, NoNewPrivs,
  seccomp; `/healthz` 200).
- Portal Helm revision **187** with `github.provisioning.nginxImage` =
  `docker.io/nginxinc/nginx-unprivileged:1.30.6-alpine@sha256:f5116ed4…` (the chart now refuses a
  stock nginx image). The render differed from 186 only by the app ConfigMap
  (`pod-hardening.mjs`, `builds.mjs.gz`, `project-workload.mjs.gz`, `github.json`), the
  checksum and the three nginx Deployments. `build-maintenance`, `subscription-expired` and
  `subscription-suspended` run as uid 101 and return 503, 410 and 403 as designed.
- All 12 tenant Odoo Deployments were patched one at a time with `scripts/odoo-pod-hardening.mjs`
  (Staging first, the two real customers last): each was down 9–14 s, then ran as uid 100
  with CapEff 0, NoNewPrivs 1 and seccomp, and its login page returned 200. Afterwards no running pod in
  `hmlab-projects` lacked `runAsNonRoot` and `drop: [ALL]`, the script reported 0 of 12 left,
  and managed access was unchanged (4/4 by hash).
- Rollback: the pre-change Deployments were saved outside Git; reapply a Deployment's previous
  `securityContext` values, or `helm rollback platform-setup 186 -n hmlab-platform` for the
  nginx pods. No data or volumes are involved.

## Content-Security-Policy and portal Shell assets release (deployed)

Live on 2026-11-16 in HMLAB (security finding L1, PR #21 `a195dc8`; release split PR #22
`aaf4e78`); see `docs/CONTENT-SECURITY-POLICY.md`.

- The first portal upgrade was refused: the revision 186 release record exceeded
  Kubernetes' 1 MiB Secret limit (revision 185 was 1,046,104 bytes). Helm stopped before
  changing anything. The Shell assets (xterm, ws) moved to their own release,
  `hmlab-terminal-assets` (chart `apps/portal/terminal-chart`, ConfigMap
  `hmlab-terminal-assets`, byte-identical to the old `platform-setup-terminal-assets`).
  `scripts/helm-release-size.py` now guards both in `check.sh` (fail above 90%).
- `hmlab-terminal-assets` revision **1** (390,024-byte record), then portal Helm revision
  **186** (662,193 bytes). The portal diff against 185 was the app ConfigMap (`csp.mjs`,
  `projects.html.gz`, `server.mjs.gz`), `PORTAL_CSP=enforce`, the terminal volume's ConfigMap
  name, and the removal of the old in-release terminal ConfigMap.
- Portal pages (`/`, `/login`, `/setup`, `/subscriptions`) send an enforced CSP with
  inline scripts allowed only by SHA-256; the Connect hand-off keeps its nonce policy.
  Setup, Subscriptions, the Shell assets, Connect and managed access (4/4 unchanged by hash)
  were verified. `/__csp-report` answered 204 (one synthetic `enforce:img-src` test report).
- Store Helm revision **48** with `csp=enforce` (image unchanged): only the HTTPRoute header
  changed. Every page and asset returned 200 with the enforced policy. The running image
  still has the report-only receiver, so Store violation counts start with the next image.
- The owner browsed the portal (sign-in, Setup, Subscriptions, Projects, Shell) and the Store
  (customer sign-in, account, test order, admin sign-in with TOTP); everything worked.
- Rollback: upgrade with `contentSecurityPolicy=report-only` (portal) or `csp=report-only`
  (Store); `helm rollback odootec-store 47 -n odootec-store`. Rolling the portal back to 185
  would recreate the old terminal ConfigMap but needs the release size to fit, so prefer the
  report-only setting.

## Tenant keys and portal session key (deployed)

Live on 2026-11-16 in HMLAB (security finding M4, PR #19, `084e6a1`); see `docs/PORTAL-KEYS.md`.

- Read-only check first: all 13 tenant `<project>-connect` signing keys equalled the values
  the portal derived, and the 4 ready managed customers' stored `saas-password` equalled
  what managed access returned. Switching to reading the Secrets therefore changed no
  credential.
- New Secret `hmlab-platform/platform-setup-session` (`session-key`, random, 64 characters).
  Portal Helm revision **185** (`auth.sessionKeySecret=platform-setup-session`). The render
  differed from 184 only by `tenant-secrets.mjs`, four regenerated `.gz` modules, the
  checksum and the `PORTAL_SESSION_KEY` env reference. Everyone was signed out once.
- `hmlab-platform/project-connect` `signing-key` replaced with a new random value and the
  portal restarted. Only the portal reads it; no project creation was in progress (3 Store
  orders were still in review).
- Verified after each step: portal 200; managed access for all 4 ready customers returned
  the same password (compared by hash); Connect tickets for `hmlab-ee20-verify`,
  `construction-saas-kit`, Staging `STG-2` and managed `talabt` were signed with each
  tenant's stored key; an old-format session cookie got 403; no fallback warning.
- Not changed on purpose: existing tenants' stored passwords (two real customers still use
  their initial password, which they can only fetch through the 24-hour link).
- Rollback: `helm rollback platform-setup 184 -n hmlab-platform` (everyone signs out again).
  Revisions before 185 derive Connect keys, so they also need the previous `project-connect`
  value, which was kept outside Git only until the owner's sign-in check.

## Database network policies (deployed)

Live on 2026-11-16 in HMLAB (security finding M3, PR #17, `741dc3b`). Every PostgreSQL
cluster now accepts connections only from its own clients; see
`docs/DATABASE-NETWORK-POLICIES.md`.

- Before: an unlabelled pod in `hmlab-projects` reached a tenant database on 5432.
  `pg_stat_activity` on every primary showed only clients the new rules allow.
- One tenant first (`hmlab-ee20-verify-stg-ae045e64479e-db`): unlabelled and other-project
  probes blocked; project- and job-labelled probes accepted; login 200; metrics scraped.
- All 12 tenant `<project>-db` policies applied with `scripts/database-policies.mjs`. All 12
  tenant login pages returned 200, all 12 Prometheus targets stayed up, every cluster
  healthy, and a probe from `hmlab-platform` was blocked.
- Portal Helm revision **184** (`networkPolicy.database.enabled`, `defaultDenyIngress`):
  render differed from 183 only by the two policies, `database-policy.mjs`,
  `project-delete.mjs`, `project-workload.mjs.gz` and the app checksum. Portal 200,
  registry 401 (auth), catalog and replica connected, Store ↔ portal internal calls work.
- Store Helm revisions **46** and **47** (same settings, no image change). 47 was a repeat
  upgrade to prove the labelled schema hook passes the new policy. Store 200, web and worker
  connected.
- Kit database `kit-54a52f46-…-db` policy applied by hand (same shape as the provisioner);
  the provisioner code ConfigMap still runs the old code until the pilot is next updated.
- On-demand backups `platform-db-post-m3-policies` and `odootec-store-db-post-m3-policies`
  completed; continuous archiving is healthy on both.
- Still to confirm: the first nightly tenant backup CronJobs under the new policies.
- Rollback: tenants `node scripts/database-policies.mjs | kubectl delete -f -`; kit
  `kubectl delete networkpolicy -n odootec-construction-pilot kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db`;
  `helm rollback platform-setup 183 -n hmlab-platform`; `helm rollback odootec-store 45 -n odootec-store`.

## Portal owner by GitHub id (deployed)

Live on 2026-11-15 in HMLAB (security finding M1). Portal Helm revision **183** matches the
platform owner by GitHub account id `86922782` (`github.ownerId`) instead of the login.

- Before the upgrade, the render with the installed values differed from revision 182 only
  by `ownerId` in `github.json`, `project-access.mjs`, `github.mjs.gz` and the app checksum.
  Applied with `--reset-then-reuse-values --set github.ownerId=86922782`.
- Verified: the running `/app/github.json` has `ownerId: 86922782`, and no "ownerId is not
  set" warning was logged. Public pages respond, `/api/internal/*` still returns 404, and
  Store → portal in-cluster calls work.
- `heshammostafa77` signed in afterwards and confirmed all owner tools work.
- Rollback: `helm rollback platform-setup 182 -n hmlab-platform`.

## Store sign-in limits (deployed)

Live on 2026-11-15 in HMLAB (security finding M2). Store Helm revision **45**, with
`trustProxy: 1` (`STORE_TRUST_PROXY=1`). Each visitor gets its own 12-a-minute limit, keyed
on the address Envoy appends to `X-Forwarded-For`. Ten failed passwords lock an account
for 15 minutes; a password reset clears it.

- Image `registry.dev.odootec.com/odootec-store@sha256:e0191d6a7b23c5cd943aeb314518574dd4bef82e715f7a26065de2b3a3e8ca4b`
  (tag `m2-ff7ce5a`): `store-44` plus one layer replacing `server` and `db` from
  `ff7ce5a`. A fresh build of `ff7ce5a` differed from `store-44` only in
  `server/app.mjs` and `db/schema.psql`, and the flattened image matched the build.
  Trivy shows the same six base-image findings.
- Pre-migration backup `odootec-store-db-pre-m2-limits` (`20261115T201117`). The schema
  job added `accounts.failed_logins` and `accounts.login_locked_until`.
- Verified live through `10.0.0.60`: 12 malformed resets from `10.0.0.51` were rejected,
  the 13th got 429 (also with a forged `X-Forwarded-For`), and another client was still
  served at the same moment.
- Requests that leave the LAN and loop back through the public address, including
  devices on the home network and this server, arrive as the router `10.0.0.1` and share
  one bucket.

## Store admin sign-in codes (deployed)

Live on 2026-11-15 in HMLAB (security finding H2). Store Helm revision **44** requires a
TOTP or recovery code after the password for every admin page and API.

- Image `registry.dev.odootec.com/odootec-store@sha256:6062af6c1c099606e4395a37bbff6d180805fe2f111d62b608e3b9e6c9375957`
  (tag `h2-be39f91`): the `store-43` image with one layer that replaces `dist`,
  `node_modules`, `server`, `db` and `package.json` with a production build of `be39f91`
  (OCI opaque whiteouts, so no stale files remain). The flattened tree was verified
  identical to the build. The only package changes are `qrcode@1.5.4` and its 28
  dependencies. Trivy shows the same six base-image findings as before.
- Secret `odootec-store/odootec-store-mfa` (key `key`, 32 random bytes) is set through
  `mfaSecret`. The schema job added `admin_mfa`, `admin_recovery_codes` and
  `sessions.mfa_verified_at`. Pre-migration database backup: `odootec-store-db-pre-h2-mfa`
  (`20261115T194805`).
- Verified: public pages 200, and `/api/admin/requests` 403 without a verified session.
  The live bundle serves the setup and verify screens. Store ↔ portal in-cluster calls
  are unaffected.

- `hmr@odootec.com`, the only Store administrator, enrolled an authenticator at
  2026-11-15 19:50 UTC: 10 unused recovery codes, no failed attempts, and the active
  session is verified. Any future administrator must enroll at their first sign-in.

## Internal API isolation (deployed)

Live on 2026-11-15 in HMLAB (security finding H1). Portal Helm revision **182** and Store
revision **43** serve the Store ↔ portal bearer-token APIs only on cluster-internal ports
(`platform-setup-internal:8081`, `odootec-store-internal:4174`) with NetworkPolicies. The
pilot provisioner has no public route. Rollout followed
[INTERNAL-API-ISOLATION.md](INTERNAL-API-ISOLATION.md) with `--reset-then-reuse-values`.

- Portal 179 → 180 (internal port plus public fallback) → 181 (internal Store report URL) → 182
  (fallback off, NetworkPolicy). The upgrade also deployed the pending `f12bd22` fallback
  default (PostgreSQL CPU 1000m), already saved live through the sizing API.
- Store 41 → 42 (image, in-cluster URLs, internal port plus fallback) → 43 (fallback off,
  NetworkPolicies). Image `registry.dev.odootec.com/odootec-store@sha256:c0a5872cff949aecabf846c39038e5be744b23df72338434462f6f46f85b849d`
  (tag `h1-9d9fc74`): the live `store-41` image `f3ed56d3…` plus one layer with
  `server/app.mjs`, `hmlab.mjs` and `index.mjs` from `9d9fc74`. Every other file was verified
  identical to `store-41`. Trivy: the same six HIGH findings as before, from npm and undici
  in the `node:24-alpine` base.
- `construction-provisioner-ingress` now admits only Store pods; HTTPRoute
  `construction-provisioner` deleted.
- Verified from outside: `/api/internal/*`, `/api/saas-packages/source` and the Store
  report return 404, including encoded, double-slash and dot-segment variants, and
  `provisioner.dev.odootec.com` no longer routes. In-cluster calls work in both directions,
  and pods outside the allow-list time out.
- Rotated the managed SaaS, Store report and pilot provisioner tokens (both Secrets in each
  pair) and restarted the four Deployments. New tokens work; old tokens return 403.

Follow-ups: the `hmlab-registry-build` Secret is still keyed to the retired host
`registry.cloud.odootec.com`; refresh the Store base image for the npm/undici findings.

## SaaS PostgreSQL CPU limit

The live managed SaaS sizing defaults were saved and read back: PostgreSQL
CPU limit 1000m, Odoo CPU limit 1000m, 1024 MiB RAM limits for each, 2 GiB
for each volume, and 10 days retention. The PostgreSQL CPU request remains
500m. Future managed subscription reservations snapshot these saved defaults.
The installer fallback in `chart/app/saas-sizing.mjs` also uses 1000m.
The live change uses the sizing API and does not require a Helm rollout.
Regular project and staging profiles are unchanged.

The rollout covered Disposable isolation C, Disposable Construction restore
drill, the disposable B and C restore targets, the HMLAB managed provisioning
smoke test, and Aqary. Talabat was already limited to 1000m when checked;
it was not patched during this rollout.
After the sequential restarts, all seven managed PostgreSQL primaries were
Ready and healthy at a 1000m CPU limit and a 500m request, and all seven HTTPS
Odoo login pages returned 200. Live future defaults were read back again.
Repository checks passed. No new subscription was provisioned for this change.

## SaaS Admin operations guide

Open the [SaaS Admin Operations Guide](saas-admin-operations-guide.pdf)
for Store Admin workflows with screenshots from sample accounts. Pages 9–12
cover backup verification, restore from a running or retired subscription,
activation of the restored instance, and retirement.

## Public exposure and SaaS isolation review

2026-11-14, backend **165**, portal UI **58**, Store **33** and SFTP **4**.
Read-only Kubernetes inventory showed Envoy on an internal load-balancer IP
with HTTP/HTTPS, a separate SFTP load-balancer Service on TCP 2222 and a lab
test load balancer. Platform and Store PostgreSQL, Grafana, and Prometheus
used ClusterIP services with no matching public Gateway routes in the
inventory. Node addresses were private. Proxmox, the Kubernetes API and RustFS
still need an off-LAN reachability check. The
[WAN follow-up](#scheduled-backup-and-wan-follow-up) records the firewall
and NAT review.
SFTP has a single-source allowlist and an ingress/egress NetworkPolicy.
That follow-up also records the approved-source and independent SFTP hotspot
checks.

Public DNS resolved the portal, Store, registry and Construction provisioner
names to the web edge, with a separate SFTP address. From the test laptop,
TLS validated for all four HTTPS endpoints and the disposable restore
tenant login. Portal, Store and registry redirected HTTP to HTTPS. Store
health returned 200, anonymous admin and internal subscription reporting
returned 403, and the registry returned a 401 authentication challenge. The
Construction pilot provisioner remains publicly routed and returned 404 at
its root. Confirm the pilot route is still required before public launch.
The Store session endpoint sent frame, content-type, referrer, and cache
headers. Review HSTS and CSP on the public application pages before launch.
These observations cover the sampled routes and the cluster configuration.

Created two synthetic Construction accounts and disposable requests
`isolation-58a6ec1e-a` (`f0c747ac-eabc-4922-864a-02608fe24f18`) and
`isolation-58a6ec1e-b` (`3ca1702e-ec10-49d8-80ac-0c899713bc5b`).
While in Review, both authenticated accounts saw only their own subscription
and could read its details and lifecycle. Peer details and lifecycle returned
404 in both directions. Both accounts received 403 from admin backup, log,
usage, retirement and lifecycle views for both IDs, plus Customers and
Updates. Anonymous subscription listing returned 401. Signup cookies carried
Secure and HttpOnly.

Both requests were approved through Store Admin. They initially remained
Provisioning in Store and queued in HMLAB. The read-only Production admission replay requires
1.50 unallocated CPU cores and 8 GiB memory per placement. The two eligible
10 GiB local PVs were both on `k8s-w02`, which had 1.33 unallocated CPU cores
and 9.67 GiB of unallocated requested memory. `k8s-w01` had 1.495 CPU cores
and no eligible local PV pair. Production admission was left in place.
Confirm capacity for two database/build-backup PV pairs and sufficient CPU
before resuming. When both orders reach Ready, repeat the ownership checks,
verify each Odoo account can sign in to its own disposable tenant and is denied
on its peer, then verify tenant-local synthetic data and backup isolation.
Talabat and عقارى were outside all test actions.

The local Store ownership integration test passed with disposable PostgreSQL.
The managed-flow suite failed its retired-usage response assertion because the
response includes `hours: 24`. Review the stale expectation separately.

### Worker CPU resize and test resumption

Proxmox VM **203** (`k8s-w02`) and then **202** (`k8s-w01`) were gracefully
shut down, resized from 6 to 8 vCPUs, and started. Kubernetes reported both
Ready with 8 allocatable CPUs. Existing project databases and deployments
recovered, and the Store health endpoint and the Talabat and عقارى login
pages returned HTTPS 200. Their subscriptions and databases were outside
the test scope.

Added two new 10 GiB local slots on `k8s-w01`,
`hmlab-isolation-20261114-w01-1` and `hmlab-isolation-20261114-w01-2`,
under fresh `/var/lib/hmlab-volumes/isolation-20261114-{1,2}` paths.
The first disposable to claim storage, B, bound the existing two slots
on `k8s-w02`. The read-only Production placement check passed on
`k8s-w01` for the remaining pair. A hit the HMLAB 15-minute timeout while
waiting for capacity. Store Admin approved replacement C
(`1d76ed31-cc8e-4879-a5a3-9fc955973483`) under its own disposable account.
Use B and C for the remaining checks in the [security checklist](SECURITY-READINESS.md).

### Ready-tenant isolation results

Both disposable subscriptions reached Ready on November 14. Tenant B
ran on `k8s-w02` and C on `k8s-w01`. Each Store account saw only its own
Ready subscription, and could read its own details and lifecycle. Peer
details and lifecycle returned 404 in both directions. Admin backup, log,
usage, retirement and lifecycle views returned 403 to both customer accounts.
The temporary Store sessions used for the test were removed.

Each Odoo account authenticated on its own instance and got AccessDenied
on its peer. Each tenant created a different synthetic contact and returned
only its own marker when queried for both. Live Kubernetes inspection showed
four distinct bound claims across the two projects, with a database and
build-backup claim for each. Both build backup jobs succeeded. The two Ready
tenants and their synthetic contacts were retained for follow-up.

### Disposable B and C object-store backup drill

On November 14, backend 165 created separate manual RustFS backups for
`isolation-58a6ec1e-b` and `isolation-58a6ec1e-c`. The deployed backup
service listed the backups under their respective project prefixes and
returned 404 when either project requested its peer's backup ID. Anonymous
downloads of either valid ID through the public portal returned 403. Both
successful downloads through the deployed backup service matched the RustFS
metadata byte counts and SHA-256 digests.

| Tenant | RustFS backup ID | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| B | `backup-saas-3ca1702eec1049d880a-mwftjv3x-abc879` | 2,045,011 | `c343affb93d7a885513f68cf8a5b5c369d2592aec03c282da5a0f63787e90adb` |
| C | `backup-saas-1d76ed31cc8e4879a5a-mwftk3gh-e02cfc` | 2,044,756 | `41266cf6bfce01f7bb852fc576f7c6cd943c06cd10c51e353d74186a9d89b403` |

Each ZIP passed archive integrity checks and restored into its own temporary
PostgreSQL 18.6 database in a network-disabled local container. Each restore
contained its own synthetic contact and login and neither marker from the
peer. All 101 installed module versions matched each archive manifest.
Each restore contained 64 database-backed attachments totaling 305,407
bytes, with an attachment fingerprint matching its source database.
The restore container and local archive copies were removed. Both source
Odoo login pages returned HTTPS 200. See the portal drill below for the
separate application-level verification.

### B and C portal restore targets

The portal restore drill used fresh managed Construction targets
`isolation-b-restore-44c9` (`saas-44c960b73219490ba96d4cd16`) and
`isolation-c-restore-86a2` (`saas-86a2c6e431c14d6a97d250d25`).
Each original SHA-256 was reverified before ZIP upload to the portal import
API. The portal runs isolated validation, a target safety backup, database
replacement, route restoration and Odoo readiness checks.

B import `import-saas-44c960b73219490-mwfv2bat-205830` completed. HMLAB
Connect opened authenticated Odoo with HTTP 200 and showed the B contact
from the archive. The C contact was absent. PostgreSQL confirmed B's
synthetic login and 101 matching module versions, 64 matching attachment
payloads totaling 305,407 bytes, and the new base URL.

C's initial bootstrap build returned a fetch error. The same immutable
revision was queued again using portal Retry as
`build-d0dd2401ab32b9dbe0e3d69b1181771a`. The failed C reservation was
returned to provisioning with a catalog revision check so the normal
managed reconciler could finish its readiness and DNS checks.

C import `import-saas-86a2c6e431c14d6-mwfv73yj-28a6e6` completed after
isolated validation and a fresh target safety backup. HMLAB Connect opened
authenticated Odoo with HTTP 200. The C contact was visible and the B
contact was absent. PostgreSQL confirmed C's synthetic login and 101 matching
module versions, 64 matching attachment payloads totaling 305,407 bytes,
and the new base URL.

Both disposable restore targets and their safety backups were retained.
The source tenants, Talabat and عقارى were outside the restore operations.

### Workload network isolation

On 2026-11-14, Kubernetes reported all three HMLAB nodes Ready. The review
checked live Kubernetes NetworkPolicies and the Calico and cluster-wide policy
inventories. From each existing disposable Odoo pod, the intended PostgreSQL
service resolved and accepted a TCP connection. Its peer's PostgreSQL service
resolved, but TCP timed out in both directions. The probes stopped at TCP and
sent no PostgreSQL login or query. The Odoo pods and retained build pods had
service-account token automount disabled.

**Open finding.** The shared build, backup and import apply policies allow
TCP 5432 to any CNPG cluster pod in the project namespace. Database credentials
are separately scoped by the job templates, but the network rules do not
enforce that same boundary. The import validation policy allows DNS and the
RustFS endpoint. Apply jobs also match the validation policy and inherit
those allowances. The review did not test cross-tenant connections from jobs.
Scope PostgreSQL access to each job's intended environment with explicit job
labels and allow rules. Recheck build, backup, validation, apply and rollback
on disposable projects before rollout.

### Store account with multiple companies

A new synthetic account submitted two Construction requests with distinct
company names and subdomains, including an Arabic company name. A separate
synthetic account submitted the control request.

| Request | Subscription ID | State at test |
| --- | --- | --- |
| `multi-cc503532-a` | `a76d8efd-5b2f-42dc-b945-f4f6ba6e7f93` | Review |
| `multi-cc503532-b` | `dbd31fe2-36f7-436d-86e9-0d818ef19de4` | Review |
| `multi-cc503532-peer` | `dbdfd5a5-6a4f-42c5-ab2b-91ada3e5f750` | Review |

Store listed exactly the two companies and their distinct addresses for the
shared account. The control account listed only its own request. Owned details
and lifecycle endpoints returned 200 with Review-state data. Foreign requests
returned 404 in both directions. Admin usage, backups, logs, lifecycle and
retirement returned 403 to both accounts. Anonymous subscription listing
returned 401. Both test sessions were signed out.

Only one eligible 10 GiB project PV was Available. Each activation requires a
pair of local PVs on an eligible worker. The requests were left in Review.
After capacity is available, activate the two shared-account requests and
confirm distinct ready URLs, tenant-specific Odoo access and data, and Store
Admin company display. The existing B/C Ready drill covers separate accounts.

### HMLAB portal pipeline coverage

Live read-only checks used the two disposable restore projects from the
preceding drill. On each, the authorized portal API returned 200 for Status,
Branches, Builds, commit history, Storage, Monitor, Odoo Logs, Imports,
Backups and SSH access settings. The corresponding anonymous API checks all
returned 403, and opening a project URL in an unauthenticated browser displayed
the GitHub sign-in gate. Build history showed B's success and C's failed
bootstrap and successful retry. Both import histories showed `completed` and
one safety backup each. Authorized API calls ran under the portal owner role
from the service, so signed-in browser navigation remains a separate check.

Repository checks passed 145 Node tests, 44 Python tests and Helm lint. Two
PostgreSQL integration tests were skipped by the standard check. The suite
covers project role and branch checks, webhook and staging reservation,
Development build skip and retry, Production merge and rollback guards,
backup and import validation, SFTP authorization, Shell authorization and
scheduled rollout pausing. The Store ownership integration passed against a
disposable local PostgreSQL database. The managed Store suite reproduced the
known retired-usage assertion mismatch for the default `hours: 24` field.

Pending live portal drills include collaborator sign-in and Staging access,
webhook to Development and Staging builds, PRD promotion and rollback,
interactive Shell and SFTP, and a scheduled rollout pause on failure. Use
disposable targets for these tests. Talabat and عقارى were outside this review.

### Local security follow-up

November 14, on `codex/security-job-network`, prepared per-environment
PostgreSQL egress for database-using build, backup and import jobs. The
controller creates the environment policy before creating the Job or
updating its CronJob. Development checks and isolated import validation
receive no live database label. The policy targets that environment's
CNPG cluster on TCP 5432. Environment cleanup removes the policy.

The chart defaults retain the existing shared database rules during the
transition. Helm renders verified that setting
`github.provisioning.scopedJobDatabaseEgress=true` removes the shared
PostgreSQL allowances while retaining DNS and the configured RustFS access.
This setting applies to the whole project namespace. Rehearse with a separate
disposable namespace or cluster before enabling it in HMLAB. Verify that
intended databases remain reachable, peer databases are denied, and builds,
automatic and manual backups, imports and rollback still complete. Before
switching the shared namespace, verify all existing backup CronJob pod
templates carry the environment label and all old unlabeled jobs have
finished. Keep the preceding chart revision or the compatibility setting
available for rollback. HMLAB was not changed during this pass.

Repository checks passed 147 Node tests, 44 Python tests and Helm lint, with
two database-backed cases skipped by the standard invocation. The separate
local PostgreSQL run passed seven Store and SaaS Packages tests, including
the PostgreSQL package mapping case. The managed Store test expectation was
aligned with the existing retired-usage response, which includes `hours: 24`.
No Store runtime behavior changed.

The laptop's HTTPS header sample found CSP on the portal Projects page and
no CSP on the Store home page. Neither page returned HSTS. The two health
endpoints returned HTTP 200, and the registry returned HTTP 401.
Repeat the review from an independent off-LAN connection and corroborate
FortiGate rules before launch. The Store lockfile runtime advisory check
reported no npm vulnerabilities at the time of the run. OS packages,
container images and Odoo addons still need scanning.

All 118 files in the external image backup checksum list matched. An
independent registry import, digest-verified pulls, and an isolated rebuild
and failover drill remain pending.

### Isolated job network rehearsal

On November 14, ran the rendered chart policies and the exact generated
per-environment rules in a temporary Docker Desktop k3d cluster using K3s
1.35.5 and its kube-router network policy controller. The Kubernetes API
listened on loopback and used a temporary kubeconfig. Both PostgreSQL 17
instances and all test records were synthetic.

- Build, backup and import-apply probes reached their assigned PostgreSQL
  service over TCP 5432. Peer connections timed out after DNS resolution.
- Development and import validation probes could reach neither database.
- A PostgreSQL snapshot, data change and restore recovered the original
  marker. The peer database retained its own marker.
- Restoring the chart's compatibility rules reopened the test build's peer
  connection. Reapplying the scoped rules blocked it again and preserved
  its own database access. The policy creation and idempotent retry both
  succeeded against the Kubernetes API.

Removed the temporary cluster, network, attached volume and kubeconfig.
The test used job-shaped pods and PostgreSQL utilities. The next step is
to verify enforcement on Calico and run the full portal build, backup,
import and rollback workflows against disposable targets before considering
the shared HMLAB switch. HMLAB and its tenants were outside this rehearsal.

### Calico and disposable portal rehearsal

On November 14, ran the repository policies with Calico **3.31.5** on a
temporary single-node K3s **1.35.5** Docker cluster. Flannel and the built-in
K3s policy controller were disabled. Calico served the workload pod network.
Build, backup and apply test pods reached their assigned PostgreSQL service.
Peer connections timed out after DNS resolution. Development and validation
pods could reach neither database. A synthetic PostgreSQL restore recovered
its original marker and preserved the peer marker. The compatibility rules
restored peer connectivity for the build probe, and scoped rules blocked it
again. The temporary cluster, network, volume and kubeconfig were removed.

On the deployed HMLAB portal, exercised only the existing B and C restore
targets, under HMLAB's current network policies:

- Disposable C portal Retry rebuilt its already-serving immutable commit
  `f1153be5cba903f736c14ad260b095ccb05022eb`. Build
  `build-768b5e2355f0ec98e5f90465a961760a` succeeded. Odoo Connect opened
  the instance and returned its own contact marker only.
- Disposable B portal backup `backup-saas-44c960b73219490ba96-mwfwit0g-3dc144`
  completed. The portal downloaded all 2,046,884 bytes and the SHA-256
  matched. Re-import `import-saas-44c960b73219490-mwfwjdtw-ec4d2b`
  passed isolated validation, took a safety backup, applied and completed.
  Odoo Connect returned HTTP 200 and showed its own contact marker only.
- A second B import `import-saas-44c960b73219490-mwfwlwzq-63158c` exercised
  automatic rollback. After isolated validation, the test changed one
  character of the expected SHA-256 on this disposable import record only
  and confirmed through the normal portal API. The apply worker stopped at
  checksum verification before replacing data. The portal restored the fresh
  safety backup and reported `rolled_back`. Odoo Connect returned HTTP 200,
  and the pre/post database fingerprints matched for customer markers,
  logins, installed module versions, attachment payloads and the base URL.

These checks establish Calico enforcement in the local lab and portal workflow
behavior under HMLAB's deployed rules. The combined disposable rehearsal is
recorded below.

### Portal workflows with Calico enforcement

On November 14, HMLAB Calico **3.33.0** enforced a temporary ordered egress
policy for jobs belonging to the disposable C restore project
`saas-86a2c6e431c14d6a97d250d25`. The policy matched its build, backup and
import apply or rollback pod labels. It denied PostgreSQL traffic to other
destinations ahead of the shared allow rules and preserved the intended
PostgreSQL, DNS and applicable RustFS paths. Import validation remained
under its dedicated DNS and RustFS policy. This exercised the candidate's
database boundary with the deployed portal and current job templates.

Three role-matched pods without credentials confirmed C PostgreSQL was
reachable and the disposable B peer returned no response on TCP 5432.

- Portal build `build-622432443d796916af0e414b82f8aa09` rebuilt the
  already-serving commit `f1153be5cba903f736c14ad260b095ccb05022eb`, including
  checks, backup and upgrade. Odoo Connect returned HTTP 200 and showed
  only C's test contact.
- Manual portal backup `backup-saas-86a2c6e431c14d6a97d-mwg253iy-61a0b5`
  completed. The 2,048,430-byte archive downloaded with a matching SHA-256.
- Import `import-saas-86a2c6e431c14d6-mwg259qa-933330` passed validation,
  took a safety backup and applied the C archive. Odoo reopened with HTTP 200
  and returned the expected contact. The database comparison matched 101
  module versions, 64 attachment payloads, the synthetic contact and login,
  and the base URL. The comparison used parsed JSON to ignore object key order.
- In a second import, `import-saas-86a2c6e431c14d6-mwg28ku8-27c973`,
  changed the expected archive checksum on that disposable import record.
  The apply worker stopped at checksum verification before database
  replacement. Calico still enforced the database boundary when the portal
  rollback job restored the safety backup. The portal reported `rolled_back`,
  Odoo Connect returned HTTP 200, and the same database checks matched.

Removed the temporary Calico policy and probes after verification. The shared
NetworkPolicy specs and resource versions and the portal deployment generation
matched the recorded baseline. Talabat and عقارى were outside the test scope.
The candidate chart's namespace-wide switch remains pending. Before a shared
rollout, review the compatibility sequence, scheduled backup templates and
active jobs described in the local security follow-up.

### Job network compatibility rollout

On November 14, deployed security candidate `604f677` as backend Helm
revision **166**. The preflight render matched revision 165 except for
the reviewed portal code and its deployment checksum. Installed Helm
values were preserved. Compatibility mode retains the shared egress
rules and leaves `github.provisioning.scopedJobDatabaseEgress` unset.

Verified **10 of 10** scheduled backup CronJob pod templates carry the
correct `hmlab.io/job-database` label and have a matching
`<environment>-job-db` NetworkPolicy. Each policy permits TCP 5432 to
the correct CNPG cluster selector. All CronJob identities, schedules,
time zones, suspension settings and concurrency settings matched the
preflight. The four shared NetworkPolicy specs also matched.

Portal health and both Talabat and عقارى login pages returned HTTPS 200.
Their Odoo deployment, database cluster and HTTPRoute identities and
generations matched preflight. Their scheduled backup templates received
the same label reconciliation as the other eight CronJobs.

Wait for authorization before enabling namespace-wide enforcement. At
that point, recheck every label and policy, and confirm active jobs and
portal rollout locks are clear before enabling it. Revision **166** is
the compatibility rollback point for the enforcement step. Revision
**165** is available if the candidate portal code needs to be reverted.

### Namespace-wide job database enforcement

On November 14, enabled `github.provisioning.scopedJobDatabaseEgress=true`
on backend Helm revision **167**. Preflight verified all ten backup CronJob
pod templates and matching per-environment policies, with no nonterminal
job pods, active jobs, unfinished builds or imports, or deployment locks.
The rendered change removed the shared PostgreSQL allowances for build,
backup and import apply jobs. The DNS and RustFS rules were preserved,
and the only Helm value change was the enforcement switch.

Credential-free probes on disposable B and C reached their own PostgreSQL
services and could not reach the peer service. Development and import
validation probes could reach neither database. All five probe pods were
removed. After deployment all ten scheduled backup templates still matched
their policies and existing schedules. Talabat and عقارى deployment,
database cluster and route metadata matched preflight. Their login pages
and portal health returned HTTPS 200.

C's existing release rebuilt successfully as
`build-404535ceaec96f7cbd2009f69692e682`. A manual backup
`backup-saas-86a2c6e431c14d6a97d-mwg2s2k6-6ff92b` completed and its downloaded
2,048,782-byte archive matched its SHA-256. C's re-import
`import-saas-86a2c6e431c14d6-mwg2s8qa-55f4e0` completed and Odoo Connect
returned HTTP 200. The database comparison matched all 101 module versions,
64 attachment payloads, the test contact and login, and the base URL.

A second disposable C import, `import-saas-86a2c6e431c14d6-mwg2uai4-a60142`,
used a deliberately incorrect expected checksum on that import record.
The apply worker stopped before database replacement. The rollback job
restored the safety backup and the portal reported `rolled_back`.
Odoo Connect returned HTTP 200, with the same database comparison passing.

After the disposable workflows, rechecked the ten CronJobs, their policies,
the protected tenant baselines and login pages, and portal health. Revision
**167** stayed deployed. Helm revision **166** remains the compatibility
rollback target. The actual workflow test used a manual backup. The next
scheduled run can be checked through the existing daily backup history.

### Scheduled backup and WAN follow-up

On November 14, all ten scheduled backup templates still matched their
database policies on backend 167. The 01:00 UTC run preceded enforcement.
Six schedules reported success for that run, and four had no run recorded.
The first automatic run under enforcement is due November 15 at 03:00
Cairo time. Verify all ten job outcomes and archive records after it runs.
One backup launched from disposable C's actual CronJob template completed
under enforcement. Its 2,047,927-byte archive downloaded through the portal
and matched the recorded SHA-256. This test did not change the schedule.

The FortiGate Firewall Policy and Virtual IPs views showed three inbound
IPv4 forwards in the reviewed policy set. HTTP and HTTPS lead to the
Kubernetes gateway. The TCP 2222 SFTP rule permits all source addresses,
and its virtual IP had Optional Filters disabled. The Kubernetes SFTP
LoadBalancer and NetworkPolicy still list only the approved /32 for
TCP 2222. On November 14, the approved uploader `odootecsrv1` confirmed
its public IPv4 egress matched the allowlist, connected to
`sftp.dev.odootec.com:2222` at `41.32.30.30`, and received the expected
Ed25519 host key. From the Mac on MiFi 4G, the route and public IPv4 egress
were verified as distinct from the LAN, and the egress was outside the
allowlist. DNS resolved to the same IPv4 address. The TCP probe timed out
and an independent SSH host-key probe returned no key. These checks cover
reachability and host-key exchange. SFTP authentication and transfers were
outside their scope. A matching FortiGate source restriction remains open
as a defense-in-depth item.
The reviewed forwarding rules showed no direct entries for Proxmox,
Kubernetes API, PostgreSQL, RustFS or monitoring. See the
[WAN management and audit review](#wan-management-and-kubernetes-api-audit).
IPv6 and off-LAN reachability for the other services remain unverified.

Regular containers in the sampled project, platform, Store and transfer
pods had no privileged flag, host networking or hostPath volumes.
Monitoring node exporters used host networking and host mounts. The
Construction disk collector also had host mounts. Review their mount
scope and permissions as part of the infrastructure exception review.
FortiGate settings, customer workloads and backup schedules were left in place.

### WAN management and Kubernetes API audit

November 14, 2026. The FortiGate interface view and a read-only CLI check
confirmed that the public `wan` interface permits HTTPS management and
ICMP echo. The HTTPS administration port is TCP 443. The backup SD-WAN
member `We4G (lan3)` also permits HTTPS management and has a private
interface address. Both custom local-in policy tables (IPv4 and IPv6)
were empty, and the administrator configuration showed no explicit trusted
hosts. From MiFi 4G, the Mac used a different gateway and public IPv4
egress from the lab LAN, with zero connected VPN profiles reported.
Unauthenticated HTTPS requests to `41.32.30.30:443` at `/` and
`/ng/login` each returned HTTP 200 and FortiGate login HTML. The
direct-IP probe used TLS without certificate validation and submitted
no credentials. This confirms public IPv4 login-page reachability.
IPv6 WAN reachability remains open. The public web VIP on a separate
IPv4 address forwards HTTPS to the Kubernetes gateway.

The single running Kubernetes API server on `k8s-cp01` had no audit flags
in its pod spec, static manifest, or live process arguments. There was no
audit mount in the pod. Neither native audit backend (file or webhook)
was configured, so Kubernetes API audit event retention is inapplicable
in the current setup. See [Kubernetes auditing](https://kubernetes.io/docs/tasks/debug/debug-cluster/audit/).

Later on November 14, the signed-in FortiGate admin session was confirmed
on the LAN address before removing HTTPS from the public `wan` interface's
IPv4 Administrative Access settings. The saved WAN row showed PING only.
The LAN Interfaces page loaded with the existing administrator session and
the LAN row continued to list HTTPS. The portal and Store returned HTTP 200,
the registry returned its expected 401, and both Talabat and Aqary login
pages returned HTTP 200. These HTTPS checks were made from the LAN.
The post-change MiFi 4G check verified independent public IPv4 egress with
zero connected VPN profiles reported. TCP 443 on the public administrator
address timed out. From the same connection, the portal, Store, Talabat
and Aqary returned HTTP 200, and the registry returned its expected 401.
The public WAN interface retains PING. IPv6 WAN reachability remains open.

For Kubernetes, the [isolated audit rehearsal](#isolated-kubernetes-api-audit-rehearsal)
records the tested policy and the remaining live rollout decisions.

### Isolated Kubernetes API audit rehearsal

November 14, 2026. Used a temporary K3s 1.35.5 API server in Docker Desktop
with a loopback-only API port, a disposable datastore, and an explicit
test kubeconfig. The candidate policy used a Metadata catch-all and
omitted the RequestReceived stage and health probes. The file backend
used blocking mode and rehearsal limits of 1 MiB per file, two rotated
files, and one day of maximum age for rotated files.

- Synthetic service-account ConfigMap read (200), denied Secret read
  (403), and administrator Secret creation (201) each produced a
  ResponseComplete record with the actor, verb, object and timestamps.
  Sampled events contained neither request nor response bodies. Synthetic
  payload markers were absent.
- Root could read the active log. The unprivileged UID 65534 received
  Permission denied, and the synthetic service account lacked pod exec.
  The active and rotated files were owned by root with mode 0600.
- Repeated API reads triggered size-based rotation. The sink settled at
  two rotated files plus the active file, each at most 1 MiB. A rotated
  segment seeded with a three-day-old filename was pruned on the next
  rotation while the backup count was within the cap. This tested the
  one-day age rule without waiting a day or changing the system clock.

Removed the disposable container, its volumes and temporary credentials.
Live HMLAB audit settings were outside the rehearsal. Before any rollout,
validate the static-pod configuration against HMLAB's Kubernetes version.
Choose production file size, age and count thresholds based on measured
event volume, and decide who can read off-host copies and how long to keep
them. A live rollout needs a control-plane restart and a rollback plan.
See [Kubernetes auditing](https://kubernetes.io/docs/tasks/debug/debug-cluster/audit/).

### Live Kubernetes audit preflight

November 14, 2026. HMLAB has one control-plane node, `k8s-cp01`, running
Kubernetes 1.37.2. The API and etcd were healthy, the API server image was
cached, and the host-side restore path was accessible with sudo over SSH.
The API server still had zero audit flags. The root filesystem had
69 GiB available. No Jobs were active at the snapshot.

Prometheus measured about 2.23 million API requests in the preceding day.
The latest hour averaged 27.6 requests per second and the maximum five-minute
rate over the day was 42.8. Lease updates accounted for about 1.04 million
requests. At one 1–2 KiB record per request, that would be roughly
2.1–4.3 GiB per day before compression. This is a planning estimate.
Policy exclusions and request stages affect the actual volume.

Before enabling the host log backend, agree on a maintenance window for
the single API server restart and keep a root-only copy of the original
manifest outside the kubelet's watched directory. Verify rollback over
SSH, API readiness, audit file access and new event capture. Measure disk
growth and API latency before setting a production retention target or
choosing an off-host sink. The file count limit can expire local history
before the age limit. This preflight made no live changes.

For DigitalOcean Kubernetes, reuse the RBAC, tenant isolation, image,
application-header and recovery checks. Rehearse the network rules against
the managed Cilium and load balancer configuration. DOKS manages the API
server, so this host-side audit rollout is specific to HMLAB. Confirm
API audit event availability and retention separately from
[DOKS Kubernetes Event forwarding](https://docs.digitalocean.com/products/kubernetes/how-to/forward-logs/).

The [rollout candidate](../infra/hmlab/audit/README.md) rendered against the
current 1.37.2 static Pod without replacing any existing API flags. It
proposes a root-only local file backend and bounded pilot retention.
See the [activation results](#live-kubernetes-api-audit-activation).

### Live Kubernetes API audit activation

November 14, 2026. Applied commit `a7c7950`'s metadata-only audit policy
and static Pod patch to the single API server on `k8s-cp01` (1.37.2).
There were no active Jobs at the final preflight. Audit capture and API
readiness were verified 52 seconds after the manifest replacement. One
readiness query returned a transient RBAC 403 while the new server was
starting. The subsequent readiness checks returned OK.

A tagged read-only API list returned 200 and produced a Metadata
ResponseComplete record with actor, verb and timestamps. Request and
response bodies were absent. The event counter reached 1,166 on
follow-up. There was no nonzero audit error counter. The log directory
is mode 0700 and the log is mode 0600, both owned by root. An
unprivileged host read was denied. The local file backend uses 128 MiB
per file, up to 32 rotated files, gzip and a seven-day age ceiling.
Measure observed log growth, duration retained and API latency after
a full operating day.

Prometheus was Ready, and all 16 project Deployments met their desired
availability. Portal Projects, Store, Talabat and Aqary logins each
returned HTTPS 200. Neither tenant was modified.

The root-only rollback manifest is
`/etc/kubernetes/hmlab-audit-rollback.pUUTPh/kube-apiserver.yaml`.
Its checksum passed verification. If required, restore it atomically
over SSH as described in the [audit runbook](../infra/hmlab/audit/README.md).
The rollout did not require rollback. The [kubeadm persistence check](#api-audit-follow-up-and-kubeadm-persistence)
records how the audit settings were saved for upgrades.

### API audit follow-up and kubeadm persistence

On November 14 at 10:55 Cairo time, the API was Ready and audit metrics
reported 5,523 events. The active root-owned mode 0600 log held
7,759,475 bytes and had yet to rotate. This was an early sample,
approximately two and a half minutes after activation. Review growth,
effective retention and API latency after a full operating day.

The saved kubeadm v1beta4 ClusterConfiguration contained no audit flags
or mount paths. A temporary copy with the seven audit flags and two audit
volumes passed kubeadm 1.37.2 validation. The native API server dry run
generated a manifest with flags, mounts and host path types matching
the live audit settings.

Later on November 14, saved the validated settings in
`kube-system/kubeadm-config` using a resource-version guarded update to
`data.ClusterConfiguration`. Readback matched the candidate. A second
kubeadm dry run using the saved configuration reproduced all seven flags,
both mounts and their host path types. The API stayed Ready. The Pod UID,
container ID, start time, restart count and static manifest checksum were
unchanged. A new read-only API list produced a Metadata audit event with
HTTP 200 and no request or response body. The log remained mode 0600 and
root-owned.

The previous kubeadm configuration and its checksum are in the root-only
host directory `/etc/kubernetes/hmlab-audit-kubeadm-rollback.6g3yuzqx`.
The [audit runbook](../infra/hmlab/audit/README.md#preserve-auditing-through-a-kubeadm-upgrade)
covers the checks to repeat at the next control-plane upgrade.

The November 14 11:02 Cairo baseline counted 17,601 complete records.
The earliest and latest audit timestamps were 10:53:40 and 11:02:15,
covering 8 minutes 36 seconds. The active log was 25,837,587 bytes at
the end of that read. At 11:03 the API was Ready and the root-owned
mode 0600 active log had grown to 28,320,472 bytes. There were no
rotated files at that snapshot.

The first full day ends November 15 at 10:53:40 Cairo time. After
that cutoff, verify gzip files, total disk use, and the earliest and
latest event timestamps across the active and rotated logs. Report
the measured time span alongside the configured age and file-count
limits. These baseline checks made no live changes.

### Release images, RBAC and public security headers

November 14, 2026. Trivy 0.76.2 ran offline on local Linux amd64 images,
using the database dated 07:01 UTC. The five live image digests below
matched Kubernetes runtime IDs. The snapshot worker was scanned from the
recovery copy only. These are scanner finding counts, with separate
entries for affected packages. Runtime reachability was outside the scan.

| Image | SHA-256 manifest prefix | High | Critical |
| --- | --- | ---: | ---: |
| Portal catalog | `03491bcc9809` | 6 | 0 |
| Store web and worker | `c99fe703d217` | 6 | 0 |
| Odoo 20 Enterprise base | `0874db018c76` | 2 | 0 |
| Odoo 20 platform and project build image | `1004c6dce084` | 2 | 0 |
| SFTP gateway | `dd4069affe6c` | 6 | 0 |
| Snapshot worker, recovery copy | `42c07175d25e` | 177 | 2 |

The six Node image findings each came from npm's bundled `undici` and
`brace-expansion`. Review the updated base and npm dependency chain in
the rebuilt images. Both Odoo images had the same apt advisory
(CVE-2026-109518) against `apt` and `libapt-pkg6.0t64`. The scanner listed
`2.8.4ubuntu0.1` as fixed. The snapshot copy flagged `libxml2`
(CVE-2026-6653) and Go stdlib inside `gosu` (CVE-2025-68121) as critical.
Triage vendor status and rebuild and rescan the recovery worker before
using it. Other cluster images, including Postgres and Nginx, and
Git-synced Odoo addon source still need review. Older Pods or retained Jobs
carry the retired registry hostname for the Enterprise base. The current
project Deployment templates use the canonical hostname for the same digest.

Kubernetes role and binding inventory (316 objects) and authorization
reviews confirmed Grafana and kube-state-metrics can each list Secrets
cluster-wide. Reduce these permissions after verifying dashboard and metrics
dependencies. The portal's `platform-setup` identity can get project
Secrets, exec into project pods, and create or delete PVs cluster-wide.
Its cluster-wide Secret list check was denied. Review which workflows
require those privileges and constrain the storage and execution paths
before live changes. Sampled Store app, Odoo app and SFTP gateway containers
lacked the projected API token volume. Their default accounts were denied
Secret reads in their respective namespaces. No Secret objects were read.
See [Kubernetes RBAC good practices](https://kubernetes.io/docs/concepts/security/rbac-good-practices/).

From the LAN, the public portal Projects page and Store home returned HTTP
301 to HTTPS. HTTPS returned 200 with frame denial, nosniff and a referrer
policy on both. The portal sent enforced CSP. The Store home and admin
page had no CSP, and neither host sent HSTS on the sampled responses.
Store session was no-store, and the anonymous admin customers API
returned 403 with no-store. Both sampled Odoo tenant logins returned 200
with one-year HSTS and same-origin frame protection via CSP and
X-Frame-Options. The registry returned its expected 401. Validate Store
CSP with sign-in and checkout before enforcement, add per-host HSTS for
portal and Store, and repeat the header check off-LAN.

### Isolated monitoring RBAC rehearsal

November 14, 2026. Installed the HMLAB monitoring values with
`kube-prometheus-stack` 92.18.0 in a loopback-only Docker Desktop K3s
1.35.5 cluster. Grafana 13.3.0, its sidecars 2.14.3, kube-state-metrics
2.20.0 and Prometheus 3.15.1 matched the monitored release versions.
The local overrides used ephemeral Prometheus storage, a 10-second scrape
interval, and no Node Exporter root filesystem mount propagation to fit
Docker Desktop. Only synthetic workloads and credentials were used.

The baseline reproduced the cluster-wide Secret list and watch grants on
both accounts and emitted a metric for the synthetic Secret. Read-only
inspection of HMLAB found the dashboard and Prometheus datasource supplied
as ConfigMaps in `hmlab-monitoring`. The candidate used the following
overlay and a precreated Role named `hmlab-grafana-configmaps` in that
namespace. The Role grants only get, list and watch on core ConfigMaps.

```yaml
grafana:
  rbac:
    namespaced: true
    useExistingRole: hmlab-grafana-configmaps
  sidecar:
    dashboards:
      resource: configmap
    datasources:
      resource: configmap
      searchNamespace: hmlab-monitoring
kube-state-metrics:
  collectorsExclude:
    - secrets
```

After the local Helm upgrade, Grafana used a RoleBinding and its former
ClusterRoleBinding was gone. Both service accounts were denied Secret get,
list and watch cluster-wide and in `hmlab-monitoring`. The exporter stopped
emitting `kube_secret_*` and still exposed node, pod and deployment metrics.
Grafana loaded the generated HMLAB Odoo dashboard from its ConfigMap and
reported its Prometheus datasource healthy. A query through Grafana saw a
synthetic Deployment scale from one available replica to two after the
upgrade, confirming fresh data reached Prometheus and Grafana. The check
covered the monitoring path with synthetic data. Production history,
every Odoo panel and all alert rules were outside the test scope.

The November 14 live read-only preflight found no direct `kube_secret_*`
or Secret resource selector references in the one provisioned dashboard
ConfigMap, the 220 alerting and recording rules in 30 PrometheusRule
objects, or the same 220 loaded rules in Prometheus. Prometheus reported
zero rule errors. Dashboards and alerts stored only in Grafana's database
were outside this check.

The deployed `hmlab-monitor` release is chart 92.18.0, Helm revision 1.
The installed Prometheus retention is 14 days or 8 GB, with an existing
PVC on `hmlab-monitoring-local`. For a live rollout, use the installed
values and the tested RBAC overlay, declare the ConfigMap-only Role before
the upgrade, preserve the PVC, and retain revision 1 for rollback. Verify
dashboard provisioning, fresh Prometheus scrapes, and Secret permission
denials after rollout. No live change was made during the preflight.

### Live monitoring Secret access restriction

November 14, 2026. The signed-in Grafana review found one organization,
one dashboard with no direct Secret-metric references, and zero Grafana
alert rules. The Prometheus datasource was healthy. Applied the tested
RBAC changes using Helm with the installed values. Release `hmlab-monitor`
is deployed at revision 2 on chart 92.18.0. Revision 1 is the rollback
point. The namespace-scoped Grafana Role is installed from
`infra/hmlab/monitoring/grafana-rbac.yaml`. The Helm values in the same
directory capture the deployed settings.

Both service accounts were denied Secret get, list and watch cluster-wide
and within the monitoring namespace. The kube-state-metrics scrape was
up, node, pod and deployment metrics were present, and the exporter no
longer emitted Secret metrics. The replacement Grafana pod served the
HMLAB dashboard and queried a 20-second-old Prometheus sample. All 220
Prometheus rules reported no evaluation errors. The Prometheus claim
kept its original UID and bound volume `hmlab-prometheus-w02`, with
retention of 14 days or 8 GB. The rollout scope was `hmlab-monitor`.

### Portal and Store header preflight

November 14, 2026. Anonymous HTTPS GET requests from the LAN returned 200
for Portal Projects, Store home and Store Admin. Portal Projects sent
enforced CSP. Neither sampled Store page sent CSP, and all three
responses lacked HSTS. All three sent `X-Frame-Options: DENY`.

The portal chart routes shell WebSocket, project mutations and general
traffic through separate HTTPS rules. Verify a host-scoped HSTS response
filter across these rules and on errors. The Store chart has one HTTPS
rule. Test per-host HSTS on both without enabling subdomain inheritance
or preload during the trial.

Store uses same-origin module scripts, API requests, and images. Its
stylesheet imports Google Fonts from `fonts.googleapis.com`, whose
font files are served by `fonts.gstatic.com`. The charts use inline
style properties. Start with report-only CSP in an isolated Store,
using same-origin script and connection directives and allowing the
observed font and style sources. Check the home page, sign-in, signup,
subscription request, and an authenticated Admin monitoring chart for
CSP violations. Promote to an enforced policy only after those flows
pass. Verify the portal's existing CSP remains effective when HSTS is
added. Repeat the public header checks from outside the LAN after any
live rollout. This preflight made no live changes.

### Isolated HSTS and Store CSP rehearsal

November 14, 2026, on `codex/security-job-network`. The rehearsal used a
loopback HTTPS edge with separate Portal and Store hostnames, the packaged
Portal preview, a freshly built Store client, the Store API and disposable
PostgreSQL. All accounts, subscription data and monitoring samples were
synthetic. No live HMLAB services, tenants or settings were changed.

- Both HTTPS hosts sent exactly one `Strict-Transport-Security: max-age=300`
  header on the sampled successes and 401/403/404 responses. The separate
  cleartext listener returned 301 for both hosts. After an HTTPS visit,
  Chrome recorded an internal 307 with reason `HSTS` for each host.
  The Portal Projects preview kept its enforced CSP and rendered the
  signed-out GitHub entry point. The project-mutation and shell-path
  authorization responses at the local edge were simulated.
- Chrome completed Store signup with an Arabic company name and
  **Check availability**, verified the Secure, HttpOnly, SameSite=Lax
  session cookie, and signed in again as that customer. A Construction
  request returned 201, appeared in Admin and was persisted in Review
  under the expected company and Odoo address. The rehearsal marked only
  that local record Ready and supplied synthetic monitoring data. Chrome
  signed in as Admin, drew five charts, and reloaded them when the time
  range changed from 24 hours to 1 hour.
- The Store home, signup, sign-in, request, and Admin routes emitted zero
  browser CSP violations and zero reports at the local collector. Google
  Fonts CSS and font requests returned 200. A deliberate inline script on
  a separate test page ran and generated a `script-src-elem` report, which
  the local collector received.
- The first signup run exposed a Store account-page crash before the
  selected subscription and lifecycle data had loaded. The source now
  checks that the lifecycle response exists before reading it. The
  complete browser run passed with that fix.
  The repository checks and Helm lint passed, as did the Store preview
  test and its customer ownership integration test on local PostgreSQL.

The tested Store header was `Content-Security-Policy-Report-Only` with
the policy below. `/__csp-report` was a local collector used only in the
rehearsal.

```text
default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; report-uri /__csp-report
```

The [Envoy Gateway follow-up](#isolated-envoy-gateway-header-rehearsal)
tested the same policy through Gateway API route filters.

### Isolated Envoy Gateway header rehearsal

November 14, 2026, on `codex/security-job-network`. Envoy Gateway v1.10.0
ran on a disposable local k3d cluster with loopback-only port forwards,
separate Portal and Store HTTPS hostnames, local TLS and disposable
PostgreSQL. The candidate used Gateway API `ResponseHeaderModifier.set`
on every matching HTTPS rule with host-only `max-age=300`. The Portal
retained the separate Shell, project POST/DELETE and general rules and
their timeouts. Store used the same report-only policy as the earlier
rehearsal. Both listeners were Programmed and all four routes were Accepted
with ResolvedRefs.

- Both HTTP routes returned 301 to the matching HTTPS host. Chrome
  recorded an internal 307 with reason `HSTS` for each host after its
  HTTPS visit. HSTS was present on sampled upstream success, redirect and
  error responses, and on Envoy's 503 from a matched rule with an
  intentionally empty backend. An unmatched hostname returned a 404
  without HSTS. The Portal Projects UI kept its enforced CSP.
- Chrome followed the Portal's GitHub sign-in link and callback to the
  signed-in Projects UI using a simulated GitHub authorization and token
  exchange. The real Portal handlers issued secure, HttpOnly, SameSite=Lax
  cookies and supplied the PKCE challenge. The fixture checked the
  verifier against that challenge. Wrong state returned 400 and an
  ungranted identity returned 403. This run used no GitHub account,
  credentials or live App installation.
- Through Envoy, authenticated project listing and the Development
  module-policy PATCH returned 200. The setting persisted in the local
  project ConfigMap. Anonymous creation, wrong-origin creation, invalid
  subscription code and deletion without confirmation were rejected.
  These POST and DELETE checks exercised the request guards.
- Shell denied anonymous and wrong-origin WebSocket attempts with 403.
  An authorized upgrade returned 101 with HSTS, carried a terminal resize
  message and returned output from a harmless command through real
  Kubernetes exec into the disposable fixture pod. The Shell audit
  ConfigMap recorded the session closing.
- Chrome reran Store Arabic signup with **Check availability**, customer
  and Admin sign-in, and a Construction request persisted in Review.
  All five Admin charts rendered with synthetic metrics and refreshed
  when the time range changed from 24 hours to 1 hour. Normal workflows
  produced zero CSP reports. The deliberate inline script ran and the
  local collector received its `script-src-elem` report.

The [real GitHub OAuth rehearsal](#real-github-oauth-rehearsal) verified the
dedicated App and callback. The [header candidate](#opt-in-header-and-reporting-candidate)
records the CSP report destination and retention. After a separately approved rollout, repeat public checks
off-LAN. Repository checks and Helm lint passed. The disposable cluster was
removed after the rehearsal. Live HMLAB and tenants were outside the test.

### Opt-in header and reporting candidate

November 14, 2026. The Portal chart accepts `gateway.hsts: "max-age=300"`
and applies it to the Shell, project POST/DELETE and general HTTPS rules.
The Store chart accepts the same setting plus `cspReportOnly: true`.
Defaults leave both headers and the Store receiver disabled. Plain HTTP
redirects retain their existing behavior.

Store accepts browser `application/csp-report` submissions on its own
`/__csp-report` endpoint. The 8 KiB request limit and fixed directive
allowlist bound parsing and aggregate state. Once per minute the web
container logs counts by directive. The receiver stores no report
payloads, document URLs, blocked URLs, or source locations. Counts are
unauthenticated observations and can include fabricated reports. For an
initial seven-day trial, review these lines in existing Store pod logs.
Retention is best effort under the existing container log rotation and
pod lifecycle. Export only aggregate counts if the full seven days need
to be preserved.

The default and enabled Helm renders, repository tests, both Helm lints
and all five Store tests passed. Chrome completed the Store flows and
submitted a deliberate violation to the candidate receiver. The
report was accepted and appeared as a directive count in the Store log.
The chart changes are staged for an approved rollout. No images were
published and no live settings were changed.

The [real GitHub OAuth rehearsal](#real-github-oauth-rehearsal) passed with
a dedicated login registration and a fresh test secret supplied locally.
Before enabling live Store
report-only CSP, deploy and verify the matching Store web image that
contains the receiver. Rollback consists of disabling the opt-in values
or using the preceding release revisions. Verify the headers off-LAN only
after an approved rollout.

### Live header rollout preflight

November 14, 2026. From the Mac on MiFi, the public Portal and Store both
redirected HTTP to HTTPS. Public Portal Projects served its enforced CSP.
The sampled Portal and Store pages had no HSTS, and the Store had no
report-only CSP. Private SSH to the HMLAB control plane timed out.

Portal Projects and Infrastructure use the separate Portal UI release.
Its HTTPS route now supports the same opt-in `gateway.hsts` value on both
the live UI rule and the asset route. Helm lint and an enabled render
passed. The Linux amd64 Store candidate built locally as
`registry.dev.odootec.com/odootec-store:security-headers-25eeeed`. The
registry rejected the push because the laptop supplied no basic auth
credentials. The image was not published.

Resume on the HMLAB LAN. Confirm the cluster context and deployed Helm
revisions for `platform-setup`, `platform-ui-preview`, and `odootec-store`.
Publish the Store image through an authorized registry session and use
its registry digest. Compare all three rendered releases to the installed
manifests, preserving existing values, routes and Secret references.
Expected changes are the host-scoped HTTPS headers, Store web/worker
image and the web CSP receiver flag. The Store schema is unchanged.
After verifying release health on the LAN, ask the operator to switch to
MiFi and repeat the public checks. No cluster changes were made during
this preflight.

### Live HSTS and Store report-only CSP

November 14, 2026. Deployed host-only HSTS (`max-age=300`) through
Portal backend **168**, Portal UI **59**, and Store **34**. Store also
serves `Content-Security-Policy-Report-Only` with the tested policy.
Portal kept its existing enforced CSP. Host-only means the header
does not opt subdomains into HSTS. Rollback revisions are **167**,
**58**, and **33** respectively.

The Portal changes were limited to HTTPS HTTPRoute filters. Excluding
the route-only HSTS value from the backend app checksum avoided a
Portal pod restart. The Store changes were limited to the HTTPS filters,
web and worker images, and the web receiver flag. The unchanged schema
hook was skipped. The Linux amd64 image published from the control plane
using the existing writer account for the migrated registry. Live Store
digest is `sha256:e05051b78becc5eca6f18ed11b11d08cd4baa61f2e432ae45694af5ec680e11c`.

On the LAN, both hosts returned HTTP 301 to HTTPS. Portal login,
Projects, Infrastructure, an invalid OAuth callback and an anonymous
project mutation returned the expected statuses and HSTS. Store home,
sign-in, signup, request, Admin, health, and the anonymous Admin API
denial returned the expected statuses and both headers. The Store web
and worker were Ready. One synthetic CSP submission returned 204 and
the web log recorded the expected single `script-src-elem` count.
No Talabat or عقارى resources or subscription data changed.
The operator switched to MiFi and the same public checks passed again,
including TLS verification, both HTTP redirects, Portal's enforced CSP,
and Store's report-only CSP on both success and denial responses. The
Mac routed through the MiFi gateway and private control-plane SSH timed
out. The seven-day aggregate-only CSP observation period starts with
this rollout. Review the Store web log counts before any move to
enforcement.

### Real GitHub OAuth rehearsal

November 14, 2026. Registered the private GitHub App
`HMLAB OAuth Rehearsal` with the exact callback
`http://localhost:54623/github/callback`, webhook disabled and no repository
installation. The test Portal runs on the Mac loopback interface using
the repository's OAuth login and callback handlers and the packaged
Projects preview. The fixture permits outbound calls only to GitHub's
token exchange and user identity endpoints. It uses no live secrets,
Kubernetes credentials or HMLAB settings.

The local preflight verified the 303 redirect, exact callback, S256 PKCE
and the secure signed state cookie. The operator supplied the test client
secret at the hidden local Terminal prompt and authorized the app on
GitHub. GitHub exchanged the code successfully and returned the permitted
account. The Portal callback returned 303, issued a Secure, HttpOnly,
SameSite=Lax session cookie, and served the authenticated Projects API.
Chrome displayed **Your Projects**. The evidence log retained only the
HTTP status and outcome flags. This test used HTTP on localhost with
Chrome's loopback handling. HTTPS and Envoy acceptance are recorded in
the separate rehearsal. No HMLAB service or tenant changed.

### Portal service account permission follow-up

November 14, 2026. Source review found that the Portal workload Role
scopes project Secret get/create/delete to the workload namespace. The
provisioner reads an existing project connect Secret on a create
conflict to check ownership. Cleanup reads the exact connect Secret
before deleting it with a UID precondition. Shell needs namespace-scoped
`pods/exec` and its grant is conditional on Shell being enabled. A
dedicated Shell identity could remove exec access from the main Portal
identity. Its test needs to cover Production and authorized Staging
sessions and the audit ConfigMap lifecycle.

PV reads are cluster-scoped for admission and storage inventory. Local
retained-volume cleanup uses PV delete, and the local recycler uses PV
create. Both paths depend on local storage settings. Rehearse separating
PV writes into a dedicated recycler in HMLAB before reducing current
permissions. For a managed CSI target, render without local capacity
recycling and confirm the PV write grants are absent. These are source
findings. No permission or live setting changed.

## Verified external image backup

The 2026-11-13 export is on the external drive `New Volume`, at
`/Volumes/New Volume/HMLAB Image Backup/HMLAB-linux-amd64-2026-11-13` on macOS.
Use `HMLAB Image Backup/HMLAB-linux-amd64-2026-11-13` relative to the drive
root when the mount path differs. The folder occupies 3.2 GiB and stays outside
Git. The source candidate is `0.4.3-hmlab-recovery.1`, built from installer
revision `31978b48716b43f1328c31901cae31a55ad16bdd` on
[`codex/hmlab-recovery-refresh`](https://github.com/heshammostafa77/odoo-kubernetes-platform/tree/codex/hmlab-recovery-refresh).

Offline verification reread the saved OCI layout and validated all 112
unique blobs for 13 Linux amd64 images. The set covers Odoo Enterprise
18/19/20, Odoo Community 20, four corresponding platform variants, Store,
portal catalog, the SFTP gateway, the Construction provisioner and the
snapshot worker. Both `solution-source.tar` and `portal-source.tgz` matched
the candidate checksums. `verification.json` records the result. Run
`shasum -a 256 -c SHA256SUMS` from the backup folder before a restore drill.
`image-inventory.json` records the source and restorable manifest digests.
When a source digest identifies a multi-platform index, use the inventory's
Linux amd64 manifest digest for import and installer references.

Restore tests still pending:

1. Import all 13 images into an isolated registry independent of HMLAB.
   Pull them from the destination using the inventory and verify every Linux
   amd64 manifest digest. Confirm the installer can use those references.
2. When separately authorized, run the recovery candidate on a fresh isolated
   cluster with fresh credentials and the verified image references. Follow
   the installer’s `docs/HMLAB-RECOVERY-REFRESH.md` and verify project creation,
   build and Odoo login, Store and SaaS provisioning, backups and restore into
   a disposable database, rollback, and failover.

The image backup covers the runtime and installer source. Restoring existing
customer databases, attachments and environment credentials requires separate
recovery material and a data restore drill. The export used read-only HMLAB
access. No DigitalOcean deployment was performed.

## Target SaaS sizing with worker failover

Portal UI **58** originally rolled out with backend **165** from feature
commit `53c4b54` on `codex/saas-target-sizing`.
Open Infrastructure Monitoring → DigitalOcean Cost and use **Target SaaS
instances** to choose 10, 20, 30, 50 or 60 or enter a custom target.
Automatic sizing rounds the target up to whole workers using the existing
per-worker capacity model, then adds one worker. The cost covers all workers,
tenant volumes and configured shared services. The plan table compares each
worker size for the same target. Manual mode allows a fixed worker count
and shows when it falls short after losing one worker.

In that rollout, at four instances per 8-vCPU/16-GiB Basic worker, a target of 20 requires
six workers and estimates $673 per month. The estimate includes $576 for
workers, $40 for 400 GiB of tenant volumes and $57 for the HA control plane,
load balancer and base Spaces subscription. The five remaining workers
have modeled capacity for 20 instances. This assumes tenant volumes can reattach and
workloads can restart on the surviving workers. Chrome verified all presets,
custom targets, plans with zero capacity and manual mode. Portal UI **57**
is the rollback point.

On November 14, Portal UI **63** rolled out calculator commit `e079d22`.
Helm lint passed, the rendered changes were limited to the static assets and
Deployment asset mount, and installed values matched before and after. The
Portal Deployment became Ready and the served JavaScript SHA-256 matched the
local package (`8c9012cd7b0e500d01a40bf9be023159ae9bb41b612ce1b82dae0720b8744cc4`).
Backend **177** and Store **39** remained deployed. Portal UI **62** is the
rollback point.

In signed-in Chrome on HMLAB, **Volume GiB per instance** defaulted to 4 GiB
(2 GiB PostgreSQL and 2 GiB rollback storage). For ten instances on Basic
Regular 8-vCPU/16-GiB workers with one worker unavailable, the portal showed
four required workers, 12 slots after losing one worker, 16 GiB per full
worker, and $445/month ($384 workers, $4 volumes, $57 shared services).
The infrastructure cost was $44.50 per instance, with a modeled $111.25
price at the default 60% gross margin. Editing the input to 6 GiB changed
the figures to 24 GiB per full worker and $447/month. The linked inventory
displayed 76 GiB throughout. The input was returned to 4 GiB.

The signed-in live portal also verified the 20- and 30-instance presets with
4 GiB per instance, one worker unavailable, and room for one build and one
backup to overlap on each worker. Basic Regular (8 vCPU, 16 GiB RAM) was the
lowest-cost plan with capacity for both targets.

| SaaS target | Workers required | Capacity with one worker unavailable | Workers/month | Volumes/month | Shared services/month | Total/month |
|---:|---:|---:|---:|---:|---:|---:|
| 20 | 6 | 20 | $576 | $8 | $57 | $641 |
| 30 | 9 | 32 | $864 | $12 | $57 | $933 |

General Purpose (8 vCPU, 32 GiB RAM) required the same worker counts at
$1,577/month and $2,337/month, respectively. The three 4-vCPU plans showed
zero capacity with the build and backup reservations enabled.

## SaaS worker capacity and storage

Portal UI **57** adds SaaS capacity by worker plan to Infrastructure Monitoring →
DigitalOcean Cost. It includes running Production projects linked to SaaS
Subscriptions, including disposable and smoke-test tenants. The live snapshot
contained four linked projects with 40 GiB of project volumes and 40 GiB of
build-backup volumes. The cost of these volumes is estimated at $8 per month.
Object-store retention and worker scratch are separate.

The model uses the highest tenant resource requests or live usage plus 25%,
whichever is larger. It reserves 20% of worker CPU and pod RAM, two of the
15 attachment slots, and room for one build and one concurrent backup per
worker by default. The build reservation uses 2 CPU cores, 2.5 GiB RAM and
6.125 GiB scratch as floors and increases these when retained build
observations are higher. The backup adds 1 CPU core, 512 MiB RAM and 4 GiB
scratch. Compare per-worker estimates, required provisioned storage, the
selected pool total and capacity with one worker unavailable. Validate load,
disk throughput, backup retention and co-located workloads before migration.
Chrome verified the model, backup overlap and Production filtering with fixture
data. The previous UI revision **56** is the rollback point.

## DigitalOcean sizing and Construction Kit disk pilot

Backend **165** and portal UI **56** introduced the dedicated cost tab. Infrastructure Monitoring →
Resource usage shows color-coded totals, Worker, Branch and Build status
filters, separate environment and build sorting, historical resource graphs
and monthly DigitalOcean volume costs. The volume estimate uses provisioned
project and backup PVC GiB. The adjacent **DigitalOcean Cost** tab contains the
calculator and worker comparison. Chrome verified the tab order, calculator
updates and direct link reload. Portal UI **55** is the rollback point for this
tab change. The monthly scenario starts with two Basic
8-vCPU/16-GiB workers, ten paying instances, 20 GiB of volumes per instance,
one load balancer, Spaces and HA control plane. At a 60% target margin
and zero additional costs, it displays $269.00 total infrastructure,
$26.90 infrastructure per instance and $67.25 modeled price per instance.
The worker comparison uses live HMLAB allocatable CPU and RAM against the
listed DigitalOcean vCPU counts and published pod-allocatable RAM.
Rates were checked November 13, 2026 and are editable via source updates.
Region availability, actual performance and tenant density require migration
validation. Official rates: [workers](https://www.digitalocean.com/pricing/droplets),
[Kubernetes](https://www.digitalocean.com/pricing/kubernetes),
[volumes](https://docs.digitalocean.com/products/volumes/details/pricing/)
and [Spaces](https://docs.digitalocean.com/products/spaces/details/pricing/).

The Nodes tab reports remaining requested CPU and memory, host-available
memory, disk and Production placement eligibility per worker. The HMLAB
admission budget and local volume checks apply to this cluster.

The unprivileged Construction Kit collector is installed in
`hmlab-monitoring` with read-only access to two verified Production PV paths.
It reports allocated filesystem bytes and sampled scratch usage for
Construction Kit build pods. Verified 161.10 MiB database volume,
2.68 MiB backup volume and a sampled 234.48 MiB build scratch peak on
`build-6117cefee3b9645143f02ace59f76d99`. Other environments can show
unavailable disk measurements. The verified build used the isolated
`codex/construction-disk-pilot` branch of the Kit repository.
Collector source and deployment are in
`infra/hmlab/monitoring/construction-disk.{mjs,yaml}`. The deployment expects
a same-name ConfigMap with the script and the public kubelet serving CA
chain as `kubelet-ca.pem`. Reverify PVC placement before reapplying it.
The previous reporting baseline was backend **162** and portal UI **52**.

## Resource filter and totals

Portal UI **52** puts the Resource filter beside Sort. It scopes the history
charts and both tables to the selected project, subscription or retained
build. Footers aggregate all matching rows across pages and identify partial
measurements. Build peak columns show the highest observed job value, and
scratch limits are summed for active jobs. Chrome verified the filters,
totals and time range. UI **51** is the rollback point.

At UI 52, actual local PVC usage and build scratch occupancy were pending.
Kubelet reports shared backing-filesystem usage for local claims, so those
values cannot be attributed to individual projects. Automatic review denied
deployment of a root collector with host directory access. No disk collector
was installed at that revision.

## Historical resource usage

Backend **162** and portal UI **51** add CPU, memory, database size, PVC
requests and build disk throughput charts to Infrastructure Monitoring →
Resource usage. Choose all workloads, a project, a SaaS subscription, or
a retained build and a time range from one hour to seven days. A build
selection covers all retained jobs of the selected build. Scratch disk
occupancy is unavailable. Wider ranges use sampled peaks for build activity.
Historical attribution uses the current project catalog and retained build jobs.

Chrome verified chart rendering and filter changes with fixture data. Live
Prometheus queries returned samples for all workloads, Construction Kit,
عقارى and a retained Construction Kit build. Rollback points are backend
**161** and UI **50**. To fit the Helm release record, fallback HTML, its
JavaScript and the existing Grafana panel JSON are packaged as byte-equivalent
gzip assets. The terminal dependency lock remains in Git for asset maintenance.

## Project and build resource usage

Backend **161** and portal UI **50** add Infrastructure Monitoring →
Resource usage. Environment rows combine active Kubernetes pods, including
CloudNativePG replicas, and show five-minute CPU usage, memory working set,
scheduler requests, logical Odoo database size, and project and build backup
PVC requests. Build job rows show current compute, 24-hour per-pod sampled
peaks, and temporary volume limits. Scratch disk usage itself is unavailable.
The project catalog supplies display names, branch names, hosts and SaaS
subscription links. Build records supply the build branch and commit.

The live collector returned 12 environments, 131 retained jobs and 35 jobs
with sampled memory peaks. Verified Construction Kit Production and
Development attribution, plus the named Talabat and عقارى records. Rollback
points are backend **160** and portal UI **49**.

## Development build checks

Backend **160** and portal UI **49** skip the Odoo check job for ordinary
Development pushes when GitHub confirms that the only changed file is an
edit to the root README.md. Other changes and comparisons that cannot be
verified use the full check. The **Run checks** action on skipped builds
runs the full check for the same commit. Promotion through HMLAB still
requires passing checks for the exact source commit.

Construction Kit commit `324bca4` updates only the dashboard addon tests.
The PDF export test renders the actual report with HTTP assets removed from
its test inputs and fails if the renderer takes longer than 20 seconds. A
separate test verifies timeout handling with a deliberately slow subprocess.
The original README build `bad8f1b` hit the 15-minute Kubernetes deadline.
The full Development build for `324bca4` passed 242 tests in 2m 32s,
including real PDF export and the simulated timeout. The README-only
follow-up `b5dcc22` was marked skipped in 4.4s with no check job or runner
bundle. The Construction Kit PRD deployment, Talabat and عقارى retained
their previous revisions and deployment generations. The shared Kit pin
was left in place. Helm rollback points are backend **159** and portal UI
**47**, the last UI revision before this change.

## Project deployment progress

Portal UI **47** replaces the temporary unavailable screen after Create
Project with progress for the initial Production build. The portal polls
the project catalog and build status every five seconds while the progress
page is visible. It opens the workspace when Production reports ready.
A failed deployment shows its build message and a link to Builds. Reloading
the same tab preserves the progress view. Chrome verified the flow with
mocked API responses, including a delayed catalog entry, reload, success
before readiness, and failure. The live rollout changed only the portal UI.
Rollback point: `platform-ui-preview` **46**. The next signed-in normal
project creation can confirm the flow against live provisioning.

## Worker memory resize

Proxmox VMs **202** (`k8s-w01`) and **203** (`k8s-w02`) were resized from
16 GiB to 20 GiB one at a time. Both graceful shutdowns took longer than
the Proxmox timeout. Each VM was confirmed stopped before its memory was
changed and it was started. Kubernetes reports both workers Ready with
19.43 GiB allocatable each. Project databases, Odoo deployments, the portal
database and Store recovered. The read-only Production placement check
passed on both workers with fresh monitoring data. Unreserved memory at
verification was 11.70 GiB on `k8s-w01` and 10.42 GiB on `k8s-w02`.
The administrator then created the Construction Kit test project successfully.

## Store Admin Odoo log scrolling

Store **33** adds a refresh interval picker to Odoo logs with 5 seconds,
30 seconds and 1 minute. One minute remains the default. Changing the
interval while paused keeps the logs frozen until Resume. Chrome verified
interval selection, immediate resume and preserved scrollback. Store **32**
is the rollback point.

Store **32** replaces manual refresh with one-minute polling while the Odoo
logs tab is open. Pause freezes the loaded lines and stops polling. Resume
fetches immediately and follows the newest entries when the viewer is near
the bottom. Chrome verified polling, pause, immediate resume, scrollback and
cleanup on tab switch. Store **31** is the rollback point.

Store **31** narrows the side gutters on Store pages and removes the signed-in
workspace width cap. Odoo logs preserve each source line and scroll
horizontally inside the pane. Chrome verified the layout at 1600 and 390 px
and confirmed that long logs do not overflow the page. Store **30** is the
rollback point for this layout change.

Store **30** opens each subscription's Odoo log pane at the latest entry.
Refresh follows the end while the viewer is near the bottom and keeps the
scroll position when reading earlier lines. Changing the severity filter
opens at the end of the filtered results. Chrome verified all four cases.
Backend **159** remains deployed. Store **29** is the rollback point.

## Store Admin Usage time ranges

Backend **159** and Store **29** offer 1, 6, 12 and 24 hours, 2 days and
7 days in the subscription Usage tab. Selecting a range fetches that time
window from Prometheus, with automatic refresh every minute while open.
The default remains 24 hours. The chart uses the selected time window for
axis labels and scales the missing-sample threshold to the query step.
Chrome verified automatic reload on range selection. The live disposable
tenant returned metrics for 1 hour, 24 hours and 7 days. Rollback points are
backend **158** and Store **28**.

## Store Admin customer companies

Store **27** shows one row per customer account, with the account email as
the link, distinct subscription company names and the subscription count.
Older subscriptions without a company name use the account company.
The account detail separates company, package, request date and status.
Chrome verified the layout with Arabic and Latin company names. The live
admin API confirmed the account in the reported screenshot has three
subscriptions across two company names and can be found by searching for
عقارى. Store **26** is the rollback point.

Store **28** improves the account detail layout. The selected subscription
row is highlighted, and its card names the company and separates the
overview, operations and deletion sections. The deletion form retains its
hostname confirmation. Chrome verified dividers, spacing and horizontal
fit at desktop and 390 px widths. Store **27** is the layout rollback point.

## Property and Fund Kit upgrades

Backend **158** and Store **26** enable individual and scheduled bulk upgrades
for each linked SaaS Kit. Rollouts and release pins are package-scoped.
Construction retains the existing rollout record and existing tenants without
a package marker remain eligible through the legacy Construction path.
New managed orders record their package and Kit repository identity.
The package picker has a 24 px gap below it.

Disposable controller fixtures passed for all three packages, including
individual approval, schedule, restart, rollback pause and cross-package
rejection. Chrome verified the spacing and isolated rollout views. Property
and Fund are unlinked in production. Live Store reads confirmed Construction
release comparisons and rejected cross-package approvals. Their first live database upgrades
still need disposable rehearsals with the actual linked repositories.
Rollback points are backend **157** and Store **24**.

## Store Admin package filter

Store **24** adds a SaaS package filter to Updates. The Store filters by
package before pagination and clears upgrade selections on package change.
Construction retains its release comparisons and rollout controls. Property
Management and Fund Management list their managed subscriptions and show
that Kit upgrades are unavailable for those packages. Chrome verified
switching, scoped rows and cleared selections. The live admin API returned
three Construction rows and empty Property and Fund lists, rejected unknown
packages and denied customer access. Backend **157** remains deployed.
Store **23** is the rollback point.

## Installed Kit release column

Store **23** and backend **157** show each tenant's recorded installed Kit
revision alongside the pinned Kit release and serving tenant commit.
Chrome verified the column order and displayed hashes. The live Store API
returned installed `3ba3d109` for the disposable restore drill and
`f75870f8` for Talabat and Aqary, with `3ba3d109` pinned for all three.
Backend **156** updated the ConfigMap without changing its pod checksum.
Backend **157** hashes the base64-encoded app files so the compressed portal
asset and backend code both contribute to the checksum. The replacement pod
served the new API field. Feature rollback points are backend **155** and
Store **22**.

## Scheduled Construction rollouts

Backend **155** and Store **22** add a single approval for up to 50 selected
Construction tenants in Store Admin → Updates. The current rollout is stored
in the project namespace ConfigMap `construction-kit-rollout`. A start date
and time entered in the browser's displayed time zone is stored as UTC.
HMLAB waits until the selected time, checks the approved release and tenant
revision, and runs one existing update pipeline at a time. An unsuccessful
tenant pauses the rollout. Cancel a paused rollout after reviewing the
failed build, then select the remaining eligible tenants in a new rollout.

Chrome verified selecting two disposable fixtures and approving a 1 AM
Cairo schedule. Controller tests verified restart recovery, sequential
execution, rollback pausing before the third tenant and a changed pin
blocking promotion. The live schedule ran against the separate disposable
smoke tenant `e8856d72` at 6:40 PM Cairo time and finished **Succeeded** at
PRD `e59359f`. Build `build-c18fcc4848de2e86c70fbab82ede8593` retained its
production rollback dump and Odoo login returned HTTP 200. This older
smoke database has no installed bootstrap module, so the live build
published the code without activating the new addons. Installation of
`mdx_backup_lite` had already passed on the restored disposable tenant.
The live Store API rejected customer access and invalid approval input.
Talabat, Aqary and the restored disposable tenant kept their serving commits.

To fit Helm's release record limit, backend **155** stores the legacy
projects HTML as byte-equivalent gzip. Terminal assets remain in place.
Rollback points for this feature are backend **154** and Store **21**.

## Disposable Construction backup addon

The administrator pinned Kit `main` at `3ba3d109` and started the
disposable Construction restore drill upgrade from Store Admin. Store Admin
reported **Succeeded**. The tenant serves PRD `d5aaa9b2`. HMLAB build
`build-4d3d82e88707d6cc6367db46fa6ad857` recorded the retained rollback
snapshot `build-4d3d82e88707d6cc6367db46fa6ad857-production.dump`.

Read-only database verification confirmed `mdx_backup_lite` `20.0.1.0.0`
and `initial_database` `20.0.1.3.0` installed, alongside Project Desk and
the existing probe. Five contacts, four users, the probe marker and the
fingerprint of all 58 original database-backed attachments matched the
recorded baseline. The current attachment count is 64. Odoo login returned
HTTP 200. The addon installation was verified. Its backup and restore
functions were outside this check.

## Project Desk rollout

The administrator pinned Construction Kit `c7a0ab8` and attempted Talabat
through Store Admin. Preparation stopped at a conflict in the relocated
`initial_database/__manifest__.py`. The incoming manifest also used the
Project Desk display name as a dependency and a 21.0 version on Odoo 20.
Four catalog animations were replaced with still frames to bring the
compressed archive below 8 MiB, and the stray `.DS_Store` was removed.
The upstream correction is `f75870f` on Kit branch
`codex/project-desk-odoo20`. Its bootstrap is `20.0.1.2.0` and the
dependency is `sdlc_project_task_dashboard`. The tenant promotions preserve
their installed `construction_release_probe` and its dependency.

- Disposable PRD `0bdb6df` passed HMLAB build
  `build-0eeeb2e39182e695d04d4cdb21e0302c` with a retained rollback snapshot.
- Talabat PRD `5f7cb2e` passed HMLAB build
  `build-23716d0b8ffb16bee8a8555afe6635ba` with rollback snapshot
  `build-23716d0b8ffb16bee8a8555afe6635ba-production.dump`.
  Project Desk `20.0.6.0.0` and bootstrap `20.0.1.2.0` are installed,
  two Project Desk menu records exist, and Odoo login returned HTTP 200.
  The PostgreSQL identity, contact and user IDs, and original 70 attachment
  fingerprints match the baseline. Five attachment rows were added.
- عقارى matched its pre-upgrade baseline. The Kit main branch and shared
  package pin were left for the administrator. The Store attempt was
  blocked before promotion, so use the HMLAB PRD build above to verify
  this deployment.

After the administrator reported a stale upgrade offer, the live PRD commits,
successful builds and Kit tree were verified. The catalog now records Kit
revision `f75870f` and the successful build for Talabat and the disposable
tenant. The live Store Admin API reports the shared `c7a0ab8` pin is older
and suppresses Review update for both. To choose the corrected pin directly,
enter `codex/project-desk-odoo20` in SaaS Packages → Branch or commit and
select `f75870f`. The shared pin and عقارى were untouched by reconciliation.

The administrator subsequently pinned `f75870f`. Backend **154** resolves
the single additive Construction bootstrap conflict automatically. A
read-only run on the live backend prepared the pinned release against
Aqary's serving commit `49f60566`, preserving its probe and including Project
Desk. Backend **153** is the rollback point for this change.

The administrator confirmed Aqary in Store Admin on November 13 at 5:38 PM
Cairo time. Store Admin reported **Succeeded** for Kit `f75870f8`, and
Aqary serves PRD `be07db36`. HMLAB build
`build-250bdbb50ec218d13209f3905309c8ec` retained rollback snapshot
`build-250bdbb50ec218d13209f3905309c8ec-production.dump`.
Project Desk `20.0.6.0.0`, bootstrap `20.0.1.2.0`, and the existing probe
are installed. Both Project Desk menu records exist and the login returned
HTTP 200. PostgreSQL identity, contact and user IDs, the probe marker, and
all 69 original database-backed attachment fingerprints match the baseline.
The current attachment count is 74.

The Kit branch cleanup fast-forwarded `main` to the existing pin
`f75870f8` and changed the saved SaaS Packages branch to `main`, preserving
the exact release and Odoo version. The seven old branches were removed.
Five unmerged test tips are retained under `archive/*` tags. Future releases
can be selected from `main`. No tenant upgrade was started by the cleanup.

## SaaS Packages commit picker

Backend **153** and portal UI **46** add an owner-only GitHub commit list
and commit selector in SaaS Packages. The existing branch remains the
source of commit history. The picker shows the short SHA and commit
subject, and expands the selected message and date. Refresh and pagination
are available. Pin and save resolves the selected SHA and verifies the
bootstrap manifest at that revision. The branch remains saved for later
browsing. The existing mapping revision prevents stale writes.

The live Construction `main` list returned six commits, including
`c7a0ab8` (Adjust the intial database version) and `7a8ea77` (Add new project
module). The shared pin stayed at `aa6e299` before and after deployment.
Chrome used the captured live history and a local mock save endpoint to
verify exact selection and save. No live save or tenant promotion was
performed. Previous releases are backend **152** and portal UI **45**.

## Store Admin Construction Kit updates

Store **20** and backend **151** provide the administrator-only Updates tab.
It lists managed Ready Construction subscriptions, their serving Git
revision, the approved Kit pin and the latest update outcome. An administrator
must confirm the exact Odoo hostname. HMLAB processes one Store update at a
time and blocks a new one while a previous update still needs recovery.
It checks the PRD head, runtime, package pin and active work, then merges the
Kit delta into the tenant branch. The standard PRD pipeline runs isolated
checks, takes the snapshot, upgrades the database and automatically restores
the previous code and database if an upgrade or readiness check fails.

The shared pin for new subscriptions stayed at `aa6e299`. The rehearsal used
a catalog override scoped to the disposable tenant only. The first canary
`698b2d9` conflicted with the prior manual probe, so no PRD push occurred.
After verifying the disposable tree exactly matched the previous probe release,
its Kit baseline was recorded. Canary `4781a9d` was then promoted through the
live Store API, and build `build-45c7b0ac268a39b3e6ac23e7260979e7` succeeded
at tenant commit `0b54e61` with a retained rollback snapshot. The probe
upgraded to `20.0.1.0.1`, wrote the expected marker and kept the data
fingerprints. Login returned HTTP 200. A temporary Git preparation error
during the test led to retry handling in backend **151**. Chrome with
sample responses verified the review form, hostname gate and progress display.

Canary `686b06f` deliberately failed after a database write on the disposable
tenant. Build `build-6a722d9b4def6c6b9e68354cf4f10772` took a snapshot,
restored it and reported Rolled back in Store. The serving commit, previous
marker and contact, user and attachment checks matched the successful
canary. The login returned HTTP 200. The temporary pin was cleared. The
disposable PRD branch was reconciled on November 13 with corrective commit
`6085f46`, reverting failed candidate `1187da6` without rewriting history.
Its Git tree exactly matches restored release `0b54e61`. GitHub delivery
`3853826240154755072` received HTTP 202 with the expected build ID. The
initial Kubernetes check missed the record, and submitting the same head
again reused the same build ID. Build
`build-3ba6977beae6350da51a10ce23e3c855` succeeded and retained its rollback
snapshot. The disposable tenant now serves `6085f46` and returns HTTP 200.
The probe version and marker, 5 contacts, 4 users, and 58 attachments
matched the pre-correction checks. Talabat and عقارى matched their
pre-correction serving revisions, database identities and data fingerprints
and both returned HTTP 200. Rollback
points for the feature are backend **149** and Store **19**. Finish any
in-flight promotion before rolling the control plane back.

### Older Construction Kit pins

Backend **152** checks Git ancestry when the tenant has a recorded applied
Kit revision. Only an ahead pin can be offered. Older pins show an explicit
status, and the promotion API rejects them. Divergent or unverified history
requires review. The previous seed-tree comparison remains in place for
tenants without a recorded Kit revision.

The disposable tenant reproduced the false offer with pin `aa6e299` and
applied release `4781a9d`. The live Store returned the older-pin status with
the update action disabled, and a direct promotion request returned HTTP 409.
Chrome verified the message and absence of the Review update button using
sample responses. The disposable, Talabat and عقارى retained their serving
revisions and data checks. All three logins returned HTTP 200. Store remains
**21**. The backend rollback point is **151**.

### Newer Construction Kit pin verification

On November 13, 2026, test release `b40d7da` on Kit branch
`codex/store-newer-pin-check` advanced the disposable tenant's previously
applied release `4781a9d`. The temporary pin was scoped to that tenant.
The live Store marked the update available, and Chrome rendered Review
update and its hostname confirmation using the captured live response.
The live Store accepted the upgrade and HMLAB build
`build-bcdf24a6565dc241d3ddec0be23ff941` succeeded at tenant commit
`46398ea` with its rollback snapshot retained.

The disposable tenant serves probe version `20.0.1.0.2` with the expected
migration marker. Login returned HTTP 200. Five contacts, four users,
58 attachments, and the attachment fingerprint matched the baseline.
The temporary pin was cleared after verification. The shared pin remained
`aa6e299` and the live Store again showed it was older than the installed
release. Talabat and عقارى matched their serving revisions, database
identities and data fingerprints, and both returned HTTP 200.
Backend **152** and Store **21** were used for the drill.

### GitHub delivery and button contrast verification

GitHub's delivery history confirmed the original corrective push reached
HMLAB at 15:45:44 Cairo time and received HTTP 202. The App already pointed
to the active HTTPS webhook endpoint. A fresh empty commit `b60cc1c` on the
disposable PRD branch kept the restored source tree. GitHub delivery
`3853826688481787904` at 15:51:25 Cairo time automatically queued
`build-e85b3e328f776b416f796b6a8bc4f4ea`. HMLAB completed it, retained the
rollback snapshot, and served that exact SHA. Login returned HTTP 200 and
the module, marker, contacts, users and attachment checks matched.
Talabat and عقارى received read-only checks and matched their serving,
database and data baselines. The webhook configuration and backend
revision **151** were preserved.

Store **21** changes outline buttons on light backgrounds to navy text
and keeps the dark header's white labels. Chrome verified Review update
contrast and interaction with sample responses. The live Store served
the corrected CSS. Store **20** is the rollback point for this UI fix.

## Construction Kit upgrade and rollback drill

The [rollout runbook](CONSTRUCTION-KIT-UPGRADES.md) defines how to promote
reviewed Kit changes to existing customer repositories while preserving
their databases. On November 13, 2026, Kit `main` at `aa6e299` matched
the deployed source trees of the disposable tenant, Talabat and عقارى.
The approved package pin was left in place. A simulated release on Kit
branch `codex/construction-update-simulation` at `57e9b29` added the
`construction_release_probe` addon and bumped the installed
`initial_database` manifest to `20.0.1.1.0`, declaring the new addon as a
dependency. The probe writes one configuration marker.

- Disposable Construction: commit `6bc927d` passed build
  `build-8eae5787ab4ed3fb36e38e2916b9f34c`. The probe installed, the
  bootstrap module upgraded, and Odoo returned HTTP 200. Commit `53bf557`
  deliberately failed a migration only on the disposable database after
  committing a marker. Build `build-df2a20706b1638e4cad0882e3d599ff5`
  restored the snapshot and previous code, removed the failed migration's
  marker, and reopened Odoo. All five contacts, four users and 58 attachment
  fingerprints matched the pre-failure checks.
- عقارى: commit `49f6056` passed build
  `build-02a9582824eb61f552c186a9d89fb7ae`.
- Talabat: commit `fc56048` passed build
  `build-6afe3f182eab84c64554503c76f7625c`.

The live promotions ran sequentially with user approval and included only
the successful probe. Both tenants retained their PostgreSQL identities
and contact, user and attachment fingerprints. The probe and bumped
bootstrap versions were installed, rollback snapshots were retained, and
both logins returned HTTP 200.

The first disposable rollback exposed that the no-ACL snapshot did not
restore the CNPG exporter grants for the attachment metrics view. The
grants were repaired on the disposable database. Backend **148** introduced
a rollback grant command that Kubernetes altered in the disposable retest,
leaving the instance in maintenance after the snapshot restore. Backend
**149** uses psql's conditional execution without dollar quoting. The
disposable restore was retried under its existing build lock and reached
`rolled_back` in build `build-3ad5e67e47fbab33d5328bff20f5041f`. The
exporter read 281,816 attachment bytes without a manual grant after the
retry. The corrective commit `8f882ab` removed the failure script and
deployed the same source tree as the successful probe. The disposable
tenant returned HTTP 200 and its data fingerprints matched. Store remains
**19**.

## SaaS subscription usage and performance

Live on November 13, 2026. Store **19** adds the administrator-only Usage
view for each managed HMLAB subscription. The 17 charts cover the last 24
hours and show CPU, memory, database and attachment sizes, volume used and
capacity, pod disk operations and throughput, PostgreSQL transactions and
rollbacks, row writes, cache hits and disk block reads, temporary writes,
deadlocks and recovery conflicts, HTTP responses and active requests,
upstream response time, Odoo application latency (p95), and Odoo log events.
Event charts show rolling 15-minute counts. Missing data appears as no
samples. Stopped tenants can display recent history. Retired subscriptions
show an explicit unavailable state. The Odoo logs tab filters errors and
warnings while keeping traceback continuation lines.

Live Store API verification used restored disposable Construction order
`b7f4a310-fd82-4e1d-a9ab-1aa94cf9c273`. All 17 charts had at least one live
series. The log filter matched seven warning or error entries at verification.
The synthetic customer received HTTP 403, and the retired disposable
subscription returned the retired state. Headless Chrome rendered all 17
charts and verified the log filter with sample data. The frontend build,
repository checks and disposable PostgreSQL integration suite passed.

Backend **146** added tenant-scoped metrics. The live test found a missing
schema permission on the disposable database's attachment metrics view.
The exact exporter role was granted schema usage on that database only,
and the chart began reporting its 281,816 bytes of attachments. Backend
**147** preserves that grant during future HMLAB imports. No customer
database permission changes were made. Talabat and عقارى matched their
read-only database, deployment and backup claim baselines and returned
HTTP 200. Rollback points for the feature are backend **145** and Store
**18**. Keep the disposable exporter grant if retaining the restore drill.

## SaaS subscription backups and Odoo logs

Live on November 13, 2026, at backend **145** and Store **18** from
`codex/saas-admin-backups-logs`. Store Admin → Customers → subscription
provides read-only backup history and up to 500 recent lines from the
subscription’s Production Odoo pod. The log reader redacts session markers.
Retired subscriptions retain access to backup history, including the final
backup ID, size, verification time and checksum. The log view reports that
the retired runtime is gone. The Store shows backup metadata and keeps
archives in private storage.

Live API verification used only the two disposable Construction orders.
The restored tenant was linked to the synthetic Store customer without
sending email. Its backup list included the pre-import safety backup, and
the log API returned 114 lines from its Odoo pod. The retired subscription
listed its verified final backup and returned a retired log status. The
synthetic customer session received 403 on both views for both orders.
The frontend build, repository checks and disposable Store PostgreSQL
integration tests passed. Talabat and عقارى retained their database,
deployment and backup-claim identities, and both login URLs returned 200.

Rollback points are backend **144** and Store **17**. The Helm diff changed
only the portal app and its checksum, plus the Store image. Installed
configuration and Secret references were preserved.

## SaaS subscription retirement

Live on November 13, 2026, at backend **144** and Store **17** from
`codex/saas-subscription-retirement`. The Store digest is pinned in
`store/values-hmlab.yaml`. Store Admin → Customers → subscription → Delete
subscription requires two separate confirmations of the exact Odoo hostname.
Preparation suspends access and waits for Odoo pods to stop before creating
a transaction-consistent SQL ZIP, including PostgreSQL-backed attachments
and sessions. Final ZIPs pass member and CRC checks in the worker. HMLAB
reads the entire stored object and checks its SHA-256, byte count, project,
branch and original CNPG cluster UID. It rechecks the object and the original
database identity before cleanup. An unverified backup leaves the database
intact and the tenant suspended so an administrator can retry. The workflow
currently requires removing any Staging environments first.

Final backups are excluded from the application's automatic pruning. The
Store keeps the retired subscription and displays backup evidence. The
portal keeps an order-bound retirement record. Cleanup removes the runtime,
database, claims, routes and DNS. Private GitHub repositories are retained.
The release does not provide a final-backup purge or a Store download button.
The initial deletion test verified archive integrity and storage readback.
The later [restore drill](#construction-final-backup-restore-drill) also passed.

The live test used only disposable Construction order
`3a94d270-96af-452d-8315-69f74bcb9371`. The Store API rejected a customer
action, incorrect hostname and deletion before verification. The disposable
Odoo login returned 403 while the original CNPG cluster was still present.
The verified backup was
`final-saas-3a94d27096af452d831569f74-07550dfb5b38` (1,760,762 bytes).
After explicit deletion, Store and HMLAB both reported Retired. The exact
cluster, claims, Odoo deployment, backup claim, HTTPRoutes and DNS record were
absent. A full read of the private final archive still matched the original
SHA-256. Talabat and عقارى matched their read-only deployment, database and
backup-claim baselines, and both login URLs returned 200. No lifecycle action
was applied to either customer tenant.

The prior releases were backend **143** and Store **16**. Before any rollback,
check for pending retirement records and finish or explicitly resolve them.
Retain the additive Store job constraint and final backup objects. A Helm
rollback cannot restore a deleted tenant database.

## Construction final backup restore drill

On November 13, 2026, the retained final backup from the deleted Construction
subscription was restored into a fresh managed Construction tenant
`saas-b7f4a310fd824e1da9ab1aa94` at
`https://construction-restore-b7f4.dev.odootec.com/web/login`. It was
provisioned directly through HMLAB with a synthetic identity, no Store order,
and no email. The original RustFS ZIP stayed private and matched the recorded
size and SHA-256 before import.

The normal HMLAB ZIP import first restored the archive into isolated
PostgreSQL and validated Odoo 20 Enterprise addon compatibility. Import
`import-saas-b7f4a310fd824e1-mwey9p7s-c78659` then completed on the disposable
tenant after taking its own safety backup. PostgreSQL matched the archive's
82 installed modules, 5 contacts, 4 users, 1 company, and 58 database-backed
attachments (281,816 bytes). Contact ID, company and attachment fingerprints
matched, and the original synthetic account was present. The restore set the
new Odoo base URL, cleared imported sessions and disabled outbound mail
servers. HMLAB Connect created a fresh authenticated session, Odoo returned
HTTP 200, and the restored company was visible through Odoo.

The restored tenant remains available for inspection. Talabat and عقارى
received read-only checks. Both login URLs returned HTTP 200 and their
database, Odoo deployment and backup claim identities matched the pre-drill
baselines. No Helm rollout was required. Backend **144** and Store **17**
were used.

## Store Admin restore to a new instance

November 14, 2026. The `codex/store-backup-restore` branch adds
**Restore to new instance** under **Store Admin → Customers → subscription →
Backups**. Eligible running backups have tenant-scoped archive metadata.
A retired source requires the verified final backup receipt. The job checks
the archive size and SHA-256, validates Odoo and its addons in isolation,
and restores into a newly provisioned database using the backup's source
revision. It applies current SaaS sizing defaults to the new instance.

The running source continues serving while the second instance is prepared.
A retired source stays retired. The target belongs to the source customer
account and inherits its package, seats and term. In **Ready for admin
review**, the administrator can review module, contact and attachment
counts. Activation requires the exact new hostname and the agreed monthly
USD charge. The new term starts when HMLAB verifies the activated login.
The Store records the amount and displays it in the customer account.
Payment is handled through the existing external billing process. The new
instance uses hosting resources from provisioning onward.

The import resets the base URL and database identity, neutralizes supported
integrations, clears sessions and copied API keys, and disables copied human
logins. The customer account receives separate Odoo administrator credentials
through the existing Store access flow.

Disposable verification passed in two layers. The Store integration suite
used real PostgreSQL and a simulated HMLAB provider for running and retired
sources. It covered same-account ownership, admin authorization, duplicate
submission, rejected foreign backup IDs, withheld URLs before approval, and
the recorded charge. A second rehearsal used the actual import worker,
separate PostgreSQL 18 databases and Odoo 20 with a local object-store
fixture. The synthetic contact and exact attachment bytes survived. Odoo
accepted the new password and rejected the original password and copied
operator. The source kept its API key and database identity. The new instance
had a different identity, no copied API keys and no copied sessions.

### HMLAB rollout and disposable restores

Backend **178** and Store **40** were deployed from source commit `e8dacc4`.
The backend render changed the API and import worker code. The Store render
updated its web and worker image and ran the schema migration hook.
Store image digest
`sha256:7cc25adfd31fe36a96f4559f22da8fe0bbc8fa9017b6c917b8adc7cb4af31d98`.
The previous Helm revisions are backend **177** and Store **39**. The
Store migration adds columns that can remain in place when reverting
the application.

| Disposable source | Verified RustFS archive | New instance | Source revision |
| --- | --- | --- | --- |
| Running isolation C | `backup-saas-1d76ed31cc8e4879a5a-mwgcvlir-263eef` (2,044,772 bytes) | `restore-check-running-1114.dev.odootec.com` | `b7e94baf` |
| Retired isolation B | `final-saas-3ca1702eec1049d880ac0c899-c280174b7e2f` (2,045,031 bytes) | `restore-check-final-1114.dev.odootec.com` | `64e0885c` |

Store Admin rejected an attempt to select B's backup for C with HTTP 409.
The target repositories matched the exact source Git trees. Both targets
were assigned distinct PostgreSQL clusters with separate 2 GiB database
and rollback volumes. Before activation, both HTTP and WebSocket routes
served maintenance and the Store withheld the customer-facing instance URLs.

Both targets reached Ready under their original customer accounts. The
retired-source target reached Ready at 9:34 p.m. and the running-source
target at 9:46 p.m. Cairo time. The original B subscription stayed retired
with its database absent. The original C subscription stayed Ready with
the same PostgreSQL cluster UID. The Store recorded USD 1 per month on
each synthetic test subscription for the activation check. The test used
no payment flow.

Each new instance accepted fresh Odoo credentials and returned only its
source's synthetic contact when queried for both markers. PostgreSQL
contained 101 installed modules and 64 database-backed attachments
totaling 305,407 bytes per instance. Each attachment fingerprint matched
its isolated validation report. Both base URLs matched their target hosts
and copied API keys were absent. Each target received its own daily backup
CronJob after activation.

Validation took about 10 minutes per archive. Database replacement jobs
ran one at a time and each took about 10 to 11 minutes. PostgreSQL WAL
sync waits accounted for much of the time on the disposable volumes.

The two new disposable targets were retired through Store Admin after
HMLAB verified their final backups in RustFS. The target restored from B
has receipt `final-saas-7cf5ddbc9b9c4f68938a8173d-6e70354a505f`
at 9:36 p.m. Cairo time. The target restored from C has receipt
`final-saas-d37ca2a5dda24417baa60ecc2-d07313b6c26a` at 9:47 p.m.
Cairo time. The final backups remain available for restore.

Talabat and عقارى passed HTTPS login-page checks after the drills. Their
Odoo deployment UIDs, generations and revisions, PostgreSQL cluster
UIDs and generations, and rollback claims matched the pre-rollout
snapshot. The Portal and Store health checks returned HTTP 200.

## Store Admin Customers directory

Branch `codex/store-customers-view` opens **Customers** with **Ready**
selected. The status filter applies to the instance links and count on
each row. **All statuses** includes accounts without subscriptions. Search
supports full name, email and company. Each linked instance has a status tag
and opens the corresponding subscription on the customer detail page.

The Store collects an optional full name at signup. Existing accounts
display their email until an administrator uses **Edit full name** on the
customer detail page. The Store schema adds the nullable
`accounts.full_name` column without changing existing values.

The Store integration suite passed against disposable PostgreSQL. A local
Chrome check verified the Ready default, All statuses, the matching count,
Arabic names, mobile layout and direct instance links.

On November 14 at 9:58 p.m. Cairo time, HMLAB Store moved from Helm
revision **40** to **41** using commit `3579f14` and image digest
`sha256:f3ed56d38061694e91d0f5a762277dec5b32f4bceb3932cb0ee3e1e7e008b2d4`.
The rollout retained installed values and ran the pre-upgrade schema hook.
The rendered changes outside the hook were limited to the Store web and
worker images. Revision **40** is the rollback point. The nullable column
can remain after a rollback.

The live Store API returned one Ready instance for disposable isolation C
and two instances under All statuses, including its retired restore. It
saved an Arabic full name, found it through search, and opened the linked
customer and subscription records. The test restored the original blank
name and removed its temporary session. Chrome confirmed the default
filter, name, email, count, and status tags using the exact live frontend
bundle with disposable fixture data.

Store health and both Talabat and عقارى login pages returned HTTP 200.
Their Odoo deployment and PostgreSQL cluster identities and generations,
deployed revisions, and rollback claims matched the pre-rollout snapshot.

## SaaS customer administration

Source branch `codex/saas-admin-lifecycle`, based on `codex/odootec-store`
at `e0e50a5`. Store Admin → Customers searches customer accounts by email or
company (including subscription company names) and shows each subscription’s
request and runtime details. Only a Store administrator can request Suspend
or Resume. The customer can still sign in to the Store and see the subscription
status. During suspension the tenant login and WebSocket routes return HTTP
403 and Odoo is stopped. PostgreSQL, the tenant hostname, and backup resources
are preserved. Resume restores the replica count and reopens the routes after
Odoo is ready. A subscription past its expiry remains closed until renewed.
Generic HMLAB project deletion returns HTTP 409 for SaaS-linked projects.
Permanent retirement is a separate pending workflow.

The Store frontend built and the Store integration suite passed against fresh
disposable PostgreSQL databases. Portal tests exercised the deletion guard,
the suspended and expired routes, and restoration of both Odoo routes and the
previous replica count. A Helm render against the installed values changed
only the reviewed portal code and the new suspended-page resources.

HMLAB backend **143** and Store **16** deployed on November 13, 2026.
Backend values matched revision **142**, and only Store web and worker
images changed in the rendered workload diff from revision **15**. The Store
digest is pinned in `store/values-hmlab.yaml`. Before a coordinated rollback
to Store **15** and backend **142**, resume any manually suspended tenants and
verify that their login and WebSocket routes no longer target
`subscription-suspended`.

Live verification used only the disposable Construction order
`3a94d270-96af-452d-8315-69f74bcb9371` at
`lifecycle-smoke-3a94d270.dev.odootec.com`. The synthetic Store account and order
were linked without queuing email. The Store admin Customers list and detail
APIs found the customer and subscription. The customer could read its status
and received 403 on an admin action. HMLAB rejected generic project deletion
with 409. Suspend returned 403 with the suspended page at both `/web/login`
and `/websocket`, then the Odoo workload reached zero replicas. Resume restored
HTTP 200. The CNPG cluster UID and primary, backup claim UID, Odoo deployment
UID and revision `f2ad5ab`, and PostgreSQL's fingerprint of 82 installed modules
matched their baselines. Talabat and عقارى received only read-only checks,
returned HTTPS 200, and matched their deployment and database baselines.

The disposable tenant and synthetic Store record remain available for signed-in
browser acceptance. The live verification exercised the Store APIs and public
Odoo routes. Repository checks and Store PostgreSQL integration tests passed.

## SaaS login addresses and Talabat cutover

Talabat's canonical Odoo address is `https://talabt.dev.odootec.com/web/login`.
The managed project identifier, repository, PRD revision `7218320`, CNPG
cluster UID, and database primary were preserved. The scheduled November 13
RustFS backup ZIP returned HTTP 200 and its size matched its metadata.
The cutover updated the Odoo base URL, Connect hostname, Odoo and WebSocket
routes, project catalog and the exact Ready Store order. Signed-in Chrome
verified the SaaS Subscriptions link and Connect into Odoo. The new login
returned 200 after removal of the old DNS record and routes. A request using
the old address returned 404 while DNS was still cached.

Backend `platform-setup` **142** deployed with the same installed values.
Helm lint, manifest comparison, rollout and mounted source hashes passed.
The additive `scripts/saas-project-hosts.psql` index is live in `platform-db`.
The provider's availability endpoint was checked with a used name, a
reserved name, invalid Unicode, and an available name. Its live status
response returns Talabat's new URL.

Store signup and subscription requests can choose a separate Latin address
while preserving Arabic company names. The availability check reads Store
reservations, HMLAB project and route records, and DNS. Approval checks again
and reserves the address in PostgreSQL. Store integration tests against
disposable PostgreSQL and the frontend build passed. The subscription form
accepts a separate company name so an existing account can request another
tenant without renaming its other subscriptions.
The built signup page was also exercised in Chrome against a local Store
with simulated provider responses. It preserved `عقارى` in the company
field and showed both the unavailable and available button results. The
live HMLAB provider independently confirmed `aqary` was available.

Store **15** went live on November 13 at 13:38 Cairo time. The amd64 image
digest is pinned in `store/values-hmlab.yaml`. It was published using the
existing HMLAB registry publisher Secret. Helm lint and the rendered diff
passed, the additive schema job ran, and the web and worker rolled out
with the existing settings and Secret references. Store **14** is the
previous release. Coordinate any signup rollback with backend **141**.

The live signup form preserved `عقارى` in the company field. The address
button accepted a free test label and rejected `aqary` after the authorized
Construction order reserved it. Store approval queued order
`ff65dbe7-d739-43a3-a8c0-9ae46e6a8867` for the existing customer account,
with one user and a one-month pilot term. The account name and Talabat
order were preserved.
The Store marked **عقارى** Ready at `https://aqary.dev.odootec.com/web/login`
and recorded the access email as sent. The separate CNPG cluster
`saas-ff65dbe7d73943a3a8c09ae46-db` is healthy. The isolated checks, backup
and install jobs passed, PostgreSQL lists `initial_database` and
`base_account_budget` as installed, and the public login returned HTTPS 200.

## Repository-root Odoo addons

The shared build runner now discovers top-level addon directories by their
`__manifest__.py` and accepts the existing `addons/<module>/` layout. Both
layouts use the same extraction and validation rules and runtime mount. A
module spread across both locations fails validation. Regular HMLAB projects
and managed SaaS tenants use this runner. Package mapping accepts the bootstrap
manifest at either location and still pins the selected GitHub commit.

Live on 2026-11-13 at 12:48 Cairo time, `platform-setup` revision **141**
from source `ee66b1c`. Helm lint and the rendered manifest comparison passed.
The app ConfigMap changed only `github.mjs` and `build-runner.py`, and the
Deployment's app checksum triggered the rollout. Installed Helm values
matched revision **140**, including the GitHub App installation. The running
pod's two files matched the committed source. Revision **140** is the rollback
point. Review root-addon builds and new package pins before any rollback.

- Regular project `hmlab-root-addon-check` (Odoo 20 Community): commit
  `1afae6d` installed both root addons in an isolated Development build.
  `STG-root-addons` deployed the same commit successfully. Both manifests
  were present in the running Odoo pod and HTTPS login returned 200. Normal
  branch cleanup removed the disposable Staging environment after the test.
- Existing Talabat managed tenant: Development commit `758f908` installed
  `hmlab_root_probe` from the root alongside the existing nested
  `base_account_budget` and `initial_database`. The isolated build passed.
  The temporary branch was removed. Talabat PRD stayed at `7218320`, Ready
  with HTTPS 200. The signed-in workspace opened from **SaaS Subscriptions →
  Open workspace**. The signed-in regular test workspace also opened.
- Fresh SaaS: the unused Fund mapping accepted source commit `1afae6d`
  with root `initial_database`. The managed provider reserved a synthetic
  order without sending email. After the disposable Staging cleanup freed
  worker capacity, tenant `saas-f325cdbeef7a47d9849566253` built seeded
  commit `38c04f2` and reached Ready. PostgreSQL reported both
  `initial_database` and `hmlab_root_probe` as installed, both manifests
  were mounted, and HTTPS login returned 200. The Fund mapping was returned
  to unlinked. The Construction mapping was left in place.

On 2026-11-13, the two disposable projects, `hmlab-root-addon-check` and
`saas-f325cdbeef7a47d9849566253`, were removed using HMLAB project cleanup.
Both catalog entries, Odoo deployments, PostgreSQL clusters, claims, jobs,
routes, and Connect Secrets were verified absent. Their private GitHub
repositories were retained. The managed smoke tenant had no live Store order.
Talabat kept the same Odoo deployment and PostgreSQL cluster identities,
remained Ready at `7218320`, and returned HTTPS 200. The Construction package
pin remained `aa6e299` and the Fund mapping remained unlinked.

## Customer instance monitoring

On 2026-11-13 the customer Monitoring tab went live at Store revision 13 and
platform backend revision 140. It uses the selected managed subscription’s
Production environment. Availability uses available Odoo replicas sampled
every five minutes. Below 95% coverage the tab shows observed availability
and the sampled share of the 24-hour window.

The authenticated Store-to-HMLAB request returned all five Talabat charts.
Talabat was operational with 100% observed readiness and approximately 29%
coverage at verification. The Store integration tests verified that customer
metrics are filtered and that another account cannot read the subscription.
Rollback points are Store revision 12 and platform backend revision 139.

Store revision 14 aligns the vertical scale labels with the gridlines, labels
the latest readings and shades the period before the first sample. Chrome
rendered all five cards at desktop and phone widths using sample metrics.
Store revision 13 is the rollback point for the chart layout update.
On 2026-11-13, a read-only control-plane check confirmed Store revision 14
deployed, with platform backend 140 and portal UI 45. The Store chart source
`725e127` was confirmed on GitHub's `codex/odootec-store` branch.

## Overnight verification for the replacement Talabat tenant

On 2026-11-12 at about 21:26 UTC, Kubernetes API readiness and all three
nodes passed with no node pressure. All 14 CloudNativePG clusters reported
healthy. The platform and Store databases each had two Ready instances.
Replacement Talabat PRD had one Ready Odoo pod and one Ready PostgreSQL
instance, both with zero restarts. Its Odoo and WebSocket routes were accepted.
The earlier rehearsal Staging was retired. The portal, Store and Talabat PRD
returned HTTP 200 over verified HTTPS. No pods were Pending or Unknown.
The latest recorded container restart was the Store PostgreSQL replica at
18:16:15 UTC. Worker root and image filesystems had 166.9 and 159.9 GiB free.
Ten 10 GiB PVs were Available across storage classes and one was Released.
The Kubernetes Metrics API was unavailable for `kubectl top`.

The active Talabat PRD CronJob runs at 01:00 UTC. On 2026-11-13, the
01:00 UTC run (03:00 Cairo) created Job
`saas-786e8cecf4254b169051a3f96-daily-29908860` in `hmlab-projects`.
The Job's owner is the active CronJob, its scheduled timestamp matches, and
Kubernetes reports one success. Compare the RustFS ZIP object size with
its matching metadata to finish verifying the scheduled artifact. The
separate manual rehearsal ZIP's 5,700,611-byte size matched its metadata.

Source `ee64b31` passed 129 repository JavaScript tests and 41 Python tests.
The two optional PostgreSQL tests passed separately in a disposable database.
The React portal type check, build and all 71 tests passed, including branch,
backup and collaborator coverage. The Store build and all three tests passed
using disposable PostgreSQL, mocked provisioning and captured email. No live
subscription, mail, route or workload was changed in this verification.

## SaaS subscription list recovery

On 2026-11-12, the Store report returned both Talabat orders successfully.
The portal returned HTTP 503 because the retired order had no automatic
workspace link and the catalog lacked the optional legacy bindings table.
The catalog client masks the PostgreSQL error code the fallback expects.
Applied `scripts/saas-subscription-projects.psql` to the live `platform`
database. The additive migration created the table and granted the portal
catalog role SELECT access. Apply this migration when bringing up SaaS
reporting on another cluster.

The live list, search and new order detail returned HTTP 200. In signed-in
Chrome the newer Talabat card showed Ready, and its Open link loaded PRD in
the managed project. The Store status of the earlier order
(`c648553f-6b98-4cc4-a028-5c02fb9d0a1e`) was changed to `retired` after
verifying that its deployment and routes were gone. Chrome then showed one
Ready Talabat card. The original order remains in Store history. The schema
change is live, and the Store's capitalized Retired label is in local source.
The Store flow tests with disposable PostgreSQL and the frontend build passed.

## Construction Kit repository cutover

The Construction Kit repository's default branch, `main`, contains the former
`PRD` history and the `initial_database` addon at commit `aa6e299`. The source
repository's `PRD` branch and the legacy project `construction-saas-ket` are gone.
On 2026-11-12, the live Construction package was linked to this commit and the
20.0 Enterprise runtime after the additive catalog migration and Helm rollouts:
`platform-setup` 139, `platform-ui-preview` 45, and `odootec-store` 11.

A new Talabat request (`786e8cec-f425-4b16-9051-a3f960249008`) reached Ready
in 246 seconds. The independent production database installed both
`initial_database` and `base_account_budget`. HTTPS and tenant authentication
passed, and the Store marked the access email sent. See the
[live instance](https://saas-786e8cecf4254b169051a3f96.dev.odootec.com/web/login).

The old customer-facing Talabat pilot was retired after verification. Its
retained local PV `hmlab-project-local-w01-14` is Released; scrub it through the
storage lifecycle before any reuse. The old Store order is recorded as retired.

After the operator deleted the separate `talabat` rehearsal project, the
rehearsal and its Staging environment were absent from the project catalog and
Kubernetes. The replacement order's workspace
`saas-786e8cecf4254b169051a3f96` remained Ready. The Odoo login returned HTTP
200, its PostgreSQL instance was Ready, and both addons were still installed.
The Construction package still pointed to the pinned GitHub revision.

## Store dashboard design

The customer workspace (`/account`) has My subscription and Instance health
screens. It shows the selected plan, request progress, Odoo access and the
available monitoring, backup timestamp and logs. CPU and memory charts,
backup size and retention await Store API fields. The administrator workspace
(`/admin`) has a searchable queue and a dedicated review screen. It shows
recorded provisioning milestones, duration and access email status.

The Store production build passed. Chrome verified the four screens at 1366
and 390 pixels with a local Talabat-style fixture. Checks covered keyboard
navigation, empty and loading states, denied admin access, provisioning
failure, log filtering and approval of the selected request only. Review
screenshots are in the ignored local `artifacts/store-dashboard-review/` folder.
Repository checks passed with 128 JavaScript and 41 Python tests. Two tests
were skipped and local Helm was unavailable. The React portal type check,
build and all 71 tests passed. The Store’s three integration tests use separate
disposable local PostgreSQL databases and mock provisioning and email.

On 2026-11-13, the dashboard redesign went live at Store Helm revision 12.
Both web and worker deployments were Ready. The homepage, customer and admin
routes served the new React assets over HTTPS, and the protected APIs rejected
anonymous requests. All three Store integration tests passed before rollout.
The live signed-in check with Talabat and the Store administrator is pending.
Revision 11 is the rollback point. The upgrade reused the installed values and
kept schema initialization disabled.
See the [Store release and rollback checklist](../store/README.md#dashboard-release-and-rollback-checklist).

## HMLAB read-only health check

On 2026-11-12 at approximately 20:10 UTC, the control plane and both workers
were Ready. All 17 CloudNativePG clusters reported healthy. The platform and
Store databases each had two ready instances. Talabat’s managed PRD, managed
Staging, and customer-facing pilot each had one ready PostgreSQL instance.
The most recent restart on the current pods was the Store replica at 18:16 UTC,
reported as Completed. The current managed Talabat pods showed zero restarts.

Kubernetes reported six Available 10 GiB project PVs and 32 Bound PVs across
the cluster. Kubelet reported 166.6 GiB and 159.7 GiB free on the worker root
and image filesystems. The direct worker SSH host keys differed from the saved
keys. Dedicated mount free space was not checked over SSH. The portal, Store,
managed Talabat PRD, managed Staging, and the original customer-facing pilot
each returned HTTP 200 with successful TLS verification from the LAN.

## Talabat backup and restore evidence

The most recent verified restore recorded in this handover used the online
pilot dump described in the migration rehearsal below. Its SHA-256 manifest
verified. The restored PRD and Staging matched the pilot's contact fingerprints
and all 46 checked non-asset attachment fingerprints. That recovery point is
the rehearsal export. A final write-frozen backup and isolated restore remain
part of the cutover procedure.

The managed PRD backup job `talabat-production-rehearsal-backup` completed at
19:22:04 UTC on 2026-11-12. It is annotated as manual and owned by
`talabat-daily`, which explains the matching CronJob last-success time. The
CronJob's last-schedule field was empty. The first scheduled artifact and an
isolated restore from the managed PRD RustFS backup remain unverified.

## Talabat production rehearsal

On 2026-11-12, the managed `talabat` PRD rehearsal completed a fresh backup
using the existing daily backup job template. The Odoo neutralization flag
was then cleared only in the managed PRD database. Odoo 20 loaded Budget
Management, a synthetic contact create/read/rollback passed, and both the
managed internal login page and the customer-facing pilot login returned HTTP
200. The customer address still serves the original pilot database.

The follow-up trial test confirmed that Odoo also activates the
`web.neutralize_banner` view. Deactivating the view in the managed PRD removed
the banner from the authenticated `/odoo` response. One-click Connect returned
HTTP 303, the authenticated workspace returned HTTP 200, and both Enterprise
and Budget Management were installed.

A temporary due Odoo scheduled action generated one email. Odoo marked it
sent and the local SMTP capture verified the recipient and subject. Cleanup
removed the action, email and SMTP server. The rehearsal uses the current
trial. Production SMTP delivery, Enterprise registration after the trial, and
the customer hostname cutover remain outside the verified rehearsal.

Browser verification initially timed out because the rehearsal NetworkPolicies
blocked Envoy ingress. Restored ingress from the HMLAB Envoy proxy on TCP 8069
and 8072 to the managed PRD and Staging pods. Chrome verified that each Connect
button opens the signed-in Odoo home on its own hostname, and Staging still
shows Odoo's neutralization banner. Standard provisioning already creates the
gateway ingress rule for new managed SaaS projects and Staging branches.
The live repairs were limited to the two Talabat NetworkPolicies. The policies
allow ingress from the HMLAB Envoy proxy pods on the existing routes.

## Talabat workspace listing

Portal release **138** and React release **44** classify the existing `talabat`
workspace under **SaaS Subscriptions** through a catalog-only link to its Ready
Store order. The administrator's **Open** action opens the full managed
workspace; **Open Odoo** uses the existing pilot URL. No workload, route, Store
order or customer data was changed. The Construction template stays in the
normal Projects list. See `scripts/link-saas-workspace.psql` and the
[managed provisioning runbook](MANAGED-SAAS-PROVISIONING.md) for the binding.


## Managed provisioning from SaaS approvals

Construction approvals now use the standard HMLAB project lifecycle. Store
approval pins the package release, then its worker uses the order UUID to
reserve and link a single private managed project. The legacy provider remains
configured for orders that were already using it. See
[managed provisioning](MANAGED-SAAS-PROVISIONING.md) for release registration
and verification.

HMLAB portal release **135**, React release **43** and Store release **10**
are live. The Store web and worker rollouts passed, and the live Store resolves
Construction through the managed provider. Property and Fund are not enabled
for provisioning. The registered Construction release uses the existing approved template, PRD commit
`1aa733180ded1a21e6402de98dac66526ce157a0`, pinned Odoo 20 Enterprise image,
and the verified immutable seed shards. The template's deployment and commit
were unchanged. Talabat's existing pilot and managed rehearsal were preserved.

Disposable smoke order `e8856d72-b4e4-40f2-86f1-dbd185a0a434` used a separate
local Store database and the real HMLAB provider. Its project
`saas-e8856d72b4e440f286f1dbd18` reached Ready in **126 seconds**; the catalog
link, HTTPS login, locally captured ready message and Odoo authentication with
customer credentials passed. A run of its Production backup job completed.
The disposable managed project remains available through its workspace deep
link; the synthetic order does not appear in the live Store. No mail was sent
by the smoke test.

## Talabat managed project migration rehearsal

The approved migration creates a standard Odoo 20 Enterprise project alongside
Talabat's serving pilot, then validates a restore and isolated Staging fork
before the hostname is handed over. The approved source revision is
`1aa733180ded1a21e6402de98dac66526ce157a0` in the private
`heshammostafa77/construction-saas-kit` repository. The pilot and template both
use the pinned platform image in the pilot checkpoint below.

On 2026-11-12, standard Create Project rejected `talabat` at CPU admission.
There was no managed Deployment or PostgreSQL Cluster. Kubernetes reported
815m and 1,180m unreserved on the two 4-vCPU workers against a 1,500m
Production requirement on one eligible worker. Twelve local PVs were Available.
Both Kubernetes workers now have 6 vCPUs (Proxmox VMs 202 and 203). The host
has 16 logical CPUs and 16 assigned vCPUs across its four running VMs. Both
workers picked up the new count after sequential graceful shutdowns and are
Ready and schedulable. After recovery, `k8s-w01` had 2,815m CPU unreserved and
`k8s-w02` had 3,180m. All 14 PostgreSQL clusters were healthy and the portal,
Store, and Talabat login returned HTTP 200 through the gateway. Recheck full
admission, including current memory and storage metrics, when retrying project
creation.

The local portal change adds an operator-managed binding from Store order ID
to immutable project UID. Apply `scripts/saas-subscription-projects.psql` before
deploying the portal changes. The app has SELECT access only. It exposes the
managed project link to the platform owner when the Store order is Ready and
its HTTPS hostname matches the provisioned project's canonical hostname.
Projects linked as SaaS package templates are excluded. Existing SaaS viewers
retain access to the subscription report.

An online rehearsal dump of Talabat's pilot PostgreSQL database is available
under `~/talabat-rehearsal.8VCieMSy/` on `k8s-cp01`. It is 8,691,390 bytes,
its archive listing includes `ir_attachment` data, and its SHA-256 manifest
verified. The portal created the managed `talabat` project, and the private
tenant repository was seeded at `f9309b32128bc7739087ed83a1e766a520d3b5ce`
with the approved template tree. Isolated validation reported 5 contacts,
81 installed modules and 57 attachments. The PRD import completed after a
safety backup, and `STG-rehearsal` was forked from the restored PRD and reached
Ready. Contact fingerprints and all 46 non-asset PostgreSQL attachment payload
fingerprints matched across the live pilot, managed PRD and Staging. The Budget
Management addon is installed in all three. Staging has the Odoo neutralization
flag, no active real SMTP server, and egress restricted to PostgreSQL and DNS.
Both managed environments initially had public Gateway ingress removed during
rehearsal. Ingress was later restored at their rehearsal hostnames for browser
verification.
The live pilot still serves the customer. The managed PRD daily backup schedule
is enabled at 01:00 UTC, and the first scheduled run remains unverified.
Talabat's existing order still uses the legacy provider. New eligible
Construction approvals use the managed provisioning flow documented above.

The pilot hostname's label is longer than the regular project rename form
accepts. The cutover must transfer that exact hostname to the managed routes
and update the catalog and Connect host together. Verify route and deployment
UIDs before touching either. Quiesce pilot writes before taking the final
backup. Keep the old database for rollback, and record how any writes accepted
after the switch would be preserved. Insert the Store order to project binding
after verifying the final HTTPS route, access and data. Any later pilot cleanup
must preserve the Store subscription's existing credential retrieval path.
See the [Talabat cutover and rollback checklist](TALABAT-CUTOVER-CHECKLIST.md)
for the preflight, maintenance sequence and operator decisions.

## SaaS subscriptions in HMLAB

The **SaaS Subscriptions** menu is separate from the Projects catalog and SaaS
Packages settings. Portal backend revision **134**, UI revision **41**, and
Store revision **9** provide the live view. The report reads approved orders
in Provisioning, Ready, or Needs attention from the Store. Talabat is already
included and keeps its original instance. Pending and declined requests are
managed in the Store admin page. The SaaS list uses the Projects card grid
with wider cards for the existing subscription fields and an Odoo login
link on Ready cards. Search matches customer or solution across all pages.
The list and workspace update automatically while visible and on window focus.
The card's **Open** link enters a full-width Production workspace with a
bookmarkable History, Status, and Subscription view. History uses Store
approval and provisioning timestamps. Connect opens the instance login.
Ready tenant PRD workspaces expose Shell, Monitor, and auto-refreshing Odoo
Logs to the platform administrator. The portal verifies the Ready Store order
and matches its immutable ID to the dedicated tenant deployment in
`saasRuntimeNamespace`. The Helm role is scoped to that namespace, with
`pods/exec` enabled separately by `saasRuntimeShell`. Viewers keep read-only
subscription access. The portal refuses to resolve the Construction Kit
template as a subscription. The rollout verified Talabat log data, CPU, memory,
disk I/O, volume metrics, shell command prerequisites, and anonymous access
denial. The template Deployment and PostgreSQL Cluster retained their UIDs and
generations. The authenticated browser terminal still needs a click-through check.

SaaS staging, branch builds/promotion and backup operations still need tenant
lifecycle integration. Tenant provisioning currently creates a dedicated
Production deployment and database from a seed, without a tenant Git
repository. Implement tenant-scoped branch and database ownership before
enabling those actions. Keep the Construction Kit repository, Production
database and deployment dedicated to the template.

The platform administrator can grant or revoke read-only report access by
GitHub username. Grants bind verified GitHub account IDs and are checked on
every report request. A user with only this grant can sign in to the report
without being a project collaborator. The initial live viewer list is empty.
The report includes company, plan, status, approval and ready timestamps,
and the instance login URL. Odoo credentials remain in the Store access flow.

For deployment, run `scripts/saas-subscription-viewers.psql` against the
platform catalog. Configure the same dedicated reporting token through
the `saas-store-report` Secret in the portal and Store namespaces, using key
`token`. Use the chart values for the Store report origin and Secret names.
The portal backend verified that the Store reports Talabat as Ready.

## First build for new Odoo projects

Portal backend revision **130** accepts Kubernetes Deployment specs that omit
`volumes` and `volumeMounts` when all platform modules are bundled in the Odoo
image. The shared build worker handles those fields during isolated checks,
the upgrade job, and preparation of the Production deployment. The original
`construction-saas-ket` PRD build at `a44708e8` failed before its checks on this
case. The retry of the same commit passed isolated checks, took a rollback
snapshot, and completed the Production upgrade. The Deployment has one ready
replica and the public Odoo login page returned HTTP 200.

## OdooTec SaaS Store pilot

Public preview went live on 2026-11-12 at `https://store.dev.odootec.com` with
Helm revision **1** in namespace `odootec-store`. The `https-dev` listener
accepts this namespace and uses the existing wildcard certificate. The pinned
image is in [the HMLAB values file](../store/values-hmlab.yaml). The web and
worker deployments are separate from the unchanged portal releases.

The store's CloudNativePG cluster has two healthy instances, one on each
worker, with separate 5 GiB retained local volume claims. The live health
endpoint reached PostgreSQL after the Helm schema job. Browser verification
covered the artwork and the subscription preview message. The integration
test exercised the complete workflow using disposable PostgreSQL, a mock
HMLAB API, and captured email delivery.

The **SaaS Packages** page is live under **Projects → Settings** in backend
revision **129** and UI revision **35**. The platform owner can link each
package to a provisioned project. The additive PostgreSQL migration created
`portal_catalog.saas_package_projects`. Mappings use project UUIDs and are
removed when their source project is deleted. The mappings start empty.
The store approval code now resolves a mapping on demand and saves the
source UUID with the request.

Store revision **3** opens request intake with the pilot banner, after
verifying the administrator account exists. A live Construction Kit request
from a disposable account stayed in manual review with no instance or
provisioning job; the customer could not delete it. The administrator can
delete it in the store. Integration tests used disposable PostgreSQL and a
mock provider. The Construction Kit mapping points to
`construction-saas-ket` on PRD. Commit `1aa733180ded1a21e6402de98dac66526ce157a0`
moved the pilot addon into `addons/base_account_budget/`. HMLAB deployed build
`build-7bbeb838c23ab7951ca8a4d50bf10dc0` and the administrator installed it.

The verified pilot seed is at
`/home/ubuntu/construction-kit-template.PjMtZy/odoo.dump` on `k8s-cp01`.
Its SHA-256 is `f48c5db2a310b3bfae3ccddaf244d2377a6110d321bde2f747b63eb6f172ef33`.
The Odoo image digest is
`sha256:1004c6dce084ccb4c79f4421cbb66f32bb7c3bc4d98de4d1ccebd220a0aadd1a`.
An isolated Odoo process loaded the Budget Management models from the
sanitized copy. Restoring the exported dump into a second scratch database
verified the installed addon, 54 retained attachments, and the absence of
inherited passwords, API keys, passkeys, sessions, scheduled jobs and
outgoing mail. Restore future tenants with new credentials and identifiers.

Helm rolled back the first portal attempt because the Mac tar archive had
included AppleDouble files that matched the immutable module ConfigMap glob.
The corrected archive excluded the metadata files. Before the successful
upgrade, the rendered diff showed only the portal application ConfigMap and
Deployment changes. Use `COPYFILE_DISABLE=1` or macOS tar `--disable-copyfile`
when packaging the charts on macOS and compare the rendered immutable
ConfigMaps with the installed release.

Store revision **4** configures the worker to use Google Workspace SMTP relay
as `OdooTec SaaS <saas@odootec.com>` through the `odootec-store-smtp` Secret.
Google accepted the sender and recipient over STARTTLS from the current worker.
The probe stopped before message submission. The disposable smoke-test
receipt job was removed before enabling SMTP. The store administrator
confirmed receipt of the reset email. Verify SMTP egress from the second
Kubernetes worker before customer launch.

The Construction Kit pilot API is deployed in `odootec-construction-pilot`
at `https://provisioner.dev.odootec.com`. It uses namespaced Kubernetes
permissions, bearer authentication, separate slots for the rehearsal and
the designated live test order, and
the pinned Construction Kit release and verified seed. The test used the
actual store handlers and worker with a disposable PostgreSQL database.
Order `54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5` reached Ready after the
Odoo 20 bootstrap fix. The tenant URL is
`https://kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5.dev.odootec.com/web/login`.
Fresh tenant authentication and a Budget Management query succeeded.
Unauthenticated API access and cross-account order details were denied.
Retrying the order reused the tenant. Receipt and ready emails were
captured in the test process. The test tenant remains available for review.

Store revision **5** connects the public store to the pilot API for one
designated Construction Kit order. Both store deployments rolled out, and
the live web deployment resolved the pinned Construction Kit source.
Signup and request intake remain open. Only the designated test order
can be approved for provisioning. Administrators can decline or delete
unprovisioned requests. The ready email contains a 24-hour access link;
revealing the initial credentials requires the matching store login.

The live customer submitted the talabat request and approved it as store
administrator. The Odoo instance reached Ready in 98 seconds. The worker
completed the receipt and ready email jobs without errors. Store revision
**6** keeps the reviewed request selected and shows provisioning activity,
elapsed or completed duration, and access email status.

**Next action:** confirm receipt in the customer's inbox and complete the
live Odoo login using the emailed access link and the customer's own store
session. Before broader rollout, replace the pilot slot with general catalog
and release lookup and configure off-cluster store database backup.
See the [store runbook](../store/README.md).

Date: 2026-11-12. For platform module verification, fast-forward pull
`codex/platform-odoo-modules` before continuing.

## Portal PostgreSQL catalog migration

Live on 2026-11-12 at `portal.dev.odootec.com`. Helm backend revision
**126** uses `hmlab-platform/platform-db` as the source of truth for the
project catalog and subscription activation registry. The frontend remains
at revision **34**. The upgrade reused the installed values and preserved
the GitHub installation ID. Use `values-hmlab-catalog.yaml` for the pinned
portal image and references to the catalog login and PostgreSQL CA.
CloudNativePG manages the restricted `portal_catalog_app` login.

The active `portal_catalog.records` table holds projects, subscriptions,
collaborators, staging branches, branch cleanup state, and per-project
SFTP settings. Kubernetes still owns workloads, static pilot ConfigMaps,
registered SFTP public keys, build and import artifacts, and backup jobs.
The pre-cutover project and activation ConfigMaps remain as a frozen
snapshot. Do not use their old maintenance scripts to edit live catalog
records. Odoo project Deployment UIDs and generations matched before and
after the cutover.

- Restored physical RustFS backup `20261112T103437` into a fresh
  CloudNativePG cluster with a dedicated volume. All six shadow catalog
  records matched the source by SHA-256. A published-image portal rehearsal
  connected over TLS, exercised subscription claims and stale edits, and
  recovered its writes after a restart. Removed the rehearsal and its
  dedicated restore resources after verification.
- During the cutover, stopped the ConfigMap-backed portal, refreshed its
  shadow copy, and initialized the active schema. All fields and source
  identities matched for **5 projects and 24 activation-code entries**.
  Authenticated project, collaborator, subscription and SFTP views matched
  their pre-cutover snapshot, and public HTTPS returned 200.
- The first backup of the active catalog completed through Barman Cloud
  and RustFS as `platform-db-catalog-live-20261112` (backup ID
  `20261112T110052`). The existing scheduled backups continue.

Use a PostgreSQL-aware portal release with catalog mode enabled for future
application rollbacks. Helm revision 125 reads the frozen ConfigMaps and
would miss writes made after the switch. Reverting to ConfigMaps requires
a separate, tested reverse migration while catalog writers are stopped.
For a disaster recovery rehearsal, the latest active-catalog backup is
the starting point for restoring `portal_catalog.records`.

## Platform Odoo modules

Private source repository: `heshammostafa77/hmlab-odoo-modules`, initial
revision `e150c92f5e06`. It contains the shared session, attachment, and
Connect addon, with a variant for Odoo 18/19 and another for Odoo 20.
Both use the technical module name `hmlab_shared_state`. The Dockerfile
bundles the selected variant into `/opt/hmlab/addons`. The chart retains
the existing ConfigMap variants for older deployments.

Portal branch `codex/platform-odoo-modules` removes the starter addon
requirement from the build-worker path. A GitHub-initialized repository
with zero custom addons runs through the normal build and initial database
setup. Existing repositories use their PRD commit, and standard production
builds keep new customer addons available for explicit installation. The
legacy probe deployment path remains available for installations that
operate with the build worker disabled. The new modules repository is ineligible for deployment and is disabled
in the customer project picker.

An administrator can register a digest-pinned runtime with
`platformModulesInImage: true` in `github.provisioning.odooReleases`.
For Community, set the ID to `20-community` to replace the catalog default.
Use the existing `hmlab-registry-pull` reference for private runtime images.
The portal selects the bundled module path and requires Connect ticket v2.
A new Staging fork inherits the running Production image and platform addons
source rather than adopting a later catalog default.

Local validation passed the real Odoo 20 Community build runner with a
README-only archive and with one customer addon, each against a disposable
UTF-8 PostgreSQL 18.6 database. Both installed `hmlab_shared_state` and set
`ir_attachment.location=db`. The second build listed its custom addon as
available for installation. Both also accepted a valid Connect ticket,
rejected its replay, and persisted the authenticated session in PostgreSQL.
Repository and React UI checks passed. The backend and React UI deployment
bundles passed local Helm lint.

Live on 2026-11-12 at `https://portal.dev.odootec.com` with backend
Helm revision **125** and React UI revision **34**. Both server dry runs
passed. The upgrades reused the installed values. Use
`values-hmlab-platform-modules.yaml` for the four digest-pinned runtime
overrides. Job `odoo-module-publish-e150c92f5e06-v3` completed and the four
`odoo-module-verify-*` jobs initialized fresh PostgreSQL databases using the
matching Odoo release, installed `hmlab_shared_state`, and verified database
attachment storage. Existing project Deployment UIDs and generations were
unchanged during the upgrade. The existing `hmlab-ee20-verify` was Ready and
its HTTPS Connect flow established an authenticated Odoo session.

Production capacity admission blocked both Create Project test requests
before Kubernetes provisioning. The README-only path also stopped before
repository creation. At the check, workers had 715m and 680m of CPU
unreserved. The Production admission policy requires 1,500m free on one worker.
The private `hmlab-modules-addon-test` repository is a fixture for the
existing-repository test and contains `addons/customer_smoke` at `d915ddb`.

Next action: once an eligible worker has sufficient CPU headroom, deploy the
README-only Community 20 project and the existing-repository Enterprise 19
fixture through Create Project. Verify both reach Ready, Connect persists
sessions in PostgreSQL, and the customer addon is available for manual
installation. Keep the existing project runtimes on their current images.
The Helm revisions before the rollout were backend 124 and UI 33.

## Odoo PostgreSQL failover pilot

On 2026-11-12, tested one Odoo pod with two CloudNativePG 18.6 instances
(operator 1.30.1) on different HMLAB Kubernetes workers in the disposable
`hmlab-failover-pilot` namespace. Odoo used PostgreSQL-backed sessions and
attachments and the CNPG `odoo-pilot-db-rw` service. The pilot has synthetic
data, two dedicated 5 GiB local PVs, and no public route. Existing projects,
the portal database and the Kubernetes workers were left untouched.

- Default shutdown settings: graceful deletion of the primary pod led to
  automatic promotion in about 182 seconds, based on the shutdown log and
  cluster timestamps. The request harness stopped at its 150-second limit;
  this run did not measure application recovery time.
- With only the pilot's `smartShutdownTimeout` set to 15 seconds, a second
  graceful deletion promoted the standby in 16.64 seconds. The same
  read/write service pointed to the new primary. Sustained Odoo writes
  resumed at 18.47 seconds; the former primary streamed as a replica again
  at 28.41 seconds. Times are relative to submitting the deletion.
- During the second trial, 12 Odoo write requests failed (five HTTP errors
  and seven client timeouts). All 11 acknowledged test writes were present
  after promotion. The original logged-in session still worked, an attachment
  downloaded with the same SHA-256, and the Odoo pod was not restarted.
- The disposable pilot remains provisioned. The sanitized machine report is
  at `/var/lib/hmlab-operations/odoo-postgres-failover-pilot.json` on the control
  plane. The trial did not cover node loss, network partition, public ingress
  or acknowledged-write durability under an abrupt asynchronous failover.
  No Production PostgreSQL cluster was converted to two instances.

Recommended next check: test an isolated worker-loss scenario with realistic
writes and backups before adopting per-project PostgreSQL HA. Validate
recovery and acknowledged-write loss separately; Odoo pod redundancy is a
separate test.

### Stuck pilot replica fixed (2026-11-16)

The pilot's `odoo-pilot-db-1` replica had been 0/1 Ready since its pod
restarted on 2026-11-14 at 17:29 UTC (kept `KubePodNotReady` firing). It was
streaming with zero lag but never reached a consistent state:

- `pg_controldata` showed "in archive recovery" with a minimum recovery
  ending location of `0/16000028`. The startup process waited for WAL segment
  `000000060000000000000016`.
- The primary `odoo-pilot-db-2` was idle at `0/16000000`, slightly *before*
  that point. With no traffic the primary wrote no WAL, so the replica could
  never replay past its minimum recovery point and stayed closed to
  connections (`57P03`).

Fix: one `CHECKPOINT` on the primary (LSN moved to `0/160000F8`). The replica
became Ready within 15 seconds; the cluster reported "Cluster in healthy
state", `pg_stat_replication` showed streaming with replay equal to sent, and
the pilot's `KubePodNotReady` alert cleared. No data, configuration or
pod was changed.

Lesson for any two-instance cluster (`platform-db`, `odootec-store-db`, future
per-project HA): a restarted standby on an *idle* primary can wait
indefinitely for WAL. Write activity, or a manual `CHECKPOINT` on the
primary, unblocks it. See the operations runbook.

## HMLAB Odoo domain cutover

Live portal backend revision **122** serves new Production and Staging instances
under `dev.odootec.com`. The Cloudflare DNS-only wildcard A record
`*.dev.odootec.com` points to `41.32.30.29`, alongside the existing apex A record.
The Envoy Gateway `metallb-test/hmlab-gateway` uses its `https-dev` listener
for Odoo. The Ready cert-manager Certificate `metallb-test/hmlab-dev-wildcard`
uses `letsencrypt-prod` to manage the Secret `hmlab-dev-wildcard-tls`.
`values-hmlab.yaml` sets the Odoo base domain and pins the portal hostname
independently. Platform Setup shows the same base domain.

All five Production and four Staging environments switched canonical hostnames.
The migration changed the Odoo base URL and Connect target, then rolled the Odoo
Deployments one at a time. The database data, volumes and Git repositories
were preserved. The migration checked for file-backed attachments before
restarting each Odoo pod. Both HTTP and WebSocket routes serve the new address.
The former Odoo HTTPS addresses initially used aliases on the original
`https` listener. Port 80 redirects the new wildcard to HTTPS. Migration
receipts are on the control plane under `/var/lib/hmlab-operations/dev-domain/`.

All nine new hostnames returned HTTP 200 over verified TLS and one-click Connect
established an Odoo session on each. WebSocket upgrade returned HTTP 101 on
`hmlab-ee20-verify` Production and `hmlab-project-test` Staging. Rendering against
the installed portal configuration verified the default HTTP and WebSocket
routes for future environments. The GitHub installation ID was preserved.

### Portal hostname

Backend revision **123** and React UI revision **33** now serve
`https://portal.dev.odootec.com` via the existing `https-dev` listener and wildcard
certificate. The separate GitHub OAuth app has the exact new
`/github/callback` URL, and the existing GitHub build app delivers to
`https://portal.dev.odootec.com/github/webhook`. The app installation ID and
webhook signature configuration were preserved. All nine Odoo deployments
were restarted sequentially to accept Connect from the new portal origin.
The GitHub OAuth flow reached the authenticated Projects page in Chrome.
A signed webhook ping returned HTTP 200 and an unsigned request returned
HTTP 401. One-click Connect created a session on all nine environments, and
WebSockets returned HTTP 101 on the Production and Staging samples. The
old portal routes and temporary cutover routes have been removed.

### Registry and SFTP hostnames

The canonical registry is `registry.dev.odootec.com` at `41.32.30.29`.
Registry revision **4** serves it with the existing wildcard certificate and
persistent image storage. Pull Secrets cover the new hostname in both workload
namespaces. Authenticated pulls of the same pinned Odoo 18, 19 and 20 Enterprise
digests passed on both Kubernetes workers. The six existing Enterprise workloads
were rolled out sequentially with the same digests at the new hostname.
All nine Odoo workloads and their PostgreSQL clusters were Ready afterward.

Portal backend revision **124** uses these registry references for new
Enterprise projects and advertises `sftp.dev.odootec.com:2222` for backup
uploads. The SFTP DNS-only A record points to `41.32.30.30`, which reaches
the same gateway and Ed25519 host key from the approved uploader `odootecsrv1`.
The existing gateway release remains **4**. Both service names are reserved
against new Odoo project hostname collisions.

### Retirement of cloud HTTPS

Registry Helm revision **5** removed the legacy registry route. The exact
`registry.cloud.odootec.com` DNS record and the old registry hostname entries in
both pull Secrets were removed. The nine Odoo environments now use only their
`dev.odootec.com` HTTPS hostnames. The old Envoy `https` listener, cert-manager
Certificate `metallb-test/hmlab-wildcard`, and Secret
`metallb-test/hmlab-wildcard-tls` were removed. The nine Odoo hosts, portal, and
canonical registry passed HTTPS checks afterward. Both workers also passed an
authenticated pull check using the new registry after the credential cleanup.

The control plane holds six private Deployment pod template patches under
`/var/lib/hmlab-operations/registry-dev-rollback-mml6sg9g/`. Each patch preserves
the pre-move image digest and references `registry.dev.odootec.com`. Each was
checked against the running template and accepted in a Kubernetes server-side
dry run. See the [registry rollback procedure](../infra/registry/README.md#rollback)
before restoring a template.

The Nginx test endpoint `app.cloud.odootec.com` was retired earlier. The old SFTP
DNS record remains available for clients with saved instructions. SFTP uses the
gateway SSH host key. DigitalOcean infrastructure remains pending.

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

Next action: obtain the matching Odoo 20 addon revisions, deploy them to
Staging and validate the second backup there before promoting the addon
code to PRD. The exact module names are in the
[SFTP import runbook](SFTP-BACKUP-UPLOAD.md#production-import-results). The public
Staging upload resume test also remains pending.

## Completed large backup SFTP VPN pilot

Backups can offer an opt-in Staging upload session tied to a project admin,
branch and registered Ed25519 public key. The private gateway reserves disk
capacity, permits append-only transfer of one ZIP, supports lease renewal and
seals the file before private multipart storage. The portal checks SHA-256
before queueing the existing isolated validation. The existing confirmation,
safety backup and rollback steps remain required for replacement.

See [SFTP-BACKUP-UPLOAD.md](SFTP-BACKUP-UPLOAD.md) for the Windows workflow,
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
**178586792**. Read [PASSWORD-INDEPENDENT-CONNECT.md](PASSWORD-INDEPENDENT-CONNECT.md) for protocol,
role/MFA scope, rollout/rollback and the disclosed disposable Staging test cleanup
incident. That Staging admin was recovered to its existing bootstrap credential;
all Production passwords were unchanged. No real collaborator was added.

Next action: user acceptance of a test administrator password change followed by
Connect. Password reset/reveal UI is separate future work. Installer authorization
and Connect ports remain pending; cloud resources/live deployment stay disabled.

## Project collaborators live - 2026-11-10

Backend **platform-setup 109** and React **platform-ui-preview 24** deploy source
**7ddec57**. Read [PROJECT-COLLABORATORS.md](PROJECT-COLLABORATORS.md) for the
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
[INSTALLER-REACT-SYNC.md](INSTALLER-REACT-SYNC.md) for exact cross-repository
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
ui-preview/environments/hmlab-live.yaml records the explicit HMLAB live choice.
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
origin. Compressed chart/terminal assets, lockfile/licences and backend exec/RBAC,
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
working portal. See ui-preview/README.md for cross-laptop commands and boundaries.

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
See ui-preview/README.md for Windows/Mac commands and rollout boundaries.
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

See ui-preview/README.md for repeatable Windows/Mac commands. Generated bundles,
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

Source and local/Windows commands: ui-preview/README.md. Static generated assets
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

## Deployed state

- Portal `platform-setup`: revision **106**, deployed in `hmlab-platform`.
- Deployed application/chart source: `ae2219a`; portal memory request 128Mi,
  limit 512Mi, one replica with Recreate strategy to prevent overlapping workers.
- GitHub installation ID preserved: `178586792`; registry remains revision 3.
- Existing capacity/recycling settings, 2 Staging/project and 12/platform limits,
  PostgreSQL data and backup/rollout safeguards preserved; all eight environments
  now have reviewed serving-container resource budgets (details below).
- CNPG operator retains the previously applied 256Mi request / 1Gi limit.

## Completed: larger Production PostgreSQL profile - 2026-11-09

User approved the recommended Production profile, live application and GitHub
publication. VPN access was restored; this task is now complete, not pending.
See docs/PRODUCTION-POSTGRES.md for profiles, migration and recovery.

- All five Production PostgreSQL instances: request 500m CPU / 1Gi; limit
  2 CPU / 2Gi. Running shared_buffers 512MB, effective_cache_size 1GB, work_mem
  4MB, maintenance_work_mem 64MB and max_connections 100 verified by SQL.
- Migrated EE18, EE19, EE20, project-test and shada-custom-addons sequentially.
  Every environment passed a fresh full logical backup, maintenance/lock gates,
  unchanged contacts/attachment/session fingerprints across the database change,
  actual Pod resource/settings checks and HTTP readiness. No module installation,
  database initialization, data restore or storage resize was run.
- Exact original Odoo Deployment specs and routes were restored; code/images,
  worker counts and Odoo/Nginx resource budgets retained. Database UIDs unchanged.
  All five Production login pages return HTTPS 200 with gzip/HSTS. Public portal
  and project-test URLs also verified HTTPS 200 from this laptop.
- All three Staging cluster/deployment specs, six running Pod UIDs and restart
  counts match the pre-rollout baseline. Staging stays at 100m/1 CPU, 256Mi/1Gi
  and its existing PostgreSQL settings. No Staging restart was performed.
- Portal revision 106 runs committed source ae2219a. New Production provisioning
  uses the larger database resources/parameters when projectCapacity is enabled;
  Staging keeps its lighter defaults. Live mounted source matches the archive.
- Production CPU admission budget is 1 CPU, with an actual-request floor.
  Staging stays 600m. Existing disk/memory allowances, 0.5 CPU / 2Gi node reserves,
  two-per-project/twelve-total Staging limits and recycling policy preserved.
- GitHub installation 178586792, registry revision 3 and CNPG operator budgets
  retained. All nodes Ready, portal and final PostgreSQL Pods have zero unexpected
  restarts; no incomplete operation receipts or rollout locks remain.
- Root-only recovery/completion receipts plus Staging baseline are retained at
  /var/lib/hmlab-operations/production-postgres-20261109. Backup archives remain
  in private RustFS. No credentials, database dumps or raw records entered Git.
- 88 Node and 35 Python tests passed (123 total), repository guard and Helm lint.
  Administrator/new-project profiles are regression-checked for consistency.
  This is an initial small-Production profile under light measured lab activity;
  revisit sizing and query/connection behavior as real workload increases.

## Completed: older-instance resource limits - 2026-11-09

This earlier task established the initial budgets. Production PostgreSQL now
follows the larger profile above; its Odoo/Nginx budgets remain unchanged.

The user approved workload review, live application and GitHub publication.
See docs/LEGACY-RESOURCE-LIMITS.md for profiles, metrics, tools and recovery.
No portal/chart redeployment was required; Helm remains revision 105.

- Prometheus reviewed about 24h of light lab activity. Older threaded Odoo peaks
  were 85-203MiB, Nginx 5-5.2MiB and PostgreSQL 87-192MiB. Four-worker
  hmlab-project-test peaked at 817.3MiB and received a larger memory profile.
- Standard Odoo: request 250m CPU / 512Mi; limit 2 CPU / 2Gi.
- Four-worker project-test Odoo: request 500m CPU / 1Gi; limit 2 CPU / 4Gi.
- Every Nginx: request 25m / 16Mi; limit 250m / 128Mi.
- Initial PostgreSQL budget was request 100m / 256Mi; limit 1 CPU / 1Gi.
  This remains the Staging budget; Production was subsequently upgraded above.
- Six older environments migrated sequentially through maintenance and operation
  locks, fresh full safety backups, database resource reconciliation, data
  fingerprints, safe startup and HTTP readiness. Images, code, workers and URLs
  retained; no module upgrade or database initialization was rerun. Three legacy
  build-addon initializers now run only their existing syntax/XML validation.
- The two already bounded environments (shada Production and EE20 STG-N-1) were
  not resized. All eight environments now have explicit resources; there are no
  unbounded serving Odoo/Nginx/PostgreSQL containers in hmlab-projects.
- All six fresh safety backups succeeded; DB UIDs retained. Contact and attachment
  content fingerprints and session fingerprints matched across each database
  resize. Final Odoo Pods have zero unexpected restarts. All nodes Ready; portal
  healthy; no resource-operation locks, maintenance routes or incomplete receipts
  remain. All six migrated HTTPS login pages returned 200 with proxy headers/gzip.
- Four-worker readiness initially paused because its portal health-peer policy
  was absent. A narrowly scoped temporary policy allowed verification and was
  removed. Migration readiness now runs through Nginx inside the exact Pod.
- Final project-test Staging had 12 legacy file-backed image references. Original
  bytes were matched by SHA1 and size against Production (read-only source):
  94,135 bytes. A private pre-change dump/assets copy was retained; exact bytes
  were stored in the same Staging rows, preserving IDs/checksums/sizes and logical
  content. Contacts/sessions unchanged, no attachment deletion or Production
  writes. A full safety backup then passed before resource resizing. The committed
  preflight checks file-backed references BEFORE any Pod restart.
- Root-only recovery/completion records, original dump and image evidence remain
  at /var/lib/hmlab-operations/resources-20261109 on the control plane, not Git.
  One-time manual staging safety archives remain in private RustFS; no staging
  backup schedule was enabled. Review their retention when no longer needed.
- 87 Node and 32 Python tests pass (119 total), repository guard and Helm lint.
  Both workers passed scheduling checks with 0.5 CPU / 2Gi reserve before changes.
  This is workload sizing from light activity, not a peak business-load benchmark.

## Completed: Odoo proxy alignment - 2026-11-09

User explicitly approved implementation, portal deployment and GitHub publication.
See docs/ODOO-PROXY.md for exact settings, trust boundaries, migration and rollback.
The updated four-page traffic guide is tracked at
[docs/architecture/HMLAB-Odoo-Traffic-Flow.pdf](architecture/HMLAB-Odoo-Traffic-Flow.pdf)
for access from either laptop. This documentation addition does not change the deployment.

- Project HTTPRoute deadlines are 900s, with separate /websocket rules using 0s
  request/backend deadlines. A label-scoped BackendTrafficPolicy sets stream idle
  to 900s, avoiding Envoy's shorter default idle timeout for long responses.
- Nginx read/send inactivity 720s; localhost connect 60s; request body 128MiB with
  120s body inactivity. Portal backup import limits are unchanged.
- Nginx takes only Envoy's last appended XFF address from the explicitly trusted
  Calico range, then replaces XFF/X-Real-IP with one resolved address. No arbitrary
  client-supplied prefix is trusted. Existing NetworkPolicies remain required.
- Secure/SameSite=Lax session-cookie flags, HSTS max-age=31536000, gzip/Vary and
  wildcard platform-domain HTTP -> HTTPS 301 redirects are enabled. TLS remains
  at Envoy. Custom domains outside the wildcard require their own redirect.
- Guarded scripts/apply-project-proxy.py migrated all eight existing environments
  with resourceVersion checks, nginx -t and gateway-only reloads. New projects
  receive the same routes/configuration. Maintenance/subscription route switches
  preserve all rules, filters and deadlines.

Verification:

- Isolated threaded/worker probes: forged XFF/X-Real-IP/X-Envoy headers rejected
  as client identity; Host/scheme corrected; Authorization stripped; hardened
  cookies, HSTS on errors, gzip, WebSocket 101 and upstream 8069/8072 selection.
- 2MiB uploads accepted; 129MiB requests rejected with 413. A delayed upstream
  response succeeded after 125 seconds, beyond the previous 120-second deadline.
- All eight live Odoo HTTPS login pages return 200 with gzip, cookie flags/HSTS;
  HTTP returns 301; database-manager path returns 404. Route/policy acceptance
  verified. Public portal and Odoo URLs also return HTTPS 200 from this laptop.
- All 38 observed existing Odoo-containing Pods (including retained job Pods)
  retain their UIDs and container restart counts. Customer Odoo was not restarted;
  database initialization, module upgrades and data replacement were not run.
- Portal is healthy with zero restarts on its current Pod; all nodes Ready.
  Registry revision 3 and GitHub installation 178586792 preserved. Limits remain
  2 Staging/project and 12/platform; capacity/recycling/data-safety settings kept.
- 87 Node and 27 Python tests pass (114 total), repository guard and Helm lint pass.
  Disposable probes were removed. Raw helpers remain ignored in .local/proxy-review.
- Revision 104 initially missed the new helper in the explicitly enumerated app
  ConfigMap, temporarily preventing portal startup. The module was added, only
  the portal was restarted, and corrected source was deployed as revision 105.
  A new packaging regression check verifies all relative JS dependencies ship.
  Customer Odoo remained available during the portal interruption.
- Original route backups are retained on the control plane under
  /var/lib/hmlab-operations/proxy-20261109 (root-only). Helm rollback alone does
  not revert dynamic project routes; see the documented rollback procedure.

## Completed: environment lifecycle safety and automatic branch cleanup

The user chose automatic cleanup after GitHub branch deletion. Signed deleted
push events now persist cleanup intents; a complete GitHub inventory audit once
per minute recovers missed events. Production and the current default branch are
protected. Staging removes Odoo, PostgreSQL, owned volumes, routes and artifacts;
Development removes its own check artifacts only (no persistent Development Odoo
exists currently). The portal branch Delete dialog requires the exact branch name.
Active imports/migrations/recovery finish safely before cleanup; changed refs and
recreated reservations cancel stale requests. Interrupted cleanup resumes.

New Production projects use capacity admission and bounded workload resources,
and wait for PostgreSQL readiness before checks. Metadata-only paginated cleanup
avoids loading large source ConfigMaps; UID-precondition deletes are sequential.
Snapshot jobs check both rollback-directory budget and real disk headroom, leaving
existing recovery snapshots intact. Local PV declarations are still not quotas.
See docs/ENVIRONMENT-LIFECYCLE.md for behavior, limits and operational details.

Live verification on 2026-11-08:

- Portal deletion of disposable STG-time-dedup completed and resumed safely after
  the empty-list parser correction. No remaining environment resources.
- Created STG-lifecycle-auto from hmlab-ee20-verify PRD, reached Ready, then deleted
  its GitHub branch directly. Real signed webhook triggered complete cleanup;
  durable cleanup survived a portal restart. STG-N-1 remains healthy.
- Created private hmlab-lifecycle-check with bounded Odoo 2Gi and PostgreSQL 1Gi
  limits. Its first build exposed the PostgreSQL readiness race; the deployed fix
  adds that gate. A retried build passed checks/backup/upgrade and HTTPS returned
  200. This was not a second clean first-build test after the fix.
- Its dev-lifecycle-check push built successfully; direct GitHub branch deletion
  removed that branch's artifacts and kept Production running.
- With explicit user approval, deleted hmlab-lifecycle-check through the normal
  project API (HTTP 200), removing database, claims, services and workloads while
  keeping its GitHub repository. Disposable environments are not left running.
- Original hmlab-ee20-verify PRD fingerprints unchanged: 7 contacts; 38 database
  attachment payloads totaling 12,838,807 bytes; both aggregate hashes matched.
- All nodes Ready, remaining Odoo deployments ready, portal zero restarts after
  revision 103. Portal process RSS ~99MiB / peak ~101MiB after cleanup.
- 85 Node tests and 25 Python tests pass; remote Helm lint with all three
  HMLAB values files passes. Raw non-secret test helpers/evidence are ignored under
  artifacts/lifecycle-review/; they are not needed to operate this feature.

One completed cleanup description was corrected after verifying resources absent:
an old overlapping worker had overwritten its message with a paused message.
Completed records are now immutable and portal upgrades use Recreate.

## Completed: Staging build deduplication and timing optimization

The active pending task from the work laptop is **complete**. Do not reimplement
it from the older investigation text. See docs/PENDING-STAGING-BUILD-DEDUP.md
(completed brief) and docs/STAGING-TIMING-2026-11-08.md (measured outcome).

- A reserved but unconfigured Staging branch routes verified pushes to durable
  Staging intents, without reading an absent Deployment or creating Development
  checks. The initial intent is saved before GitHub branch creation.
- Duplicate deliveries and explicit fork enqueue share environment/branch/SHA IDs.
- Interrupted provisioning retains queued work; retries accept newer descendants
  of the reserved source and recheck the latest head. Unrelated history is refused.
- Deferred reservations do not monopolize the global build worker, and confirmed
  cleanup of a failed reservation remains possible. Configured/active deployments
  retain their normal deletion/build protections.
- Old queued Development records for newly reserved Staging are superseded before
  checks; completed historical records remain intact. Genuine Development is preserved.
- No database copy, neutralization, isolated validation, maintenance, safety backup,
  bounded upgrade, rollback or HTTP readiness gate was removed.

## Live verification

On hmlab-ee20-verify, STG-time-dedup copied PRD at commit
edf8a6f0cab60a516ef25546fa2fafe6eb4701de and reached Ready:

- Reservation to Ready **92.825 s** (~1m33), versus **146.784 s** (~2m27) previously:
  approximately 37% faster in this small-database comparison.
- Exactly one Staging build, no Development duplicate. Two duplicate signed push
  requests returned the same build ID without another pipeline.
- Database ready after 22.845 s; checks 20 s, safety backup 4 s, upgrade 12 s.
- PRD fingerprints unchanged. Staging has matching 7 contacts and 38 attachment
  payloads (12,838,807 bytes), native neutralized flag and verified HTTPS 200.
- STG-N-1 is preserved. The user authorized deletion of older test environments;
  STG-project-phases was deleted via the portal to free one slot, keeping its
  GitHub branch/repository. STG-time-dedup was later deleted in the lifecycle test above. Only STG-N-1 remains.
- Cleanup exposed reproducible portal OOMKills with ~64MB retained metadata under
  192Mi limit. After the portal-only 512Mi limit, cleanup completed in 4.13 s and
  the new pod had zero restarts during the successful timing test.
- 68 Node tests, 23 Python tests, repository guard and Helm lint passed.
  Raw evidence is ignored under artifacts/staging-dedup/.

## Previously completed and preserved

- Branch versions/status dots, rotating progress rings and phase text:
  docs/BRANCH-INDICATORS.md (previous portal revision 96).
- Staging admission checks operator/source health, telemetry freshness, database
  size, disk/memory/CPU headroom and eligible same-node storage. New environments
  have bounded resources; builds remain serialized. See docs/STAGING-CAPACITY.md.
- User-approved PV create/recycling uses immutable scrub/ownership receipts and
  only cleared /var/lib/hmlab-volumes slots on k8s-w01/k8s-w02. Eight additional
  slots were added previously; recheck live availability rather than reapply the
  historical inventory. No filesystem quotas or physical disks were added.
- Confirmed Staging deletion retains Production and the GitHub branch. No automatic
  staging expiry or staging-limit increase is enabled; explicit GitHub branch
  deletion now triggers cleanup as documented above.

## Continuing from either laptop

Pull first, read AGENTS.md and HANDOVER.md, inspect git status and verify the live
Helm revision. Run scripts/setup-laptop.sh once per clone and scripts/check.sh
before pushing. Windows uses Git Bash and its documented Python/OpenSSH setup.
Credentials, database exports and proprietary source stay outside Git.

## Store Admin running SaaS resource summary

Store **38** adds a totals footer for the rows matching both the package
and customer search filters. RAM percentage uses combined usage divided
by combined limits when both metrics are complete. The other columns
sum available values and mark partial totals. Chrome verified the
combined filters, totals, and missing measurements. The rollout uses
`registry.dev.odootec.com/odootec-store@sha256:f7477caa825446a604bc4423b3bd2dfc021c5e02a66772ea51f2c1d6006e0795`.
The rollback point for the totals footer is Store **37**.

November 14, 2026. Store Admin → **Resource usage** shows one row per
running managed SaaS subscription, named by company and Odoo hostname.
The table refreshes every 30 seconds. It supports package and text filters,
sortable metric columns, and links that open the selected subscription.
The backend uses one cached, batched Prometheus snapshot and checks for a
ready Odoo container. Suspended, expired, retiring and deleted projects
are excluded. Access requires Store Admin and the managed integration token.

RAM and CPU cover running Odoo and PostgreSQL pods, including their
regular sidecars. RAM percentage requires configured memory limits for
the counted containers. Disk usage and capacity cover bound PostgreSQL
claims, and database size is a separate metric. Missing measurements
appear as dashes. Build scratch and backup storage stay in Infrastructure
Monitoring. Filesystem and network availability depend on the node
metrics exporters.

Repository and Store tests passed. The Store integration test verified
customer denial and matching resource rows to local subscriptions.
Chrome with synthetic metrics verified sorting, filters, the RAM bar,
unavailable values, narrow-screen scrolling and the subscription link.
Live rollout: backend **170**, then Store **35** (image
`registry.dev.odootec.com/odootec-store@sha256:bfe8156900e1520561178054d0824d7685ad13ef4d8533267788b0b8a511d931`).
Rollback order is Store **34**, then backend **168**. Backend 169 was an
intermediate version and should not be used for rollback. Manifest comparisons
limited changes to backend app code and the Store web/worker image.

The first live validation was on **Disposable isolation 58a6ec1e b**.
The snapshot showed about 0.010 cores, 362 MiB of a 4 GiB RAM limit,
60.8 MiB of Odoo database data, 10 GiB claim capacity and about 6.5 KiB/s
in each network direction. The existing Usage charts matched the database
value exactly and corroborated CPU and RAM (different CPU sampling windows).
The initial kubelet sample was 35.5 GiB used for a 10 GiB local claim:
it measured the shared filesystem. Backend 170 suppresses that value for
`hmlab-project-local`, retaining database size and provisioned claim capacity.
A per-tenant directory collector would be needed to fill that gap.

Signed-in Chrome verified the **Resource usage** item below **Updates** on
the Subscription requests screen, then found the disposable row by name
with its metrics and an unavailable disk-used value.
Anonymous resource API access returned 403. Portal and Store HSTS and
Store report-only CSP still passed. Talabat and Aqary Odoo workload
identities and generations matched before and after the rollout.
Repository checks passed.

Store **36** restyles the resource table with the Store Admin light palette
and positions the Package filter beside Search on wide screens. On narrow
screens the controls stack. Signed-in Chrome verified the desktop layout
with all five running instances visible. The Store image is
`registry.dev.odootec.com/odootec-store@sha256:ee28ceddf4bb05e36d218ca3a94147debf8096c62b93083320f40d99fd7086d8`.
The rollback point for the styling change is Store **35**.

Backend **171** fills in **Disk used** for local PostgreSQL volumes using
allocated blocks on the exact PVC mount. Collection uses a fixed, bounded
`du` command inside the ready CloudNativePG container and reuses existing
backend permissions. Measurements are refreshed every five minutes while
the dashboard is in use and may take one page refresh cycle to appear.
Build scratch and backups are outside this metric.

Disposable tenant B reported **222,998,528 bytes (212.67 MiB)** in the
live Store integration, matching its direct volume measurement. The
backend had disk samples for all eight eligible running managed workloads.
Store shows the subset linked to ready subscriptions. Talabat and Aqary
Odoo deployment identities and generations matched their pre-rollout values.
The rollback point for the disk feature is backend **170**. The upgrade
fit Helm's release size limit by storing the existing WebSocket bundle as
ConfigMap text with identical mounted bytes.

## SaaS resource defaults and existing volumes

November 14, 2026. Backend **172** and Store **37** are live. Store uses
`registry.dev.odootec.com/odootec-store@sha256:9f0c74068cff35e4892de54ef01313fbbfda149ed2ca3c596cd858dd15ac73cf`.
Roll back Store to **36** before rolling back backend to **171**.
The backend packages `github.mjs` as deterministic gzip to stay within the
Helm release size limit. After editing that module, regenerate with
`gzip -n -9 -c chart/app/github.mjs > chart/app/github.mjs.gz`.
The repository check verifies the archive matches the source.

Under **Store Admin → Subscription requests → New subscription defaults**,
new reservations request **2 GiB PostgreSQL**, **2 GiB rollback backup
staging**, and **10 days** for scheduled and manual backups and
object-storage rollback backups. Final retirement backups are kept separately.
The per-subscription **Resources and backup retention** section can change
compute limits and retention. Saving compute limits may restart Odoo or
PostgreSQL. Existing subscriptions inherit their legacy retention until
explicitly changed. The **4 GiB RAM limit** is the sum of the two 2 GiB
container limits. The standard scheduling request is **1.5 GiB and 0.75 vCPU**
combined. Signed-in Store Admin and the live backend confirmed the defaults
and verified the existing-size readout on disposable tenant C. No new live
subscription was provisioned for this rollout.

Retired the linked **Disposable isolation 58a6ec1e b** subscription
(`3ca1702e-ec10-49d8-80ac-0c899713bc5b`). Backend and Store report Retired,
with a SHA-256-verified final backup of 2,045,031 bytes. Both of its
10 GiB PVCs were removed and both backing PVs returned to Available.

The existing-volume change is pending. HMLAB uses static local PVs without
volume expansion. At rollout there were no 2 GiB PVs. A 2 GiB request can
still bind a 10 GiB slot. Kubernetes cannot shrink bound PVCs. To deliver
actual 2 GiB capacity, establish appropriately sized and enforced storage,
then rehearse a verified backup, restore and rollback on a disposable
subscription. Inventory peak PostgreSQL usage including WAL and size
rollback snapshots before planning a customer cutover. Talabat and عقارى
were outside the retirement and sizing changes.

## Tenant C 2 GiB restore rehearsal

November 14, 2026. The source was disposable isolation tenant C
(`saas-1d76ed31cc8e4879a5a39fc95`, PRD). A new manual backup in its RustFS
prefix, `backup-saas-1d76ed31cc8e4879a5a-mwgcfc5z-3a83e4`, passed size,
SHA-256, and ZIP integrity checks. The ZIP was 2,044,773 bytes. SHA-256:
`ae9ea6ea6079a21a551b598b49b64d78afd39db220e8a36590365b7147c3923f`.

On `k8s-w01`, two separate preallocated 2,147,483,648-byte ext4 loop
devices back two exclusive Retain PVs in the `hmlab-c-2gi-rehearsal`
StorageClass and namespace. Both claims bound at 2 GiB. The isolated pod
measured 2,040,373,248 filesystem bytes on each mount after formatting.
The backing files and mountpoints are under
`/var/lib/hmlab-volumes/c-2gi-rehearsal`. During the initial rehearsal the
mounts were temporary. This StorageClass is separate from the regular
placement pool.

PostgreSQL 18.6 restored the archive to the capped database volume.
The restore contained C's marker and login, all 101 installed module
versions, and 64 database-backed attachments totaling 305,407 bytes.
The attachment fingerprint matched C's source. A fresh custom-format
snapshot written to the capped rollback volume restored successfully to
a second database and reproduced the same attachment fingerprint.
The isolated pod was stopped after the rehearsal. At that point the source
subscription still used both original 10 GiB claims, and the HTTPS login
endpoints for C, Talabat and Aqary returned 200.

Backend 172's build snapshot guard checks the worker disk reserve
(20 GiB on HMLAB) with `statvfs('/backups')`. On a dedicated 2 GiB
filesystem, this always reports insufficient space. Reproduced the
rejection with the measured free space and current guard. Before
cutover, use separate checks for worker backing-filesystem headroom
and the mounted rollback volume's free space and snapshot budget.
Verify mounts are persistent or fail closed, then test HMLAB's actual
build and rollback on C, including Odoo startup, the same hostname,
and data checks. Keep its original storage available for rollback.
For each live tenant, verify PostgreSQL data and WAL peaks and rollback
snapshot headroom before scheduling a separate migration.

### Tenant C cutover and build on capped storage

Backend **173** separates worker headroom from free space on the rollback
filesystem. It reads fresh Prometheus data for the worker selected by the
bound local PV and checks the worker reserve before maintenance. The
snapshot job independently checks available bytes on the mounted volume and
the configured snapshot budget. It uses the existing claim's requested size.
Backend **172** is the code rollback point.

Two systemd mount units on `k8s-w01` enable the original 2 GiB ext4 loop
filesystems at boot. The PVs point to a directory inside each mounted
filesystem. Stop/start tests verified that each directory disappears with
the mount and reappears only on its expected 2 GiB device.

Suspended only tenant C. After Odoo stopped, verified the new RustFS backup
`backup-saas-1d76ed31cc8e4879a5a-mwgcvlir-263eef` (2,044,772 bytes, SHA-256
`85b8faf474269e0f06d8ae60f1b7c38a700777572965ee443201517cf6dd887b`).
CloudNativePG rejected shrinking the old cluster in a server dry run. The
replacement kept the same database service names and app credential. Three
completed build pods still referenced the old rollback claim. Saved their
logs before releasing those pods. Reassociated the exact orphaned
CloudNativePG services and auxiliary resources with the replacement cluster.

Both live C claims now bind at **2 GiB**, to `hmlab-c-2gi-postgres` and
`hmlab-c-2gi-rollback`. Odoo started at the original URL and C's existing
login saw its own synthetic contact. SQL confirmed the original 101 module
versions and 64 attachments with the same fingerprint. The scheduled
backup CronJob resumed. The old 10 GiB PVs
`hmlab-isolation-20261114-w01-1` and `hmlab-isolation-20261114-w01-2`
remain Released with Retain policy and original data. They are intentionally
reserved for recovery.

The normal PRD webhook build for `c34e10c` succeeded as
`build-3de892fde0269caf042d65249590127c` and retained its production
snapshot on the capped rollback mount.
The disposable-only migration at `4eb37ce` committed a test marker
and intentionally failed on C. Build
`build-ed6a34bec5b7febf8c45a7540d015909` restored the pre-upgrade snapshot
on the capped volume and reached `rolled_back`. Odoo sign-in and the data
fingerprints matched after rollback, and the test marker was absent.
A corrective commit `be3913c` removed the failure probe and restored the
successful source tree. Build `build-ee1470da5302ca0c34caa4f5ff165a7d`
succeeded with the corrected revision serving. Rechecked Odoo login,
data fingerprints, both 2 GiB claims and both live customer login URLs.
Removed the temporary laptop backup copy. The verified RustFS backup and
the original Retain volumes remain available.

Talabat and عقارى were outside the tenant C rehearsal. Both login checks
returned HTTPS 200 and their original claims were still bound at 10 GiB.

### Talabat and Aqary 2 GiB storage migration

November 14, 2026. With backend 173, checked Prometheus history available
over the past three days and the mounted production volumes. Talabat had
about 39 hours of workload history, and Aqary about 24 hours.

| Tenant | Peak Odoo database | Peak WAL allocation | Pre-cutover PostgreSQL volume used | Retained rollback files |
| --- | ---: | ---: | ---: | ---: |
| Talabat | 69,367,487 B | 603,979,776 B | 698,400,768 B | 54,929,534 B across 8 files |
| عقارى | 69,146,303 B | 335,544,320 B | 429,731,840 B | 54,621,910 B across 8 files |

Both clusters had one instance, no replication slots, and no sampled
pending WAL archive files. Both retain the existing `max_wal_size=1GB`
and `wal_keep_size=512MB`. Peak observed usage and the existing rollback
files fit the measured 2,040,373,248-byte filesystems. WAL size can exceed
the checkpoint target. Keep tracking growth and free disk before increasing
workload or backup frequency.

Migrated Talabat first, then Aqary after Talabat passed. For each tenant,
stopped Odoo writes, paused its scheduled backup, created a fresh RustFS
archive, and verified content length, SHA-256 and ZIP integrity.

| Tenant | RustFS backup ID | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Talabat | `backup-saas-786e8cecf4254b16905-mwgdk175-a97f3e` | 6,212,438 | `25c104abfdc2606a3fce90677b51f7368208050ad438c5066d56e5b9acdb3894` |
| عقارى | `backup-saas-ff65dbe7d73943a3a8c-mwgdpjgj-112ecc` | 6,160,000 | `1f0839ed1d84ce413166afd7bc0a30404930f122f100c83b9cba8822629801cf` |

Copied and checksum-verified all eight retained rollback files per tenant
before switching claims. Used persistent systemd mounts on `k8s-w01` and
prebound PVs in `hmlab-saas-capped-local`. The PV source directories exist
inside their dedicated filesystems and disappear if the mounts stop.
The new PVs use names `hmlab-talabat-2gi-{postgres,rollback}` and
`hmlab-aqary-2gi-{postgres,rollback}`. The restored PostgreSQL clusters
retain their original service names and credentials.

Before reopening access, compared source and restored fingerprints for
contacts, companies, users, installed module versions and attachments.
Talabat retained 76 attachments and Aqary retained 75. Each retained
102 installed modules. Reopened both at their existing URLs and verified
authenticated Odoo company access. Resumed their scheduled backup CronJobs.
Their original 10 GiB PVs remain Released with Retain policy, reserved for
recovery. Completed build pods holding the old claims were removed after
copying their logs to a private local directory. Retained build records and
rollback files remain available. No production tenant Git revision changed.
Store Admin's live integration reported both subscriptions Ready, with
2 GiB PostgreSQL and 2 GiB rollback capacity each. Its PostgreSQL disk
samples were 173,015,040 bytes for Talabat and 172,679,168 bytes for Aqary.
The verified archives remain in RustFS. Removed the temporary local ZIPs.
The post-cutover scheduled backup itself has yet to run.

The capped class is outside the shared provisioning pool. The normal
deletion path currently stops on retained storage outside the configured
storage class. A future retirement of either migrated tenant needs an
administrator to handle the capped volume after the verified final backup.

#### First scheduled backups after the 2 GiB cutover

Checked November 14 at 2:28 p.m. Cairo time. Both daily CronJobs are active
and run at 01:00 UTC (3:00 a.m. Cairo). The November 14 scheduled jobs
started at 01:00 UTC and completed at 01:00:07 UTC, before either cutover.
The first post-cutover runs are due November 15 at 01:00 UTC
(3:00 a.m. Cairo) and were pending at this check.

Downloaded each latest automatic archive from its own RustFS project
prefix. The byte lengths and SHA-256 digests matched the respective RustFS
metadata. Both ZIPs passed CRC checks and their manifests matched the job
ID, project, PRD branch and Odoo database.

| Tenant | Latest completed daily job | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Talabat | `saas-786e8cecf4254b169051a3f96-daily-29910300` | 6,212,406 | `2e41205b17ca40694c180ba813d81de33a7a3a1621c39a99f48692ff79723fdd` |
| عقارى | `saas-ff65dbe7d73943a3a8c09ae46-daily-29910300` | 6,159,975 | `58dd2256419c7ec9ccd3c362bf8239d6ece527f5f0647cdc83cac4408ed80ad0` |

Reverified both manual cutover archives listed above through the same
download, checksum, ZIP and manifest checks. Removed the temporary copies.
The first post-cutover automatic jobs still need their own completion
and archive checks after the scheduled time.

## Construction restore drill 2 GiB cutover

November 14, 2026. Migrated the Disposable Construction restore drill
(`saas-b7f4a310fd824e1da9ab1aa94`) on `k8s-w02`. PostgreSQL and rollback
claims are bound at 2 GiB each to `hmlab-restore-drill-2gi-postgres` and
`hmlab-restore-drill-2gi-rollback`. Systemd mounts the dedicated ext4
filesystems at boot. Each PV source directory disappears when its mount stops.
The original 10 GiB PVs `hmlab-project-local-w02-21` and
`hmlab-project-local-w02-01` are Released with Retain policy for recovery.

Suspended Odoo and paused scheduled backups before exporting the PRD database.
Verified the RustFS archive `backup-saas-b7f4a310fd824e1da9a-mwgfim3t-0239b3`
(5,602,566 bytes, SHA-256
`b3d3c28c4ac2deaab91adf31a23d9d64d3ff5b2916ef9047f3830cae26482417`)
against its length, checksum, ZIP CRC and manifest. Copied and checksum-verified
29 rollback files totaling 119,129,594 bytes. Saved the logs from the completed
build pods before removing them to release the old claim.

Restored the verified archive into the replacement PostgreSQL cluster.
Fingerprints matched for 72 attachments, 102 installed modules, 5 contacts,
1 company and 4 users. Restored PostgreSQL used 155,865,088 bytes on its
new filesystem. Odoo served revision `de1d34c8` at the original URL with
HTTP 200 on the login page. The Odoo registry loaded all 102 modules and a
read-only ORM query verified the company and the restored synthetic user.
The credential for the initial provisioning account could not sign in
because the previously restored database contains the original synthetic
account. The restored user fingerprint matched and no password reset was
performed. Daily backups are enabled at 01:00 UTC (03:00 Cairo).

Rechecked that Talabat and Aqary each have two bound 2 GiB volumes and their
login pages return HTTP 200. The SaaS subscription identifies the managed
instance. Its linked HMLAB project PRD workload serves that same database.
The regular Construction Kit project's PRD is a separate environment.

## SaaS memory limit rollout

November 14, 2026. On backend 173, saved **1 GiB (1024 MiB)** each for Odoo
and PostgreSQL under **Store Admin → Subscription requests → New subscription
defaults**. Re-read the saved settings from the backend. The limits apply when
a new managed SaaS subscription is reserved. Scheduling requests are 512 MiB
for Odoo and 1 GiB for PostgreSQL. CPU limits stay at 2 cores per service.
The new subscription volume requests remain 2 GiB each and retention remains
10 days.

Applied the same limits through the managed subscription sizing endpoint,
starting with disposable tenant C and checking each tenant before moving
to the next. All seven running instances, including Talabat and Aqary, had
ready Odoo and PostgreSQL containers at 1 GiB each, zero observed restarts
in the replacement containers and an HTTP 200 Odoo login response. At
14:57 Cairo time the Store Admin resource feed reported 2 GiB combined
for all seven. Existing storage and retention values were preserved.

Before the change, the highest sampled 24-hour working-set peaks across the
seven running instances were 387 MiB for Odoo and 205 MiB for PostgreSQL.
Talabat peaked at 158/172 MiB and Aqary at 338/173 MiB (Odoo/PostgreSQL).
Use **Store Admin → Customers → subscription → Usage** to review each
service against its own 1 GiB limit. Recheck after the first overnight
backups and after a week of normal activity. Check Kubernetes container
restarts and OOM kills and the Odoo memory-limit log metric. Use **Resources
and backup retention** on the affected subscription to restore the
previous 2048 MiB limit for either service if needed.

## Odoo CPU and Staging storage rollout

November 14, 2026. Backend **174** applies the 1-core limit to new
managed Odoo workloads and Odoo build jobs. Updated the live SaaS
reservation default to 1000 millicores and verified all 12 managed
Odoo deployments in `hmlab-projects` ready at one core. Checked their
HTTPS login pages during rollout, including Talabat and Aqary. The
runtime Odoo CPU request is 250 millicores.

Migrated Construction Kit Staging and both Enterprise 20 verification
staging environments. Each has a 2 GiB PostgreSQL claim and a 2 GiB
rollback claim in `hmlab-staging-capped-local`. Verified each PostgreSQL
archive and restored its own staging database. Data fingerprints
matched and all three Odoo endpoints returned HTTP 200. Copied and
checksum-verified eight retained rollback files. Original PVs are
Released with Retain policy for recovery. Saved completed build pod
logs locally before removing pods that held the old claims.

New forks use the dedicated staging class and both 2 GiB sizes. Four
2 GiB slots are Available, two per worker, so this pool has room for
two additional forks subject to admission checks. Dedicated ext4
mounts start through systemd and the PV directories disappear when
unmounted. Temporary build database scratch is capped at 4 GiB.
Repository checks, Helm lint and production/staging provisioning
manifest checks passed. A new live fork was not created in this rollout.
Backend 173 is the prior Helm revision. Helm rollback does not revert
the live CPU patches or the storage cutovers.

## Portal running environments resource summary

November 14, 2026. Backend **175** and Portal UI **60** add a
read-only table at **Infrastructure Monitoring → Running environments**.
The platform owner can search and sort, filter by project type and
Production or Staging, and pause the 30-second refresh. Each running
environment has one row that links to the branch's historical Monitor.
A SaaS subscription and its linked Production project use the same row.

The live sampler returned all eight numeric metrics for 12 environments
across seven SaaS Production instances, two regular Production instances
and three regular Staging instances. Verified disk used and capacity on
a disposable SaaS instance and on both Construction Kit environments.
Disk measures bound PostgreSQL volumes. Browser fixture checks covered both
project types, the Staging filter, numeric sorting, Monitor links and pause.
Helm preflight limited rollout changes to the backend application and Portal
static assets. The prior release revisions are backend 174 and Portal UI 59.

Portal UI **61** adds a totals footer for the rows matching the current
filters. Combined RAM percentage uses total RAM used divided by total RAM
limit when all matching rows report both. The other metrics sum available
samples and report missing rows when coverage is partial. Chrome verified
all nine columns, combined filters, and missing measurements.

Backend **176**, Portal UI **62**, and Store **39** add CPU requests,
CPU limits, and RAM requests to both running resource tables and their
filtered totals. Requests use effective Kubernetes pod requests for the
running Odoo and PostgreSQL pods. Limits sum configured limits of regular
containers when all provide them. The live sampler showed Construction Kit
PRD and disposable SaaS at 0.75 CPU cores and 1.5 GiB RAM requested,
with a 3-core combined limit. Construction Kit STG-1 showed 0.35 cores
and 768 MiB requested, with a 2-core combined limit. Chrome verified
the filter totals in both interfaces. Rollback points are Store **38**,
Portal UI **61**, then backend **175**. Store **39** uses image digest
`sha256:3f5f558e3c4d923fb70db7b525ba854fddb8ed91526a61656f08a16830205138`.

## Regular and SaaS Production sizing

November 14, 2026. Backend **177** makes new regular Production and default
SaaS reservations use the capped Production storage class, with 2 GiB
for PostgreSQL and 2 GiB for rollback. Limits are 1 Odoo core, 2 PostgreSQL
cores, and 1 GiB RAM per container. Production requests total 0.75 CPU
cores and 1.5 GiB RAM. Live Store defaults independently confirmed the
same limits and 10-day SaaS retention. A subscription and its linked PRD
project share one environment. Explicit larger SaaS reservations use the
legacy pool when an eligible pair exists. Staging retains its own pool,
0.35 core and 768 MiB combined requests, and a 1-core PostgreSQL limit.
Odoo and PostgreSQL each have a 1 GiB limit in Staging.

Migrated `hmlab-ee20-verify` first, then `construction-saas-kit` PRD.
Verified each PostgreSQL archive, restored database fingerprints, copied
and verified ten total rollback files, and restored both daily schedules.
Preserved the four old volumes under Retain. Production's 2 GiB database
profile targets 512 MB of WAL. All three regular Staging Odoo rollouts
and both Production login checks passed. Talabat and Aqary workloads
were outside the migration scope. Backend **176** is the prior release and a Helm
rollback leaves the live storage migrations in place.

November 14 fresh provisioning used the normal Portal Create Project flow
for `sizing-regular-1114` (Odoo 20.0 Community) and Store signup and approval
for `sizing-saas-1114` (one-seat Odoo Construction). Production placed the
regular project on `k8s-w01` and the SaaS subscription on `k8s-w02`.
Each bound two separate 2 GiB claims in `hmlab-production-capped-local`
for PostgreSQL and build rollback. All four mounted backing devices
measured 2,147,483,648 bytes each. The SaaS daily backup job was enabled with
a 10-day retention setting.

Both PRD builds succeeded and retained rollback snapshots. Both Odoo HTTPS
login endpoints returned HTTP 200. Each had ready Odoo and PostgreSQL pods
with zero restarts. The live pods requested 250m CPU / 512 MiB RAM for Odoo
and 500m CPU / 1 GiB RAM for PostgreSQL, with limits of 1 core / 1 GiB
and 2 cores / 1 GiB respectively. Store's provisioning provider reported
the Construction subscription ready and showed both 2 GiB volumes.
Talabat and Aqary were outside the test scope.

November 14 cleanup removed `sizing-regular-1114` through the Portal and
retired `sizing-saas-1114` through Store Admin after verification of final
backup `final-saas-5b2bd1e95de245e6abfc90ba7-270347daa3d2`. Kubernetes had no
remaining deployments, databases, PVCs, routes or jobs for either target.
All four capped 2 GiB PVs were Available with no claim reference. Talabat
and Aqary retained the same ready pods and both Odoo login endpoints returned
HTTP 200.

The post-cleanup snapshot supported **two additional default SaaS Production
instances**, one per worker. `k8s-w01` had 3.40 unreserved CPU cores,
9.90 GiB unreserved RAM and 160.60 GiB disk available. `k8s-w02` had 3.03
unreserved cores, 9.17 GiB unreserved RAM and 155.52 GiB disk available.
Both met the live placement minimum of 1.5 unreserved cores, 8 GiB of both
unreserved and host-available RAM, and 28 GiB of free disk, including build
scratch and disk reserve. Each worker had one eligible local PV pair, which
set the limit for this snapshot.

### Production storage pool expansion

November 14, 2026. Added 18 unbound 2 GiB local volumes per worker,
bringing the available pool to 20 volumes on `k8s-w01` and 20 on `k8s-w02`.
The storage class is `hmlab-production-capped-local`. Pool PV names run
from `hmlab-production-<worker>-pool-01` through `pool-20`. Each points to
`/var/lib/hmlab-volumes/production-capped/pool-NN/data` on its worker.
Each backing device measured 2,147,483,648 bytes and its ext4 systemd
mount was active and enabled at boot. The 36 new backing files are fully
allocated. Worker disks had 124.59 GiB and 119.50 GiB available after
the expansion. All 40 PVs were Available with no claim reference,
providing 20 storage pairs across the two workers. Existing tenant
volumes were outside the change. Talabat and Aqary login pages both
returned HTTP 200. Provisioning uses the existing placement checks.

## Control-plane memory resize

November 14, 2026, around 4:50 p.m. Cairo time. Increased Proxmox VM 201
(`k8s-cp01`) from 8 GiB to 16 GiB with ballooning disabled. Preflight found
no active Kubernetes Jobs or HMLAB builds in progress. The shutdown command
timed out while the guest was shutting down. Confirmed the VM reached the
stopped state before changing its memory and starting it again.

After boot Kubernetes reported 16,377,712 KiB capacity and 16,275,312 KiB
allocatable on `k8s-cp01`. API readiness passed including etcd, all three
nodes reported Ready, and the API audit log received fresh events. Portal
and Store deployments were ready. Portal, Store and both Talabat and Aqary
login endpoints returned HTTP 200 during the restart checks. The worker
VM allocations were outside the resize scope.

## Second Proxmox host and worker migration

November 14, 2026. `hmlab2` (`hmpve`) management moved to `10.0.0.70/24`
on `vmbr0`, resolving a collision with the HMLAB gateway at `10.0.0.60`.
The local SSH alias and the verified SSH host key work at the new address.
The approved 16 TB Seagate drive uses GPT and ext4, mounted by UUID at
`/mnt/pve/hmlab-16tb`. Proxmox registers it as an image store with the
mountpoint guard enabled.

Moved VM 203 (`k8s-w02`) using a stopped VMA backup with a verified SHA-256
after transfer. Proxmox required the original `vzdump-qemu-203-*.vma.zst`
filename. The restored 200 GiB disk and cloud-init disk are on `hmlab-16tb`.
The guest retained IP `10.0.0.53`, its MAC address, and Kubernetes node UID.
The destination VM has 20 vCPUs, 48 GiB RAM, and autostart enabled. The
original VM and archive are retained on `hmlab`, with the VM powered off
and autostart disabled. Keep only one copy running. The old disk reflects
the cutover point and lacks writes made on the migrated VM after startup.

Added `pool-21` through `pool-30` on `k8s-w02`. The ten additional 2 GiB
backing files are fully allocated and mount at boot. At the final check,
the worker had 30 eligible available PVs, 15.60 unreserved CPU cores,
38.16 GiB unreserved RAM, and 99.72 GiB available guest disk. That supports
15 more default SaaS instances under the placement rules. This is a sizing
estimate. The move did not include provisioning or load testing 15 tenants.

All three Kubernetes nodes became Ready. Registry and Prometheus recovered.
The two Store pods in image pull backoff were replaced after registry
recovery. Both Store deployments became ready. Portal, Store, Talabat and
Aqary returned HTTP 200, and project databases reached their desired
ready instance counts after the first worker move.

### Remaining Proxmox VM cutovers

Moved VM 204 (`hmlab-backup`) first, then VM 201 (`k8s-cp01`). Each move
used a cold VMA archive with SHA-256 verification after transfer and retained
the guest MAC. VM 204 kept both disks and the `HMLAB-BACKUP` data disk serial.
RustFS health at `10.0.0.54:9000` returned HTTP 200. VM 201 kept its 16 GiB
RAM configuration and API address at `10.0.0.51`. API readiness, all three
node identities, and a fresh audit event were verified after startup.
The original VMs are stopped with autostart disabled. The migrated copies
use `hmlab-16tb` and have autostart enabled.

The cutover archives for these VMs are retained under
`/var/lib/vz/dump/hmlab-final-cutover-20261114/` on `hmlab` and
`/mnt/pve/hmlab-16tb/hmlab-cutover-archives/` on `hmlab2`.

VM 202 (`k8s-w01`) powered off after the graceful shutdown command timed
out. The cold archive checksum matched on `hmlab2`. Proxmox continued
flushing writes to the 16 TB disk after reporting 100% archive read.
The VM booted with the same MAC, IP `10.0.0.52` and Kubernetes node UID.
Kubernetes reported 16 CPUs and 39.07 GiB allocatable RAM from the VM's
40 GiB allocation. Containerd recovered after its first startup timed out.
All 20 capped pool mounts on this worker passed the backing-file checks.
The original VM is stopped with autostart disabled. The migrated copy
has autostart enabled and retains the old archive on both hosts.

All four running VMs now share the `hmlab2` host and its 16 TB drive.
The stopped Ubuntu cloud template (9000) remains on `hmlab`. Keep only
one copy of each VM running. The source copies and archives are cutover
snapshots and lack subsequent writes on the new host.

The gateway rescheduled to `k8s-w02` during the worker outage. After
`k8s-w01` rejoined, both tenant databases became Ready on their original
bound volumes and their Odoo login routes returned HTTP 200. All 12
project database clusters and both Portal database instances were Ready.
Portal and Store returned HTTP 200 through the LAN gateway, registry `/v2/`
returned the expected HTTP 401, and RustFS health returned HTTP 200.
Store PostgreSQL failed over to `k8s-w02` during the cutover. Its standby
reconnected on `k8s-w01` and finished recovery after a standard checkpoint
advanced WAL on the primary. Both Store database instances were then Ready.
The disposable Odoo 20 restore deployment and database also became Ready.

The placement check passed on both workers with fresh telemetry. The 20
available PVs on `k8s-w01` supply 10 additional default SaaS instances and
the 30 available PVs on `k8s-w02` supply 15. Each instance needs two 2 GiB
volumes on the same worker, one for PostgreSQL and one for rollback. The
capacity estimate uses current Kubernetes requests and the Production
admission rules. It has no multi-tenant load-test result.

### Post-cutover health check

November 14, 2026, around 7:45 p.m. Cairo. All four VMs ran on
`hmlab2`. The Kubernetes API was Ready and all three nodes reported no
memory, disk or PID pressure. All 12 project databases were healthy, and
both Portal and Store PostgreSQL clusters had two Ready instances each.
Portal, Store, the Talabat and عقارى Odoo login routes and RustFS returned
HTTP 200 through the LAN checks. The registry returned its expected 401.

GitHub triggered checks-only build `build-738a6d70fa7df2a98f433720244191bf`
on the disposable Construction Kit branch `codex/post-migration-health-1114`
at existing commit `b5dcc220`. The job ran on `k8s-w01` and passed all
242 Odoo tests in about four minutes. Both workers stayed Ready, with no
reported pressure. On `k8s-w01`, Prometheus sampled a peak one-minute disk
busy rate of 88.94%, CPU I/O wait of 6.41%, and mean I/O latency of 18.64 ms
during the build. Repeat those measurements during overlapping builds and
backups to assess sustained capacity.

Downloaded the November 14 scheduled archive for each tenant from its own
RustFS prefix on the migrated backup VM. Both matched their recorded byte
lengths and SHA-256 checksums and passed ZIP and manifest validation.
Both CronJobs were enabled. The November 15 scheduled archives still need
their [first post-cutover verification](#first-scheduled-backups-after-the-2-gib-cutover).

## Proxmox host monitoring

November 14, 2026: Portal backend revision **179**, UI revision **64**.
Infrastructure Monitoring → Proxmox is available to the platform administrator.
Choose `hmlab2` (`hmpve`) or `hmlab`, and a range from one hour to 14 days.
Current column charts show package temperature, manufacturer thresholds
reported by the sensors, and fan RPM. The line charts share a time cursor
across temperature, RPM, load averages (1, 5 and 15 minutes), CPU, memory,
disk throughput and network throughput. The core temperatures are expandable.
Longer ranges display the highest sampled temperature per interval.

Both hosts run `hmlab-proxmox-exporter.service`, bound to the LAN IP with
access restricted to the three Kubernetes node addresses. The
[exporter installer and scrape config](../infra/hmlab/monitoring/proxmox)
keep the setup reproducible. Existing Prometheus scrapes every 30 seconds,
including when the Portal is closed. Retention is configured for 14 days
and capped at 8 GB; history starts with the rollout. There is no thermal
alert or fan control in this change.

The deployed backend returned all expected panels. `hmlab2` reported two
CPU packages, 40 core-temperature channels and seven `hp-wmi-sensors`
fans. `hmlab` reported one CPU package, eight core channels and no fan RPM
through this driver. Chrome verified the columns, shared load cursor and
host and range selectors using the deployed UI and synthetic browser data.
The live API denied anonymous access and neither exporter answered from the
laptop. Talabat and عقارى resources were unchanged and both login pages
returned HTTPS 200. In one sampled comparison the packages on `hmlab2`
were 65°C and 70°C, with high/critical thresholds of 85°C/95°C and CPU fans
at 907/941 RPM. Review the temperature gap, fan response and sustained load
during the overnight backups and over the next week.

Helm reached the release Secret size ceiling. The Portal now uses a Node
loader for selected compressed modules; the repository guard verifies that
the compressed files match their source. The scoped release comparison
confirmed the previously deployed modules are identical after decompression,
with only the Portal application and UI asset ConfigMaps and Deployments
changing. To revert the Portal view, use the previously deployed backend
178 and UI 63. Removing the collectors is separate: remove
`ScrapeConfig/proxmox-hosts` and stop/disable the two new exporter services.

## Next action

DigitalOcean is parked until the user picks a start date; see
[DigitalOcean: cost report and one portal](#digitalocean-cost-report-and-one-portal-for-both-environments-repository-only)
for the pending list. The items below are HMLAB work.

**Done (2026-11-28): audit runs 5–7 fixes deployed** (`platform-setup` 332, `odootec-store` 83, `odootec-demos` 16,
`demos-engine` 30 on current `main`, `hmlab-sftp` 6) and customer report v1.4 issued in the repository. Orphaned Staging
backup check (read-only, portal's own credential, 2026-11-28): the bucket holds one `*-stg-<12 hex>/` folder, and its
Staging is live, so there is nothing to clean. The optional hardening from the audits is deployed too
(portal 333, Demos Engine 31, Demos 17).

**Pending (added 2026-11-28): roll out the audit run 9 hardening that is merged but not live** (#584, see
[Audit run 9 hardening](#audit-run-9-hardening-2026-11-28--merged-in-584-c4ac657-demos-deployed-odootec-demos-19)).
Each needs the owner's go-ahead for its own step.

1. **Odoo image rebuild.** *Built, tested and pinned 2026-11-29; `build-e2e-test` (3) and `odoo10-test` switched (see the
   entry at the top). New projects get them since `platform-setup` 335.* The next build carries the Odoo 10 and Odoo 20 session checks (sessions older than
   7 days refused on read), the Odoo 10 Connect checks (archived and sign-up template users refused), the
   root-owned `/etc/odoo/odoo.conf` and the symlink-chain check in `refresh_sources.py`.
   - It is a bigger job than a Helm upgrade. Each image is built on the host from the owner's Enterprise sources
     (`images/odoo-enterprise`; the `odoo-enterprise-images` session has done these builds before).
   - *Done 2026-11-29:* customer projects moved to a module layer on their own base (see the entry at the top).
   - First, if wanted in the same build: add the 7-day check to the Odoo 18/19 copy
     (`apps/portal/chart/modules/hmlab_shared_state_legacy/session_store.py`), which does not have it yet.
2. **CI runner VMs.** Re-render the cloud-init for the CI VM and the publish VM, re-create both on Proxmox, and
   reinstall the two controllers on the host (`providers/hmlab/ci-runner`, [PROXMOX-CI-RUNNERS.md](PROXMOX-CI-RUNNERS.md)).
   - CI is down while that happens, and it changes the Proxmox host, so it needs the owner's go-ahead.
   - The changes are small: the IPv6 firewall rule, the package cache keys and the unredirected token header.
     Nothing is at risk meanwhile, so it can wait for a convenient time.

**Pending (added 2026-11-28): customer security questionnaire answer set.** Draft ready answers (about 60–80) for
the standard questionnaires customers send (SIG Lite, CSA CAIQ): access control, encryption, backups, incident
response, change management, vendor management. Source every answer from the customer report v1.4
(`docs/reports/OdooTec-Infrastructure-Security-Overview.pdf`) or the repository, mark planned items as planned, and
keep internal names out. Re-check it whenever the report changes (`scripts/report-claims-check.sh`).

**Owner move to `heshammostafa07`: done 2026-11-22** (see
[Portal owner moved to heshammostafa07](#portal-owner-moved-to-heshammostafa07-platform-setup-267-2026-11-22)).
Left from it:

- **Owner, by hand:** archive `heshammostafa77/saas-ff65dbe7d73943a3a8c09ae46` (aqary) and
  `heshammostafa77/saas-d37ca2a5dda24417baa60ecc2` on GitHub. Their purge records already say
  "archived" or will on the next hourly check, because the portal now treats `heshammostafa77`
  repositories as another account's.
- **Pending, owner decision:** move the 20 retired `saas-*` repositories and records to
  `heshammostafa07`. This is only needed to restore a retired client from its final backup: restore
  requires `fullName == heshammostafa07/<slug>`. Per client: the owner transfers the repository; then
  the records' `fullName`, `repository`, `saasSeed.repository` and `saasUpdate.source` are rewritten
  as in [OWNER-CUTOVER-RUNBOOK.md](OWNER-CUTOVER-RUNBOOK.md) W3.
- Delete `~/.hmlab/owner-cutover-20261122-1801/` on cp01 (rollback copies) after 2026-11-29.
- The demos engine moved too (`demos-engine` 28, see above).

The [Proxmox cutover](#remaining-proxmox-vm-cutovers) is complete. Start
with the backup verification, then continue with the follow-ups below.

1. **First post-cutover daily backups.** After 3:00 a.m. Cairo time on
   November 15, verify the Talabat and عقارى CronJobs completed against
   their migrated PRD databases. Check the job result and timestamps, then
   download each archive from its own RustFS project prefix and verify byte
   length, SHA-256, ZIP integrity and the job, project, branch and database
   in the manifest. Also record the first automatic run under the
   [Calico enforcement policy](#scheduled-backup-and-wan-follow-up). See the
   [backup evidence](#first-scheduled-backups-after-the-2-gib-cutover) for
   the most recent completed verification.
2. **Post-migration monitoring.** After the overnight backups and after
   one week of normal activity, review the [SaaS memory limits](#saas-memory-limit-rollout),
   PostgreSQL and WAL growth, rollback volume occupancy, and worker disk
   latency during builds and backups. Keep the original Retain PVs reserved
   and source VMs powered off during the recovery window. The worker sizing
   supports an estimated 10 additional default instances on `k8s-w01` and
   15 on `k8s-w02`. Validate sustained tenant load and overlapping builds
   and backups before relying on that density for production planning.

For Store Admin monitoring, see the [live resource summary](#store-admin-running-saas-resource-summary)
on `codex/security-job-network`.

For pre-launch security work, resume the [exposure and isolation review](#public-exposure-and-saas-isolation-review).
Use the [security checklist](SECURITY-READINESS.md#resume-the-disposable-test)
for the remaining checks and launch criteria.
For the header work, continue from the
[opt-in header candidate](#opt-in-header-and-reporting-candidate) and the
[real GitHub OAuth rehearsal](#real-github-oauth-rehearsal). Resume the
[live rollout verification](#live-hsts-and-store-report-only-csp) and
review aggregate Store CSP counts during the seven-day trial.

For installer recovery work, start at the
[verified external image backup](#verified-external-image-backup). Use installer
branch `codex/hmlab-recovery-refresh` and the recorded candidate for the isolated
registry import and digest-verified pull drill. Fresh-cluster acceptance follows
under separate deployment authorization.

For job network isolation, see [backend 167 enforcement](#namespace-wide-job-database-enforcement)
on `codex/security-job-network`. Continue the remaining pre-launch security
checks in the security checklist.

For sizing work, use the [DigitalOcean sizing workflow](#target-saas-sizing-with-worker-failover)
from `codex/saas-target-sizing` and check the installed Portal UI revision.
Compare request headroom and measured build peaks for the intended migration
scenario. The disk pilot currently covers the Construction Kit only. Confirm the [deployment progress flow](#project-deployment-progress)
on the next normal project creation. Once Property and Fund
Kit repositories are linked and pinned, rehearse upgrades on their
disposable tenants before selecting any customers. The
[scheduled rollout](#scheduled-construction-rollouts) is available for the next
administrator-approved selection. The
[backup addon release](#disposable-construction-backup-addon) passed the
disposable upgrade. Store Admin showed `a1b59550` as both Installed and
Pinned for Talabat, عقارى and the disposable Construction tenant after the
operator's PRD rollout on November 13. For the next Construction release,
verify the live pin, merge the reviewed `main` changes into the Kit's
`PRD`, confirm the HMLAB Production build, then select the reviewed `PRD`
commit in SaaS Packages. Follow the [rollout runbook](CONSTRUCTION-KIT-UPGRADES.md)
for individual or scheduled upgrades in Store Admin. The restored disposable Construction
subscription is available for signed-in inspection of Usage, Backups and
Odoo logs. The retired disposable subscription shows its verified final
backup. See the [usage checkpoint](#saas-subscription-usage-and-performance).

For the separate SFTP task, resume the public SFTP upload and resume test on one selected Staging branch.
Pull `codex/odootec-store`, verify the live cluster context and Helm revisions,
then follow the [SFTP runbook](SFTP-BACKUP-UPLOAD.md#wan-troubleshooting-checkpoint).
The later November 11 check already confirmed hostname resolution and the
expected Ed25519 host key from `odootecsrv1`. Recheck the hostname and pinned
key from that uploader before the test. Use the earlier WAN troubleshooting
steps if the connection fails.

Confirm the intended Staging branch and its SSH access policy, then verify an
interrupted synthetic ZIP upload resumes, passes SHA-256, and reaches isolated
validation. Stop at isolated validation. Record the branch, resume offset,
validation outcome, and any temporary settings restored after the test.

The separate PRD import still needs its
[missing Odoo 20 addons](SFTP-BACKUP-UPLOAD.md#production-import-results).

The following paragraph refers only to already completed HMLAB live work:

No implementation remains pending for the approved Production PostgreSQL profile,
resource budgets, proxy alignment or lifecycle work. Pull the latest main and
recheck current capacity/revision before new work. Monitor memory, CPU throttling,
query latency, connections and backup health as business traffic increases; this
lab verification is not a peak-load benchmark. Keep the existing branch limits.
Do not blindly reapply one-time migrations, change Staging profiles or delete
private recovery/backup files without reviewing their retention and restore needs.

## Managed SaaS clients retired (2026-11-22)

The owner retired every managed SaaS client through Store Admin ahead of the owner move. Verified on
the catalog and cluster afterwards:

- All 20 `project-saas-*` records are in retirement phase `retired`. The six that were live (KFC
  `kfc`, talabat `talabt`, aqary `aqary`, `mango`, `comcrete`, `loadtest1`, all `.dev.odootec.com`)
  each have a verified final backup. Four failed provisionings were discarded (no data).
- No SaaS Deployment, CNPG cluster or HTTPRoute remains in `hmlab-projects`; only the construction kit
  (Production and one Staging) runs there.
- "Delete retired subscription" (purge: prune to final + 2 newest backups for 12 months, archive the
  repository) ran for 3: aqary, `3a94…`, `d37ca2a5…`. The other 13 keep all backups and unarchived
  repositories; running the purge later is optional.
- Repository archiving needs a permission the HMLAB App lacks: aqary (`saas-ff65…`) and `saas-d37ca2a5…`
  show "not archived" and the portal retries hourly. Archive them by hand on GitHub.
- Tenant-specific follow-ups elsewhere in this checkpoint (Talabat and aqary daily backups, SaaS
  memory-limit monitoring) no longer apply to running sites; the final backups are the record.

## GitHub App reinstalled on heshammostafa77 (2026-11-22)

Preparing the owner move, the owner transferred the private HMLAB App (ID 5612858) to `heshammostafa07`.
GitHub deleted its only installation (`178586792` on `heshammostafa77`): `/app/installations` was empty
and token requests returned 404, so builds, rebuilds, managed SaaS provisioning and push webhooks for the
23 `heshammostafa77/...` projects stopped. Running Odoo sites, customer-owned projects and sign-in were
unaffected; no build was in progress.

- The owner transferred the App back (accepted on `heshammostafa77`) and installed it on All
  repositories: installation **184677538** (35 repositories visible, tokens issued).
- `platform-setup` revision **265**: rendered from the chart stored in revision 264 (the live release
  differs from `main`, which has undeployed changes), only `github.installationId` changed;
  `--reset-then-reuse-values --wait`; manifest equals the render; values diff is that one line.
  `/api/projects` 200, `/github/login` 303, the new pod issues installation tokens.
- Pushes made to `heshammostafa77/...` repositories during the gap were not delivered; rebuild those
  branches if any were pushed.
- Lesson: a private App can only be installed on its owner's account, so the App moves only as part
  of the owner cutover.

## Alertmanager e-mail alerts (2026-11-16)

PR #41 (`cf6e9f5`) enabled Alertmanager in `hmlab-monitor` (kube-prometheus-stack
92.18.0, Helm revision 2 → **3**, 17:30 UTC). One Alertmanager v0.34.2 pod
(`alertmanager-hmlab-monitor-kube-prometh-alertmanager-0`) e-mails warning and
critical alerts to `hmr@odootec.com` from `HMLAB Alerts <saas@odootec.com>`
through the Google Workspace relay (`smtp-relay.gmail.com:587`, STARTTLS
required, IP-authorized, no stored password). Watchdog and info alerts are
muted; repeat interval 12 h. The `alertmanager` NetworkPolicy was applied
before the upgrade. Details: `providers/hmlab/manifests/monitoring/README.md`.

Verification:
- Server dry run against the live release added only the Alertmanager
  resources and the Prometheus `alerting.alertmanagers` block.
- Prometheus lists the Alertmanager as active; Alertmanager loaded the config
  (`owner-email` and `null` receivers).
- `PrometheusNotConnectedToAlertmanagers` cleared. The five known
  `KubeJobFailed` warnings in `hmlab-projects` (age out 2026-11-20/21) were
  routed to `owner-email`; the relay accepted the first e-mail
  (`alertmanager_notifications_total{integration="email"} 1`, 0 failed).

Rollback: set `alertmanager.enabled: false` and run the same `helm upgrade`
(or `helm rollback hmlab-monitor 2 -n hmlab-monitoring`). Silences live in an
emptyDir and are lost if the pod restarts.

### Readable alert e-mails (2026-11-16)

PR #43 (`9b2fd63`) added `alertmanager.templateFiles.hmlab-email.tmpl` after
the owner found the default e-mail hard to read. `hmlab-monitor` Helm revision
3 → **4** (17:39 UTC); only the Alertmanager config Secret changed (server dry
run). The template was rendered first with `amtool template render` in the live
pod against the real `KubeJobFailed` alerts. After the reload, a test alert
`HMLABTestEmail` (warning, `hmlab-monitoring`, ends after 5 minutes) was sent
through the relay without failures (e-mail notifications 2 → 3, 0 failed); it
produces one firing and one resolved e-mail. Rollback:
`helm rollback hmlab-monitor 3 -n hmlab-monitoring`.

## Control-plane disk wait and etcd build-source cleanup (2026-11-16)

Diagnosis (read-only): `k8s-cp01` (2-core KVM VM, one 80 GB disk) averaged
~0.4 cores of iowait; the disk did ~72 small writes/s at ~9.5 ms (40 % busy),
almost all from etcd and the apiserver audit log. API writes were only ~12/s
(mostly leader-election lease renewals). etcd reported WAL fsync avg 29.5 ms
(p99 ≤ 128 ms; guidance < 10 ms), backend commit p99 ≤ 256 ms and 93,882 slow
applies. All four VMs sit on Proxmox host `hmlab2` (`10.0.0.70`, storage
`hmlab-16tb`), which itself shows ~0.9 cores of iowait: the storage is slow for
etcd. **Open:** move cp01's disk (or `/var/lib/etcd`) to SSD storage.

etcd also held **647 MB** (default quota 2 GiB, no `--quota-backend-bytes`), of
which ~555 MB were build source ConfigMaps in `hmlab-projects`
(`build-<id>-src-N`, `build-<id>-runner`). The portal never deletes them (no
owner references; L4 only expires the Jobs), and a busy day (29 builds on
Nov 13) adds ~300 MB. Reaching the quota would trigger etcd's NOSPACE alarm and
stop all cluster writes.

Cleanup (owner-approved):
- Kept every build whose sources are mounted by a Deployment, a ReplicaSet with
  replicas, a running pod, or referenced by a non-terminal build (none were
  active): 12 builds, 182 MB.
- Deleted 765 ConfigMaps of 38 finished builds (32 succeeded, 4 rolled back,
  2 failed; 372 MB). Build records (history in the portal) were kept. Manifest
  with project, branch and commit SHA per build:
  `/var/lib/hmlab-operations/build-source-cleanup-2026-11-16.json` on
  `k8s-cp01`; sources can be re-fetched from GitHub at those SHAs.
- After compaction, saved an etcd snapshot
  (`/var/lib/hmlab-operations/etcd-pre-defrag-2026-11-16.db`, 647 MB, mode 600;
  delete after a week) and ran `etcdctl defrag` (2.95 s). DB 647 MB → **181 MB**.

Verification: no etcd alarms, `/readyz` ok, 44/44 Deployments ready, 17/17
CNPG clusters healthy, all 375 ConfigMap mounts of project Deployments resolve,
no new failing pods or control-plane restarts. Cluster-wide ConfigMaps
1,301 (555 MB) → 536 (184 MB).

Automatic pruning (portal revisions 192–193): the build worker now deletes,
while the queue is idle (at most every 10 minutes, 200 ConfigMaps per pass),
the sources of builds finished for at least 15 minutes that the project's
`<environment>-odoo` Deployment and running pods do not mount; build records
and sources without a record are kept (`pruneSources()` in
`apps/portal/chart/app/builds.mjs`).

- Revision 192 (PR #45, `211db76`, 18:25 UTC): the first pass failed safely
  with "Kubernetes response exceeded the bounded size limit": it listed the
  sources with their data (~180 MB) against the client's 16 MiB cap. Nothing
  was deleted.
- Revision 193 (PR #46, `bb40353`, 18:34 UTC): records come from the
  existing records query; sources are listed as PartialObjectMetadata (238 KB
  for 369 sources, measured from the portal pod). The audit log shows the
  first pass's source listing (200) 3 s after start, with no error line and
  0 deletions (nothing was prunable after the manual cleanup). Each rollout
  changed only `builds.mjs.gz` and the pod checksum (server dry run); no build
  was active.

## SaaS subscription reconciliation and orphan retirement (2026-11-16)

The Store "Running SaaS instances" (4), portal "Running Odoo environments"
(7 SaaS) and "SaaS Subscriptions" (5) pages disagreed. Read-only comparison of
the Store `subscriptions` table, portal `portal_catalog.records` and the
`saas-*-odoo` Deployments in `hmlab-projects` found:

- Three running disposable test projects with no Store subscription (their
  `saasOrderId` was not in the Store): `44c960b7` "Disposable backup restore B",
  `86a2c6e4` "Disposable backup restore C", `e8856d72` "HMLAB managed
  provisioning smoke test". They used uncapped 10 Gi `hmlab-project-local`
  volumes, hence "Disk used —".
- `f0c747ac` "Disposable isolation 58a6ec1e a": provisioning failed on Nov 14
  (21 attempts); Store `failed`, portal `saasPhase: failed`, nothing in the
  cluster, but it kept showing "Needs attention" and reserved its address.
- "7 of 12 running" means 7 SaaS of 12 running Odoo environments (UI wording).

Actions (owner-approved). Pre-change copies of the four portal records and the
Store row: `/var/lib/hmlab-operations/saas-retire-*-2026-11-16.json`.

- The three orphans were retired through the portal's managed retirement
  (`POST /api/internal/managed-saas/managed-<order>/retirement`, called inside
  the portal pod): `prepare` → verified final backups
  (`final-saas-<project>-<id>`) → `delete` confirmed with each hostname. All
  reached `retired` by 18:50 UTC; their workloads, databases, routes and
  secrets are gone and their six volumes are `Available`.
- `f0c747ac`: there is no supported path to retire a failed subscription
  (Store retirement needs `ready`; request deletion needs `review`/`declined`
  without an instance; portal retirement needs `ready`). It was edited
  directly: Store `status` `failed` → `retired`; portal record patched with
  the catalog's own optimistic update (revision 184 → 311) to `deleting: true`
  and `saasRetirement.phase: retired` (`manual: true`), which the retirement
  controller ignores. DNS is a wildcard, so no record to remove.

Result: Store ready = portal active SaaS projects = running `saas-*`
Deployments = 4 (talabat, عقارى, Construction restore drill, isolation c).

Open: a supported "retire failed subscription" action; talabat's Store record
has no company name or Odoo subdomain (host `talabt.dev.odootec.com`); five
earlier retired records remain in the portal catalog with `deleting: true`.

## Retire failed subscriptions (2026-11-16)

PR #48 (`233f234`) added a supported retirement for subscriptions that failed
during provisioning, replacing the database edit used earlier the same day.
`saasPhase: failed` is set only while queued or provisioning, so such a
subscription never served the customer and is discarded without a final
backup.

- Portal revision **194** (dry run changed only
  `saas-retirement.mjs` and `managed-saas.mjs.gz`): retirement action
  `discard` (exact hostname, no active builds/imports, no Staging, partial
  database UID recorded) → `discarding` → existing `deleteEnvironment`
  cleanup → `retired`. `prepare`/`delete` refuse failed subscriptions and
  `discard` refuses ready ones.
- Store revision **52** (image
  `registry.dev.odootec.com/odootec-store@sha256:60a0a9e18b20b3407198d768091724db5c64337246c9d21733eb78a06060c93a`
  from publish-images; dry run changed only the web and worker image): admin
  "Retire failed subscription" panel; the retirement job marks `ready` or
  `failed` rows retired; a failed subscription without an instance is retired
  in the Store, confirmed by its ID.

Verification: no active builds, provisioning or retirements before either
rollout; portal 0 restarts, clean logs; read-only status calls returned the
discard view for the manually retired `f0c747ac` and the normal view for
talabat (no destructive call was made against a live subscription); Store
pods on the new digest, `store.dev.odootec.com` serves the new bundle, no
errors in web or worker logs. The discard flow itself is covered by the new
portal and Store tests; no failed subscription exists to exercise it live.

## k8s-cp01 disk moved to NVMe (2026-11-16)

Fixes the control-plane disk wait diagnosed earlier the same day. Proxmox
host `hmlab2` (`10.0.0.70`, reports itself as `hmpve`, PVE 9.2.26) has a
Samsung PM981a 512 GB NVMe whose `local-lvm` thin pool (`pve/data`,
372 GB) was empty; all VMs were on the 16 TB hard drive (`hmlab-16tb`).

- Before: etcd snapshot `etcd-pre-ssd-move-2026-11-16.db` (SHA-256
  `18ab71aa…c79944`) in `/var/lib/hmlab-operations/` on cp01 and
  `/mnt/pve/hmlab-16tb/hmlab-cutover-archives/` on hmlab2.
- `qm disk move 201 scsi0 local-lvm` ran online as systemd unit
  `cp01-disk-move-202611162131` on hmlab2 (Result=success). VM 201 kept
  running; `scsi0` is now `local-lvm:vm-201-disk-0` (`discard=on`,
  `iothread=1`, cache none; 21 % of 80 GB used). The previous image is kept as
  `unused0: hmlab-16tb:201/vm-201-disk-0.raw`.

Same 2-minute measurement before and after:

| | Before (HDD) | After (NVMe) |
| --- | --- | --- |
| etcd WAL fsync avg | 30.1 ms | **2.8 ms** |
| fsyncs ≤ 8 ms / ≤ 32 ms | 25 % / 64 % | 86 % / 100 % |
| etcd backend commit avg | 38.8 ms | **2.7 ms** |
| slow applies in window | 22 | 0 |
| cp01 disk write latency | 8.7 ms | 0.9 ms |
| cp01 iowait | 32 % | 2 % |

Health after the move: 3/3 nodes Ready, `/readyz` ok, no control-plane
restarts, 41/41 Deployments ready, all CNPG clusters healthy, only the known
alerts (5 `KubeJobFailed` until Nov 20–21, Watchdog).

Next: after a few days without problems, delete `unused0` (`qm disk unlink 201
--idlist unused0 --force`). Rollback: `qm disk move 201 scsi0 hmlab-16tb`.
Workers 202/203 (200 GB disks, tenant databases) remain on the hard drive; the
NVMe has ~290 GB left, not enough for both.

## Tenant database resources and restart time (2026-11-16)

**talabat Store record** (owner-approved, name only, no address change):
subscription `786e8cec` had no company name or Odoo subdomain; set
`company_name = 'talabat'`, `odoo_subdomain = 'talabt'` to match the live host
`talabt.dev.odootec.com` (guarded update; previous row in
`/var/lib/hmlab-operations/store-talabat-786e8cec-before-2026-11-16.json`). The
Store now reports `talabt` as taken.

**SaaS PostgreSQL CPU limit 1 → 2 cores**, matching Git production projects:
- Stored SaaS defaults (`subscription-activation-codes.saasSizingDefaults`)
  `postgresCpuMillis` 1000 → 2000 through the portal's `sizing-defaults` API
  (new subscriptions).
- All four live subscriptions through the per-subscription `sizing` API.
  CloudNativePG restarted each database pod (~3.5 min each, mostly the 180 s
  smart-shutdown wait); failed Odoo login checks: isolation c 6 in 21 s,
  restore drill 17 in 66 s, عقارى 4 in 13 s, talabat not measured (healthy,
  login 200 afterwards).
- The code default in `apps/portal/chart/app/saas-sizing.mjs` was raised to
  2000 (PR #53, `9e907a9`, portal revision **196**; dry run changed only
  `saas-sizing.mjs`; 0 restarts, stored default still 2000), so a fresh
  install or a reset of the stored defaults also uses 2 cores.

**Tenant PostgreSQL `smartShutdownTimeout` 180 → 15 s:**
- Live `kubectl patch` on all 9 `hmlab-projects` CNPG clusters; the field
  applies without restarting PostgreSQL (all instance pods unchanged).
- Measured on `saas-1d76ed31…`: a rolling restart takes **32 s** instead of
  ~210 s; the client-visible gap (~18 s) is the PostgreSQL stop/start itself.
- Portal revision **195** (PR #51, `ced23e2`; dry run changed only
  `staging-capacity.mjs` and `project-workload.mjs.gz`) creates new tenant,
  SaaS and staging databases with it. 0 restarts, no errors, 9/9 clusters
  healthy at 15 s.

Resulting per-project limits (requests / limits):

| | SaaS subscription | Git production | Git staging |
| --- | --- | --- | --- |
| Odoo | 0.25 CPU, 512 MiB / 1 CPU, 1 GiB | same | same |
| PostgreSQL | 0.5 CPU, 1 GiB / 2 CPU, 1 GiB | same | 0.1 CPU, 256 MiB / 1 CPU, 1 GiB |
| Volumes | database 2 GiB + rollback backup 2 GiB | same | same |

## Capacity alerts for volumes and PostgreSQL memory (2026-11-16)

PR #55 (`1aeb6d7`) added PrometheusRule `hmlab-monitoring/hmlab-capacity`
(`providers/hmlab/manifests/monitoring/alerts.yaml`, applied with
`kubectl apply`), e-mailed through Alertmanager:
`HMLABVolumeUsageHigh` (80–90 %, warning, 15 min), `HMLABVolumeAlmostFull`
(> 90 %, critical, 5 min), `HMLABPostgresMemoryHigh` (80–90 % of the memory
limit, warning, 15 min), `HMLABPostgresMemoryCritical` (> 90 %, critical,
5 min) and `HMLABPostgresOOMKilled` (critical). Prometheus loaded the rules
40 s after apply; all five evaluate with `health=ok`, `state=inactive`
(largest volume 38 % full, PostgreSQL at most 16 % of its limit over 24 h).
Build-backup volumes are only mounted during builds and are not covered.

CI for this PR first failed because GitHub Actions stopped all jobs: the
account (GitHub Free) had used its $12 included Actions compute for November
and had no budget. The owner added an Actions budget of $15/month (stop at
the limit); the re-run passed.

## LimitRange and ResourceQuota for hmlab-projects (2026-11-16)

PR #57 (`d314c51`) added `providers/hmlab/manifests/project-limits.yaml`,
applied with `kubectl apply`:

- ResourceQuota `tenant-capacity`: requests.cpu 20, requests.memory 40Gi,
  pods 100, persistentvolumeclaims 60, requests.storage 300Gi (about twice the
  7-day peak of 9.6 CPU / 19.3 GiB / 40 pods; workers have 36 CPU / 86 GiB).
  Usage at apply: 5.56 CPU, 11.3 GiB, 21 pods, 18 claims, 36 GiB.
- LimitRange `tenant-container-defaults`: containers without values get
  requests 25m/32Mi and limits 500m/256Mi; one container may use at most
  16 CPU / 64 GiB (the SaaS sizing maximum).

Before applying, a pod from every distinct pod spec in the namespace (11
resource shapes) was dry-run in a temporary namespace with the same objects:
all admitted; a 21-CPU container was rejected. After applying: 12/12
Deployments ready, all CNPG clusters healthy, dry-run pods in the real
namespace admitted (Odoo keeps its own resources; the subscription
placeholder gets the defaults), no quota `FailedCreate` events. Existing pods
were not changed. If the quota is reached, new pods are refused with
"exceeded quota" events; raise the values in the manifest.

## Off-host etcd snapshots (2026-11-16)

CronJob `kube-system/etcd-offhost-snapshot`
(`providers/hmlab/manifests/etcd-offhost-snapshot.yaml`) runs daily at 02:30
UTC on `k8s-cp01`: `etcdctl snapshot save` → `etcdutl snapshot status` → tar.gz
of `etcd.db` + `/etc/kubernetes/pki` → `openssl enc -aes-256-cbc -pbkdf2 -iter
600000` → `s3://hmlab-postgres/hmlab-etcd/k8s-cp01/<UTC>.tar.gz.enc` plus a
`<UTC>.json` manifest (SHA-256 of snapshot, bundle and ciphertext). Retention 14
days, at least the 7 newest. Encryption is required: Secrets are not encrypted
at rest in etcd on this cluster. Alert `HMLABEtcdSnapshotStale` (warning) fires
after 36 h without a successful run.

Secrets (created by the owner, not in Git): `kube-system/etcd-snapshot-key`
(`passphrase`; off-cluster copies in `hmlab2:/root/hmlab-etcd-snapshot.key`,
root 600, and the owner's password manager) and `kube-system/hmlab-rustfs`
(copy of the RustFS credentials).

First run and restore check (2026-11-16 21:11 UTC): snapshot 214 MB, 2,619
keys, revision 11593446, uploaded as `20261116T211123Z.tar.gz.enc` (158 MB). A
separate Job downloaded it, verified the ciphertext, bundle and snapshot
SHA-256 against the manifest, decrypted it, unpacked 21 pki files and ran
`etcdutl snapshot status` on the result: same hash `31e363f`, revision and key
count as the original.

Restore (cp01 lost; run on a rebuilt control-plane VM with the same address):
1. Download the newest `.tar.gz.enc` and `.json` from
   `hmlab-postgres/hmlab-etcd/k8s-cp01/` (RustFS `https://10.0.0.54:9000`).
2. `openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in <file>.tar.gz.enc
   -out bundle.tar.gz -pass file:hmlab-etcd-snapshot.key`, then compare
   `sha256sum` with the manifest and `tar xzf bundle.tar.gz`.
3. Restore `pki/` to `/etc/kubernetes/pki`, run
   `etcdutl snapshot restore etcd.db --data-dir /var/lib/etcd` (with the
   member name and peer URL of `k8s-cp01`), then `kubeadm init phase` for the
   control-plane static pods, or restore `/etc/kubernetes` from the VM backup.
4. Check `kubectl get nodes` and the workloads; workers re-join with the
   restored CA.

## OdooTec Console admin redesign live (2026-11-17)

PR #61 (merge `b776d65`, CI and Publish images green on `main`) restyles the
Store admin and the React portal UI in the odootec.com brand (berry `#9A036C`,
Plus Jakarta Sans + Cormorant Garamond self-hosted, OdooTec logo). No server,
schema or chart template changes in the Store; the public Store pages are
unchanged.

- **React UI** `platform-ui-preview` revision 64 → **65** (01:57 UTC). Render
  diff against live: only `server.mjs` (CSP adds `font-src 'self'`; serves
  `woff2`/`png` assets) and the packaged bundle (213 KB; stale `._*` files
  dropped). `/projects` and `/ui-preview/` 200, JS/CSS/fonts/logo 200 with
  correct types, CSP header includes `font-src 'self'`.
- **Store** revision 52 → **53** (01:58 UTC), image
  `registry.dev.odootec.com/odootec-store@sha256:b207bd08ba93e2d13fbb3df54f90ee2cdbea1d5c10876553f5dfd54c42cc82b7`
  (CI build of `b776d65`, Trivy gate passed). Render diff: image only; schema
  hook Job ran. `/`, `/admin`, `/account` 200, `/api/health` ok, new
  JS/CSS/fonts/logo 200; web and worker Running, no errors in logs.
- Not checked by a signed-in administrator yet (admin needs MFA).

Rollback: `helm rollback platform-ui-preview 64 -n hmlab-platform` and
`helm rollback odootec-store 52 -n odootec-store` (image `sha256:60a0a9e1…`).

## Portal dark mode live (2026-11-17)

PR #63 (merge `05b14f2`) adds dark mode to the React portal UI: moon/sun button
in the main, project and SaaS workspace headers (choice kept per browser,
otherwise the system setting); legacy `styles.css` colours use the Console
tokens; log, shell and monitor panes stay dark in both themes.

`platform-ui-preview` revision 65 → **66** (02:15 UTC). Render diff against
live: only the JS/CSS bundle names and contents; server and chart unchanged.
`/projects` and `/ui-preview/` 200, new bundle 200 and contains the theme code,
CSP unchanged. During the pod switch (~10 s) a page from the old pod could
request old bundle names and get 404 until reload.

Rollback: `helm rollback platform-ui-preview 65 -n hmlab-platform`.

## Portal landing page live (2026-11-17)

PR #65 (merge `be8f3f7`) replaces the signed-out "Your Projects / Sign in"
screen with a landing page (`apps/ui/src/Landing.tsx`, `landing.css`): dark
CSS-drawn hero, release flow, GitHub sign-in, CSS-only product preview,
features, how it works and FAQ. No pricing, buy or documentation links.

`platform-ui-preview` revision 66 → **67** (02:51 UTC). Render diff against
live: only the JS/CSS bundle; server, CSP and chart unchanged. `/projects`,
`/ui-preview/`, `/api/projects` 200; new bundle 200; headless Chromium against
the gateway rendered the landing page with no console errors.

Rollback: `helm rollback platform-ui-preview 66 -n hmlab-platform`.

## Pre-update backup to RustFS live (2026-11-17)

PR #66 (merge `0711d9f`), from the 2026-11-17 build pipeline review
(Odoo.sh alignment, finding F4). Production rollouts of an existing database
now also write an off-node backup of type `update` ("Before update", Job
`update-<build hash>`, comment `Before update to <sha>`) to the project's
RustFS prefix while Odoo is stopped; the upgrade waits for it and for the local
rollback dump. Local rollback dumps are pruned to the newest
`buildLocalSnapshots` (default 2) and check pods delete their PRD dump.
Details: [environment lifecycle](ENVIRONMENT-LIFECYCLE.md#pre-update-backup-odoosh-style).

- `platform-setup` revision 196 → **197** (03:33 UTC), `--reuse-values` from a
  clean export of `0711d9f`. Render diff against live: only `builds.mjs.gz`,
  `github.mjs.gz`, `projects.html.gz`, `project-backups.mjs`,
  `snapshot-guard.py`, `backup-worker.py` and the app checksum. No build was
  active. Portal pod Ready, 0 restarts, no errors logged; `/healthz`,
  `/projects`, `/api/projects` 200; the ConfigMaps carry the new code.
- `platform-ui-preview` revision 67 → **68** (03:35 UTC). Render diff: only the
  JS bundle and `index.html`; the source diff since revision 67 is the
  "Before update" label. `/projects`, `/ui-preview/` 200; new bundle 200 and
  contains the label; CSP unchanged.

**Not yet exercised:** no Production rollout has run since the upgrade. On the
next one, confirm `update-…` appears in that project's backups with type
`update`, its ZIP SHA-256 matches the record, maintenance grows by about the
backup duration (~10–15 s), and its `-build-backups` volume keeps at most two
`-production.dump` files. The DigitalOcean installer's vendored chart copy is
not updated.

Rollback: `helm rollback platform-setup 196 -n hmlab-platform` and
`helm rollback platform-ui-preview 67 -n hmlab-platform`, or set
`provisioning.backups.preUpdateBackup: false` (keeps the code, restores the old
behaviour).

## Production crons and outgoing mail (deployed, not enabled)

Branch `feat/prd-crons-mail` (2026-11-17), Odoo.sh parity item 1 from the build
pipeline review. Adds `provisioning.productionRuntime` (`cronThreads`,
`smtpEgress`, both off by default) for new Production projects and
`scripts/production-runtime.mjs` for existing ones. Details:
[environment lifecycle](ENVIRONMENT-LIFECYCLE.md#production-runtime-scheduled-actions-and-outgoing-mail).

Read-only plans on 2026-11-17 (`--cron-threads 1 --smtp-egress on`): every
Production database has **no active outgoing mail server** and no queued e-mail.
The four SaaS tenants each have 37 overdue active scheduled actions,
`construction-saas-kit` and `hmlab-ee20-verify` 2. Staging is refused.

PR #69 (merge `3cfdd1f`) deployed as `platform-setup` revision 197 → **198**
(03:48 UTC), `--reuse-values` from a clean export of `3cfdd1f` (so PR #70,
merged afterwards, is not included). Render diff against live: only the new
`production-runtime.mjs`, `project-workload.mjs.gz` and the app checksum; the
installed values have no `productionRuntime`, so defaults (off) apply. No build
was active. Pod Ready, 0 restarts, no errors logged; `/healthz`, `/projects`,
`/api/projects` 200. Afterwards: no `*-smtp-egress` policy exists and every
Deployment still runs `--max-cron-threads=0`. Portal rollback:
`helm rollback platform-setup 197 -n hmlab-platform`.

Not enabled anywhere. Decision (2026-11-17): customers
configure their own outgoing mail server in Odoo; the platform provides no
default relay. Before enabling a project, tell its owner to add one, otherwise
mail is marked as failed. Rollback for an enabled project:
rerun the script with `--cron-threads 0 --smtp-egress off --apply`.

## Portal sign out live (2026-11-17)

PR #70 (merge `f3e93d7`) adds sign out: `POST /github/logout` in
`apps/portal/chart/app/github.mjs` (same-origin `Origin` only, clears
`hmlab_session` and `hmlab_oauth`, `no-store`, 303 to `/projects`), and in the
React UI an account menu (avatar → "Signed in with GitHub as …" → Sign out)
plus a sign-out icon in the project and SaaS workspace headers.

- **platform-setup** 198 → **199** (03:49 UTC). Revision 198 (PR #69, another
  session) was being rolled out at the same moment; this upgrade waited for it
  and was rebuilt from `f3e93d7` so the render diff against 198 was only
  `github.mjs.gz` (+ app checksum). Live checks: same-origin POST → 303
  `/projects` with both cookies `Max-Age=0`; cross-origin POST → 403;
  `/projects`, `/api/projects`, `/setup`, `/github/login` unchanged; no errors
  in the pod log.
- **platform-ui-preview** 68 → **69** (03:50 UTC). Render diff: JS/CSS bundle
  only; bundle contains the sign-out form and the revision 68 backup text.

Sessions stay stateless signed cookies: sign out ends the session in that
browser; a copied cookie remains valid until it expires (8 h).

Rollback: `helm rollback platform-ui-preview 68 -n hmlab-platform`, then
`helm rollback platform-setup 198 -n hmlab-platform`.

## Staging fresh copy and Rebuild live (2026-11-17)

PR #73 (merge `99fde4c`), Odoo.sh parity item 3 from the build pipeline review.
Staging builds can run on a fresh, neutralized copy of Production (new build
phases `copying` and `refreshing`, Jobs `<build>-copy` and `<build>-refresh`),
and Builds gets **Rebuild** for the newest Development or Staging build
(Staging rebuilds always copy). Default `provisioning.stagingFreshData: rebuild`
(not set in installed values) keeps Staging data across pushes.
Details: [environment lifecycle](ENVIRONMENT-LIFECYCLE.md#staging-fresh-copy-and-rebuild-odoosh-style).

- **platform-setup** 199 → **200** (06:35 UTC), `--reuse-values` from a clean
  export of `99fde4c`. Render diff against live: only `builds.mjs.gz`,
  `github.mjs.gz`, `infrastructure.mjs.gz`, `projects.html.gz`, the
  infrastructure job regexes and the app checksum. No build was active. Pod
  Ready, 0 restarts, no errors logged; `/healthz` and `/api/projects` 200,
  `/projects` and `/setup` 303 as before; unauthenticated
  `POST /api/project-builds?rebuild=` → 403.
- **platform-ui-preview** 69 → **70** (06:36 UTC). Render diff: JS bundle and
  `index.html` only; bundle contains "Rebuild with fresh data" and the
  "Copying Production data" phase label.

Not yet exercised on a real build. Verify with one Staging Rebuild: the `-copy`
Job reaches Production's database, the check and refresh succeed, Staging shows
Production records with mail servers and crons neutralized and Connect working,
and the Staging volume keeps no `-source.dump`.

Rollback: `helm rollback platform-ui-preview 69 -n hmlab-platform`, then
`helm rollback platform-setup 199 -n hmlab-platform`.

## Store public redesign live (2026-11-17)

PR #75 (merge `4f34e8c`) redesigns the public Store in the odootec.com brand:
home (hero with the three kits, kit cards, how it works, pricing calculator,
included features, FAQ), a page per kit, a four-step subscription wizard with a
live price summary, split sign-in / create-account pages, and the customer
plan card. Kits: Odoo Construction SaaS Kit, Odoo Property Management Kit,
Odoo Fund Management Kit. Demo prices (USD per user per month 39 / 29 / 49;
3/6/12/24 months save 5/10/15/20 %) are display-only; the request API and the
database are unchanged. Kit pictures are drawn app screens (`kit-preview.jsx`).

`odootec-store` revision 53 → **54** (09:31 UTC), image
`registry.dev.odootec.com/odootec-store@sha256:aed731af72424368b367d5728ebba4582753d2a727cc66d25b4c4e694113a7f5`
(CI build of `4f34e8c`, Trivy gate passed). Render diff: image only; schema
hook ran. `/`, the three kit pages, `/request`, `/sign-in`, `/create-account`,
`/account`, `/admin` 200; `/api/health` ok; headless Chromium against the
gateway: no console errors or CSP reports, no horizontal overflow at 390 px.

Rollback: `helm rollback odootec-store 53 -n odootec-store` (image `sha256:b207bd08…`).

## Build pipeline end-to-end test and refresh fix (2026-11-17)

New portal project `build-e2e-test` (Odoo 20.0, repository
`heshammostafa77/build-e2e-test`) was driven through 25 builds: Production
first build, clean upgrade with migration, syntax error, failing test, upgrade
that fails only on the real database (rolled back, corrupted row restored),
README-only, superseded push, deleted installed addon (refused); Development
clean/broken/Rebuild; Staging fork from PRD, clean, broken, real-DB failure
(rolled back), Rebuild with fresh data; portal merge STG-1 → PRD (code only,
Production data kept, pre-update backup taken). All gates behaved as designed.

One defect: every Staging **Rebuild with fresh data** failed in the `refresh`
Job (`syntax error at or near "$"`) because Kubernetes collapses `$$` to `$`
in container commands. Staging was restored by the rollback path. Fixed by PR
#77 (merge `0537498`, named tag `$hmlab$` plus a regression test) and deployed:

- **platform-setup** 200 → **201** (09:46 UTC), `--reuse-values` from a clean
  export of `0537498`; render diff only `builds.mjs.gz` and the app checksum;
  no build active. The retested fresh Rebuild succeeded (copy 5 s, check 67 s,
  refresh 92 s, upgrade 18 s) with current Production rows, Staging-only rows
  gone, sessions cleared and neutralization intact.

Open findings (not fixed): Production/Staging checks do not try to install
not-yet-installed repository addons; failure messages lose the cause (failed
test names, exception line; failed Job logs vanish); expected build-Job
failures fire `KubeJobFailed` for 7 days; first builds initialize an empty
database twice; module-unchanged and README-only Production pushes still stop
Odoo (~35 s) and take two backups; Staging refresh restore is slow for its
size. The test project and repository remain for further tests.

Rollback: `helm rollback platform-setup 200 -n hmlab-platform` (re-breaks fresh
Rebuild).

## Build failure reasons and KubeJobFailed scope live (2026-11-17)

PR #79 (merge `bf8c178`), findings 3 and 4 of the end-to-end build test.

- **platform-setup** 201 → **202** (11:29 UTC), `--reuse-values` from a clean
  export of `bf8c178`; render diff only `builds.mjs.gz` and the app checksum;
  no build active; `/healthz` 200, no errors logged. Live check: a failing test
  pushed to `build-e2e-test` `dev-feature` shows the card line
  `Checks failed: Tests failed (1 failed, 0 error(s) of 3 tests): TestProbe.test_release_record (e2e_probe): AssertionError: False is not true`
  and the record keeps `failureLogs.check` (about 10 KB).
- **Monitoring**: `kubectl apply -f providers/hmlab/manifests/monitoring/alerts.yaml`
  (new group `hmlab-jobs`, HMLAB `KubeJobFailed`), then `hmlab-monitor` 4 → **5**
  (kube-prometheus-stack 92.18.0, `-f values.yaml`, `defaultRules.disabled.KubeJobFailed`).
  Before: repository values equal to live values; server-side dry run changed
  only the stock rule. After: 14 failed portal build Jobs in the cluster, 0
  `KubeJobFailed` alerts. Restore Jobs, backups and other Jobs still alert.

Rollback: `helm rollback hmlab-monitor 4 -n hmlab-monitoring` (restores the stock
rule; the `hmlab-jobs` group can stay or be removed from `hmlab-capacity`), and
`helm rollback platform-setup 201 -n hmlab-platform`.

## No-downtime code rollouts live (2026-11-17)

PRs #81 (merge `d1645c9`), #82 (`8a0867c`) and #83 (`53be28b`), finding 6 of
the end-to-end build test. When the check finds nothing to install or upgrade,
Production and Staging skip maintenance and both backups; the `upgrade` Job runs
while Odoo serves (`BUILD_REQUIRE_NO_CHANGES` refuses if the live plan changed);
the new revision rolls out with `RollingUpdate` (surge 1, none unavailable),
then the strategy returns to `Recreate`. Deployed Odoo pods drain 5 s
(`preStop.sleep`) before stopping. Setting: `provisioning.buildLiveRollouts`
(default `true`).

- **platform-setup** 202 → **203** (11:44, #81), → **204** (11:55, #82: a
  rollout is done only when `status.replicas == spec.replicas`), → **205**
  (12:14, #83: 5 s drain). Each from a clean export, render diff only
  `builds.mjs.gz` and the checksum, no build active, `/healthz` 200.
- Live checks on `build-e2e-test` with a 1-second probe of `/web/login`:

  | Push | Path | Probe errors |
  |---|---|---|
  | L1 code-only (203) | live | 3 — readiness finished early (fixed by #82) |
  | L2 code-only (204) | live | 1 — old pod stopped while still in endpoints (fixed by #83) |
  | L3 version bump 1.0.3 | full: maintenance, rollback dump and `update-` backup | ~32 s maintenance, as designed |
  | L4b serving pod cannot load | live → returned to previous revision after 3 min | old pod never restarted; `rolled_back` with cause |
  | L6 code-only (205) | live | **0** of 296 |

Rollback: `helm rollback platform-setup 202 -n hmlab-platform` (full path for
every build), or set `provisioning.buildLiveRollouts: false`.

## Install warnings live (2026-11-17)

PR #84 (merge `f2045b4`), finding 2 of the end-to-end build test. Production
and Staging checks try to install repository addons that are not installed yet
on the check copy; a failure keeps the build passing but yellow with the cause.
Setting `provisioning.buildInstallCheck` (default `true`).

- **platform-setup** 205 → **206** (12:28 UTC) and **platform-ui-preview** 70 →
  **71** (12:29 UTC), clean export of `f2045b4`; portal render diff only
  `build-runner.py`, `builds.mjs.gz` and the checksum; UI diff only the JS/CSS
  bundle and `index.html`. No build active; `/healthz` 200.
- Live check on `build-e2e-test`: pushing an addon with an Odoo 19-style
  `ir.model.access.csv` deployed without downtime and recorded
  `Cannot install e2e_extra: KeyError: 'ir.model.access' while loading e2e_extra/security/ir.model.access.csv`;
  removing it gave a green build with no warnings.

Rollback: `helm rollback platform-ui-preview 70 -n hmlab-platform`, then
`helm rollback platform-setup 205 -n hmlab-platform`.

## Faster first builds and single-transaction restores live (2026-11-17)

- **platform-setup** 206 → **207** (12:43 UTC): PR #85 (runner cleanup, records)
  and PR #86, finding 5: a new portal project's first check runs on an empty
  local database while its PostgreSQL cluster is created; only the rollout waits
  for readiness. Not yet timed on a new project.
- **platform-setup** 207 → **208** (13:09 UTC): PR #87, finding 7: check copy,
  Staging refresh and rollback restore use `pg_restore --single-transaction`,
  falling back to object by object. Clean export, render diff only
  `builds.mjs.gz` and the checksum, no build active, `/healthz` 200.

Live checks on `build-e2e-test`:

| Check | Before | After |
|---|---|---|
| Rollback drill (version bump, migration fails on the real DB) | ~3.5 min maintenance (P6) | 37 s maintenance, restore 3 s (R2) |
| Staging Rebuild with fresh data | 219 s (refresh 88 s, check restore 43 s) | 83 s (refresh 2 s, check restore 1 s) |
| Root addon layout (`e2e_probe/` at the repository root) | — | detected, no-downtime rollout, served from `/mnt/project-addons` |

Measured on cluster scratch databases: 1.4 MB dump 85.6 s → 1.0 s; 6.6 MB
(1,184 relations) 183 s → 3.3 s. Open: Staging code older than Production is not
flagged after a fresh copy (STG-1 ran e2e_probe 1.0.2 code on a 1.0.3 database).

Rollback: `helm rollback platform-setup 206 -n hmlab-platform`.

## Older-code warning live (2026-11-17)

PR #89 (merge `4a31ff6`). Production and Staging checks add a yellow build
warning for every installed module whose version in the commit is lower than in
the database (Odoo cannot downgrade), e.g. a Staging branch behind Production
after **Rebuild with fresh data**. The build is not failed.

- **platform-setup** 208 → **209** (14:12 UTC), clean export of `4a31ff6`;
  render diff only `build-runner.py`, `builds.mjs.gz` and the checksum; no build
  active; `/healthz` 200.
- Live check on `build-e2e-test` Staging `STG-1` (database 1.0.3 from the fresh
  copy, branch code 1.0.2): a push deployed yellow with
  `e2e_probe: the database has 20.0.1.0.3 but this commit has 20.0.1.0.2 (older). Odoo does not downgrade modules; merge Production into this branch.`;
  after merging `PRD` into `STG-1` the build was green with no warnings. Both
  rolled out without downtime.

State of `build-e2e-test` after the test day: Production and Staging on
`e2e_probe` 20.0.1.0.3 at the repository root, both healthy. Open: timing a new
project's first build (finding 5) and
syncing the DigitalOcean installer's vendored chart.

Rollback: `helm rollback platform-setup 208 -n hmlab-platform`.

## Build pipeline verified on a disposable SaaS tenant (2026-11-17)

No code change. A SaaS subscription is its own `saas-<order>` portal project
(`saasOrderId` links it to the Store order) with its own repository, database and
Deployment; Kit updates push to its `PRD` and run the normal `builds.mjs`
pipeline, so every fix from today applies. `construction-saas-kit` is only the
template. No `kit-<order>` legacy Deployments and no manual pilot links remain.

Six pushes to `PRD` of **Disposable isolation c** (`saas-1d76ed31…`,
`isolation-58a6ec1e-c`), login probed every 0.5 s; talabat and عقارى untouched:

| Push | Result | Probe errors |
|---|---|---|
| New root module, code only | live rollout, 91 s | 1 (old pod predated `preStop`) |
| Second code-only change | live rollout, 86 s | 0 / 139 |
| `mdx_backup_lite` version bump | full path with both backups, 127 s | maintenance only |
| Broken XML data file | failed at check, exact parse error on the card | 0 |
| Upgrade failing only in the Production Job | rolled back, restore ~16 s, previous DB and code | maintenance only |
| Cleanup to the tested release | live rollout, 80 s | 0 / 132 |

Any tenant whose pod predates portal 206 shows one blip on its first live
rollout; later rollouts are clean. The disposable tenant now carries
`mdx_backup_lite` 20.0.1.0.1 (one ahead of the Kit) and test commits on `PRD`.

## Demo data on Development builds live; build regression script (2026-11-17)

PR #92 (merge `bf6af75`): Development builds create their test database with
Odoo demo data (`--with-demo`) unless the project turns off **Load demo data**
(Project Settings → Development Branches). Never applied to Production, Staging or
existing databases.

- **platform-setup** 209 → **210**, **platform-ui-preview** 71 → **72**, clean
  export of `bf6af75`; render diffs only the runner, `builds.mjs.gz`,
  `github.mjs.gz`, the checksum and the UI assets; no build active; `/healthz` 200.

`scripts/build-regression.py` (this PR) ran all 14 cases green before the deploy
(build-e2e-test P1–P5, S1–S4, M1; SaaS isolation c T1–T4): no-downtime rollouts
with 0 failed requests, full upgrades with backups, broken code stopped at the
check, Production-only failure and never-ready revision rolled back.
`e2e_probe` is now 20.0.1.0.5 on Production and Staging; the SaaS tenant is back
on its starting code.

Rollback: `helm rollback platform-setup 209 -n hmlab-platform` and
`helm rollback platform-ui-preview 71 -n hmlab-platform`.

## Staging inactivity stop live (2026-11-17)

PR #93 (merge `e0ffa71`): a Staging environment with no push or build for 90 days
(`stagingIdleDays`) is routed to the new `staging-stopped` page and scaled to zero;
data is kept. A push or **Resume** (Branch Settings → Inactivity Stop) starts it
again. Wording in `docs/ENVIRONMENT-LIFECYCLE.md`.

- **platform-setup** 210 → **211**, **platform-ui-preview** 72 → **73**, clean
  export of `e0ffa71`; render diff only the new module, the `staging-stopped`
  ConfigMap/Deployment/Service, app checksum and UI assets; no build active;
  `/healthz` 200. `staging-stopped` 1/1 and returns 503 with the stopped page.
- Before deploy the oldest Staging was 9 days old; after the first idle checks no
  Staging was stopped and the portal logged no idle-stop errors.

Open: syncing the DigitalOcean installer (now replaced by moving cloud settings
into apps/portal, PR #95).

Rollback: `helm rollback platform-setup 210 -n hmlab-platform` and
`helm rollback platform-ui-preview 72 -n hmlab-platform`. Resume any stopped
Staging first: the rollback removes the `staging-stopped` page its route points to.

## New project first build verified (finding 5) (2026-11-17)

Created `build-e2e-test2` (20.0 Community, HMLAB) in the portal and timed each
step from the Deploy click (UTC): repository +5 s, project record +11 s, Deployment
and PostgreSQL cluster +12 s, checks on the empty local database +16 s,
PostgreSQL Ready +39 s, checks passed +55 s, rollout +62 s, first revision +98 s,
Odoo ready and `/web/login` 200 at **+105 s** (about 150 s for `build-e2e-test`
in the morning). A push of `e2e_probe` at the repository root (no `addons/`)
then deployed live in 64 s; the install check passed and the module appeared
as available in Apps. The project was deleted through the portal (15 resources
removed, no PersistentVolumes left); the GitHub repository is kept.

## Production runtime in Project Settings live (2026-11-17)

PR #99 (merge `3543a10`) and fix PR #102 (merge `d94585b`): project owners switch
Production **scheduled actions** (off, 1 or 2 cron threads) and **outgoing mail**
(`<project>-smtp-egress` policy) per project in **Project Settings → Production
Runtime**, with the safety checks of `scripts/production-runtime.mjs` (shared as
`runtimePlan`). #102 reads queued mail only when Odoo's mail app is installed.

- **platform-setup** 211 → **212** (`3543a10`, with **platform-ui-preview** 73 →
  **74**) → **213** (`d94585b`). Each export render diff showed only app code and the
  checksum; no build active; `/healthz` 200.
- These deploys also shipped the DigitalOcean provider-settings PRs merged in
  between (#95, #96, #98, #100, #101). HMLAB values set none of their settings
  (storage mode stays `local`, build snapshots on volumes, one database instance),
  so HMLAB behaviour is unchanged. `scripts/build-regression.py --suite saas` after
  213: 4/4 passed (T1 live rollout 81 s, 0 failed requests; T2 broken code stopped
  at the check; T3 never-ready revision rolled back, 0 failed requests; T4 back to
  the starting code).
- Read-only check after 213 on all six Production projects: scheduled actions off
  and mail blocked everywhere; no Odoo outgoing mail server configured anywhere;
  overdue scheduled actions 2 (`construction-saas-kit`, `hmlab-ee20-verify`) and 37
  (each SaaS tenant). No project setting was changed.
- `build-e2e-test` was deleted by the owner on 2026-11-17, so the regression
  script's project suite needs a recreated project before its next run; the SaaS
  suite still works.

Rollback: `helm rollback platform-setup 211 -n hmlab-platform` and
`helm rollback platform-ui-preview 73 -n hmlab-platform`.

## Regression project recreated; full suite green on portal 213 (2026-11-17)

The owner deleted `build-e2e-test`; it was recreated from the kept repository
(portal, existing repository, 20.0 Community; Ready 101 s after Deploy). Setup for
`scripts/build-regression.py`: `e2e_probe` installed once on Production with
`odoo -i e2e_probe --stop-after-init` in the Odoo pod, `STG-1` fast-forwarded to
`PRD` (a fork accepts only a branch at or ahead of Production) and forked as
Staging. The script now derives the Staging name the way `forkStaging` does
(`<project>-stg-<sha256(branch)[:12]>`) instead of hard-coding it.

Full run on portal 213 (with the DigitalOcean provider PRDs inactive on HMLAB):
**14/14 passed**. Live rollouts had 0 failed requests (P1, P5, S3, S4, T1, T4; T3
0/446 while the never-ready revision was rolled back); full upgrades kept their
backups; broken code stopped at the check; the Production-only failure rolled back
with the database unchanged; the older-code warning showed on S3. `e2e_probe` is
now 20.0.1.0.7 on Production and Staging; the SaaS tenant is back on its starting
code.

## Construction Kit release path tested end to end (2026-11-17)

`construction-saas-kit` is the Kit development project (repository
`heshammostafa77/construction-saas-kit`). Until now it had none of the Kit modules
installed (23 base modules vs 102 in each tenant), so its builds could not test Kit
upgrades. With owner approval, `initial_database` and its dependencies were
installed once on its Production (`odoo -i initial_database --stop-after-init`,
69 s, 101 modules) and its `STG-1` Staging was rebuilt with fresh data. Kit
changes now get a real upgrade test there before any customer.

Test release (version bump only, no functional change): `base_account_budget`
20.0.1.0.0 → 20.0.1.0.1 on Kit `STG-1` (`b618f99`, Staging upgrade passed), merged
into Kit `PRD` in the portal (`dacb85a`, full upgrade with backups). The owner
pinned `b618f99` (same tree as `dacb85a`) in **SaaS Packages**, then rolled it out
from **Store Admin → SaaS Kit updates** one tenant at a time:

| Tenant | Time | Result |
|---|---|---|
| Disposable Construction restore drill | 121 s | promoted as `8da9755`, both backups, module 20.0.1.0.1 |
| Disposable isolation c | 138 s | promoted as `4b7569f` on top of the tenant's own commits; its own `mdx_backup_lite` change kept |

Each rollout had a maintenance window of about 40 s (module upgrade). talabat and
عقارى were left on `a1b5955` by owner decision; the pinned test release shows as
available for them until a newer release is pinned.

Open: the owner's Store account (`hesham.mostafa@gmail.com`, a customer account)
owns the talabat and عقارى subscriptions and a retired legacy order; planned fix:
separate customer accounts and a Store Admin "transfer subscription" action,
pending the customers' contact emails.

## Store phone menu: Sign in and Admin links (2026-11-18)

- PR #116 merged as `0ac8dcc`. Under 640px the Store header hid its text links, so signed-out visitors had no Sign in and admins had no Admin link; both are now in the menu panel at phone width only.
- `odootec-store` upgraded from revision 56 to 57 with `--reset-then-reuse-values`; only the image changed (rendered chart diffed against the live manifest, server dry-run passed).
- Store image `registry.dev.odootec.com/odootec-store@sha256:bae0720fa743fa48e5146cbdf98f6218bed4e7f476338e2308440ff0da68fcf0` (publish run 44263711357). Revision 56 image `sha256:53e0e53a…` was built from `dab6946`, which this build includes.
- Verified through the gateway: `/healthz` 200, live bundle contains the new menu link, headless Chromium at 390px shows Sign in in the menu with no page errors.
- Not checked: admin view on a real phone (mock-verified only).

## Portal branch sidebar and drag-to-merge redesign (2026-11-18)

- PR #118 merged as `668d977`: Staging + button aligned with its heading and visible in light mode; selected branch is a single card with an accent bar; dragging shows a faded source row, a Production drop zone with a Drop here / Release to merge hint and a floating card; merge dialog shows a Source → Production flow and stat tiles. Animations are off under `prefers-reduced-motion`. No API change.
- `platform-ui-preview` upgraded from revision 74 to 75 (`--reset-then-reuse-values`). Before the upgrade, `668d977^1` was built and produced the live bundle names (`index-CBfOXT35.js`, `index-DK3ZufdX.css`), so revision 74 matched main and only this change was rolled out; the rendered ConfigMap diff touched only the bundle files.
- Verified through the gateway: `/projects` serves `index-ChHcnzOp.js` / `index-DAGvS5Av.css` on repeated requests, and the CSS contains the new merge-flow rules.
- Not checked: a signed-in drag and merge on a real project (mock screenshots only). Rollback: `helm rollback platform-ui-preview 74 -n hmlab-platform`.

## Store admin usage charts two per row (2026-11-18)

- PR #122 merged as `d5014d1`: subscription Usage and expanded monitoring charts show two per row (one below 860 px) with 190 px plots instead of 132 px.
- `odootec-store` upgraded from revision 58 to 59 with `--reset-then-reuse-values`; only the image changed (rendered chart diffed against the live manifest, server dry-run passed). Revision 58 (another session, image `sha256:f48e47d2…` from `8df48b1`) is included in this build.
- Store image `registry.dev.odootec.com/odootec-store@sha256:cdf5cb1413b0046c9de55679cd1dd63049cd5e47dabbe9120c55f54f9fd91902` (publish run 44269113145).
- Verified through the gateway: `/healthz` 200 and the live CSS contains the new chart grid rule. Not checked: a signed-in admin view with real metrics (mock screenshots only). Rollback: Store revision 58.

## Store admin returns to Customers after delete (2026-11-18)

- PR #124 merged as `2f5bbd2`: after a confirmed permanent delete, retired-subscription delete or failed-subscription retirement, the admin lands on `/admin/customers` with a one-time notice (removed from the address so a reload does not repeat it). Preparing the final backup still stays on the page. No API change.
- `odootec-store` upgraded from revision 59 to 60 with `--reset-then-reuse-values`; only the image changed (rendered chart diffed against the live manifest, server dry-run passed). The only Store change between the revision 59 build (`d5014d1`) and `2f5bbd2` is this PR.
- Store image `registry.dev.odootec.com/odootec-store@sha256:f56566ac8e9a45af28b60c5bdb70bbc15950c26ed01b33b96e62abb61b837ebb` (publish run 44276676958).
- Verified through the gateway: `/healthz` 200 and the live bundle contains the new notice. Mock test: POST `action: delete`, redirect to Customers, notice shown, gone after reload. Not checked: a real delete on the live Store. Rollback: Store revision 59.

## Stuck retirements of two drill subscriptions cleaned up by hand (2026-11-18)

- The deletes of **Disposable isolation 58a6ec1e c** (`saas-1d76ed31cc8e4879a5a39fc95`) and **Disposable Construction restore drill** (`saas-b7f4a310fd824e1da9ab1aa94`) were started from Store Admin at 09:21 and 09:24 UTC and stayed in the `deleting` phase. The portal retried every few seconds and stopped at its safety check: "This project has retained storage that requires administrator cleanup." Their 2 GiB volumes had been moved by hand onto the drill StorageClasses `hmlab-c-2gi-rehearsal` and `hmlab-saas-capped-local` (see the capped-storage notes above), which the cleanup path does not delete. Each loop verified the final backup before stopping, so both final backups stayed verified.
- With the owner's approval, for each subscription: hibernated its PostgreSQL cluster (Odoo was already at 0 replicas); emptied the two drill volumes with a one-off Job running the portal's own scrub command; removed the finished build pods that held the rollback claim, the CNPG cluster, both claims and both drill PVs. The two older 10 GiB `hmlab-project-local` volumes from before the 14 Nov move (Released, Retain) were each bound to a temporary claim, scrubbed the same way, then deleted. Sizes before scrubbing: C 656 MiB + 13 MiB (drill) and 246 MiB + 12 KiB (old); restore drill 487 MiB + 14 MiB (drill) and 660 MiB + 114 MiB (old).
- The portal then finished both retirements by itself (workloads, routes, policies, DNS) and set `retired`. Store shows both subscriptions as retired. No PV, PVC, pod, job or cluster for either project remains; the portal log has no further retirement errors. Talabat and Aqary still use their four `hmlab-saas-capped-local` volumes, untouched.
- Removed PVs: `hmlab-c-2gi-postgres`, `hmlab-c-2gi-rollback`, `hmlab-restore-drill-2gi-postgres`, `hmlab-restore-drill-2gi-rollback`, `hmlab-isolation-20261114-w01-1`, `hmlab-isolation-20261114-w01-2`, `hmlab-project-local-w02-01`, `hmlab-project-local-w02-21`.
- Still open: the now-empty drill mounts and their loop backing files on the nodes (`/var/lib/hmlab-volumes/c-2gi-rehearsal` on `k8s-w01`, `/var/lib/hmlab-volumes/restore-drill-2gi` on `k8s-w02`) and the now unused `hmlab-c-2gi-rehearsal` StorageClass need node access to remove. Store Admin shows only "Retirement in progress" while the portal is blocked; surfacing the portal's error there is a follow-up.

## Store admin Requests list shows active requests by default (2026-11-18)

- PR #129 merged as `4e368cb`: the Subscription requests filter opens on **Active requests**, hiding retired, deleted and declined requests; they remain under All statuses or their own status, and a direct link still opens a retired request.
- `odootec-store` upgraded from revision 61 to 62 with `--reset-then-reuse-values`; only the image changed (rendered chart diffed against the live manifest, server dry-run passed). Revision 61 (another session, image `sha256:99c4a4d2…` from `a0fe2f8`) is included; the only Store change on top of it is this PR.
- Store image `registry.dev.odootec.com/odootec-store@sha256:e05d5fbd2519082ce97c3b0dc5be2c7c57c84c21109d549856c9bd5d8568539b` (publish run 44283635391).
- Verified through the gateway: `/healthz` 200 and the live bundle contains the new filter. Mock check: default 8 of 12, All statuses 12 of 12, no page errors. Rollback: Store revision 61.

## Licence enforcement for SaaS subscriptions (2026-11-18, deployed in monitor mode)

- Branch `feat/licence-enforcement`: the portal counts billable Odoo users per managed tenant
  (`GET /api/internal/managed-saas/managed-<id>/users`, read-only psql in the CNPG primary); the
  Store worker records users and expiry, and in `enforce` mode emails over-limit and expiry
  (14/7/1 days) warnings, gives 7 days of grace and suspends through the lifecycle API. Details,
  what counts as a user and the admin overrides: `docs/LICENCE-ENFORCEMENT.md`.
- Admin **Customers** now shows active / included users, expiry and licence labels per instance,
  with a **Licence issues** filter; the subscription Overview has a Licence panel with **Extend
  grace period**. The customer account page shows users, expiry and the deadline notice.
- Chart default `licence.enforcement: monitor` (record only, no email or suspension). Deploy order:
  portal first (new `/users` route), then Store with the schema hook; switch to `enforce` only after
  reviewing the Licence issues filter, since tenants already over their limit are warned at once.
- Verified locally: Store tests 22/22 against PostgreSQL (new `tests/licence.test.mjs` covers
  detection, warning, expiry notices, grace deadline, auto-clear, suspension, overrides and
  retired subscriptions), portal tests, `scripts/check.sh`, and headless screenshots of Customers
  (desktop and 390px), subscription detail and account page with fictional data. Not checked:
  a count on a real tenant (never test on customers' instances).
- Deployed (owner approval): PR #133 merged as `1782e48`. Portal `platform-setup` revision 216 →
  **217** (`--reset-then-reuse-values`; render diff showed only `tenant-users.mjs`, the three
  regenerated `.gz` files and the app checksum; installation ID unchanged). Store `odootec-store`
  revision 63 → **64**, image `sha256:0f316b5a4b0bf503c55d9d395601d2278f0d735d1dc77776095c7fd5ad267c2e`
  (Publish images run 44289106870); render diff showed only the image and the worker's
  `STORE_LICENCE_ENFORCEMENT=monitor`, `STORE_LICENCE_CHECK_MINUTES=60`. Pre-migration backup
  `odootec-store-db-pre-licence` (`20261118T105204`).
- Verified: portal `/healthz` 200; Store `/api/health` 200; schema hook created the licence tables;
  11 accounts intact; the worker checked both ready subscriptions within a minute with no error
  (1 active user each, expiry 2026-12-13 and 2027-11-12); 0 violations and 0 licence emails; the
  live bundle contains the Customers licence columns and filter.
- Still `monitor`: switching to `enforce` (`--set licence.enforcement=enforce`) is a separate owner
  decision. Rollback: `helm rollback odootec-store 63 -n odootec-store` (new tables unused by the
  older code) and `helm rollback platform-setup 216 -n hmlab-platform`.

## Proxmox CI runners (2026-11-18, repository only)

GitHub Actions used 5,698 billed minutes in the repository's first four days (2,507 minutes of job
runtime; each job is rounded up to a whole minute). At that pace that is about $256 a month at
$0.006/min. `ci.yml` can now run on single-use self-hosted runners on a VM on the Proxmox host
`hmlab` (owner choices: GitHub Actions only, `hmlab` with 4 vCPU / 8 GiB, a VM with ephemeral
runners, outbound only with the HMLAB LAN blocked). Code in `providers/hmlab/ci-runner/`. Setup,
cost, security and rollback are in [PROXMOX-CI-RUNNERS.md](PROXMOX-CI-RUNNERS.md).

- The repository variable `CI_RUNS_ON` selects the runner. It is unset by default, which keeps
  `ubuntu-latest`, so merging changes nothing. Fork PRs and the `github_hosted` dispatch input
  always use GitHub-hosted. `publish-images.yml` stays GitHub-hosted (it holds the registry
  password).
- CI now caches pip (installer job) and Docker layers (`type=gha`, CI image builds only).
- Not done: nothing has been created on `hmlab`, and no GitHub token, runner or variable exists.
  The next step is setup steps 1–4 in the document, which need the owner (fine-grained token
  with Administration read/write and the `CI_RUNS_ON` variable). The VM side (dind, the
  PostgreSQL service through the shared network namespace, Trivy and Buildx through
  `DOCKER_HOST`) has not run yet; only the offline tests passed.

## Proxmox CI runner VM created on hmlab2 (2026-11-18)

At the owner's request, the CI runner VM went on `hmlab2` (not `hmlab`: this laptop only trusts
`hmlab2`, which has 80 threads and about 218 GiB free).
- `local` storage now allows `snippets`.
- Template 9000 (Ubuntu 24.04, checksum verified) was created with `create-template.sh`.
- The controller was installed but **not started** (no token yet).
- VM **210** `hmlab-ci-runner` runs at 10.0.0.80 (4 vCPU / 8 GiB, 60 GB `local-lvm`, autostart).

Checks: Docker, the nftables firewall and the runner image work; the Docker Hub mirror runs; the
pinned host key works and the forced command accepts only `status`/`start`. First-boot pulls timed
out intermittently, then recovered. Next: the owner creates the fine-grained token
(`/etc/hmlab-ci/github-token` on `hmlab2`), then starts `hmlab-ci-controller` and sets
`CI_RUNS_ON` ([PROXMOX-CI-RUNNERS.md](PROXMOX-CI-RUNNERS.md#setup) steps 4–5). Rollback:
`qm stop 210 && qm destroy 210`; template 9000 and the controller files can stay or be removed
as described there.

## CI runs on the Proxmox runners; runner VM enlarged (2026-11-18)

The owner saved the fine-grained token on `hmlab2`, the controller started and `CI_RUNS_ON` is set,
so ci.yml runs on VM 210. The first full run on `main` passed all 13 jobs
([44383648169](https://github.com/heshammostafa77/odootec-saas-platform/actions/runs/44383648169)).
With three runners a run took about 18.5 minutes, and runs from several sessions queued behind
each other. With the owner's go-ahead, VM 210 is now 16 vCPU / 32 GiB with 120 GB (partition grown
online) and `MAX_RUNNERS=8`. It was drained first, so no job was cancelled.

The controller unit sets `SyslogLevel=warning`, because `hmlab2`'s journald drops info-level
messages (PR #159). Rollback: `gh variable delete CI_RUNS_ON` (back to GitHub-hosted). To cut
capacity, lower `MAX_RUNNERS` in `/etc/hmlab-ci/controller.env` and restart the controller.

## Main CI runs always finish (2026-11-18)

On the Proxmox runners a CI run outlasted the gap between merges from parallel sessions, and
`cancel-in-progress` cancelled four `main` runs in a row; none had a failing job. `ci.yml` now
cancels only superseded pull-request runs. Pushes to `main` and manual runs use one concurrency
group per commit, so every merge commit gets a full result (owner approved).

## Publishing runner VM 211 (2026-11-18, waiting for a token permission)

Owner approved Option 1: `publish-images.yml` runs on its own on-demand runners.
- VM **211** `hmlab-ci-publish` (10.0.0.81, 8 vCPU / 16 GiB / 60 GB `local-lvm`) is running on
  `hmlab2`: Docker, firewall and runner image are working, and the registry answers 401 from inside.
- `hmlab-ci-publish-controller` (`MODE=on-demand`) starts a runner labelled `hmlab-publish-<run id>`
  only for queued jobs of `publish-images.yml` on `main`. A JIT runner gets only that label (checked).
- The CI controller was restarted on the shared `controller.py` (pool mode unchanged).
- **Blocked:** the token returns 403 on workflow runs. The owner must add **Actions: Read-only** to the
  fine-grained token; the token value does not change. Until then `PUBLISH_RUNNER` stays unset and
  publishing stays GitHub-hosted. Then set the variable, watch the first publish on `main`, and
  delete the variable if it fails. See [PROXMOX-CI-RUNNERS.md](PROXMOX-CI-RUNNERS.md#publishing-runner).

## Caching DNS on the runner VMs (2026-11-19)

Every CI failure since 2026-11-18 was a DNS outage on the HMLAB link ("Could not resolve host" for
about a minute; pings kept working). The VMs used only 1.1.1.1 over plain DNS. Owner approved a
caching resolver: Unbound on VMs 210 and 211, DNS-over-TLS to Cloudflare, Google and Quad9,
`serve-expired` for names already seen, and recursion from the root servers as a last resort. Job
daemons and their containers use `169.254.53.53` (a dummy interface); the firewall still blocks
the LAN. Applied live to both VMs without stopping jobs and checked from the VM, a job-style
Docker-in-Docker daemon and containers inside it. New VMs get it from `render-user-data.py`.

## Publishing runner trial (2026-11-19): back on GitHub-hosted

The owner added **Actions: Read-only** to the token; the publish controller's 403s stopped. With
`PUBLISH_RUNNER=hmlab`, a manual publish of `main`
([44440758982](https://github.com/heshammostafa77/odootec-saas-platform/actions/runs/44440758982))
ran all three jobs on VM 211 runners started on demand. `odootec-store` published in about 4
minutes and `hmlab-sftp-import` in about 19. `portal-catalog` failed: at 02:00 UTC the HMLAB link
dropped (also seen by the controller on `hmlab2`), and `apk add` inside the build hung for 17
minutes before a TLS error. Unbound could not help, since nothing was cached yet for the Alpine
mirror and the link itself was down. As agreed, `PUBLISH_RUNNER` was deleted again, and the failed
job re-ran on GitHub-hosted in about 1 minute, so the run is green. VM 211 and its controller stay
ready, idle and costing nothing. To try again: `gh variable set PUBLISH_RUNNER --body hmlab`.

## Publishing on VM 211 is live (2026-11-19)

At the owner's request publishing was tried again: `PUBLISH_RUNNER=hmlab` set, and a manual
publish of `main` (`1b81d37`,
[44484131831](https://github.com/heshammostafa77/odootec-saas-platform/actions/runs/44484131831))
published all three images on VM 211 runners in about 2 minutes (the Docker Hub mirror was warm).
`PUBLISH_RUNNER` stays set. If a publish fails because of the HMLAB link, re-run the failed job;
to move publishing back to GitHub-hosted, `gh variable delete PUBLISH_RUNNER`.

## CI bottlenecks: cache timeout and 14 runners (2026-11-19)

Job timings showed two bottlenecks. (1) GitHub cache downloads stall on the HMLAB link: a `main`
run (`fb18e93`) was cancelled after `setup-node`'s npm cache download hung for 10 minutes, and a
Trivy cache save took 14 minutes in another run. `ci.yml` now sets
`SEGMENT_DOWNLOAD_TIMEOUT_MINS=2`. (2) A full run has 13 jobs but VM 210 ran 8, so the guard,
installer and image jobs waited 3–4 minutes. Owner approved: VM 210 drained (controller stopped,
busy jobs finished), resized to 24 vCPU / 48 GiB, `MAX_RUNNERS=14`. Only the guard job fetches
full Git history (gitleaks; 662 commits, 5.6 MiB, about 7 s).

## No DNS cache on hmlab2 itself (2026-11-19)

Tried Unbound on the Proxmox host as well. Debian's Unbound AppArmor profile does not work with the
Proxmox 7.0 kernel: every unix socket, including the `socketpair` its worker threads need, is
denied ("failed protocol match"), even with `unix,` in the local override. The owner chose not to
disable the profile on the hypervisor, so Unbound was purged and the host keeps `1.1.1.1`. The
controllers only call the GitHub API and retry on the next poll, and the jobs run on the VMs,
which do have the cache. Do not retry without a fixed AppArmor profile.

## Store admin Customers status column (2026-11-19)

- PR #176 merged as `d1cde00`: the admin **Customers** list shows each instance's status badge in its own **Status** column instead of right after the instance name, so the badges line up; on phones it is a labelled Status row.
- `odootec-store` upgraded from revision 69 to **70** with `--reset-then-reuse-values`; only the image changed (rendered chart diffed against the live manifest, server dry-run passed). Revision 69 (another session, image `sha256:3e36ab38…` from `49c3938`) is included; the only Store change on top of it is this PR.
- Store image `registry.dev.odootec.com/odootec-store@sha256:61154f4aee3497898be8a83d739df8a9929e95d3c8f9ed4c46d15c343a0ace1f` (publish run 44495431594). In the same run the `portal-catalog` image failed (`apk add --no-cache git` exited 1 in the base image); it was not deployed and is unrelated to this change.
- Verified through the gateway: `/admin/customers` 200 and the live bundle contains the new column. Mock check: every badge at the same x on desktop and 390px, no page errors. Rollback: Store revision 69.

## Package cache on CI VM 210 (2026-11-19)

PR 177's first CI attempt lost three jobs: GitHub's cache *lookup* took 6 minutes before the
download even started, which `SEGMENT_DOWNLOAD_TIMEOUT_MINS` does not cover. Owner approved a local
cache: `hmlab-ci-pkg-cache` (nginx read-only proxy for npm and PyPI) runs on VM 210, every job
gets `NPM_CONFIG_REGISTRY`/`PIP_INDEX_URL` pointing at it, and `ci.yml` uses the GitHub npm/pip
cache only on GitHub-hosted runners. Applied live (job script replaced, idle runners recycled with
no job running). Checked on the VM: `npm ci` and `pip download` succeed with registry.npmjs.org,
pypi.org and files.pythonhosted.org blocked, so everything goes through the cache. Serving stale
indexes during an outage is configured (`proxy_cache_use_stale`) but was not observed yet. VM 211
(publishing) does not run it; its jobs only build images.

## Packet-size clamp on the runner VMs (2026-11-19)

The owner suspected the local setup after an image build hung in `npm prune`. Downloads were fast
at every layer (VM, job container, Docker-in-Docker container), but the path to the internet only
carries 1492-byte packets (ISP router 41.32.30.25 replies "mtu = 1492") while every interface uses
1500, so large transfers rely on ICMP "fragmentation needed" and hang when one is lost. That fits
the mid-transfer hangs seen since CI moved to HMLAB. Owner approved: both VMs now clamp TCP MSS
to 1452 in the firewall (`chain clamp`, applied live, counter rising) and set
`net.ipv4.tcp_mtu_probing=1`. Not proven to be the only cause; watch whether hangs stop. The
FortiGate could clamp for the whole LAN.

## Store developer pilot banner and corner ribbon (2026-11-19)

- PR #181 merged as `ff05914`: the public Store's pilot notice is now a solid accent band (the Get started colours) with a **DEVELOPER PILOT** tag and "no payment is collected" in bold. A decorative diagonal **DEV PILOT** ribbon sits in the top-left corner from 1440px wide, where the 1200px header leaves the corner free; narrower screens show only the banner.
- `odootec-store` upgraded from revision 70 to **71** with `--reset-then-reuse-values`; only the image changed (rendered chart diffed against the live manifest, server dry-run passed). No other Store change since revision 70.
- Store image `registry.dev.odootec.com/odootec-store@sha256:dba719b9fe02e58a3f321629f7d9bc8d592c91fd74922318bc536f1c8298fd3d` (publish run 44514943273; all three images published).
- Verified on the live site (headless, gateway address): at 1600px both banner and ribbon visible, at 390px banner only, no page errors. Rollback: Store revision 70.

## Builds retry through short GitHub outages (2026-11-19)

- Incident: the managed SaaS order "Mango" failed provisioning at 12:09 UTC. Its first build could
  not reach GitHub for a few seconds on the home line (`fetch failed`), and one failed request
  moved the queued build, and with it the order, to `failed`.
- Fix: PR #185 (merge `0b3fe76`). A queued build that hits a network error or a GitHub 5xx/429
  stays queued ("GitHub is unreachable; retrying automatically") for up to 15 minutes, then fails
  with the real error. Other errors still fail at once.
- Deployed (owner approval): `platform-setup` revision 222 → **223** (`--reset-then-reuse-values`).
  Before the upgrade the live manifest matched `main`; the render diff showed only `builds.mjs.gz`
  and the app checksum. Verified: pod rolled out, `/healthz` 200, the new code is in the pod.
  Rollback: `helm rollback platform-setup 222 -n hmlab-platform`.
- Mango was discarded on the owner's request through the Store's retirement path (Store
  `retirement` job plus the portal `discard` call); partial resources were removed and the Store
  row is `retired`, so `mango.dev.odootec.com` is free. To do this in the UI: Store admin →
  Customers → the customer → the subscription → **Danger zone** → type the Odoo address →
  **Retire failed subscription**. The Requests page has no retire control.

## CI runners: local Trivy, vulnerability database and pinned actions (2026-11-19)

- Why: every image job installed Trivy from GitHub (`setup-trivy` clones Trivy's repository),
  downloaded the vulnerability database (~30 s) and 8 actions (~14 s) over the HMLAB link; the
  Trivy install timed out twice on 2026-11-19 (curl exit 28, `SSL connection timeout`).
- Code: PR #187 (`ae1b80a`) and PR #188 (`d438b3e`); see `docs/PROXMOX-CI-RUNNERS.md`. Trivy 0.70.0
  in the runner image; `hmlab-ci-cache-refresh` (5 minutes after boot and 01:30/07:30/13:30/19:30
  UTC) keeps `/var/lib/hmlab-ci/trivy/current` (1.7 GB unpacked, read in place by the jobs) and
  `/var/lib/hmlab-ci/actions` (11 archives, 17 MB); `hmlab-ci-job` mounts both read-only and sets
  `ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE`. A database older than 24 hours is ignored (Trivy downloads).
- Applied (owner approval) to VM 210 and VM 211. VM 211's job script kept its own form (no
  package cache, by design); only the read-only mounts were added. The first image rebuild on 211
  failed on a DNS drop (curl exit 6) and succeeded on retry. Both VMs: database built
  2026-11-19 13:02 UTC, next refresh about 19:30 UTC.
- Verified on PR #188's run (44562762963): all three image jobs used Trivy from the image and the
  VM's database; action setup ~3 s (was ~14 s); both Trivy steps 5–13 s together (was ~70 s).
- Still exposed: `actions/checkout` itself. In the same run a `git fetch` hung for exactly 5 minutes
  (curl's default connect timeout, `SSL connection timeout`) before its retry succeeded; the
  `main` run for PR #187 had two such 5-minute checkouts. Not fixed yet.
- Rollback on a VM: `systemctl disable --now hmlab-ci-cache-refresh.timer`,
  `rm -rf /var/lib/hmlab-ci/trivy /var/lib/hmlab-ci/actions`; jobs then download as before.

## CI runners: git stall watchdog live (2026-11-19)

- Why: `actions/checkout` fetches hung exactly 5 minutes (libcurl's built-in connect timeout during
  a stalled TLS handshake; git has no setting for it, `http.lowSpeedTime` tested and does not
  apply) before the retry succeeded. Three such hangs on 2026-11-19.
- Code: PR #190 (`c3179fa`). The runner image installs `vm/git-watchdog` as `/usr/bin/git` (real
  git: `/usr/bin/git.hmlab-real`); fetch/clone/ls-remote/pull are stopped after 60 s without any
  I/O so checkout retries. `HMLAB_GIT_WATCHDOG=0` turns it off.
- Applied (owner approval): runner image rebuilt on VM 210 (16:32 UTC) and VM 211 (16:40 UTC);
  in both images a clone and fetch from GitHub worked through the wrapper (git 2.56.1).
- Verified on VM 210: manual CI run 44567482841 on `main`, 13/13 jobs passed in 5.9 minutes,
  checkouts 6–21 s (including the full-history checkout), the watchdog never fired. VM 211 is
  exercised by the next publish run.
- Also seen: publish run 44562307856 took 19.5 minutes; `docker/build-push-action`'s post step
  spent ~16 minutes uploading a 31 KB build record and summary to GitHub (a 6-minute request
  timeout, then silence). Not changed yet: `DOCKER_BUILD_SUMMARY=false` on the Proxmox runners
  would remove that upload.
- Rollback: on a VM, remove the `git-watchdog` lines from `/etc/hmlab-ci/runner/Dockerfile` and
  run `systemctl start hmlab-ci-refresh.service`.

## Image builds read base images from the runner VM's mirror (2026-11-19)

- Found: from ~20:40 UTC the copper line had latency spikes to 250–320 ms and up to 12% packet
  loss (FortiGate SD-WAN SLA graphs). Four CI runs passed but took 9–19 minutes; each time one
  image job spent 8–15 minutes downloading the 57 MB `node:24-alpine` layer from Docker Hub.
  The runner VMs' Docker Hub mirror was not used for it: BuildKit runs in its own container and
  cannot resolve the name `mirror`.
- Changed (workflows only, no VM change): `scripts/ci/hmlab-buildkit-mirror.sh` gives BuildKit
  the mirror's address on Proxmox runners in `ci.yml` and `publish-images.yml`. GitHub-hosted
  runs are unchanged. Tested on VM 210 with a job-shaped throwaway build: the layer came from the
  mirror in 0.5 s, and `library/node` is now in its cache.
- Merged as PR #210 (`ffa5660`). Its own run showed the main cause was elsewhere: three of four
  image jobs were fully cached from the GitHub Actions layer cache and downloaded every layer
  from it to load the image (37 s to 9 minutes for the 57 MB layer); only the uncached job used
  the mirror (0.3 s). Follow-up: CI on the Proxmox runners no longer reads the GitHub layer cache
  (`cache-from` only on GitHub-hosted runs), so image builds there run from local caches.
- Not done: warming the mirror on a timer (the first job per VM still downloads the layer once).
  Packages fetched inside image builds (`apk`, `npm ci`) still come from the internet.

## FortiGate SD-WAN: copper first, Home 4G as failover (2026-11-19)

- Found (read-only review): the FortiGate (51G, FortiOS 7.0.19) already had a second line, Home 4G
  (`We4G` on `lan3`, behind a 4G router), in one SD-WAN zone with the copper `wan`. Its only rule
  used **Best Quality / latency** (Google DNS check), so new connections moved to 4G whenever the
  copper line's latency rose, for example during uploads; the SD-WAN log showed a switch to 4G and
  back within 7 seconds at 19:56 local. Connections that started on 4G used another public IP and
  path. Whether this contributed to earlier CI or provisioning failures was not established.
- Changed by the owner (~20:05 local): the rule is now **Lowest Cost (SLA)**, `wan` preferred,
  required SLA "Google DNS" (latency 250 ms, jitter 50 ms, packet loss 5%). Copper carries all
  traffic while it meets that; 4G takes over only when it does not. Verified afterwards: rule
  criteria `SLA` with `wan` selected; copper ~42 ms / 0% loss, 4G ~73 ms / 0% loss.
- Not covered: inbound access to the sites still uses copper's public IP, so a copper outage still
  takes the public sites down (a Cloudflare Tunnel or the DigitalOcean move would address that).
  "Default_DNS" out-of-SLA log entries come from a check the rule does not use.
- Rollback: set the rule back to Best Quality, Google DNS, Latency.

## OdooTec tab icon on all three portals; "OdooTec Projects" title (2026-11-20)

- PR #226 merged as `cb1e900`: the Store, Projects portal and Demos portal had no favicon (browsers showed a globe). Each now links `src/console/odootec-icon.png`, a 180px OdooTec mark (the logo's purple T and grey swoosh; PNG chunks IHDR, sRGB, IDAT, IEND only), as `icon` and `apple-touch-icon`. `scripts/check-repository.py` pins it by SHA-256 like the logo. The Projects portal tab reads **OdooTec Projects** (inner pages "<page> · OdooTec Projects"). The UI build keeps the icon as a file (`assetsInlineLimit`), so its preview CSP still allows no `data:` images.
- `platform-ui-preview` revision 81 → **82** (`--reset-then-reuse-values`); the pre-merge build matched the live bundle names, and the render diff showed only the new JS bundle, the icon and `index.html`.
- `odootec-store` revision 71 → **72**, image `sha256:a18a6b2d8324c3734cb7f9a8468c29e771cf9f5a5512ef03cdd329edb53cfc85`; `odootec-demos` revision 7 → **8**, image `sha256:cb757cf1b51f8662b0576b393bc3d7b56f97cd8159ca4e604ef4fb9df4abf250` (publish run 44735560369). Only the image changed in each; Demos revision 7 (another session, from `302b9a5`) is included.
- Verified through the gateway: all three pages 200 with the expected titles and the icon 200 `image/png`. Right after the UI upgrade the icon returned 404 for a few seconds while the old pod terminated. Rollback: UI 81, Store 71, Demos 7.

## Portal: subscription code for an existing repository too; backend 225 (2026-11-20)

- PR #231 merged as `9a7cd36`: the Deploy dialog showed **Subscription code** only for **New
  repository**; with **Use existing repository** it stayed hidden until a repository was picked.
  `requiresSubscription` (`apps/ui/src/create-project.ts`) and the built-in `projects.html` now ask for
  the code in both modes from the start; only an already configured pilot connects without one. The
  backend already required a valid `SUB-…` code for both, so there is no API change.
- `platform-ui-preview` revision 82 → **83** (`--reuse-values`). The pre-merge build of `671b456`
  matched the live release exactly; the render diff showed only the new JS bundle and `index.html`
  (plus the Deployment rollout). Verified in the deployed ConfigMap: the bundle has the new rule.
- `platform-setup` revision 223 → **225** from `9a7cd36` (owner-approved after review). Besides the
  `projects.html` part of #231 this shipped the demo-engine commits `cb876d3`, `37adb50` and `c4895d2`.
  Review for the dev portal: everything new is gated on `github.demos.enabled` (unset here) or on a
  record's `saasDemo`; the WAL change applies only to volumes of 1 GiB or less (dev uses 2 GiB, SaaS
  sizing minimum is 2 GiB); status answers gain `host`/`error` fields, which the Store ignores (it reads
  `id`, `status`, `url`). Revision 225 matches the `helm template` render exactly; values unchanged
  (installation ID kept).
- **Incident, revision 224 (12:47:03–~12:49:30 UTC):** upgraded with `--reuse-values`, which ignores
  new chart defaults. The chart now has `gateway.portalRoute` (default `true`, `false` for the demo
  engine), so the `platform-setup` and `platform-setup-redirect` HTTPRoutes were not rendered and
  `portal.dev.odootec.com` answered 404 for `/api/*` and `/github/*` (static pages from
  `platform-ui-preview` kept working; tenant routes and the Store's internal Service were unaffected).
  Fixed by revision 225 with `--reset-then-reuse-values`; checked: `/api/projects` 200, `/github/login`
  303, HTTP redirect 301.
- **Procedure change:** upgrade `platform-setup` with `--reset-then-reuse-values` (as the Store does),
  and compare `helm get manifest` after the upgrade with the render, including resources that
  disappear, not only those that change.
- Rollback: `helm rollback platform-ui-preview 82 -n hmlab-platform`; backend
  `helm rollback platform-setup 223 -n hmlab-platform` (not 224).

## Portal: project creators (deployed 2026-11-20)

- PR #236 merged as `a0976ce`. The owner grants a GitHub user "can create projects" with a limit
  (Settings → **Project creators**, `/api/admin/project-creators`, owner only). A creator signs in
  without any project grant, creates **new repositories only** (never an existing repository from the
  App installation), needs a subscription code for each project, is limited to `max_projects`
  (checked inside `provisionOne`), and becomes the first Admin of what they create (record fields
  `createdBy`, `createdById`, `createdAt`, `collaborators`). The owner keeps full access.
- Catalog: `scripts/project-creators.psql` applied on `platform-db-2` (primary, database `platform`)
  from `a0976ce`. `portal_catalog.project_creators` exists, is empty, and `portal_catalog_app` may write it.
  Without the table nobody is a creator.
- `platform-setup` 225 → **226** (`--reset-then-reuse-values`). The render diff against 225 showed only
  `project-catalog.mjs`, `project-creators.mjs`, `builds/github/managed-saas/server.mjs.gz` (also
  carrying the demo-only template picker `f660978`, gated on `github.demos.enabled`) plus the
  Deployment rollout. Revision 226 matches the render exactly; values unchanged. Checked:
  `/api/projects` 200, `/github/login` 303, `/api/admin/project-creators` 403 without sign-in.
- `platform-ui-preview` 83 → **84** (`--reset-then-reuse-values`); only the JS/CSS bundles and
  `index.html` changed. The served bundle contains the Project creators screen.
- Not verified: the owner screen and a creator's full flow in a browser, and the GitHub repository
  invitation, which needs the App's **Administration** permission (best effort; logged on failure).
- Rollback: `helm rollback platform-ui-preview 83 -n hmlab-platform` and
  `helm rollback platform-setup 225 -n hmlab-platform`. The table can stay (unused by 225).

## Portal: owner notification bell (deployed 2026-11-20)

- PR #240 merged as `4e9e1db`: a bell beside the account (owner only) lists projects made by project
  creators, newest first, each with the creator, project, repository, creation time and whether the
  creator can reach the repository on GitHub (accepted collaborator, checked with the App's Metadata
  permission). When not, it links to the repository's Collaborators settings. Unread = newer than
  "Mark all as read" (kept in the browser). API: `GET /api/admin/notifications`, owner only.
- `platform-setup` 226 → **227** and `platform-ui-preview` 84 → **85**, both
  `--reset-then-reuse-values`. Render diffs showed only `project-creators.mjs` + `github.mjs.gz`
  and the UI bundles; both deployed manifests match the renders and the values are unchanged.
  Checked: `/api/projects` 200, `/github/login` 303, `/api/admin/notifications` 403 without sign-in.
- Not verified in a browser against live data (no creator projects exist yet).
- Rollback: `helm rollback platform-ui-preview 84` and `helm rollback platform-setup 226`
  (`-n hmlab-platform`).

## Portal: creators wait for GitHub access before Clone (deployed 2026-11-20)

- PR #242 merged as `45f6d8c`: on a project creator's own project the workspace shows
  "Waiting for GitHub access" (repository name, what works meanwhile, **Check again**) and locks
  Clone with the reason, until GitHub confirms they are a collaborator. Owner and other Admins never
  see it. API: `GET /api/project-github-access?project=<name>[&refresh=1]` (project-scoped;
  `{required:false}` unless the signed-in user created the project; refresh at most every 10 s).
- `platform-setup` 227 → **228** and `platform-ui-preview` 85 → **86**, both
  `--reset-then-reuse-values`. Render diffs: `github.mjs.gz` and the UI bundles only; both deployed
  manifests match the renders, values unchanged. Checked: `/api/projects` 200, `/github/login` 303,
  `/api/project-github-access` 403 without sign-in.
- Not verified with a real creator in a browser (none exist yet).
- Rollback: `helm rollback platform-ui-preview 85` and `helm rollback platform-setup 227`
  (`-n hmlab-platform`).

## Portal: Odoo Workers (HTTP, cron, limits) and Outgoing Mail (deployed 2026-11-20)

- PR #249 merged as `1180858`. Project Settings → **Odoo Workers** sets HTTP workers (threaded or
  2–4), **cron workers** (0–2, moved from Production Runtime) and, with 2–4 HTTP workers, the
  per-worker limits `--limit-memory-soft/-hard`, `--limit-time-cpu/-real`, `--limit-request`, in one
  `PATCH /api/projects?project=&workers=[&cronThreads=&allowQueuedMail=][&limitMemorySoft=…]` and one
  restart. Rules in `apps/portal/chart/app/worker-limits.mjs`: (HTTP + cron) × soft limit and the hard
  limit must fit the pod memory limit minus **160 MiB** reserved for Odoo's main and live-chat
  processes (1 GiB pod → 864 MiB, e.g. 2 HTTP + 1 cron at 288/352 MiB). Threaded mode removes the
  limits. A cron change still gets the Production Runtime review (queued mail, active builds).
- Production Runtime is now **Outgoing Mail** (mail only; it never sends a cron value). Production
  Runtime and `scripts/production-runtime.mjs` refuse a cron change that breaks the memory fit.
- `platform-setup` 230 → **231** and `platform-ui-preview` 86 → **87**, both
  `--reset-then-reuse-values`. Live 230/86 matched `main` (`e5f033c`) before the upgrade. Render
  diffs: `production-runtime.mjs`, new `worker-limits.mjs`, `github.mjs.gz` and the UI bundles only;
  deployed manifests match the renders, values unchanged. Checked: `/api/projects` 200,
  `/github/login` 303, new UI bundle served, no errors in the pod log.
- Not yet applied to any project: existing Production pods keep running Odoo's default limits until
  an owner applies Odoo Workers. Portal Project Guide HTML updated; its PDF is not rebuilt.
- Rollback: `helm rollback platform-ui-preview 86` and `helm rollback platform-setup 230`
  (`-n hmlab-platform`).

## Portal: worker-limit suggestions follow the worker counts (deployed 2026-11-21)

- PR #251 merged as `6047775` (UI only). While a project still runs Odoo's defaults, the suggested
  worker limits are recalculated as HTTP/cron workers change (2 HTTP + 1 cron on 1 GiB → 288/352 MiB)
  until the owner types a limit. When the owner's memory limits do not fit, **Fit to this pod** fills
  in the largest that do, keeping time and request limits. `suggestedWorkerLimits` in
  `apps/ui/src/worker-limits.ts` mirrors the server's; a test checks they agree.
- `platform-ui-preview` 87 → **88** (`--reset-then-reuse-values`); `platform-setup` stays 231.
  Render diff: UI bundle only (`index-BxGLJ8M-.js`); deployed manifest matches the render, values
  unchanged. Checked: `/ui-preview/` 200, `/api/projects` 200, `/github/login` 303, new bundle
  served, no errors in the pod log.
- Rollback: `helm rollback platform-ui-preview 87 -n hmlab-platform`.

## Fix: Odoo Workers cron changes crashed (deployed 2026-11-21)

- Bug in `platform-setup` 231: an Odoo Workers Apply that changed the cron count failed with
  `Cannot read properties of undefined (reading 'refusals')` (the handler read `.result` from
  `runtime.review`, which returns `{ status, body }`), before the Deployment patch, so neither cron nor
  HTTP workers changed. Found when `build-e2e-test` Production stayed threaded with cron 0.
- PR #253 merged as `2918fbf`: reads `body.refusals`, answers a failed review with its status, and
  adds an end-to-end endpoint test through the real `projectRuntime` (`githubRoutes` takes optional
  `runtimeFacts` for tests). The test fails on the old code.
- `platform-setup` 231 → **232** (`--reset-then-reuse-values`). Render diff: `github.mjs.gz` and its
  checksum only; deployed manifest matches the render, values unchanged. Checked: `/api/projects` 200,
  `/github/login` 303, fixed code loaded in the pod, no errors in the log.
- The owner must apply Odoo Workers again for `build-e2e-test`; nothing was changed for them.
- Rollback: `helm rollback platform-setup 231 -n hmlab-platform` (brings the bug back).
- Next idea (not started): Production size presets (CPU/memory/disk) in the portal; first check
  whether the storage class allows volume expansion and the nodes' free memory.

## HMLAB: growable storage class `hmlab-lvm` (OpenEBS LVM LocalPV, installed 2026-11-21)

- New 300 GiB virtual disk `scsi1` on k8s-w01 and k8s-w02 (Proxmox storage `hmlab-16tb`, raw,
  Discard on), each made into LVM volume group `hmlab-lvm`. Helm release `openebs-lvm` (chart
  `lvm-localpv` 1.10.1, namespace `openebs`, analytics off) plus storage class `hmlab-lvm` (Retain,
  WaitForFirstConsumer, `allowVolumeExpansion: true`). Details, commands and rollback:
  `providers/hmlab/manifests/openebs-lvm/README.md`.
- Trial: a volume was grown online from 1 to 3 GiB with no pod restart and its data intact. fsync
  latency is about the same as the current root disk. Test resources deleted.
- Nothing uses it yet: existing projects stay on the fixed 2 GiB `*-capped-local` volumes. Next
  (each needs approval): provision new projects on `hmlab-lvm`, a "Grow disk" action in the portal
  (Production size), and moving existing projects one at a time with a backup first.
- **Migration trial done (2026-11-21):** e2e-test Production database moved to `hmlab-lvm` in place
  (add replica on the new class → switchover → remove old instance), then grown online to 3 GiB.
  Same counts, about 5 s of errors at the switchover plus two ~30 s restarts. The old volume
  `hmlab-production-k8s-w01-pool-10` is Released and kept as a rollback. Steps and gaps (build-backups
  volume, Infrastructure disk usage by `-db-1` name, deletion of `hmlab-lvm` volumes):
  `providers/hmlab/manifests/openebs-lvm/README.md`. Do not delete e2e-test until deletion supports it.
- **Portal support deployed (2026-11-21):** PR #261 merged as `355a71f`; `platform-setup` 232 → **233**
  with `--reset-then-reuse-values --set github.provisioning.growableStorageClass=hmlab-lvm` (the only
  values change). Builds, Infrastructure disk usage and project deletion now handle `hmlab-lvm`
  volumes. Render diff: `builds`, `infrastructure`, `project-delete`, `volume-recycling` modules,
  `github.json` (the new setting), PV `patch` in the storage-reader ClusterRole and the checksum. The
  deployed manifest matches the render. Rollback: `helm rollback platform-setup 232 -n hmlab-platform`.
  Next: move e2e-test's rollout-backup volume, then other internal projects one at a time.
- **e2e-test rollout-backup volume moved to `hmlab-lvm` (2026-11-21):** both e2e-test Production
  volumes are now growable. The old pool volumes `pool-10` (database) and `pool-01` (rollout backups)
  are *Released* and kept as rollbacks. Lesson: delete a project's finished build pods before deleting
  its backup claim, or the claim sticks in *Terminating* (pvc-protection) and blocks Production
  builds. Steps: `providers/hmlab/manifests/openebs-lvm/README.md`. A Production build that
  changed a module then wrote its rollback snapshot to the new volume and succeeded (08:22 UTC).
- **Internal environments moved to `hmlab-lvm` (2026-11-21, 08:31–08:44 UTC):** construction-saas-kit,
  hmlab-ee20-verify and five Staging environments, using
  `providers/hmlab/manifests/openebs-lvm/migrate-environment.py`. Counts identical, rollback files
  verified, all healthy, sites 200. The six SaaS
  subscriptions (kfc, talabt, aqary, loadtest1, mango, comcrete) followed at 08:46–08:57 UTC, each
  after a fresh backup. Counts were identical and all sites are healthy, so every volume in `hmlab-projects` is now
  on `hmlab-lvm`. Still on pools: the demos-engine copy. New environments still get pool volumes. Old pool
  volumes are *Released* rollbacks; recycle them after a few quiet days.
- **New environments on `hmlab-lvm` (deployed 2026-11-21):** PR #268 merged as `e5caffd`; `platform-setup`
  233 → **234** with `--reset-then-reuse-values --set github.provisioning.growableNewEnvironments=true`
  (the only values change). New Production, Staging and SaaS environments get their database and
  rollback claim from `hmlab-lvm`. The worker is chosen by `CSIStorageCapacity` free space; no pool
  volumes are used. Render diff: `staging-capacity`, `builds`, `github`, `project-workload` modules,
  `github.json`, the `csistoragecapacities` list permission and the checksum. The deployed manifest
  matches the render. Rollback: `helm rollback platform-setup 233 -n hmlab-platform`, or set
  `growableNewEnvironments=false`. Verified 09:27–09:29 UTC: a new Staging environment,
  `construction-saas-kit-stg-ec12e1cc1a2e`, got its database on `hmlab-lvm` on k8s-w01 (healthy, Production
  counts copied). Its rollback claim bound on `hmlab-lvm` at the first build, which succeeded and kept
  a rollback snapshot; the site answers 200. That claim landed on k8s-w02, because it binds where the
  first build pod runs; this works, but is not co-located with the database. Deleting that Staging from the portal
  (09:30 UTC) removed its cluster, both claims, both PVs, their OpenEBS `LVMVolume` records and the logical
  volumes on both workers, with nothing left in `hmlab-projects`. This is the growable deletion path
  (scrub, then reclaim Delete) end to end. `scripts/check.sh` does not detect a stale `.mjs.gz` twin; `project-workload.mjs.gz`
  nearly shipped stale.
- **Rollback volume next to its database (deployed 2026-11-21):** PR #271 (`51b886a`), `platform-setup`
  234 → **235** with no values change. A new environment's growable rollback claim carries
  `volume.kubernetes.io/selected-node` set to the placement worker.
- **Demos platform on `hmlab-lvm` (2026-11-21):** PR #273 (`23b4dff`); `demos-engine` 13 → **14** with
  `growableStorageClass` and `growableNewEnvironments`. The running demo and both platform databases
  (catalogue and website) moved with identical data. WAL archiving continues, and the demos site
  stayed up apart from 3 failed checks. Rollback: `helm rollback demos-engine 13 -n demos-engine`;
  the old pool volumes are Released. Details: `providers/hmlab/manifests/openebs-lvm/README.md`.
- **Old pool volumes removed (2026-11-21):** the owner approved deleting all 48 *Released* pool volumes
  (32 from today's moves, 16 older `hmlab-project-local` leftovers). PVs, loop mount units, images and
  folders are gone; ~27 GiB of worker root disk freed. All databases and sites were checked healthy
  afterwards. Remaining: ~79 empty pool slots and the pool StorageClasses (separate cleanup with the
  values). Details in `providers/hmlab/manifests/openebs-lvm/README.md`.
- **Pool storage retired (2026-11-21):** PR #277 (`e172b3d`). `platform-setup` 236 → **237** and
  `demos-engine` 14 → **15**, with the storage settings on `hmlab-lvm` and `legacyProjectStorageClass`
  removed (the WAL cap is kept). 79 empty pool slots removed, and the six pool StorageClasses deleted
  after a zero-reference check. Every project and demo is on `hmlab-lvm`; worker root disks are 30 and
  40 GiB used. Rollback: `helm rollback platform-setup 236` / `helm rollback demos-engine 14` (the
  classes themselves would need recreating). Pool manifests in the repo are historical.
- **Production Size in Project Settings (deployed 2026-11-21):** PR #282 merged as `3230a6e`;
  `platform-setup` 238 → **239** and `platform-ui-preview` 88 → **89** (no values change; the UI build is
  `classic`, so the redesign previews' shared code stays off). `/api/project-size`: Small, Medium or
  Large CPU/memory presets for Production Odoo (one restart), refused if the Odoo Workers limits would
  not fit or the worker cannot reserve the memory. Database and rollback disks grow online on
  `hmlab-lvm` (upward only, at most 200 GiB, within the worker's free space). Read-only for SaaS
  subscriptions, whose size the Store owns. The provisioning Role gained `patch` on claims. Live test
  11:04 UTC: the owner grew e2e-test's database disk from 3 to 4 GiB in the portal. It finished in about
  40 s, with no PostgreSQL or Odoo restart and the site at 200. A preset change has not been tried live yet.
  Rollback: `helm rollback platform-setup 238` / `helm rollback platform-ui-preview 88`.
  Next: the Store side (SaaS compute and disk changes, with the same worker-limit check).
- **Store: SaaS volumes grow, memory checked against workers (deployed 2026-11-21):** PR #287 merged as
  `b64e8df`. `platform-setup` 239 → **240** (only `github.mjs`, the `managedSizing` rules) and
  `odootec-store` 74 → **75** with image
  `registry.dev.odootec.com/odootec-store@sha256:b1e472f525f40f620127c8bd1984594c484d6fc2fbfbcc8c56ab9f37ae79e6d4`
  (publish run 44898428084; the only Store code change since the previous image). Store → subscription →
  Resources: the PostgreSQL and rollback volumes can grow (never shrink) on `hmlab-lvm` within the worker's
  free space. A lower Odoo memory limit is refused while the Odoo Workers limits would not fit. The
  record's `saasSizing` follows changes. Verified: both releases match their renders, values unchanged
  apart from the image, Store `/` and `/admin` 200, new form text served. Live test 11:23 UTC: the owner grew loadtest1's
  (`saas-4344…`) rollback volume from 2 to 3 GiB in the Store. The claim request, the PV and the OpenEBS
  logical volume became 3 GiB. The filesystem step shows `NodeResizePending` because no pod mounts the
  volume, so it completes at the next build's mount (normal). The record in `portal_catalog.records`
  shows `backupGiB: 3`. No PostgreSQL or Odoo restart; site 200. Rollback:
  `helm rollback odootec-store 74 -n odootec-store` and `helm rollback platform-setup 239 -n hmlab-platform`.
- **Stale compressed twins are now blocked (2026-11-21):** `scripts/check-repository.py` (run by
  `scripts/check.sh`, the pre-commit `--staged` guard and CI) checks every tracked `X.gz` whose source
  `X` is tracked too. Each must decompress to exactly the indexed source, or the guard fails with the
  `gzip -n -9 -c X > X.gz` command to fix it. This closes the gap noted for PR #268, where
  `project-workload.mjs.gz` nearly shipped stale.
- **Staging disks, guard and guide (2026-11-21, while the owner was away; they had asked for the
  remaining tasks to be completed):**
  - PR #290 (`51d3679`): the repository guard blocks stale compressed twins (`X.gz` ≠ `X`).
  - PR #293 (`bbb3708`): a Staging branch's **Settings → Disks** grows that environment's database and
    rollback disks online (`/api/project-size?environment=<staging>`; size changes are refused for
    Staging). The Portal Project Guide PDF is rebuilt (`docs/guides/render.mjs`, Playwright 1.50.1
    installed outside the repo with the cached Chromium).
  - Deployed `platform-setup` 240 → **241** and `platform-ui-preview` 89 → **90** (no values change;
    renders matched, the new bundle is served, the API refuses unauthenticated requests, no errors).
    Rollback: `helm rollback platform-setup 240` / `platform-ui-preview 89`.
  - Not done without the owner: a live Staging disk grow and a live size change (both need the owner's
    portal login), and the decision whether SaaS subscription owners may change Odoo Workers in the
    portal (hidden for subscriptions today).
- **Odoo Workers for SaaS subscriptions (deployed 2026-11-21, owner's decision):** PR #296 (`3edf862`);
  `platform-ui-preview` 90 → **91** (UI only, no values change; the served bundle has the new note).
  Project Settings shows Odoo Workers to anyone who can manage the project, subscriptions included. For
  a subscription it notes that limits must fit the plan's memory (enforced by the existing worker-limit
  checks), and that the plan size changes in the Store. Outgoing Mail and Delete Project stay hidden for
  subscriptions. Guide HTML and PDF updated. Rollback: `helm rollback platform-ui-preview 90`.
- **Disk growth on any expandable CSI storage (deployed 2026-11-21):** PR #300 (`149a932`);
  `platform-setup` 242 → **243** and `platform-ui-preview` 91 → **92** (no values change; renders matched).
  A disk can grow when it is a CSI volume whose StorageClass has `allowVolumeExpansion: true`
  (`expandableVolume`), so DigitalOcean Block Storage works the same as `hmlab-lvm`. Free space is checked
  per worker only for node-local volumes (CSIStorageCapacity of the disk's own class); network block
  storage has no per-worker limit, and the page says "Network block storage". HMLAB check: all 30 bound
  project volumes are `hmlab-lvm` CSI volumes and the class allows expansion, so behaviour is unchanged.
  Rollback: `helm rollback platform-setup 242` / `platform-ui-preview 91`.

