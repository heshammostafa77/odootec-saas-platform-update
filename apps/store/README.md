# OdooTec SaaS Store

The pilot is a separate React and Node.js app for `store.dev.odootec.com`.
Customers choose Odoo Construction, Property Management, or Fund Management,
then select a term and number of users. An administrator approves the request
before a worker provisions the tenant. There is no payment step.

The store owns accounts, sessions, subscription requests and its job queue in
a dedicated PostgreSQL database. HMLAB owns the customer Odoo project, production
instance, database, route, backups and operations. The selected term and seat
count are passed to HMLAB. The Store does not enforce Odoo seat limits. Managed
project expiry is applied by HMLAB.
See [managed provisioning](../docs/MANAGED-SAAS-PROVISIONING.md).

## Local verification

With Node.js 24 or newer and a dedicated disposable PostgreSQL database:

```sh
cd store
npm ci
npm run build
# Set DATABASE_URL for a disposable, empty store database first.
npm run db:init
npm start
```

Open http://127.0.0.1:4173. Set `STORE_ORIGIN` if changing the URL. To run the
integration test, point `STORE_TEST_DATABASE_URL` at a separate empty disposable
database and run `npm test`. It tests the real store API and PostgreSQL schema,
a fake HMLAB service, captured emails and access from a second customer account.
It creates test records, so use a fresh database for each run.

## Dashboard release and rollback checklist

Before publishing, review the four dashboard screens at desktop and phone
widths. Run the Store production build and the legacy and managed integration
tests against separate disposable PostgreSQL databases. Set
`STORE_MANAGED_TEST_DATABASE_URL` for the managed test. Confirm that a customer
cannot read another account’s subscription and that approval and decline act
only on the selected request. Include a temporary provisioning failure in the
managed test and verify the retry creates one project and one ready email.

Before an authorized rollout, record the installed Helm revision, both running
image digests, and the Store preview, signup, and provider settings. Pin the
candidate image by digest and preserve the installed
Secret references. The dashboard redesign uses the existing schema and APIs.

After rollout, check the web and worker deployments, public HTTPS and the
developer pilot banner. Use authorized test accounts to verify customer sign-in,
subscription selection, Odoo launch, Instance health, backup status, and log
filters. Check the admin queue and review screen against an existing request.
Use the local rehearsal evidence for approval and retry unless a live test order
has been authorized separately. Keep the rollout only if both roles can open
their screens and the worker and existing orders remain healthy.

If the dashboard blocks access, shows another account’s data, misroutes a
decision, or affects the worker, roll the `odootec-store` release in namespace
`odootec-store` back to the recorded known-good Helm revision. Verify both
deployments are ready with their previous image digests, then repeat HTTPS,
sign-in, customer isolation, and queue checks. Keep the Store database and
existing orders in place during a dashboard rollback.

## Pilot deployment

The HMLAB release is deployed in namespace `odootec-store`. The pinned image
and preview flag are in [values-hmlab.yaml](values-hmlab.yaml).
[`infra/hmlab-database.yaml`](infra/hmlab-database.yaml) records its separate
CloudNativePG cluster and retained local storage. The local directory
`/var/lib/hmlab-volumes/odootec-store-db` exists on both workers. Each claim
requests 5 GiB from the node filesystem; this is not a filesystem quota.
The `https-dev` listener namespace selector includes `odootec-store`.
The existing read-only registry pull Secret was provisioned in that namespace.

### Database backups

Since November 15, 2026, [`infra/hmlab-backup.yaml`](infra/hmlab-backup.yaml)
archives the Store database's WAL continuously and takes a daily base backup at
00:30 UTC to RustFS (`s3://hmlab-postgres/odootec-store-db/`), kept for 30 days.
It uses the `hmlab-rustfs` credentials Secret copied into `odootec-store`; see the
file header. Check the state with:

```sh
kubectl -n odootec-store get backups.postgresql.cnpg.io
kubectl -n odootec-store get cluster odootec-store-db \
  -o jsonpath='{.status.conditions[?(@.type=="ContinuousArchiving")]}'
```

To restore, create a new Cluster in a separate namespace that bootstraps from
the ObjectStore (as `providers/hmlab/manifests/postgres-restore-test.yaml` does
for the portal database). Never restore over `odootec-store-db` in place.

Keep `preview: true` to display the developer pilot banner. After reserving the
administrator account, set `acceptRequests: true` to open signup and let users
submit requests for manual review. Signup and request submission do not create
HMLAB jobs. Administrators can decline or delete unused requests. Approval
requires the HMLAB provider, and a request with an instance cannot be deleted
from the store. Public password reset and notifications also require SMTP.

