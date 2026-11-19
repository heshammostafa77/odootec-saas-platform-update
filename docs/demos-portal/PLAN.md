# OdooTec Demos: plan and design

Status: **proposal for review, 2026-11-19.** Revised the same day after the user
chose a **fully separate installation**: the demos platform must stay apart from the
SaaS/Project portal `portal.dev.odootec.com`. Nothing has been built, installed or
changed in the cluster, DNS, GitHub or Cloudflare. Building starts only after the
open decisions (section 12) are answered and this plan is approved.

## 1. Goal

OdooTec functional consultants need a self-service place to prepare pre-sales demos.
The demos stack is a separate installation that never shares data, releases,
namespaces, GitHub identity or Secrets with the SaaS/Project portal
(`portal.dev.odootec.com`, release `platform-setup`) or its customers. It has two
web addresses:

- **Demo platform (`platform.demos.odootec.com`), for the owner.** This is a second,
  independent installation of the OdooTec Project portal, used only for demos.
  - Its top-bar **Settings** menu has an **OdooTec Demos** page. There the owner maps
    each demo template to a GitHub repository, branch and pinned commit.
  - The templates are **HR Demo, Construction Demo, Property Management Demo and Fund
    Management Demo**.
  - Each repository contains the `initial_database` module, which seeds a new demo
    database. SaaS Packages already uses the same mechanism
    (`apps/portal/chart/app/saas-packages.mjs`, `bootstrapModule`).
  - This installation creates and deletes the demo instances.
- **Demos portal (`portal.demos.odootec.com`), for consultants.** It uses the same
  OdooTec theme as the Store and the Project portal.
  - The administrator is `hmr@odootec.com` and always signs in with Google
    Authenticator.
  - Consultants request an account, and the administrator approves it before they
    can sign in. Google Authenticator is optional for consultants.
  - A consultant creates demo instances from the mapped templates. Each instance gets
    its own address: `<name>.demos.odootec.com`.
  - A consultant may have **3** demos at a time and each demo expires after **10 days**.
    The administrator can change both values.

It runs on **HMLAB for now** and **moves to DigitalOcean later** (section 6).

## 2. Mockups

The screens are rendered from [`mockups.html`](mockups.html) with the shared OdooTec
console tokens (`apps/store/src/console/tokens.css`). They use the same berry
`#9A036C`, cream background, Plus Jakarta Sans text and Cormorant Garamond headings.
The data shown is example data.

| Screen | File |
| --- | --- |
| Demo platform → Settings → OdooTec Demos (template mapping) | [portal-settings.png](../guides/images/demos-portal/portal-settings.png) |
| Demos portal sign-in | [sign-in.png](../guides/images/demos-portal/sign-in.png) |
| Account requested, waiting for approval | [sign-up.png](../guides/images/demos-portal/sign-up.png) |
| Administrator Google Authenticator step | [admin-mfa.png](../guides/images/demos-portal/admin-mfa.png) |
| Consultant dashboard (2 of 3 demos, expiry countdown) | [dashboard.png](../guides/images/demos-portal/dashboard.png) |
| Create a demo (template, name, address check) | [new-demo.png](../guides/images/demos-portal/new-demo.png) |
| Administrator: consultants, approvals, per-consultant limit | [admin-consultants.png](../guides/images/demos-portal/admin-consultants.png) |
| Administrator: limits and lifetime settings | [admin-settings.png](../guides/images/demos-portal/admin-settings.png) |

To re-render, open `mockups.html#<screen>` (for example `#dashboard`) in a browser at
1440×900, or use headless Chromium with `--screenshot`.

## 3. Findings (read-only research)

The following was checked on 2026-11-19, context `kubernetes-admin@kubernetes`.

- **Live releases:** `platform-setup` revision 223 and `platform-ui-preview` revision 81
  in `hmlab-platform`, and `odootec-store` revision 71 in `odootec-store`.
