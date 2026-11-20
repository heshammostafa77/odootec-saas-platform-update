# OdooTec Demos: plan and design

Status: **approved 2026-11-19; build started.** Revised twice the same day before approval.

- The user chose a **fully separate installation**, kept apart from the SaaS/Project
  portal `portal.dev.odootec.com`.
- The user then **dropped the separate owner address**. The demo engine runs
  internal-only, and template mapping moved into the Demos portal admin.

Nothing has been built, installed or changed in the cluster, DNS, GitHub or
Cloudflare. Building starts only after the open decisions (section 12) are answered
and this plan is approved.

## 1. Goal

OdooTec functional consultants need a self-service place to prepare pre-sales demos.
The demos stack has **one web address**, `portal.demos.dev.odootec.com`. It never shares
data, releases, namespaces, GitHub identity or Secrets with the SaaS/Project portal
(`portal.dev.odootec.com`, release `platform-setup`) or its customers.

- **Demos portal (`portal.demos.dev.odootec.com`).** It uses the same OdooTec theme as the
  Store and the Project portal.
  - **Administrator:** `hmr@odootec.com`, who always signs in with Google
    Authenticator.
  - **Templates:** the administrator maps each template to a GitHub repository and a
    pinned commit under **Admin → Templates**. The templates are **HR Demo,
    Construction Demo, Property Management Demo and Fund Management Demo**. Each
    repository contains the `initial_database` module, which seeds a new demo
    database.
  - **Accounts:** consultants request an account, and the administrator approves it
    before they can sign in. Google Authenticator is optional for consultants.
  - **Demos:** a consultant creates demo instances from the mapped templates. Each
    instance gets its own address: `<name>.demos.dev.odootec.com`.
  - **Limits:** a consultant may have **3** demos at a time, and each demo expires
    after **10 days**. The administrator can change both values.
- **Demo engine (internal only, no address).** It is a second, independent
  installation of the OdooTec portal backend. It creates, stops and deletes the demo
  instances: the database, Odoo, route, capacity check, mail switch-off and one-click
  sign-in. Only the Demos portal calls it, from inside the cluster, with a token.
  Nobody signs in to it.

It runs on **HMLAB for now** and **moves to DigitalOcean later** (section 6).

## 2. Mockups

The screens are rendered from [`mockups.html`](mockups.html) with the shared OdooTec
console tokens (`apps/store/src/console/tokens.css`). They use the same berry
`#9A036C`, cream background, Plus Jakarta Sans text and Cormorant Garamond headings.
The data shown is example data.

| Screen | File |
| --- | --- |
| Demos portal sign-in | [sign-in.png](../guides/images/demos-portal/sign-in.png) |
| Account requested, waiting for approval | [sign-up.png](../guides/images/demos-portal/sign-up.png) |
| Administrator Google Authenticator step | [admin-mfa.png](../guides/images/demos-portal/admin-mfa.png) |
| Consultant dashboard (2 of 3 demos, expiry countdown) | [dashboard.png](../guides/images/demos-portal/dashboard.png) |
| Create a demo (template, name, address check) | [new-demo.png](../guides/images/demos-portal/new-demo.png) |
| Administrator: templates (repository, pinned commit, Test this commit) | [admin-templates.png](../guides/images/demos-portal/admin-templates.png) |
| Administrator: consultants, approvals, per-consultant limit | [admin-consultants.png](../guides/images/demos-portal/admin-consultants.png) |
| Administrator: limits and lifetime settings | [admin-settings.png](../guides/images/demos-portal/admin-settings.png) |

To re-render, open `mockups.html#<screen>` (for example `#dashboard`) in a browser at
1440×900, or use headless Chromium with `--screenshot`.

## 3. Findings (read-only research)

The following was checked on 2026-11-19, context `kubernetes-admin@kubernetes`.

- **Live releases:** `platform-setup` revision 223, `platform-ui-preview` revision 81
  and `hmlab-terminal-assets` in `hmlab-platform`, and `odootec-store` revision 71 in
  `odootec-store`.
- **Gateway:** `hmlab-gateway` in `metallb-test` has two listeners: `http` and
  `https-dev`. The `https-dev` listener serves `*.dev.odootec.com` with the
  `hmlab-dev-wildcard-tls` certificate. The Gateway has no Helm labels, so it was
  applied by hand.
- **Certificates:** cert-manager's ClusterIssuer `letsencrypt-prod` solves DNS-01
  through Cloudflare for the zone `odootec.com`. A `*.demos.dev.odootec.com` certificate
  can be issued without new credentials, and it also covers `portal.demos`.
