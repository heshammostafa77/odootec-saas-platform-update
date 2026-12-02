# React portal UI

The Projects catalogue, Create Project modal, branch History, Builds, Status, Odoo Logs, Monitor, Backups, Settings, Shell and branch controls use React and
TypeScript with Vite.
It reuses the current portal's CSS palette, cards and existing authenticated
GET `/api/projects`. Create New opens the migrated modal, reads
`GET /api/project-repositories`, and submits the existing same-origin
`POST /api/projects` contract with the required X-HMLAB-Project header. Subscription
codes stay in the request body and component memory; they are not logged or saved
to browser storage. The backend still enforces access, subscription, storage,
capacity and provisioning. Open and successful creation enter React History.
The sidebar, commit timeline and build-log dialog use existing GET APIs; no backend
lifecycle behavior has changed. History preserves project/branch/page in the URL
and keeps Connect on the actual healthy live revision, opening Odoo in a new tab.

The separately installed `platform-ui-preview` Helm release serves only
`https://portal.dev.odootec.com/ui-preview/`. No existing portal release upgrade
is needed. Sign in through the current portal in the same browser, then open or
refresh the preview. The GitHub sign-in link opens the existing login flow in a
new tab; returning focus refreshes the catalogue. Anonymous visitors see sign-in,
not project data. API authorization remains owned by the existing backend.

## Local development (Node 24; macOS or Windows)

```sh
cd ui-preview
npm ci --ignore-scripts
npm run dev
# http://127.0.0.1:5173/ui-preview/?demo=1
npm run package
npm run serve
# http://127.0.0.1:4174/ui-preview/
```

`?demo=1` uses synthetic project/repository fixtures only in the Vite development
server and refuses project creation. Production builds exclude those fixtures. A standalone local production server has no API
proxy, so sign-in/data require the same-origin HMLAB deployment.

`npm run package` typechecks, tests, builds and creates ignored compressed static
assets under chart/runtime. Keep package-lock.json committed. Never commit
node_modules, generated assets, browser sessions or credentials. The separate
chart has no RBAC, mounted service-account token, Secrets or persistent storage;
its only ingress is Envoy on port 8080 and it has no egress. Static packaging is
bounded to 336 KiB (JS, CSS, the self-hosted Console fonts and the OdooTec logo). Its image defaults to the existing cached Node 24 Alpine.

## Intentional deployment

Read root AGENTS.md first; verify context, Helm revisions and capacity. Run root
scripts/check.sh and preview npm run package, then helm lint ui-preview/chart.
Package the preview chart and install **only** release platform-ui-preview in
hmlab-platform using the explicit existing admin kubeconfig on k8s-cp01. Preserve
all platform-setup values and resources. Host/Gateway/namespace are chart values.
Rollback/remove this preview release independently; no Odoo data is involved.

Projects and Create Project were accepted by the user. Review Builds in the signed-in preview before migrating Status. Unmigrated branch actions and other tabs still
link to the current portal; their implementation is not replaced by this phase. Automated tests use mocked API responses;
no live subscription was consumed and no test repository/database was created in
this UI migration. Lost/HTML responses reconcile once against Projects; they never
resubmit POST automatically. Form inputs survive repository refresh and API errors.

Retain backend capacity, ownership,
subscription, backup and rollback gates. No cloud resources are authorized.

## History read APIs and navigation

- GET /api/projects (15s), GET /api/project-builds?project=... (5s).
- GET /api/project-branches and /api/project-commits?project=...&branch=...&page=N
  (30s fallback, also invalidated when a new push SHA is detected), and
  GET /api/project-builds?build=... when opening its log dialog.
- Background polling pauses in hidden tabs, refreshes on focus and avoids overlapping
  resource requests. Old responses are aborted/isolated on selection changes.
- /ui-preview/?project=NAME&branch=BRANCH&page=N supports browser refresh and Back.
- Other screens/actions link to /projects with the same selected branch and tab.
- The static server permits only safe self-hosted assets; CSP additionally allows
  validated GitHub avatar images. No API proxy, SA token or cluster client exists.

