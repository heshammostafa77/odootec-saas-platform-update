# OdooTec Demos portal: plan and design

Status: **proposal for review, 2026-11-19; decisions D2–D4, D6–D8, the location and the administrator email answered the same day.** Nothing has been built, installed or
changed in the cluster, DNS, GitHub or Cloudflare. Building starts only after the
decisions at the end are answered and this plan is approved.

## 1. Goal

OdooTec functional consultants need a self-service place to prepare pre-sales demos.

- **Project portal (`portal.dev.odootec.com`) → Settings → OdooTec Demos.** The
  platform owner maps each demo template to a GitHub repository, branch and pinned
  commit. The first templates are **HR Demo, Construction Demo, Property Management
  Demo and Fund Management Demo**. Each repository contains the `initial_database`
  module that seeds a new demo database. This is the same mechanism SaaS Packages
  already uses (`apps/portal/chart/app/saas-packages.mjs`, `bootstrapModule`).
- **OdooTec Demos portal (`portal.demos.odootec.com`).** It uses the same OdooTec theme
  as the Store and the Project portal.
  - The administrator is `hmr@odootec.com` and always signs in with Google
    Authenticator.
  - Consultants request an account, and the administrator approves it before they
    can sign in.
  - A consultant creates demo instances from the mapped templates. Each instance gets
    its own address: `<name>.demos.odootec.com`.
  - A consultant may have **3** demos at a time and each demo expires after **10 days**.
    The administrator can change both values.

## 2. Mockups

The screens are rendered from [`mockups.html`](mockups.html) with the shared OdooTec
console tokens (`apps/store/src/console/tokens.css`). They use the same berry
`#9A036C`, cream background, Plus Jakarta Sans text and Cormorant Garamond headings.
The data shown is example data.

| Screen | File |
| --- | --- |
| Project portal → Settings → OdooTec Demos (template mapping) | [portal-settings.png](../guides/images/demos-portal/portal-settings.png) |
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

- **Live releases:** `platform-setup` revision 223 in `hmlab-platform`, `odootec-store`
  revision 71 in `odootec-store`, and `platform-ui-preview` revision 81.
- **Gateway:** `hmlab-gateway` in `metallb-test` has two listeners: `http` and
  `https-dev`. The `https-dev` listener serves `*.dev.odootec.com` with the
  `hmlab-dev-wildcard-tls` certificate. The Gateway has no Helm labels, so it was
  applied by hand.
- **Certificates:** cert-manager's ClusterIssuer `letsencrypt-prod` solves DNS-01
  through Cloudflare for the zone `odootec.com`. A `*.demos.odootec.com` certificate
  can be issued without new credentials.
- **DNS:** the portal writes one unproxied A record per project to the public address
  `41.32.30.29` (`project-dns.mjs`). The same zone holds `demos.odootec.com`.
- **Environment-specific values in the portal chart:**
  - `baseDomain` and `portalHost`;
  - `gateway.name`, `gateway.namespace` and `gateway.httpsListener`;
  - `github.*`: owner, App Secret, installation ID and allowed users;
  - `github.provisioning.namespace`, which is `hmlab-projects` on HMLAB;
  - `storageClass`;
  - `backups.*`: RustFS endpoint and Secret;
  - `cloudflareDns`: zone, address and token Secret;
  - `auth` and session Secrets.
- **Tenant hostnames:** the portal builds every hostname as
  `name + '.' + provisioning.baseDomain` (`github.mjs`). It supports one domain, one
  listener and one tenant namespace per installation.
- **Cluster-scoped objects are named per installation:**
  - The ClusterRoles are named `<namespace>-<name>-storage-reader` and
    `<namespace>-<release>-infrastructure-reader`.
  - Tenant routes, Roles and policies live in the tenant namespace.
  - A second portal installation would not collide by name. It would need its own
    GitHub App or installation, catalog database, terminal-assets release, listener
    and backups.
- **The Store already has most of what the Demos portal needs:** email-verified
  sign-up (`pending_signups`), sessions, administrator TOTP with recovery codes
  (`mfa.mjs`, `account-mfa.mjs`), an approval queue, a durable job worker, mail,
  and a bearer-token client for the portal's internal managed-SaaS API.