- **DNS:** the dev portal writes one unproxied A record per project to the public
  address `41.32.30.29` (`project-dns.mjs`). With `cloudflareDns` unset the portal
  writes no records. The demos stack uses one wildcard record, so the engine needs no
  Cloudflare token.
- **The portal chart can be installed a second time.** Everything that differs
  between environments is a Helm value:
  - `baseDomain` and `gateway.*`;
  - `github.*`;
  - `github.provisioning.namespace` and `storageClass`;
  - `backups`, `cloudflareDns`, `catalog`, `auth` and `terminal.configMap`.
- **Hard-coded names fall back to the configured namespace.**
  - `hmlab-projects`, `hmlab-platform` and `platform-setup` appear in the app code only
    as defaults when the configured namespace is unset (`infrastructure.mjs`,
    `project-status.mjs`, `server.mjs`).
  - `project-monitor.mjs` rewrites them to the configured namespace.
  - Cluster-scoped objects carry the namespace or release in their names.
- **An internal-only portal needs one small chart switch.**
  - The portal already serves cluster-internal bearer-token APIs on its own Service
    `<release>-internal` (port 8081). No HTTPRoute may reference that Service.
  - Its public HTTPRoute is controlled by `gateway.enabled`. The same flag also gates
    the HTTP→HTTPS redirect route for project instances
    (`project-proxy-policy.yaml`).
  - A new value is needed to turn off only the portal's own route (section 9).
- **The terminal assets ship in their own release** (`apps/portal/terminal-chart`), and
  the portal requires `terminal.configMap`. The engine has no Shell, so either
  install a small assets release or make the value optional when the Shell is off.
- **The Store already has most of what the Demos portal needs:** email-verified
  sign-up (`pending_signups`), sessions, administrator TOTP with recovery codes
  (`mfa.mjs`, `account-mfa.mjs`), an approval queue, a durable job worker, mail, and a
  bearer-token client for a portal's internal API.
- **Capacity:**
  - The workers have 36 CPU and about 86 GiB allocatable.
  - Requests currently total about 9.3 CPU and 19.7 GiB.
  - A staging-sized tenant requests about 350m CPU and 768 MiB (Odoo 250m/512Mi plus
    database 100m/256Mi), with one 2 GiB local volume.

## 4. Architecture: a fully separate, single-address stack

```
consultant / administrator ──HTTPS──> portal.demos.dev.odootec.com
        release odootec-demos, namespace odootec-demos, own PostgreSQL
        consultants, approvals, MFA, templates, quotas, expiry, activity
                     │  bearer token (Secret demos-provider), cluster-internal only
                     ▼
        demo engine: release demos-engine (apps/portal/chart), namespace demos-engine
        no public route, own catalog PostgreSQL, GitHub App "OdooTec Demos" (read-only)
                     │  creates / stops / deletes instances
                     ▼
        namespace demos-projects: <name>-odoo + <name>-db (CNPG), HTTPRoute on listener https-demos
                     ▲
prospect / consultant ──HTTPS──> <name>.demos.dev.odootec.com
```

### What is shared with the SaaS/Project portal, and what is not

| | SaaS/Project portal (unchanged) | Demos stack (new) |
| --- | --- | --- |
| Web address | `portal.dev.odootec.com` | `portal.demos.dev.odootec.com` only |
| Instance engine | `platform-setup` in `hmlab-platform` | `demos-engine` in `demos-engine`, internal only |
| React UI release | `platform-ui-preview` | none |
| Instances | `hmlab-projects`, `*.dev.odootec.com` | `demos-projects`, `*.demos.dev.odootec.com` |
| Catalog database | existing catalog cluster | `demos-engine-catalog` (new CNPG) |
| GitHub App | existing App, installation `178586792` | new App **OdooTec Demos**, read-only, template repositories only |
| Consultant or customer app | Store, `odootec-store` | Demos portal, `odootec-demos` |
| Secrets | existing | all new; nothing copied across |
| TLS | listener `https-dev`, `*.dev` certificate | listener `https-demos`, `*.demos` certificate |
| **Shared** | Kubernetes nodes, CNPG and cert-manager operators, Envoy Gateway `hmlab-gateway` (a new listener is added; the existing ones are not changed), private registry (images only), RustFS (separate prefixes) | |