Local ?demo=1 includes synthetic branches, builds and diagnostics, never customer
data. Production builds exclude all demo modules. Browser checks used these
fixtures; signed-in live History acceptance remains for the operator. The existing
backend alone authorizes build logs and Connect and rechecks deployment readiness.

History has no normal refresh toolbar or subscription-end line. New build SHAs
trigger a quiet History/branch revalidation; changing build phases alone does not
refetch GitHub commits. This uses the existing webhook/build records and bounded
polling, not a new backend stream. GitHub fallback polling handles missed/unbuilt
pushes. Delivery includes webhook/API latency. Background reads retain existing
rows, pagination availability, focus and expanded groups. DEV-only
`?demo=1&simulatePush=1&project=example-enterprise` simulates an incoming push after
a few build polls; this fixture is not shipped to Kubernetes.

Initial History/page loads show an accessible loading spinner until commits and
initial build metadata are available. Existing rows remain during quiet updates.
DEV-only `?demo=1&slowHistory=1&project=example-enterprise` delays History by eight
seconds for visual QA; this fixture is excluded from production builds.

The project workspace has one compact plum navigation bar. Its HMLAB logo returns
to the React Projects catalogue; the catalogue retains its global administrator
navigation. Project/account identity is right-aligned, clone/tabs are compact and
the GitHub button sits at the right of the lower strip. Other tabs still navigate
to the existing portal; this header change adds no new branch actions.

The branch toolbar now uses separate icon-labelled items and a highlighted Clone
tab. Copy uses navigator.clipboard.writeText with a selected-input fallback on
failure; branch changes clear its feedback. Fork/Merge/Delete remain links to the
working portal's controls, with Production/owner guards. SSH/SQL/Submodule are
disabled because those features are not available. No new branch mutation APIs
were introduced by this toolbar layout.

## Builds

`/ui-preview/?project=NAME&branch=BRANCH&tab=builds` opens the all-environment
Builds screen. It reuses the 5s build resource, preserving filter/search and log
dialog state during updates. The existing backend returns at most 50 retained
build records. Branch links return to React History; other unmigrated tabs still
open the current portal. Connect is shown only for the ready serving revision.

Administrator Retry checks calls existing POST /api/project-builds?retry=ID with
same-origin cookies and X-HMLAB-Project. Only failed checks qualify. The UI blocks
duplicate attempts and never retries a lost/HTML response automatically. Backend
Origin/owner/phase/immutable-ref and rollout safeguards are unchanged. API tests
use mock responses; local demo refuses real retry. No live retry was performed
for this migration. Next screen after user acceptance: Status.

Status stays in the preview at `?project=NAME&tab=status`, using the existing
`GET /api/project-status` every minute and on focus. It displays ready-replica,
PostgreSQL and backup-storage checks, with unknown uptime for insufficient history.
Background refresh retains prior measurements and reports refresh errors explicitly.
No infrastructure checks or monitoring permissions are changed.

Odoo runtime Logs uses `?project=NAME&branch=BRANCH&tab=logs` and the existing
owner-only `GET /api/project-logs`, every five seconds while visible. Search and
severity filters retain tracebacks. Pause stops/cancels reads; Resume reads again.
The backend still selects the newest serving Odoo pod and limits reads to 500
lines/256KiB. Development has no runtime log view. Output is plain text, held only
in component memory. No customer logs or sessions belong in Git.

Monitor uses `?project=NAME&branch=BRANCH&tab=monitor` and the existing owner-only
`GET /api/project-monitor` every 30 seconds while visible. Native SVG charts retain
the current metric units and panel definitions, including PostgreSQL Filestore.
Time ranges cancel outdated reads. Section expansion survives background updates
and time-range changes. Unknown values and gaps are not converted to zero.
This is a UI migration, not new exporters, metric queries or monitoring access.