- **Capacity:**
  - The workers have 36 CPU and about 86 GiB allocatable.
  - Requests currently total about 9.3 CPU and 19.7 GiB.
  - A staging-sized tenant requests about 350m CPU and 768 MiB (Odoo 250m/512Mi plus
    database 100m/256Mi), with one 2 GiB local volume.

## 4. Recommended architecture

**Run it on HMLAB.** Make the Demos portal a new Store-like app, and let the existing
Project portal provision the demo instances into a separate namespace and domain.

```
consultant ──HTTPS──> portal.demos.odootec.com  (release odootec-demos, ns odootec-demos)
                         │  own PostgreSQL: consultants, demos, quotas, expiry, audit
                         │  bearer token (Secret hmlab-demos-provider), cluster-internal only
                         ▼
               platform-setup internal API :8081  /api/internal/demos/*
                         │  templates from Settings → OdooTec Demos (portal catalog)
                         ▼
            namespace hmlab-demos: <name>-odoo + <name>-db (CNPG), HTTPRoute on listener https-demos
                         ▲
prospect / consultant ──HTTPS──> <name>.demos.odootec.com
```

### Why this shape

- The user asked for the template mapping to live **in the Project portal's
  Settings**. That portal already owns GitHub access, pinned commits, Odoo
  releases, the `initial_database` bootstrap, CNPG databases, Envoy routes and
  capacity checks. A second portal would duplicate all of that.
- The Store already has the consultant-facing pieces: sign-up, approval, TOTP and
  the jobs worker. Copying the Store's approach has less risk than writing it again.
- **Isolation from customers:**
  - Demo instances run in their own namespace `hmlab-demos`, never in
    `hmlab-projects`.
  - They use their own listener, certificate, DNS names and StorageClass.
  - Their API uses a different token from the Store's.
  - They never appear in SaaS Subscriptions, Store billing, licence checks or the
    customer backup schedule.
  - KFC, talabat, aqary and every other customer project are not touched.

### Alternative considered: a second full portal installation

This option installs `platform-demos` in its own namespaces. It is the original
"fully separate" brief.

| Advantages | Disadvantages |
| --- | --- |
| Hard separation, including the portal's own catalog database. | Needs its own GitHub App (one webhook URL per App), catalog cluster, terminal-assets release and backups. |
| | Every portal fix must be deployed twice. |
| | The Settings → OdooTec Demos menu would sit in the demos portal, not in the dev Project portal you described. |
| | It still needs the consultant sign-up, approval and quota app on top. |

Recommended only if demos must survive the dev portal being down or rebuilt.
This is decision D1.

### Somewhere other than HMLAB?

Decided: HMLAB now, DigitalOcean later (section 5a).

DigitalOcean is the planned production target and is not created yet. Putting
pre-sales demos there would add a monthly cost before production exists. HMLAB has
capacity for about 20 small demos (section 7). Running there keeps the home-lab
dependency: if the home line is down, demos are down too. This is acceptable for
pre-sales, but say so if it isn't.

## 5. Features and behaviour

### Project portal: Settings → OdooTec Demos (owner only)

The page opens from a fourth item in the existing top-bar Settings menu (Subscriptions, Production SFTP, SaaS Packages, **OdooTec Demos**). Like SaaS Packages, it is shown to the platform administrator only.

- One row per template: name, slug, GitHub repository, branch or commit resolved to
  a pinned commit, Odoo release, and the number of demos running. Add, edit and
  disable work like SaaS Packages, with an optimistic `revision` check.
- New demos use the current pinned commit. Running demos keep the commit they were
  created from. Re-pinning never upgrades a running demo.
- The repository must be in the GitHub App installation's selected repositories.
  The portal checks that `initial_database/__manifest__.py` exists at the pinned
  commit.
- A read-only "Demos environment" panel shows the connected portal, domain,
  namespace, running count against the cap, and mail neutralization.

### Demos portal: accounts

- **Sign-up:**
  - Name, work email and password.
  - Only `@odootec.com` emails are accepted (suggestion, D5).
  - An email link confirms the address.
  - The account then waits as **Pending approval**, and the administrator gets an
    email.
- **Approval:** the administrator approves or declines, and the consultant is
  emailed. Declined or disabled accounts cannot sign in. Their demos are stopped
  and then deleted with the normal grace period.