The engine runs the same portal chart code as `platform-setup`, but deploys
separately. The new options are off by default (`demos.enabled: false`,
`gateway.portalRoute: true`). When the dev portal is next upgraded for other reasons,
its behaviour stays the same; a template-render test proves it (section 9).

### What dropping the owner address gives up

The Project portal's ready-made logs, Shell and monitoring screens are not available
for demos. The admin's **All demos** page shows each demo's status and its most recent
errors. Deeper troubleshooting uses the cluster tools directly, which is rare for
short-lived demos. The screens can come back later by giving the engine an address.
That is a values change, not a rebuild.

## 5. Features and behaviour

### Demos portal: Admin → Templates

- **Templates:** one row per template: name, slug, GitHub repository, branch or commit
  resolved to a pinned commit, Odoo release, and the number of demos running. Add, edit
  and disable work like the portal's SaaS Packages page, with an optimistic `revision`
  check. Templates are an editable list, not a fixed one.
- **Commits:** the commit picker lists recent commits of the branch through the engine,
  which reads GitHub with the **OdooTec Demos** App.
- **Checks:** the repository must be in that App's installation. The engine checks
  that `initial_database/__manifest__.py` exists at the pinned commit.
- **Test this commit** creates a throwaway demo from a candidate commit, owned by the
  administrator and outside every limit, so it can be checked before **Pin**. The test
  demo is deleted after a day.
- **Storage:** the mapping is stored by the engine, next to the instances it creates.
  The Demos portal edits it through the internal API.

### Demos portal: accounts

- **Sign-up:**
  - Name, work email and password.
  - Only `@odootec.com` emails are accepted (recommended, D5).
  - An email link confirms the address.
  - The account then waits as **Pending approval**, and the administrator gets an
    email.
- **Approval:** the administrator approves or declines, and the consultant is
  emailed. Declined or disabled accounts cannot sign in. Their demos are stopped
  and then deleted after the grace period.
- **Administrator:**
  - `hmr@odootec.com` is created with a one-time CLI command, like the Store's
    `create-admin.mjs`.
  - Google Authenticator is enrolled at first sign-in and is always required.
  - Ten recovery codes are shown once.
  - Admin MFA reset works through the CLI, like the Store's `reset-admin-mfa.mjs`.
  - Further administrators can be invited by email.
- **Consultants:** Google Authenticator is optional, offered on the Profile page.

### Demos portal: demos

- **New demo:**
  - Choose a template, a demo or prospect name, an address label
    (`<label>.demos.dev.odootec.com`, checked live) and a language.
  - The prospect name becomes the Odoo company name.
  - The lifetime is shown and fixed.
  - Blocked when the consultant is at their limit or the running cap is reached.
- **Lifecycle:** Requested → Provisioning → Ready → Expiring (warning email) →
  Stopped (at expiry) → Deleted (2 days later).
  - The consultant can delete a demo at any time.
  - Delete removes the workload, the database, the route and the volume.
  - Demo instances have no backups.
- **Access:**
  - **Open Odoo** uses the engine's one-time Connect ticket to sign the consultant in
    as the demo's administrator.
  - **Copy login** shows a separate generated demo user and password that can be
    shared with the prospect.
- **Expiry:**
  - The default is 10 days.
  - A warning email goes out 2 days before.
  - The demo stops at expiry and is deleted 2 days later.
  - The consultant may extend once, by up to 5 days.
  - The administrator can extend any demo.
  - Changed settings apply to new demos only.
- **Limits:**
  - The default is 3 demos at a time per consultant.
  - Per-consultant overrides are possible.
  - There is a global cap on running demos (proposed 20).
- **Outgoing mail is disabled in every demo.** The existing staging neutralization
  runs after seeding, so a demo never emails a real prospect.
- **Administrator screens:**
  - Overview (running, expiring, capacity);
  - Consultants (pending, active, disabled, limits);
  - All demos (any consultant, status and recent errors, extend, delete);
  - Templates;
  - Settings;
  - Activity log (who created, extended or deleted what, and template and approval
    changes).

### Templates and repository updates

- **No Project per template.** Each template maps straight to a repository and a pinned
  commit. **Test this commit** is the safety check.
- **A push to a template repository changes nothing by itself.** New demos switch only
  when the administrator pins a newer commit. A broken push therefore never breaks
  every new demo.
- **Running demos keep the commit they were created from.** A demo on an older commit
  shows "Template updated on <date>". To get the new version, the consultant deletes
  the demo and creates it again, or uses **Reset demo** once that exists (later
  phase).