- **Gateway:** `hmlab-gateway` in `metallb-test` has two listeners: `http` and
  `https-dev`. The `https-dev` listener serves `*.dev.odootec.com` with the
  `hmlab-dev-wildcard-tls` certificate. The Gateway has no Helm labels, so it was
  applied by hand.
- **Certificates:** cert-manager's ClusterIssuer `letsencrypt-prod` solves DNS-01
  through Cloudflare for the zone `odootec.com`. A `*.demos.odootec.com` certificate
  can be issued without new credentials. It also covers `portal.demos` and
  `platform.demos`.
- **DNS:** the dev portal writes one unproxied A record per project to the public
  address `41.32.30.29` (`project-dns.mjs`). Per-project DNS is optional: with
  `cloudflareDns` unset the portal writes no records. The demos stack uses a
  wildcard record instead, so it needs no Cloudflare token.
- **The portal chart can be installed a second time.** Everything that differs
  between environments is a Helm value:
  - `baseDomain`, `portalHost`, and `gateway.*` (name, namespace, listener);
  - `github.*` (App Secret, owner, installation, allowed users);
  - `github.provisioning.namespace` and `storageClass`;
  - `backups`, `cloudflareDns`, `catalog`, `auth` and `terminal.configMap`.
- **Hard-coded names fall back to the configured namespace.**
  - `hmlab-projects`, `hmlab-platform` and `platform-setup` appear in the app code only
    as defaults when the configured namespace is unset (`infrastructure.mjs`,
    `project-status.mjs`, `server.mjs`).
  - `project-monitor.mjs` rewrites them to the configured namespace.
  - Cluster-scoped objects carry the namespace or release in their names:
    `<namespace>-<name>-storage-reader` and
    `<namespace>-<release>-infrastructure-reader`.
- **The React UI is its own release** (`apps/ui/chart`, value `host`), installed next to
  the portal. The terminal assets ship in their own release
  (`apps/portal/terminal-chart`), and the portal requires `terminal.configMap`.
- **The Store already has most of what the Demos portal needs:** email-verified
  sign-up (`pending_signups`), sessions, administrator TOTP with recovery codes
  (`mfa.mjs`, `account-mfa.mjs`), an approval queue, a durable job worker, mail, and a
  bearer-token client for a portal's internal API.
- **Capacity:**
  - The workers have 36 CPU and about 86 GiB allocatable.
  - Requests currently total about 9.3 CPU and 19.7 GiB.
  - A staging-sized tenant requests about 350m CPU and 768 MiB (Odoo 250m/512Mi plus
    database 100m/256Mi), with one 2 GiB local volume.

## 4. Architecture: a fully separate installation

```
owner (GitHub sign-in) ──HTTPS──> platform.demos.odootec.com
                                   releases demos-platform + demos-platform-ui + demos-terminal-assets
                                   namespace demos-platform, own catalog PostgreSQL, GitHub App "OdooTec Demos"
                                   Settings → OdooTec Demos (template ↔ repository ↔ pinned commit)
                                        ▲ internal API :8081, bearer token (Secret demos-provider), in-cluster only
consultant ──HTTPS──> portal.demos.odootec.com
                       release odootec-demos, namespace odootec-demos, own PostgreSQL
                       consultants, approvals, MFA, quotas, expiry, activity
                                        │
                                        ▼  demos-platform creates the instances
                       namespace demos-projects: <name>-odoo + <name>-db (CNPG), HTTPRoute on listener https-demos
                                        ▲
prospect / consultant ──HTTPS──> <name>.demos.odootec.com
```

### What is shared with the SaaS/Project portal, and what is not