- **Administrator:**
  - `hmr@odootec.com` (confirmed) is created with a one-time CLI command, like the Store's
    `create-admin.mjs`.
  - Google Authenticator is enrolled at first sign-in and is always required.
  - Ten recovery codes are shown once.
  - Admin MFA reset works through the CLI, like the Store's `reset-admin-mfa.mjs`.
  - Further administrators can be invited by email.
- **Consultant Google Authenticator:** optional, offered on the Profile page.
  Suggestion D6: make it mandatory.

### Demos portal: demos

- **New demo:**
  - Choose a template, a demo or prospect name, an address label
    (`<label>.demos.odootec.com`, checked live) and a language.
  - The lifetime is shown and fixed.
  - Blocked when the consultant is at their limit or the cluster cap is reached.
- **Lifecycle:** Requested → Provisioning → Ready → Expiring (warning email) →
  Stopped (at expiry) → Deleted (after the grace period).
  - The consultant can delete a demo at any time.
  - Delete removes the namespace objects, the database and the volume.
  - Demo instances have no backups.
- **Access:**
  - **Open Odoo** uses the portal's one-time Connect ticket to sign the consultant
    in as the demo's administrator.
  - **Copy login** shows a separate generated demo user and password that can be
    shared with the prospect.
- **Expiry:**
  - The default is 10 days.
  - A warning email goes out 2 days before.
  - The demo stops at expiry and is deleted 2 days later.
  - The consultant may extend once, by up to 5 days.
  - The administrator can extend any demo.
  - The settings change new demos only.
- **Limits:**
  - The default is 3 demos at a time per consultant.
  - Per-consultant overrides are possible.
  - There is a global cap on running demos (proposed 20).
- **Administrator screens:**
  - Overview (running, expiring, capacity);
  - Consultants (pending, active, disabled, limits);
  - All demos (any consultant, extend, delete);
  - Settings;
  - Activity log (who created, extended or deleted what, and approvals).

### Additional suggestions

These features weren't in the brief. Each is optional (decision D7).

1. **Outgoing mail disabled in every demo.** Run the existing staging neutralization
   after seeding, so a demo never emails a real prospect. A red demo banner is
   optional.
2. **Global running cap plus a queue,** so a busy week can't starve customer projects.
3. **Idle stop:** stop a demo after 24 hours without HTTP traffic and wake it on the
   next visit. This reuses the staging idle-stop work and saves memory.
4. **Reset demo:** recreate from the template while keeping the name and address. Use
   it after a demo was "played with".
5. **Template gallery:** a short description and screenshot per template in Settings,
   shown to consultants.
6. **Prospect name as the Odoo company name** and an optional logo upload.
7. **Activity and usage report** per consultant and template, monthly, for the
   pre-sales lead.
8. **Expiry warning in Odoo itself:** a banner "This demo expires on …".

## 5a. HMLAB now, DigitalOcean later

The build is kept portable so the move is a redeploy, not a rewrite.

- Everything environment-specific is a Helm value: base domain, listener, namespace,
  StorageClass, Secret names, portal internal URL and capacity cap. A DigitalOcean
  values file replaces the HMLAB one; no code changes.
- The demo address stays `<name>.demos.odootec.com`. Moving means pointing the
  `portal.demos` and `*.demos` records at the DigitalOcean load balancer and issuing
  the wildcard certificate there.
- Demos are short-lived, so they are **not migrated**. Close new demos on HMLAB, open
  them on DigitalOcean, and let the HMLAB demos expire (at most 15 days), or ask
  consultants to recreate the ones they still need.
- Only the Demos app database moves: consultants, approvals, limits, settings and
  the activity log. Move it with `pg_dump` and restore during a short maintenance
  window. The template mappings move with the Project portal catalog.
- On HMLAB the demo instances depend on the home internet line. That is acceptable
  for pre-sales demos, and is one reason to move later.

## 5b. Templates, projects and repository updates

### Does a template need a Project in the Project portal?

**No.** Recommended: each template maps straight to a GitHub repository, a branch and
a pinned commit, the way SaaS Packages does today
(`portal_catalog.saas_package_repositories`).