- **Updating a running demo in place** with the engine's upgrade and rollback pipeline
  is possible later, but isn't planned. Demos live 15 days at most.

### Later phase (agreed)

Automatic idle stop, **Reset demo**, a template gallery, a monthly usage report, and an
expiry banner inside Odoo.

## 6. HMLAB now, DigitalOcean later

- Everything environment-specific is a Helm value. The DigitalOcean installer already
  installs `apps/portal` with Helm
  (`providers/digitalocean/installer/scripts/portal_release.py`). On DigitalOcean the
  demos stack is one more set of values, with no code changes.
- The addresses stay the same. Moving means pointing `*.demos` at the DigitalOcean
  load balancer and issuing the wildcard certificate there.
- **Running demos are not migrated.** New demos open on DigitalOcean, and the HMLAB
  demos expire within 15 days.
- Only two databases move, with `pg_dump` and a restore during a short maintenance
  window:
  - the Demos portal database: consultants, approvals, limits, settings, activity;
  - the engine catalog: template mappings.
- On HMLAB the demos depend on the home internet line. That is acceptable for
  pre-sales demos.

## 7. Resources and values

All of these are new. The only change to an existing object is marked **shared**.

| Item | Value |
| --- | --- |
| Namespaces | `odootec-demos`, `demos-engine`, `demos-projects` |
| Demos portal release | `odootec-demos` (`apps/demos/chart`, new) in `odootec-demos`, host `portal.demos.dev.odootec.com`, engine URL `http://demos-engine-internal.demos-engine.svc:8081` |
| Demos portal database | CNPG `odootec-demos-db`: 1 instance, 2 GiB, daily base backup to RustFS prefix `odootec-demos` |
| Demos portal Secrets (names only) | `odootec-demos-session`, `odootec-demos-mfa` (TOTP sealing key), `odootec-demos-smtp`, `demos-provider` (bearer token) |
| Demo engine release | `demos-engine` (`apps/portal/chart`) in `demos-engine`, values file `environments/hmlab-demos/engine.yaml` |
| Demo engine settings | `baseDomain: demos.dev.odootec.com`, gateway `hmlab-gateway`/`metallb-test`/`https-demos` (for instance routes), `github.provisioning.namespace: demos-projects`, `storageClass: demos-capped-local`, `storageSize: 2Gi`, `databaseInstances: 1`, `demos.enabled: true`, `demos.maxRunning: 20`, `internalApi.port: 8081` |
| Demo engine, switched off | `gateway.portalRoute` (no public route), `buildsEnabled`, `backups`, `cloudflareDns`, `shellEnabled`, managed SaaS and SaaS Packages |
| Demo engine terminal assets | Either a small `demos-terminal-assets` release, or `terminal.configMap` made optional when the Shell is off (decided in the chart PR) |
| Demo engine catalog | CNPG `demos-engine-catalog` in `demos-engine`: 1 instance, 2 GiB, daily base backup to RustFS prefix `demos-engine` |
| Demo engine Secrets (names only) | `demos-engine-auth`, `demos-engine-session` (required by the chart, never used for sign-in), `demos-github-app` (`app-id`, `client-id`, `client-secret`, `private-key`, `webhook-secret`), `demos-connect`, `demos-provider` (same token as the Demos portal, created once in both namespaces), registry pull Secret in `demos-projects` |
| GitHub App | New private App **OdooTec Demos**, registered by the user. **Permissions:** Contents read-only. **Webhook:** inactive. **Sign-in:** none, so the callback URL is an unused placeholder. **Installation:** only on the four template repositories. It creates no repository per demo. |
| Demo instances | Namespace `demos-projects`, hostnames `<label>.demos.dev.odootec.com`. Reserved labels: `portal`, `www`, `api`, `admin`, `mail`, `app`. |
| Gateway listener | **shared** `hmlab-gateway` (`metallb-test`): **add** listener `https-demos`, hostname `*.demos.dev.odootec.com`, port 443, certificate `hmlab-demos-wildcard-tls`. `http` and `https-dev` are not changed. |
| Certificate | `hmlab-demos-wildcard` in `metallb-test`, `*.demos.dev.odootec.com`, issuer `letsencrypt-prod` |
| DNS (Cloudflare, zone `odootec.com`) | One record: A `*.demos` → `41.32.30.29`, DNS only. It covers `portal.demos` and every demo. |
| FortiGate | No change. The same public IP and port 443 already forward to the Gateway. |
| StorageClass | New `demos-capped-local` (local, `Retain`, volumes recycled by the engine like the staging and SaaS classes) |
| Store | Not connected |