Build the Docker image from this directory and publish it to the private
registry. Use a digest reference for `image` in the Helm chart. Use a dedicated
database and login with no access to the portal catalog or Odoo databases.
Prepare these Secret references in the store namespace:

| Values key | Secret keys |
| --- | --- |
| `databaseSecret` | `PGHOST`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, and optionally `PGPORT` |
| `databaseCaSecret` | `ca.crt`, with the PostgreSQL CA |
| `hmlabSecret` | `STORE_TENANT_ACCESS_KEY` (signs the 24-hour access links) |
| `smtpSecret` | `SMTP_URL`, `STORE_MAIL_FROM` |
| `mfaSecret` | `key` → `STORE_MFA_KEY` (web): 32 random bytes, base64 |

Set `cnpgCluster` to use the operator's generated application login and CA
instead of providing `databaseSecret` and `databaseCaSecret`. The Helm schema
job initializes the database before install and upgrade. On the HMLAB Mac, use
`bash scripts/set-store-admin-password.sh hmr@odootec.com` from the repository
root to create the first administrator through hidden local prompts. For an
existing administrator, append `--reset-password` to rotate the password and
invalidate their existing sessions.

### Sign-in protections

- **Session key.** Create the Secret once before deploying,
  `kubectl -n odootec-store create secret generic odootec-store-session --from-literal=key="$(openssl rand -base64 48)"`,
  and set `sessionSecret`. Sessions are then stored as HMACs of their token, so a
  database copy alone cannot be matched to a cookie. Turning it on (or changing the
  key) signs everyone out once.
- **Mail caps.** At most 3 password reset mails per account per hour (Forgot password
  and the admin Reset password button together) and 3 sign-up confirmation mails per
  address per hour. Extra requests get the same answer but no mail.
- **Blocking a customer.** Admin > Customers > a customer > Block sign-in signs them
  out everywhere, voids their reset links and refuses sign-in and Forgot password.
  Their subscriptions and Odoo instances keep running. Allow sign-in undoes it.

### Administrator sign-in codes

Every admin page and API needs a session verified with a TOTP code (Google
Authenticator, Microsoft Authenticator, 1Password or any authenticator app) or a
one-time recovery code. Customer accounts are unchanged.

- **Key.** Create the Secret once, for example
  `kubectl -n odootec-store create secret generic odootec-store-mfa --from-literal=key="$(openssl rand -base64 32)"`,
  and set `mfaSecret`. Authenticator secrets are stored sealed with AES-256-GCM
  under this key, so keep it with the database backups' recovery material.
  Without the key, admin pages stay locked.
- **First sign-in.** An administrator without an authenticator is asked to scan a
  QR code, confirm a code and save ten recovery codes, which are shown once. Set up
  every administrator promptly after deployment: until then, anyone with that
  admin's password could enroll their own authenticator.
- **Every sign-in.** After the password, enter the current 6-digit code or one
  unused recovery code. Each code works once. Five wrong codes in a row lock code
  entry for 15 minutes.
- **Sign-in limits.** Each client address gets 12 attempts a minute across
  sign-in, sign-up, password reset and code entry. Set `trustProxy` to the number of
  proxies in front of the web pod (HMLAB: `1`, the Envoy pod) so the limit uses the
  real visitor address from `X-Forwarded-For`; without it every visitor shares one
  bucket. Separately, ten failed passwords in a row lock that account's sign-in for
  15 minutes; a password reset clears it.
- **Customers (optional).** On the Profile page a customer can turn on the same
  authenticator-app codes, with recovery codes. Once on, their sign-in asks for a
  code too. They turn it off with a current or recovery code. Administrators
  cannot turn it off, but can move it to a new device from their profile.
- **More administrators.** On **Administrators** an administrator invites someone by
  email (current sign-in code required). The link works once for 72 hours; the new
  administrator chooses a password and must set up an authenticator. The other
  administrators get an email when someone joins or is removed. Removing access needs a
  code too and turns the account into a customer account. `server/create-admin.mjs`
  remains for creating the first administrator.
- **Lost phone and recovery codes.** In the Store web pod run
  `node server/reset-admin-mfa.mjs <email>` (administrator or customer). It removes
  the authenticator and recovery codes and signs the account out everywhere; an
  administrator sets up a new authenticator at the next sign-in.
For an HMLAB deployment, verify that the `https-dev` listener allows the store
namespace, DNS resolves to the correct ingress, and the certificate covers the
store hostname. The Helm chart ships a separate web Deployment, worker Deployment,
Service and HTTPRoute. Configure SMTP and verify mail delivery before onboarding
customers. For the pilot, verify the customer's email and entitlement
during the manual approval step.