| Option | For | Against |
| --- | --- | --- |
| **Repository and pinned commit only** (recommended) | No idle Odoo running per template. Nothing to maintain. The owner decides exactly which commit consultants get. | A broken commit is found only when a demo is created, unless it is tested first. |
| A template Project (Production plus Staging) per template | Every push is built and checked by the existing pipeline. The owner can open a "golden" copy. | Four extra Odoo instances and databases running all the time. Their data is not what a new demo gets anyway, because a demo is seeded fresh by `initial_database`. It also mixes demo templates with real projects. |

To get the main benefit of a template project without one, the Settings page gets a
**Test this commit** button. It creates a throwaway demo from the candidate commit,
owned by the administrator, outside every consultant's limit. The owner opens it,
checks it, and only then clicks **Pin**. The test demo is deleted after a day.

Each demo is still a project record inside the portal, because that is how the portal
creates the database, route and workload. Those records are hidden from Projects,
SaaS Subscriptions and backups, and are listed only under the Demos portal.

### Do repository updates reach running demos?

**No. Updates reach new demos only.** Recommended rules:

1. **Pushing to the repository changes nothing by itself.** New demos keep using the
   pinned commit until the owner pins a newer one in Settings → OdooTec Demos, ideally
   after **Test this commit**. A broken push therefore never breaks every new demo.
2. **Running demos keep the commit they were created from.** A consultant may have
   spent an hour preparing data for tomorrow's meeting. Upgrading under them could
   change screens or fail halfway, and demos live 15 days at most.
3. **The consultant can see it and choose.** A demo on an older commit shows
   "Template updated on <date>". **Reset demo** recreates it from the current commit
   with the same name and address, losing the demo's data. Reset is in the later
   phase; until then, delete and create again.
4. **Optional later:** "Update this demo". It runs the portal's existing upgrade
   pipeline on that one demo: snapshot, module upgrade, check, and restore on failure.
   It is worth adding only if consultants keep long-running demos, so it is not
   planned for now.

## 6. Resources and values

All of these are new. No existing object is changed except where marked **shared**.

| Item | Value |
| --- | --- |
| Demos app Helm release | `odootec-demos`, chart `apps/demos/chart`, namespace `odootec-demos` |
| Demos app database | CNPG `odootec-demos-db`, 1 instance, 2 GiB, daily base backup to RustFS prefix `odootec-demos` (app data only, not demo instances) |
| Demos app image | `registry.dev.odootec.com/odootec-demos@sha256:…` (pinned by digest) |
| Demos app Secrets (names only) | `odootec-demos-session`, `odootec-demos-mfa` (TOTP sealing key), `odootec-demos-smtp`, `hmlab-demos-provider` (bearer token, also mounted in `hmlab-platform`), `hmlab-registry-pull` copy |
| Demo instance namespace | `hmlab-demos` (Roles, NetworkPolicies, shared-state ConfigMaps, pull Secret created by the portal chart) |
| Demo hostnames | `<label>.demos.odootec.com`. Reserved labels: `portal`, `www`, `api`, `admin`, `mail`, `app` |
| Gateway listener | **shared** `hmlab-gateway` (`metallb-test`): add listener `https-demos`, hostname `*.demos.odootec.com`, port 443, certificate `hmlab-demos-wildcard-tls` |
| Certificate | `hmlab-demos-wildcard` in `metallb-test`, `*.demos.odootec.com`, issuer `letsencrypt-prod` (DNS-01, existing token) |
| DNS (Cloudflare, zone `odootec.com`) | A `portal.demos` → `41.32.30.29` and A `*.demos` → `41.32.30.29`, both DNS only (unproxied). The wildcard means no per-demo DNS records (D3). |
| FortiGate | No change. The same public IP and port 443 already forward to the Gateway. |
| StorageClass | New `hmlab-demos-capped-local` (local, `Retain`, recycled by the portal like the staging/SaaS classes), 2 GiB per demo |
| Portal values (new block) | `github.provisioning.demos: {enabled, namespace: hmlab-demos, baseDomain: demos.odootec.com, httpsListener: https-demos, storageClass, storageSize: 2Gi, maxRunning: 20, neutralize: true, backups: false, existingSecret: hmlab-demos-provider}` |
| GitHub | No new App. The existing dev App (installation `178586792`) reads the template repositories; add them to its selected repositories. |
| Store | **Not connected.** `odootec-store` is unchanged. |