| | SaaS/Project portal (unchanged) | Demos stack (new) |
| --- | --- | --- |
| Owner portal | `portal.dev.odootec.com`, release `platform-setup` | `platform.demos.odootec.com`, release `demos-platform` |
| React UI | `platform-ui-preview` | `demos-platform-ui` |
| Terminal assets | `hmlab-terminal-assets` | `demos-terminal-assets` |
| Portal namespace | `hmlab-platform` | `demos-platform` |
| Instances | `hmlab-projects`, `*.dev.odootec.com` | `demos-projects`, `*.demos.odootec.com` |
| Catalog database | existing catalog cluster | `demos-platform-catalog` (new CNPG) |
| GitHub App | existing App, installation `178586792` | new App **OdooTec Demos**, template repositories only |
| Consultant or customer app | Store, `odootec-store` | Demos portal, `odootec-demos` |
| Secrets | existing | all new; nothing copied across |
| TLS | listener `https-dev`, `*.dev` certificate | listener `https-demos`, `*.demos` certificate |
| **Shared** | Kubernetes nodes, CNPG and cert-manager operators, Envoy Gateway `hmlab-gateway` (a new listener is added; the existing ones are not changed), private registry (images only), RustFS (separate prefixes) | |

The two portals run the same chart code, but deploy separately. A demos feature
ships to `demos-platform` without upgrading `platform-setup`. The demos features are
off by default (`demos.enabled: false`), so when the dev portal is next upgraded for
other reasons, its Settings menu and behaviour stay the same.

## 5. Features and behaviour

### Demo platform: Settings → OdooTec Demos (owner only)

- The page opens from the top-bar **Settings** menu of `platform.demos.odootec.com`.
  In this installation SaaS Subscriptions, SaaS Packages, Store links and per-project
  DNS are switched off, so the menu shows only the demos settings.
- One row per template: name, slug, GitHub repository, branch or commit resolved to
  a pinned commit, Odoo release, and the number of demos running. Add, edit and
  disable work like SaaS Packages, with an optimistic `revision` check. Templates
  are an editable list, not a fixed one.
- The repository must be in the **OdooTec Demos** App installation. The platform
  checks that `initial_database/__manifest__.py` exists at the pinned commit.
- **Test this commit** creates a throwaway demo from a candidate commit, owned by the
  owner and outside every limit, so the owner can check it before clicking **Pin**.
  The test demo is deleted after a day.
- Projects lists every demo instance with its consultant and expiry. That gives the
  owner logs, status and the Shell for troubleshooting. Deleting a demo there is
  reported back to the Demos portal.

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
    (`<label>.demos.odootec.com`, checked live) and a language.
  - The prospect name becomes the Odoo company name.
  - The lifetime is shown and fixed.
  - Blocked when the consultant is at their limit or the running cap is reached.
- **Lifecycle:** Requested → Provisioning → Ready → Expiring (warning email) →
  Stopped (at expiry) → Deleted (2 days later).
  - The consultant can delete a demo at any time.
  - Delete removes the workload, the database, the route and the volume.
  - Demo instances have no backups.
- **Access:**
  - **Open Odoo** uses the platform's one-time Connect ticket to sign the consultant
    in as the demo's administrator.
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
  - All demos (any consultant, extend, delete);
  - Settings;
  - Activity log (who created, extended or deleted what, and approvals).

### Templates, projects and repository updates

- **No Project per template.** Each template maps straight to a repository and a pinned
  commit. A template Project would keep four idle Odoo instances running, and its data
  wouldn't be what a demo gets, because a demo is seeded fresh by `initial_database`.
  **Test this commit** gives the same safety check.
- **A push to a template repository changes nothing by itself.** New demos switch only
  when the owner pins a newer commit. A broken push therefore never breaks every new
  demo.
- **Running demos keep the commit they were created from.** A demo on an older commit
  shows "Template updated on <date>". To get the new version, the consultant deletes
  the demo and creates it again, or uses **Reset demo** once that exists (later
  phase).
- **Updating a running demo in place** with the portal's upgrade and rollback pipeline
  is possible later, but isn't planned. Demos live 15 days at most.