### Google Workspace mail

In Google Admin, go to **Apps → Google Workspace → Gmail → Routing → SMTP relay
service**. Allow registered Workspace senders, authorize the actual static
public outbound IP used by the store workers, and require TLS. Verify egress
from both workers before relying on a single IP. Use a dedicated Workspace
sender when available. After the relay policy is active, set `smtpSecret` to
the name of a Kubernetes Secret in `odootec-store` containing
`SMTP_URL=smtp://smtp-relay.gmail.com:587` and
`STORE_MAIL_FROM=OdooTec SaaS <your-registered-sender@odootec.com>`. The mail
worker requires STARTTLS. Verify delivery to an internal test mailbox before
opening the pilot to customers.

### Email delivery alerts

A failed send is logged by the worker as `Store job failed <kind> attempt <n> Email delivery failed:
<code>` (no recipients or links), and the job's `error` holds the same code. Emails retry for about an
hour; then the worker logs `Store job gave up` and the email is dropped.

- **Admin banner:** every admin page shows "Emails are not being delivered" while an email is waiting
  to be retried or was given up in the last 24 hours, with the last error code.
- **Prometheus:** `apps/store/infra/monitoring-queries.yaml` exposes `cnpg_store_jobs_retrying` and
  `cnpg_store_jobs_failed_24h` (per job kind) from the database exporter on the primary. Alerts in
  `providers/hmlab/manifests/monitoring/alerts.yaml` (group `odootec-store`): `StoreJobsRetrying`
  (warning, 10 minutes), `StoreJobsGaveUp` (critical) and `StoreJobMetricsMissing`. Alertmanager
  e-mails them through the same relay, so a full relay outage silences them too; the banner still shows.
- **Rollout:** apply the ConfigMap, then add it to the database cluster without re-applying
  `hmlab-database.yaml`:

  ```bash
  kubectl apply -f apps/store/infra/monitoring-queries.yaml
  kubectl -n odootec-store patch cluster odootec-store-db --type merge -p '{"spec":{"monitoring":{"customQueriesConfigMap":[{"name":"cnpg-default-monitoring","key":"queries"},{"name":"odootec-store-monitoring","key":"queries"}]}}}'
  ```

  Upgrade the Store release with `networkPolicy.database.metrics.namespace=hmlab-monitoring` (in
  `values-hmlab.yaml`) so Prometheus may reach port 9187, then apply `scrapes.yaml` and `alerts.yaml`
  from `providers/hmlab/manifests/monitoring/`.

## HMLAB provider contract

In the HMLAB portal, open **Projects → Settings → SaaS Packages**. The platform
owner can link each package to an existing provisioned project. Links are stored
in `portal_catalog.saas_package_projects`. Apply
[`scripts/saas-package-projects.psql`](../scripts/saas-package-projects.psql)
to the `platform` database before deploying the portal update.

The store provisions only through the portal's managed HMLAB API
(`HMLAB_MANAGED_API_URL`, `HMLAB_MANAGED_API_TOKEN`). At approval time it reads
`GET /api/internal/managed-saas/source?package=<package>` and records the returned
release reference on the request. The legacy Construction Kit pilot provisioner
(`/v1/instances`) and the package reader (`/api/saas-packages/source`) were retired
(security finding L4); subscriptions they created keep their records.

New customers confirm their email before the account exists (see
[sign-up verification](../docs/STORE-SIGNUP-VERIFICATION.md)); sign-up answers the same way
for new and existing addresses.

An administrator approves requests at `/admin`. With `STORE_MANAGED_TEST_EMAIL` set,
only that customer can be approved. The customer sees the result at `/account` and
receives a ready email with a 24-hour access link. The link requires the matching store
account to reveal the initial Odoo credentials; the customer should change that password
after signing in. `STORE_TENANT_ACCESS_KEY` in the `hmlabSecret` Secret signs those links.
Keep the access signing key and the provider token out of Git.

Create one master HMLAB project per vertical. Release a tested combination of
pinned Odoo image, pinned addon revisions and a sanitized database seed with its
attachments. Seed a new customer PRD from that release, assign independent
credentials and initialize production integrations. Publish a new version of
the template for future subscriptions. Upgrade existing tenants through staging
validation and the production backup and rollback workflow so their data remains
in place.

The storefront artwork is generated product illustration: a hosted Odoo
workspace with a timeline and monitoring, a construction schedule with costs,
a property occupancy and maintenance dashboard, and a fund portfolio report.
The illustrations contain example data.