## 7. Sizing

| Component | Requests | Limits | Storage |
| --- | --- | --- | --- |
| Demo Odoo (1 replica, 2 workers) | 250m / 512 MiB | 1 CPU / 1.5 GiB | — |
| Demo database (CNPG, 1 instance) | 100m / 256 MiB | 1 CPU / 1 GiB | 2 GiB |
| **Per demo** | **350m / 768 MiB** | 2 CPU / 2.5 GiB | 2 GiB |
| Demos app web + worker | 100m / 192 MiB | 512 MiB | — |
| Demos app database | 100m / 256 MiB | 1 GiB | 2 GiB |

At the proposed cap of 20 demos, demos request about **7 CPU and 15 GiB** and use 40 GiB
of local disk. Today the workers request about 9.3 CPU and 19.7 GiB of 36 CPU and
86 GiB. Before setting the cap, verify the free local-volume capacity on `k8s-w01` and
`k8s-w02`; the portal's capacity preflight blocks new demos when space runs out.

## 8. Code and chart changes

The changes are split into separate PRs, each with tests and passing CI.

1. **Portal: tenant class for demos** (`apps/portal`)
   - Values block `github.provisioning.demos`. Hostname, listener, namespace,
     StorageClass, backups and neutralization come from the tenant class instead of
     the single global values.
   - Chart templates (`project-provisioning.yaml`, `saas-runtime.yaml`,
     `project-proxy-policy.yaml`) render the per-namespace Roles, RoleBindings,
     NetworkPolicies and ConfigMaps for `hmlab-demos` too. The existing objects for
     `hmlab-projects` render byte-identical, checked with a Helm template diff test.
   - `demo-templates.mjs`: the catalog table `portal_catalog.demo_templates` and the
     owner-only `/api/admin/demo-templates` routes. Templates are admin-defined, not
     a hard-coded list.
   - `demos.mjs`: an internal API on the existing internal port, guarded by its own
     token: templates, address check, create (idempotent per demo id), status,
     access ticket, demo user password, stop, start, delete and usage.
   - Demo projects are excluded from the customer views, backups, SaaS
     subscriptions, licence checks and Store resource reports. They are shown to
     the owner under a "Demos" filter.
2. **UI: Settings → OdooTec Demos** (`apps/ui`). A fourth link in the `site-menu` Settings panel of `main.tsx` (`?screen=demo-templates`) and a new page modelled on
   `SaasPackages.tsx`, as in the mockup.
3. **Demos app** (`apps/demos`, new)
   - Node and React, using the Store's patterns: accounts, sessions, MFA,
     pending sign-ups, jobs and mail.
   - New tables: `consultants`, `demos`, `demo_events`, `settings`.
   - Jobs: provision, expiry warning, stop, delete, quota checks.
   - The chart includes a NetworkPolicy and an HTTPRoute on listener `https-demos`.
   - The code is copied and trimmed rather than adding a mode to the Store, so Store
     risk stays at zero. Extracting a shared package can come later.
   - Tests: an integration test with a fake portal (quota, approval, expiry, idempotent
     retry), a cross-account isolation test, and an MFA test.
4. **Infra manifests** (`providers/hmlab/manifests/demos/`): the namespaces, Certificate,
   Gateway listener patch, StorageClass, CNPG cluster and backup schedule, recorded
   so the hand-applied objects are reproducible.
5. **Handover:** `HANDOVER.md`, `docs/CHECKPOINT.md`, docs 03, 04, 07 and 10, and the
   runbook.

`scripts/check.sh` must pass, including the 1 MiB portal release budget.

## 9. Deployment steps (each one approved separately)

1. Verify the context is `kubernetes-admin@kubernetes`. Record the Helm revisions of
   `platform-setup`, `platform-ui-preview` and `odootec-store`, and the Gateway spec.
2. Cloudflare: create the A records `portal.demos` and `*.demos`, unproxied. The
   user or I can do this with the existing token if approved.
3. Apply the namespaces, StorageClass and Certificate. Wait for the certificate to
   be Ready.
4. Patch `hmlab-gateway` to **add** the `https-demos` listener. The existing
   listeners must stay unchanged; diff the spec before and after.