Backups uses `?project=NAME&branch=BRANCH&tab=backups`, with existing owner-only
backup/import APIs. Production has full archive listing/create/download; Staging
has imports only. Import upload and validation are separate from the exact-name
confirmed replacement. Catalogues refresh every five seconds. Mutations use the
existing Origin/header guards; ambiguous responses never automatically repeat.
Uploads stay out of browser storage and Git. Synthetic demo actions send no POST.

Settings has distinct routes: top navigation `tab=settings` configures the project;
branch tab `tab=branch-settings` describes the selected environment and offers
eligible Staging cleanup. Project name and workers always target Production, even
when entered from Staging. Existing PATCH/DELETE contracts and exact-name deletion
confirmations are retained. No screenshot-only unsupported controls are added.
Changes are never automatically retried after ambiguous responses.

Shell uses `?project=NAME&branch=BRANCH&tab=shell`. Connect is explicit and uses
the existing same-origin protected WebSocket and compressed terminal assets. Two
terminal tabs are allowed; leaving Shell closes sessions. No automatic reconnect
or commands are sent. Existing backend authorization/lifetime/readiness guards are
unchanged. xterm needs dynamic inline styles, allowed only in the preview style
policy; scripts and connections stay self-only. Local Vite serves the same three
compressed assets and uses the preview CSP. Demo terminals execute nothing.

## Branch controls

Fork and Staging + create a custom Staging branch from Production. Merge and the
≡ handles open the existing code-only preflight/confirmation flow. Delete removes
the GitHub branch and queues its environment cleanup with exact-name confirmation;
Branch Settings > Delete Staging keeps the GitHub branch. Production/default
branch protections and all server lifecycle gates remain in force. Ambiguous
mutation outcomes block branch actions until status is reviewed; no automatic
mutation retries occur. Local demo mutation attempts are refused. Signed-in live
acceptance, including native drag behavior, remains pending.

## Administrator Infrastructure Monitoring

Open /ui-preview/?screen=infrastructure (administrator only). The existing read-only
/api/infrastructure API supplies all ten inventory views. Namespace, view and search
are URL parameters. Updates run every 30 seconds while visible; pause/resume is
available and failures retain the last snapshot. Partial collection and unknown
metrics are explicit. Tables paginate at 200 rows. Cluster-wide summary cards, Nodes
and PVs remain distinct from namespace filtering. No new RBAC or backend mutation
was introduced. The signed-in live inventory still needs user acceptance.

Sidebar dragging now uses captured pointer events with a visible branch-name label.
Staging/Development drops on Production open review only; outside drops cancel.
Click and keyboard handle access remain. Synthetic browser drag checks passed on
2026-11-10; signed-in acceptance is still required before portal cutover.

## Live HMLAB entry points

As of 2026-11-10 the authorized live UI uses /projects and /infrastructure. The
Helm release remains named platform-ui-preview; backend platform-setup is separate.
Assets and the optional preview entry remain under /ui-preview/. The explicit
environments/hmlab-live.yaml values enable only exact GET/HEAD page routes. Default
chart values keep live routing disabled. APIs, GitHub OAuth/webhooks, terminal
assets and sockets, /login, /setup and /subscriptions stay with the original backend.
No UI access replaces its session/administrator checks.

Pre-stage with --reuse-values --set live.serve=true --set live.enabled=false,
verify readiness/assets, then enable live.enabled=true. Preserve installed values.
At cutover, UI revision 23 is live and revision 22 is the tested routing rollback
target; recheck current Helm history before later rollbacks. See HANDOVER.md.
Live navigation stays on /projects; preview navigation stays on /ui-preview/.

## Live build: shadcn/ui, classic at /ui-classic/ (since 2026-12-01)

`platform-ui-preview` (which serves `/projects`, `/infrastructure` and `/ui-preview/`) runs the shadcn/ui
build. The classic design is kept as a rollback copy in release `ui-classic` at `/ui-classic/`. Build
both on a case-sensitive disk (`Trials.tsx`/`trials.ts` and `Notifications.tsx`/`notifications.ts`
collide on the default macOS disk), then copy `chart/` with its `runtime/` to k8s-cp01:

