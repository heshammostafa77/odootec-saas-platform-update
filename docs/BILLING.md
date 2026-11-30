# OdooTec Billing

OdooTec Billing keeps the price lists for both OdooTec businesses and, in later
phases, their billing accounts, invoices and payments. It runs in Kubernetes as
a small Node service with its own PostgreSQL database. It has an internal API
only: its Service is never attached to a Gateway route.

| Business | Managed from | Catalog | Token |
|---|---|---|---|
| OdooTec SaaS (Store kits) | Store Admin, **Configure → Pricing** | `saas` | `BILLING_STORE_TOKEN` |
| OdooTec Projects (hosting) | Projects portal, **Settings → Pricing** | `projects` | `BILLING_PORTAL_TOKEN` |

Each portal has its own bearer token, and a token can read and change only its
own catalog. The portal signs the administrator in (with two-factor sign-in) and
passes their email as `actor`. The billing service records it in the audit log.

## Prices

- Prices are kept in SAR and USD, in minor units (halalas and cents).
- Prices exclude 15% VAT. OdooTec registers for Saudi VAT before going live.
- Every change is a new **price version** with a start date. A version already
  in force is never edited or removed, so orders keep the price they were sold
  at and the history stays complete.
- A change can start now or at a later date, up to one year ahead. A scheduled
  change can be cancelled until it starts.
- A change of more than 25% in either currency must be confirmed, so a typo such
  as a missing digit cannot reprice every new order.
- SaaS kits have a discount for each term (1, 3, 6, 12 and 24 months). The
  1-month term has no discount. The whole term is invoiced up front.
- Projects hosting is pay as you go, per project, environment or GiB a month.

### Estimated prices

There are no real prices yet. The first versions are estimates from the billing
plan (30 November 2026), seeded by `apps/billing/db/schema.psql` into an empty
catalog only. Real prices replace them on the Pricing screens as new versions.

| Product | Unit | SAR | USD |
|---|---|---|---|
| Odoo Construction SaaS Kit | user a month | 145 | 39 |
| Odoo Property Management Kit | user a month | 110 | 29 |
| Odoo Fund Management Kit | user a month | 185 | 49 |
| Hosting, Small (1 CPU, 1 GiB) | project a month | 300 | 80 |
| Hosting, Medium (2 CPU, 2 GiB) | project a month | 550 | 147 |
| Hosting, Large (4 CPU, 4 GiB) | project a month | 1,000 | 267 |
| Extra staging environment | environment a month | 150 | 40 |
| Extra development environment | environment a month | 75 | 20 |
| Extra disk | GiB a month | 2 | 0.53 |

SaaS term discounts start at 0, 5, 10, 15 and 20% for 1, 3, 6, 12 and 24 months.

## How the Store uses it

- The public pages read `GET /api/prices`. The Store caches the billing
  service's answer for one minute and keeps showing the last prices it received
  if the service stops answering. If no price was ever received it answers 503;
  it never invents prices.
- Only when no billing service is configured (local development and tests) does
  the Store show the estimated prices built into `apps/store/server/billing.mjs`.
- Visitors can switch the calculator between SAR and USD. The choice is kept in
  the browser.
- The **Pricing** tab lists each kit's current price, scheduled changes and the
  last 50 versions. Saving a change clears the Store's price cache.

## How the Projects portal uses it

- **Settings → Pricing** (platform owner only) lists the hosting sizes, extra
  environments and extra disk with their current price, scheduled changes and
  history, and shows an example month with VAT. Changes work as in the Store:
  now or from a later date, cancel before it starts, confirm a change over 25%.
- The portal passes the owner's GitHub login as the actor (`github:<login>`).
  Its routes are `/api/admin/pricing` (in `apps/portal/chart/app/project-pricing.mjs`)
  and accept only `projects-*` products.