### Later phase (agreed)

Automatic idle stop, **Reset demo**, a template gallery, a monthly usage report, and an
expiry banner inside Odoo.

## 6. HMLAB now, DigitalOcean later

- Everything environment-specific is a Helm value. The DigitalOcean installer already
  installs `apps/portal` and `apps/ui` with Helm
  (`providers/digitalocean/installer/scripts/portal_release.py`). On DigitalOcean the
  demos stack is one more set of values, with no code changes.
- The addresses stay the same. Moving means pointing `portal.demos`, `platform.demos`
  and `*.demos` at the DigitalOcean load balancer and issuing the wildcard
  certificate there.
- **Running demos are not migrated.** New demos open on DigitalOcean, and the HMLAB
  demos expire within 15 days.
- Only two databases move, with `pg_dump` and a restore during a short maintenance
  window:
  - the Demos portal database: consultants, approvals, limits, settings, activity;
  - the demo platform catalog: template mappings.
- On HMLAB the demos depend on the home internet line. That is acceptable for
  pre-sales demos.

## 7. Resources and values

All of these are new. The only change to an existing object is marked **shared**.

| Item | Value |
| --- | --- |
| Namespaces | `demos-platform`, `demos-projects`, `odootec-demos` |
| Demo platform releases | `demos-platform` (`apps/portal/chart`), `demos-platform-ui` (`apps/ui/chart`, host `platform.demos.odootec.com`), `demos-terminal-assets` (`apps/portal/terminal-chart`, ConfigMap `demos-terminal-assets`) |
| Demo platform values file | `environments/hmlab-demos/values.yaml`. **Settings:** `baseDomain: demos.odootec.com`, `portalHost: platform.demos.odootec.com`, gateway `hmlab-gateway`/`metallb-test`/`https-demos`, `github.provisioning.namespace: demos-projects`, `storageClass: demos-capped-local`, `storageSize: 2Gi`, `databaseInstances: 1`, `demos.enabled: true`, `demos.maxRunning: 20`. **Switched off:** `buildsEnabled`, `backups`, `cloudflareDns`, managed SaaS and SaaS Packages. |
| Demo platform catalog | CNPG `demos-platform-catalog` in `demos-platform`: 1 instance, 2 GiB, daily base backup to RustFS prefix `demos-platform` |
| Demo platform Secrets (names only) | `demos-platform-auth`, `demos-platform-session`, `demos-github-app` (`app-id`, `client-id`, `client-secret`, `private-key`, `webhook-secret`), `demos-connect`, `demos-provider` (bearer token), registry pull Secret in `demos-projects` |
| GitHub App | New private App **OdooTec Demos**, registered by the user. **URLs:** homepage `https://platform.demos.odootec.com`, callback `https://platform.demos.odootec.com/github/callback`, webhook inactive (no push builds). **Permissions:** Contents read-only. **Installation:** only the four template repositories. It creates no repository per demo. |
| Sign-in to the demo platform | GitHub OAuth through that App, allowed user `heshammostafa77` |
| Demos portal release | `odootec-demos` (`apps/demos/chart`, new) in `odootec-demos`, host `portal.demos.odootec.com`, platform URL `http://demos-platform-internal.demos-platform.svc:8081` |
| Demos portal database | CNPG `odootec-demos-db`: 1 instance, 2 GiB, daily base backup to RustFS prefix `odootec-demos` |
| Demos portal Secrets (names only) | `odootec-demos-session`, `odootec-demos-mfa` (TOTP sealing key), `odootec-demos-smtp`, `demos-provider` (same token as the platform, created once in both namespaces) |
| Demo instances | Namespace `demos-projects`, hostnames `<label>.demos.odootec.com`. Reserved labels: `portal`, `platform`, `www`, `api`, `admin`, `mail`, `app`. |
| Gateway listener | **shared** `hmlab-gateway` (`metallb-test`): **add** listener `https-demos`, hostname `*.demos.odootec.com`, port 443, certificate `hmlab-demos-wildcard-tls`. `http` and `https-dev` are not changed. |
| Certificate | `hmlab-demos-wildcard` in `metallb-test`, `*.demos.odootec.com`, issuer `letsencrypt-prod` |
| DNS (Cloudflare, zone `odootec.com`) | One record: A `*.demos` → `41.32.30.29`, DNS only. It covers `portal.demos`, `platform.demos` and every demo. |
| FortiGate | No change. The same public IP and port 443 already forward to the Gateway. |
| StorageClass | New `demos-capped-local` (local, `Retain`, volumes recycled by the platform like the staging and SaaS classes) |
| Store | Not connected |