```sh
# Live shadcn build (default base /ui-preview/; no UI_BASE)
VITE_UI_DESIGN=sh npm run package
sudo -n helm --kubeconfig /etc/kubernetes/admin.conf upgrade platform-ui-preview ./chart \
  -n hmlab-platform --reuse-values --wait --timeout 3m

# Classic rollback copy (no VITE_UI_DESIGN)
UI_BASE=/ui-classic/ npm run package
sudo -n helm --kubeconfig /etc/kubernetes/admin.conf get values ui-sd -n hmlab-platform -o yaml > /tmp/ui-classic-values.yaml
sudo -n helm --kubeconfig /etc/kubernetes/admin.conf upgrade --install ui-classic ./chart \
  -n hmlab-platform -f /tmp/ui-classic-values.yaml --set basePath=/ui-classic --wait --timeout 3m
```

`--reuse-values` keeps `live.enabled/serve: true` on `platform-ui-preview`. To put the classic design back
on `/projects`, rebuild without `VITE_UI_DESIGN` and upgrade `platform-ui-preview` the same way, or
`helm rollback platform-ui-preview 145` (the last classic revision). See docs/CHECKPOINT.md.

## Separate design previews (ui-pb, ui-cc, ui-ss, ui-sd, ui-lp)

Redesign candidates are tested in their own Helm releases before any of them
replaces the live `/projects` UI. Each is a build-time variant with its own path:

| Release / path | Design | Build |
|---|---|---|
| `ui-pb` · `/ui-pb/` | Pipeline Board | `UI_BASE=/ui-pb/ VITE_UI_DESIGN=pb npm run package` |
| `ui-cc` · `/ui-cc/` | Command Console | `UI_BASE=/ui-cc/ VITE_UI_DESIGN=cc npm run package` |
| `ui-ss` · `/ui-ss/` | Sidebar Studio | `UI_BASE=/ui-ss/ VITE_UI_DESIGN=ss npm run package` |
| `ui-sd` · `/ui-sd/` | Split Detail | `UI_BASE=/ui-sd/ VITE_UI_DESIGN=sd npm run package` |
| `ui-sh` · `/ui-sh/` | shadcn/ui on Split Detail | `UI_BASE=/ui-sh/ VITE_UI_DESIGN=sh npm run package` |
| `ui-lp` · `/ui-lp/` | Launchpad | `UI_BASE=/ui-lp/ VITE_UI_DESIGN=lp npm run package` |

The default build (no variables) is the classic design at `/ui-preview/`, so
`platform-ui-preview` renders the same Kubernetes resources as before; only its
static assets change. A separate preview sets chart value `basePath` (for example
`--set basePath=/ui-pb`), which adds `UI_BASE` to the pod and routes only that
prefix. The chart refuses `live.enabled` with any other `basePath`, so a preview
can never take over `/projects` or `/infrastructure`.

Previews run on the same host and use the existing signed-in session and backend
APIs: they show real projects, and every action (Fork, Merge, Delete, Deploy,
Settings, Shell) is real and still enforced by `platform-setup`. Sign in through
`/projects` first. Remove a preview with `helm uninstall ui-pb -n hmlab-platform`;
it owns no data.

Pipeline Board (`VITE_UI_DESIGN=pb`, `src/pb/`): charcoal top bar; project cards
with a Development › Staging › Production pipeline and health filters; inside a
project an Environments board (drag ≡ onto Production to review a merge) above
the selected branch's panel with Connect, Clone (command popover), Fork, Merge,
Delete and the History/Shell/Monitor/Logs/Backups/Settings tabs; a 3-step Create
project wizard (repository, subscription code and Odoo version, review); Settings
as a card grid. Tabs that this portal never offers (Audit Logs, Documentation,
FAQ, Editor, Upgrade, Tools, SSH, SQL, Submodule) are hidden in this design.
All rules in `src/pb/pb.css` are scoped to `:root[data-design="pb"]`.