## 8. Sizing

| Component | Requests | Limits | Storage |
| --- | --- | --- | --- |
| Demo Odoo (1 replica, 2 workers) | 250m / 512 MiB | 1 CPU / 1.5 GiB | — |
| Demo database (CNPG, 1 instance) | 100m / 256 MiB | 1 CPU / 1 GiB | 2 GiB |
| **Per demo** | **350m / 768 MiB** | 2 CPU / 2.5 GiB | 2 GiB |
| Demo engine | 50m / 128 MiB | 512 MiB | — |
| Demo engine catalog | 100m / 256 MiB | 1 GiB | 2 GiB |
| Demos portal web + worker | 100m / 192 MiB | 512 MiB | — |
| Demos portal database | 100m / 256 MiB | 1 GiB | 2 GiB |

The fixed stack requests about 0.35 CPU and 0.8 GiB. At the proposed cap of 20 demos,
the demos add about 7 CPU and 15 GiB requested, and 40 GiB of local disk. Today the
workers request about 9.3 CPU and 19.7 GiB of 36 CPU and 86 GiB. Before setting the
cap, verify the free local-volume capacity on `k8s-w01` and `k8s-w02`. The engine's
capacity preflight blocks new demos when space runs out.

## 9. Code and chart changes

The changes are split into separate PRs, each with tests and passing CI. None of them
changes how the existing `platform-setup` behaves with its current values. **No change
to `apps/ui`.**

1. **Portal chart and backend: demos engine mode** (`apps/portal`)
   - **Chart:** add `gateway.portalRoute` (default `true`) so an install can keep its
     instance routes and redirects without publishing the portal itself. Optionally
     make `terminal.configMap` optional when the Shell is off.
   - **`demo-templates.mjs`:** the catalog table `portal_catalog.demo_templates`,
     served on the internal token API. It covers list, add, edit, disable, pin,
     commit listing through the GitHub App, and **Test this commit**.
   - **`demos.mjs`:** internal API routes guarded by the `demos-provider` token. They
     cover address check, create (idempotent per demo id), status with recent errors,
     access ticket, demo user password, stop, start, delete and usage.
   - **Create:** seeds from the pinned commit with `initial_database`. It sets the
     company name, runs neutralization so mail is off, and creates **no GitHub
     repository**.
   - **Test:** a Helm template diff proving that the current HMLAB values render
     unchanged with the new chart.
   - **Test:** an engine-values render. It checks there is no public HTTPRoute for the
     portal, no name collisions with `platform-setup`, and that backups, DNS, builds
     and the Shell are off.
2. **Demos portal** (`apps/demos`, new)
   - Node and React, using the Store's patterns: accounts, sessions, MFA, pending
     sign-ups, jobs and mail.
   - New tables: `consultants`, `demos`, `demo_events`, `settings`.
   - **Admin screens:** Overview, Consultants, All demos, Templates, Settings, Activity.
   - **Jobs:** provision, expiry warning, stop, delete, quota checks.
   - The chart includes a NetworkPolicy, an HTTPRoute on listener `https-demos`, and an
     image build in CI.
   - The code is copied and trimmed rather than adding a mode to the Store, so Store
     risk stays at zero.
   - **Tests:** an integration test with a fake engine (quota, approval, expiry,
     templates, idempotent retry), a cross-account isolation test, and an MFA test.
3. **Environment and infrastructure files**
   - `environments/hmlab-demos/` holds the engine and Demos portal values.
   - `providers/hmlab/manifests/demos/` holds the namespaces, Certificate, Gateway
     listener patch, StorageClass, both CNPG clusters and their backup schedules.
     Recording them makes the hand-applied objects reproducible.
4. **Handover:** `HANDOVER.md`, `docs/CHECKPOINT.md`, docs 03, 04, 07 and 10, and a
   runbook section.

`scripts/check.sh` must pass, including the 1 MiB portal release budget.

## 10. Deployment steps (each one approved separately)

1. Verify the context is `kubernetes-admin@kubernetes`. Record the `helm list -A`
   output and the `hmlab-gateway` spec. `platform-setup`, `platform-ui-preview`,
   `hmlab-terminal-assets` and `odootec-store` must not change; compare them again at
   the end.
2. **The user** registers the **OdooTec Demos** GitHub App, installs it on the four
   template repositories, and hands over the credential files privately. I create
   the `demos-github-app` Secret from those files without printing them.