5. Create the Secrets from protected files. Their values never go to Git or logs.
6. Upgrade `platform-setup` with the demos block, keeping the installed values and
   installation ID (`helm get values` first). Upgrade `platform-ui-preview` for
   the Settings page.
7. Install `odootec-demos`.
8. **The user** creates `hmr@odootec.com` with the CLI command, signs in and enrolls
   Google Authenticator.
9. **Verify:**
   - `https://portal.demos.odootec.com` loads.
   - The administrator signs in with TOTP.
   - A test consultant (example data) signs up and is approved.
   - One demo from one template becomes Ready at `<label>.demos.odootec.com` and
     opens Odoo.
   - Deleting the demo removes its objects.
   - Existing projects and the Store are unaffected (pods, routes, `helm list`).

## 10. Rollback and removal

- **Demos app:** `helm uninstall odootec-demos -n odootec-demos`. Then delete
  namespace `odootec-demos`, after an optional final `pg_dump` of the app database.
- **Demo instances:** delete all demos through the API, or delete namespace
  `hmlab-demos`. Then recycle its released local PVs with the portal's volume
  recycling.
- **Portal:** `helm rollback platform-setup <recorded revision>` and the same for
  `platform-ui-preview`. The demos block is off by default, so rolling back removes
  only the demos Roles and the Settings page. The catalog table can stay; it is unused.
- **Gateway:** remove the `https-demos` listener with a JSON patch, then delete the
  Certificate and its Secret.
- **DNS:** delete the `portal.demos` and `*.demos` A records.
- **GitHub:** optionally remove the template repositories from the App installation.

None of these steps touch `hmlab-projects`, the Store or customer data.

## 11. Decisions

### Answered by the user (2026-11-19)

| # | Decision | Answer |
| --- | --- | --- |
| D3 | Demo address | `<name>.demos.odootec.com`, with one wildcard DNS record `*.demos` instead of a record per demo. |
| D4 | Templates | Four: HR Demo, Construction Demo, Property Management Demo, Fund Management Demo. |
| D6 | Google Authenticator | Mandatory for the administrator; **optional** for consultants (offered on their Profile page). |
| D7 (part) | Outgoing mail | **Disabled** in every demo (staging neutralization after seeding). |
| D10 (part) | Administrator | `hmr@odootec.com`. |
| D7 | Extra features | First version: consultant may **extend once, by up to 5 days**; **warning email 2 days before expiry**; the **prospect's name becomes the Odoo company name**. Later phase: automatic idle stop, "reset demo" button, template gallery, monthly usage report. |
| D8 | After expiry | **Stop at expiry, delete 2 days later.** |
| D1, D2 | Where it runs | The Demos portal and the demo instances run on **HMLAB for now** and **move to DigitalOcean later** (section 5a). |
| — | Menu placement | The template mapping is a fourth item, **OdooTec Demos**, in the Project portal's existing top-bar **Settings** menu, after Subscriptions, Production SFTP and SaaS Packages. It opens a full page, as SaaS Packages does (mockup updated). |

### Still open

| # | Decision | Recommendation |
| --- | --- | --- |
| D1a | Architecture: a new Demos app, with the existing Project portal creating demo instances in `hmlab-demos`, **or** a second full portal installation. | The new Demos app with the existing Project portal. |
| D12 | Does a template need its own Project in the Project portal? (section 5b) | No. Map each template straight to a GitHub repository and pinned commit, and test a candidate commit with a throwaway demo before pinning it. |
| D13 | Do repository updates reach running demos? (section 5b) | No. They reach **new demos only**, after the owner pins the new commit. A consultant who wants the new version recreates the demo ("reset demo"). |
| D4b | GitHub repository and Odoo version for each of the four templates. They can also be filled in on the Settings page after the build. | Odoo 19.0 Enterprise; repositories mapped later by the owner. |
| D5 | Who can request an account: only `@odootec.com` emails? | Yes. |
| D7b | Expiry banner inside Odoo ("This demo expires on …"). | Later phase, with the other extras. |
| D9 | Global cap on running demos (protects customer projects; new demos wait when it is reached). | 20. |
| D10b | Which SMTP account sends the Demos emails (sign-up confirmation, approval, expiry warnings)? | A dedicated sender such as `demos@odootec.com`. |
| D11 | Store connection. | None. |
