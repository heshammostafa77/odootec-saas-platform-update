# OdooTec SaaS Store

The pilot is a separate React and Node.js app for `store.dev.odootec.com`.
Customers choose Odoo Construction, Property Management, or Fund Management,
then select a term and number of users. An administrator approves the request
before a worker provisions the tenant. There is no payment step.

The store owns accounts, sessions, subscription requests and its job queue in
a dedicated PostgreSQL database. HMLAB owns the customer Odoo project, production
instance, database, route, backups and operations. The selected term and seat
count are passed to HMLAB. The store does not yet enforce Odoo seat limits or
suspend expired instances automatically.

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

## Pilot deployment

The HMLAB release is deployed in namespace `odootec-store`. The pinned image
and preview flag are in [values-hmlab.yaml](values-hmlab.yaml).
[`infra/hmlab-database.yaml`](infra/hmlab-database.yaml) records its separate
CloudNativePG cluster and retained local storage. The local directory
`/var/lib/hmlab-volumes/odootec-store-db` exists on both workers. Each claim
requests 5 GiB from the node filesystem; this is not a filesystem quota.
The `https-dev` listener namespace selector includes `odootec-store`.
The existing read-only registry pull Secret was provisioned in that namespace.

Preview mode is enabled. It serves the catalog but blocks signup, password
reset requests, subscriptions and approval decisions. Before disabling preview,
configure the provider, an approved template, SMTP, an administrator and
off-cluster database backups, then verify the complete pilot flow.

Build the Docker image from this directory and publish it to the private
registry. Use a digest reference for `image` in the Helm chart. Use a dedicated
database and login with no access to the portal catalog or Odoo databases.
Prepare these Secret references in the store namespace:

| Values key | Secret keys |
| --- | --- |
| `databaseSecret` | `PGHOST`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, and optionally `PGPORT` |
| `databaseCaSecret` | `ca.crt`, with the PostgreSQL CA |
| `hmlabSecret` | `HMLAB_STORE_API_URL`, `HMLAB_STORE_API_TOKEN` |
| `smtpSecret` | `SMTP_URL`, `STORE_MAIL_FROM` |

Set `cnpgCluster` to use the operator's generated application login and CA
instead of providing `databaseSecret` and `databaseCaSecret`. The Helm schema
job initializes the database before install and upgrade. Create the first administrator with
`node server/create-admin.mjs <email>`, supplying the password through stdin.
For an HMLAB deployment, verify that the `https-dev` listener allows the store
namespace, DNS resolves to the correct ingress, and the certificate covers the
store hostname. The Helm chart ships a separate web Deployment, worker Deployment,
Service and HTTPRoute. Configure SMTP and verify mail delivery before accepting
customer requests. For the pilot, verify the customer's email and entitlement
during the manual approval step.

## HMLAB provider contract

In the HMLAB portal, open **Projects → Settings → SaaS Packages**. The platform
owner can link each package to an existing provisioned project. Links are stored
in `portal_catalog.saas_package_projects`. Apply
[`scripts/saas-package-projects.psql`](../scripts/saas-package-projects.psql)
to the `platform` database before deploying the portal update.

For the store integration, configure `saasPackageReaderSecret` on the portal
with a `token` key. Set `HMLAB_PACKAGE_API_URL` to the HTTPS portal origin and
`HMLAB_PACKAGE_READER_TOKEN` to the same token in the store's HMLAB integration
Secret. The store reads `GET /api/saas-packages/source?package=construction`
at approval time and records the returned `project:<uuid>` reference on the
request. Remapping affects future approvals. A removed project cannot be
substituted by a new project with the same name.

HMLAB provisioning still needs a dedicated HTTPS service identity with access
only to store-owned projects. Resolve the stored source UUID to an approved,
sanitized release before cloning.

- `POST /v1/instances`: accepts `{id, template, company, customerEmail, seats, term}`.
  Repeated requests with the same `Idempotency-Key` must resolve to the same
  project. Return `{id, status, url?}` and provision in the background.
- `GET /v1/instances/:id`: returns the same shape. Status is `queued`,
  `provisioning`, `ready`, or `failed`. Return an HTTPS Odoo URL at Ready.
  Only report Ready when the tenant, route, and customer login setup work.
- `GET /v1/instances/:id/details`: returns `{monitoring:{status,availability},
  backup:{completedAt},logs:[{level,message}]}`. Provide only tenant-scoped,
  redacted logs and operational summaries. Never return credentials or raw
  infrastructure metadata.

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