3. Cloudflare: create A `*.demos` → `41.32.30.29`, DNS only. The user can do this, or
   I can with the existing token if you approve.
4. Apply the namespaces, StorageClass, Certificate and both CNPG clusters. Wait for
   the certificate and the databases to be Ready.
5. Patch `hmlab-gateway` to **add** the `https-demos` listener. Diff the spec before and
   after, so only one listener is added.
6. Create the remaining Secrets from protected files. Their values never go to Git
   or logs.
7. Install `demos-engine` (and `demos-terminal-assets` if still required). Confirm it
   has no public route and answers on its internal Service.
8. Install `odootec-demos`. **The user** creates `hmr@odootec.com` with the CLI command,
   signs in and enrolls Google Authenticator.
9. In Admin → Templates, map the four templates and run **Test this commit** for one.
10. **Verify:**
    - `https://portal.demos.dev.odootec.com` loads.
    - A test consultant (example data) signs up and is approved.
    - One demo becomes Ready at `<label>.demos.dev.odootec.com` and opens Odoo, with
      outgoing mail disabled.
    - Deleting the demo removes its objects.
    - `helm list -A` shows the four existing releases at their recorded revisions, and
      customer projects are healthy.

## 11. Rollback and removal

- **Demos portal:** `helm uninstall odootec-demos -n odootec-demos`. Delete namespace
  `odootec-demos` after an optional final `pg_dump`.
- **Demo instances:** delete them from the Demos portal, or delete namespace
  `demos-projects`. Then recycle the released local volumes.
- **Engine:** `helm uninstall demos-engine` (and `demos-terminal-assets`) in
  `demos-engine`. Delete the namespace after an optional catalog `pg_dump`.
- **Cluster objects:** delete StorageClass `demos-capped-local` and the ClusterRoles
  and ClusterRoleBindings the chart created (prefixed `demos-engine-`).
- **Gateway:** remove the `https-demos` listener with a JSON patch, then delete the
  Certificate and its Secret.
- **DNS:** delete the `*.demos` record.
- **GitHub:** uninstall or delete the **OdooTec Demos** App. The user does this.

None of these steps touch `platform-setup`, `platform-ui-preview`,
`hmlab-terminal-assets`, `odootec-store`, `hmlab-projects` or customer data.

## 12. Decisions

### Answered by the user (2026-11-19)

| # | Decision | Answer |
| --- | --- | --- |
| D1 | Architecture | **Fully separate installation**: the SaaS/Project portal is kept apart from the demos stack. |
| D1b | Owner address | **None.** `platform.demos` is dropped, and the engine is internal-only. Templates are mapped in the Demos portal admin (Admin → Templates). |
| D1c | GitHub | A **new GitHub App** for demos, read-only, registered by the user. |
| D2 | Where it runs | HMLAB now, DigitalOcean later. |
| D3 | Demo address | `<name>.demos.dev.odootec.com`, with one wildcard DNS record. |
| D4 | Templates | HR Demo, Construction Demo, Property Management Demo, Fund Management Demo. |
| D6 | Google Authenticator | Mandatory for the administrator; optional for consultants. |
| D7 | Features | Outgoing mail off. Extend once, by up to 5 days. Warning email 2 days before expiry. Prospect name as the Odoo company name. Later phase: idle stop, reset demo, template gallery, monthly usage report. |
| D8 | After expiry | Stop at expiry, delete 2 days later. |
| D10 | Administrator | `hmr@odootec.com`. |

### Accepted on 2026-11-19 ("Accept all, start build")

| # | Decision | Answer |
| --- | --- | --- |
| D12 | Templates | Straight to a repository and pinned commit, no template Project, checked with **Test this commit**. |
| D13 | Repository updates | New demos only, after the administrator pins the new commit. |
| D4b | Template sources | Odoo 19.0 Enterprise; repositories mapped by the administrator on Admin → Templates. |
| D5 | Sign-up | Only `@odootec.com` emails. |
| D9 | Running cap | 20 demos. |
| D10b | Sender | `demos@odootec.com` (SMTP credentials supplied by the user as a Secret). |
| D11 | Store | Not connected. |

Build status is tracked in `docs/CHECKPOINT.md`. The engine API that the Demos portal calls is specified in [ENGINE-API.md](ENGINE-API.md). The engine reuses the managed-SaaS API and adds demo mode: builds from the template commit with no per-demo repository, mail neutralized, no backups, a `remove` action that never touches GitHub, and stored templates.