## 8. Sizing

| Component | Requests | Limits | Storage |
| --- | --- | --- | --- |
| Demo Odoo (1 replica, 2 workers) | 250m / 512 MiB | 1 CPU / 1.5 GiB | — |
| Demo database (CNPG, 1 instance) | 100m / 256 MiB | 1 CPU / 1 GiB | 2 GiB |
| **Per demo** | **350m / 768 MiB** | 2 CPU / 2.5 GiB | 2 GiB |
| Demo platform portal | 50m / 128 MiB | 512 MiB | — |
| Demo platform UI | 20m / 64 MiB | 256 MiB | — |
| Demo platform catalog | 100m / 256 MiB | 1 GiB | 2 GiB |
| Demos portal web + worker | 100m / 192 MiB | 512 MiB | — |
| Demos portal database | 100m / 256 MiB | 1 GiB | 2 GiB |

The fixed stack requests about 0.4 CPU and 0.9 GiB. At the proposed cap of 20 demos,
the demos add about 7 CPU and 15 GiB requested, and 40 GiB of local disk. Today the
workers request about 9.3 CPU and 19.7 GiB of 36 CPU and 86 GiB. Before setting the
cap, verify the free local-volume capacity on `k8s-w01` and `k8s-w02`. The platform's
capacity preflight blocks new demos when space runs out.

## 9. Code and chart changes

The changes are split into separate PRs, each with tests and passing CI. None of them
changes how the existing `platform-setup` behaves with its current values.

1. **Portal: demos features behind `demos.enabled`** (`apps/portal`)
   - `demo-templates.mjs`: the catalog table `portal_catalog.demo_templates`, the
     owner-only `/api/admin/demo-templates` routes, and **Test this commit**.
   - `demos.mjs`: an internal API on the internal port, guarded by the `demos-provider`
     token. It covers templates, address check, create (idempotent per demo id),
     status, access ticket, demo user password, stop, start, delete and usage.
   - Create seeds from the pinned commit with `initial_database`. It sets the
     company name, runs neutralization so mail is off, and creates **no GitHub
     repository**.
   - Demo instances are tagged with the consultant and expiry, and shown in Projects.
   - **Test:** a Helm template diff proving that the current HMLAB values render
     unchanged with the new chart.
   - **Test:** a second-install render with the demos values. It checks names and
     namespaces don't collide with `platform-setup`, and that the values file works
     with backups, DNS and builds off.
2. **UI** (`apps/ui`)
   - **Settings → OdooTec Demos** page, modelled on `SaasPackages.tsx`, shown when the
     catalog reports demos enabled.
   - When demos are enabled, hide SaaS Subscriptions and the SaaS-only menu items.
3. **Demos portal** (`apps/demos`, new)
   - Node and React, using the Store's patterns: accounts, sessions, MFA, pending
     sign-ups, jobs and mail.
   - New tables: `consultants`, `demos`, `demo_events`, `settings`.
   - Jobs: provision, expiry warning, stop, delete, quota checks.
   - The chart includes a NetworkPolicy, an HTTPRoute on listener `https-demos`, and an
     image build in CI.
   - The code is copied and trimmed rather than adding a mode to the Store, so Store
     risk stays at zero.
   - **Tests:** an integration test with a fake platform (quota, approval, expiry,
     idempotent retry), a cross-account isolation test, and an MFA test.