- Portal values: `billing.apiUrl` and `billing.tokenSecret` (key `token`, the
  same value as the billing release's `portalTokenSecret`). Unset, the screen
  says the billing service is not connected.

## API

All routes need `Authorization: Bearer <portal token>`. `:catalog` is `saas` or
`projects` and must match the token.

| Method and path | Purpose |
|---|---|
| `GET /healthz` | Database check, no token |
| `GET /api/catalogs/:catalog/prices` | Current price and scheduled changes for each product |
| `GET /api/catalogs/:catalog/products/:code/versions` | Last 50 versions of one product |
| `POST /api/catalogs/:catalog/products/:code/versions` | Add a version: `sar`, `usd`, `termDiscounts`, `effectiveFrom`, `note`, `confirmLargeChange`, `actor` |
| `DELETE /api/catalogs/:catalog/versions/:id` | Cancel a version that has not started; body `{ actor }` |
| `GET /api/catalogs/saas/quote?product=&seats=&term=` | A SaaS quote at the current price, with VAT |

A change over 25% without `confirmLargeChange: true` answers 409 with
`needsConfirmation: true` and `changePercent`.

## Deploy

The chart is `apps/billing/chart`. A pre-install and pre-upgrade Job applies the
schema, which is safe to run on every release.

1. Create the CNPG cluster for billing and set `cnpgCluster` (its `-app` and
   `-ca` Secrets provide the connection and its CA).
2. Create two Secrets with a random `token` of at least 32 characters, and set
   `storeTokenSecret` and `portalTokenSecret`.
3. List the Store web (and later the Projects portal) pods in
   `networkPolicy.clients`. With no clients listed the policy allows no traffic.
4. In the Store chart, set `billing.apiUrl` to the in-cluster Service URL
   (in HMLAB `http://odootec-billing.odootec-billing.svc`) and
   `billing.tokenSecret` to the Store token Secret.

The Store accepts only an HTTPS URL or an in-cluster `.svc` URL for the billing
service.

### HMLAB

Release `odootec-billing` in namespace `odootec-billing`, with
[values-hmlab.yaml](../apps/billing/values-hmlab.yaml). The database is
[infra/hmlab-database.yaml](../apps/billing/infra/hmlab-database.yaml) (two
instances on retained local storage, 2 GiB each) and its backups are
[infra/hmlab-backup.yaml](../apps/billing/infra/hmlab-backup.yaml) (WAL
archiving and a daily base backup at 00:45 UTC to RustFS, kept 30 days).
Network policies admit only the Store web pods to the API, the API and schema
Job to the database, and deny everything else in the namespace.

First install (run on `k8s-cp01`):

1. On `k8s-w01` and `k8s-w02`:
   `sudo install -d -o root -g 26 -m 2770 /var/lib/hmlab-volumes/odootec-billing-db`
   (same owner and mode as `odootec-store-db`).
2. Create the namespace with the label from `infra/hmlab-database.yaml`:
   `kubectl create namespace odootec-billing && kubectl label namespace odootec-billing pod-security.kubernetes.io/enforce=restricted`.
3. Give the namespace its own RustFS key, which can only reach `odootec-billing-db/`.
   Do not copy `hmlab-rustfs` from another namespace: each key only reaches its own prefix
   ([RustFS scoped keys](../providers/hmlab/rustfs/scoped_keys.py)). With the admin key from the
   password manager entry "HMLAB RustFS admin" in `RUSTFS_ADMIN_ACCESS_KEY_ID` and
   `RUSTFS_ADMIN_SECRET_ACCESS_KEY` (read with `read -rs`, then export):
   `python3 providers/hmlab/rustfs/scoped_keys.py apply odootec-billing`, then
   `python3 providers/hmlab/rustfs/scoped_keys.py check odootec-billing`.
   Copy `hmlab-registry-pull` from `odootec-store` (name and namespace only in its metadata).
4. `kubectl apply -f apps/billing/infra/hmlab-backup.yaml`, **then**
   `kubectl apply -f apps/billing/infra/hmlab-database.yaml`. The order matters: if the
   Cluster comes first, the Barman Cloud plugin stops its first reconcile because the
   ObjectStore is missing and does not retry, leaving the Cluster in `BootstrapPending`
   (any annotation on the Cluster restarts it). Wait for `Cluster in healthy state` with 2
   instances and the `ContinuousArchiving` condition `True`.
5. Create the Store token once and store the same value in both namespaces as
   Secret `billing-store-token`, key `token`, without printing it:
   `openssl rand -hex 32`. Do the same for the portal: Secret `billing-portal-token`
   in `odootec-billing` and `hmlab-platform`.
6. `helm install odootec-billing apps/billing/chart -n odootec-billing -f apps/billing/values-hmlab.yaml --wait`.
7. Upgrade the Store with its new image and the `billing` values from
   `apps/store/values-hmlab.yaml`. Admin → Pricing should list the three kits.
8. Upgrade the portal with the `billing` values from
   `environments/hmlab/values-hmlab-catalog.yaml` and the UI release with the
   new bundle. Settings → Pricing should list the six Projects products.

## Tests

- `cd apps/billing && npm test` runs the unit tests. The API tests also run when
  `BILLING_TEST_DATABASE_URL` points at an empty PostgreSQL database.
- The Store's `tests/pricing.test.mjs` covers the billing client, public prices
  and the admin Pricing routes against a stub billing service.

## Next phases

1. Billing accounts: one per Projects client company, one per SaaS customer.
2. SaaS invoices when an administrator approves an order, for the whole term.
3. Monthly Projects invoices from recorded resource usage.
4. Bank transfer and manual payments recorded by an administrator; a card
   gateway later.
5. OdooTec-branded PDF invoices with VAT. ZATCA e-invoicing comes later.