Command Console (`VITE_UI_DESIGN=cc`, `src/cc/`): light top bar with a ⌘K / Ctrl+K
jump box (projects and their Staging branches from the loaded catalogue); Projects
home with health KPIs, filter chips and a table (cards on phones); inside a project
the branch rail stays on the left and the selected branch is a hero card with its
status, Connect, Clone (command popover) and an Actions menu (Fork, Merge, Delete);
pill tabs; a 4-step Create project wizard with a step list and summary
(repository, subscription code, Odoo and hosting, review); Settings with a section
list beside the cards. Rules shared by the redesigns live in `src/redesign.css`.

Sidebar Studio (`VITE_UI_DESIGN=ss`, `src/ss/`): a persistent berry sidebar with
Projects, SaaS Subscriptions, Infrastructure, Platform setup, the administration
pages, the user's projects (with status) and the account; it becomes a drawer
below 900 px. A slim top bar has the page title, the jump box, the bell and the
theme. Home has a greeting hero, a segmented health filter and cards with
Production / Staging / Development lanes. Inside a project, branch cards show their
status in words; the selected branch has a display title, status badge, GitHub,
Clone, Fork, Merge, Delete and Connect, with pill tabs. Create project opens as a
single-page side sheet with "What happens next"; Settings cards put the
description beside the controls.

Split Detail (`VITE_UI_DESIGN=sd`, `src/sd/`): a white top bar with a teal rule and
the jump box. Projects home is list + detail: a sticky left pane with search,
segmented health filter and compact project rows (own projects, then Projects by
GitHub users); the right pane shows the selected project's Production, each
Staging and Development environment with status and address, the last deployment,
Odoo, Staging count and subscription end, with GitHub and Open project. Phones
stack the panes. The project page repeats the split: a header card with a summary
strip (Production and Staging status, Odoo, address, subscription end, creator)
and segmented project tabs, then a branch list card with status in words beside the
selected branch's card (status badge, Connect, GitHub, Clone, Fork, Merge, Delete,
teal underline tabs). Builds, Status, Audit Logs and Settings sit in one card.
Create project is the 3-step wizard with a teal header.

Launchpad (`VITE_UI_DESIGN=lp`, `src/lp/`): a translucent top bar over a soft
gradient. Projects home is search-first: a large centred search box (Enter opens
the first match, matching Staging branches appear as chips), a ready / deploying /
attention summary, quick-action tiles (New project, SaaS Subscriptions,
Infrastructure, Subscriptions, Trials) and wide project rows with PRD/STG pills,
the last deployment and a round Open button. The project page is centred: a large
mark and name, the summary strip as pills and pill project tabs, then an
Environments card with Production, Staging and Development side by side (the
selected branch is a dark pill), then the selected branch as one large card with a
status badge, round actions and pill tabs. Create project is the 3-step wizard
with a dark header.

All redesign homes show what the classic Projects page shows: Projects by GitHub
users as a separate group, the creator and Trial badge, and the "GitHub
disconnected" warning (`src/redesign-parts.tsx`).

shadcn/ui adoption (`VITE_UI_DESIGN=sh`, `src/sh/`): Hesham chose shadcn/ui with Tailwind on 2026-12-01.
It is adopted one screen at a time in its own build, so every existing design and the live `/projects`
build stay unchanged and are the rollback (commit `740e367` is the last main commit before it).
Tailwind v4 is loaded only in this build, prefixed `tw:` and without its global reset; semantic colours
(`bg-card`, `text-muted-foreground`, ...) map to the Console tokens so light and dark follow the
theme toggle. Primitives live in `src/sh/ui.tsx`. Converted so far: the project page header
(`src/sh/ProjectHeader.tsx`), branch list, branch tabs, status badges, pagination, commit history, Connect menu, toolbar, build log dialog, Projects home and the signed-out landing page. Drag-to-merge and all handlers are unchanged. The static package cap is now 336 KiB (raised from 320 on 2026-12-02).