4. **Environment and infrastructure files**
   - `environments/hmlab-demos/` holds the values for the three platform releases and
     the Demos portal.
   - `providers/hmlab/manifests/demos/` holds the namespaces, Certificate, Gateway
     listener patch, StorageClass, both CNPG clusters and their backup schedules.
     Recording them makes the hand-applied objects reproducible.
5. **Handover:** `HANDOVER.md`, `docs/CHECKPOINT.md`, docs 03, 04, 07 and 10, and a
   runbook section.

`scripts/check.sh` must pass, including the 1 MiB release budgets for both portal
releases.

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
7. Install `demos-terminal-assets`, `demos-platform` and `demos-platform-ui`. Sign in at
   `https://platform.demos.odootec.com` with GitHub. Map the four templates, and use
   **Test this commit** for one of them.
8. Install `odootec-demos`. **The user** creates `hmr@odootec.com` with the CLI command,
   signs in and enrolls Google Authenticator.
9. **Verify:**
   - Both addresses load over HTTPS.
   - A test consultant (example data) signs up and is approved.
   - One demo becomes Ready at `<label>.demos.odootec.com` and opens Odoo, with
     outgoing mail disabled.
   - Deleting the demo removes its objects.
   - `helm list -A` shows the four existing releases at their recorded revisions, and
     customer projects are healthy.

## 11. Rollback and removal

- **Demos portal:** `helm uninstall odootec-demos -n odootec-demos`. Delete namespace
  `odootec-demos` after an optional final `pg_dump`.
- **Demo instances:** delete them from the demo platform, or delete namespace
  `demos-projects`. Then recycle the released local volumes.
- **Demo platform:** `helm uninstall` `demos-platform-ui`, `demos-platform` and
  `demos-terminal-assets` in `demos-platform`. Delete the namespace after an optional
  catalog `pg_dump`.
- **Cluster objects:** delete StorageClass `demos-capped-local` and the two
  ClusterRoles and ClusterRoleBindings the chart created (both prefixed
  `demos-platform-`).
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
| D1b | Owner address | `platform.demos.odootec.com` (demo platform); consultants use `portal.demos.odootec.com`. |
| D1c | GitHub | A **new GitHub App** for demos, registered by the user. |
| D2 | Where it runs | HMLAB now, DigitalOcean later. |
| D3 | Demo address | `<name>.demos.odootec.com`, with one wildcard DNS record. |
| D4 | Templates | HR Demo, Construction Demo, Property Management Demo, Fund Management Demo. |
| D6 | Google Authenticator | Mandatory for the administrator; optional for consultants. |
| D7 | Features | Outgoing mail off. Extend once, by up to 5 days. Warning email 2 days before expiry. Prospect name as the Odoo company name. Later phase: idle stop, reset demo, template gallery, monthly usage report. |
| D8 | After expiry | Stop at expiry, delete 2 days later. |
| D10 | Administrator | `hmr@odootec.com`. |

### Still open

| # | Decision | Recommendation |
| --- | --- | --- |
| D12 | Templates map straight to a repository and pinned commit, with no template Project, and are checked with **Test this commit**. | Yes. |
| D13 | Repository updates reach **new demos only**, after the owner pins the new commit. | Yes. |
| D4b | GitHub repository and Odoo version for each template. These can also be filled in on the Settings page after the build. | Odoo 19.0 Enterprise; repositories mapped by the owner. |
| D5 | Only `@odootec.com` emails can request an account. | Yes. |
| D9 | Global cap on running demos. | 20. |
| D10b | Which email account sends the Demos emails (sign-up confirmation, approval, expiry warnings). | A dedicated sender such as `demos@odootec.com`. |
| D11 | Store connection. | None. |
