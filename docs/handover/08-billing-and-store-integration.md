# 08 Billing and Store integration

[Index](00-index.md) · [Tenant lifecycle](04-tenant-lifecycle.md) · [Data model](05-data-model.md)

## What the Store records

| Area | Implemented behavior |
| --- | --- |
| Product and term | **[code]** Requestable solution codes are construction, property and fund. The form defaults to 12 months and 20 users. The server allows terms 1, 3, 6, 12 or 24 months and 1–1000 seats, then saves them with company, owner and selected solution. Evidence — `3579f14:store/src/main.jsx`, `store/server/app.mjs` `POST /api/subscriptions`, `store/db/schema.psql`. |
| Approval and fulfillment | **[code]** Review starts in `review`. Approval records the reviewer, time and selected provider template, then queues fulfillment; decline records a declined decision. Provider/instance status drives provisioning, ready and failed state and the Ready notification. Evidence — `3579f14:store/server/app.mjs` decision handler, `store/server/jobs.mjs`, `store/db/schema.psql`. |
| Billing | **[code]** The normal request/approval path has no price computation, checkout, payment collection, invoice generation, or payment status in its schema. The pilot banner explicitly says no payment is collected. Evidence — `3579f14:store/src/main.jsx` request form and pilot banner, `store/server/app.mjs` request/decision handlers, `store/db/schema.psql`, `store/README.md`. |
| Charge on restore to a new tenant | **[code]** Activation collects an agreed monthly USD amount as integer cents (greater than zero, no more than 100,000,000). It records `restore_monthly_usd_cents` with a write guard that only accepts the same existing amount. The customer list projection exposes the amount only when the row has a Ready timestamp. The UI instructs staff to collect payment through their normal billing process. Evidence — `3579f14:store/server/app.mjs` restore activate handler and subscription projection, `store/src/main.jsx` charge form, `store/db/schema.psql`. |
| Seats and licenses | **[code]** Seats are passed with the managed request and exposed in the UI. These flows do not enforce Odoo seat limits or activate Odoo Enterprise licensing. Evidence — `3579f14:store/server/hmlab.mjs`, `store/server/jobs.mjs`, `c59af69:chart/app/managed-saas.mjs`, `docs/MANAGED-SAAS-PROVISIONING.md`. |
| Expiry versus money | **[code]** The portal uses the project expiry timestamp and suspension state to route inactive projects to the expired/suspended service. For ordinary portal projects, the separate activation-code flow issues/claims codes and can renew by a month or to a later explicit expiry using an expected-expiry guard. These handlers do not reconcile a payment. Evidence — `c59af69:chart/app/subscriptions.mjs`, `chart/app/server.mjs` `/api/subscriptions`, `chart/app/github.mjs`. |

## How the Store and Portal exchange state

- **[code]** The Store owns account and order state. Its worker invokes the provider with the pinned template, order UUID and customer/term/seat information. On later attempts it polls using the provider instance ID. The managed path requires the expected `managed-<uuid>` identity. Evidence — `3579f14:store/server/jobs.mjs`, `store/server/hmlab.mjs`, `c59af69:chart/app/managed-saas.mjs`.
- **[code]** The portal manages package source selection, tenant Git repository, serving environment, and backups. Store reports flow in the opposite direction through the internal subscription-report endpoint. In portal reporting, the owner can open linked managed workspaces and separately authorized GitHub viewers have report access. Evidence — `c59af69:chart/app/saas-packages.mjs`, `chart/app/saas-subscriptions.mjs`, `scripts/saas-subscription-projects.psql`; `3579f14:store/server/app.mjs` internal report handler.
- **[code]** The Store keeps the provider identity for older orders and includes a legacy Construction provider path. An expired or suspended instance can have separate provider lifecycle status from its order status. Evidence — `3579f14:store/server/hmlab.mjs`, `store/server/app.mjs` lifecycle routes, `store/provisioner/provider.mjs`; `c59af69:docs/MANAGED-SAAS-PROVISIONING.md`.
- **[cluster]** The live Store release used separate web and worker pods, with one digest attributed to `3579f14`, and its database had two Ready instances. Evidence — [Store release attribution](01-system-overview.md#match-deployed-releases-to-git), [CNPG inventory](01-system-overview.md#k3-databases-and-storage).

## Unverified

- **[assumed]** No external accounting system, invoice reconciliation or actual payment workflow was inspected. The billing constraints here are those in the deployed-source Store and Portal flow. Evidence — `3579f14:store/README.md`, `store/server/app.mjs`, `store/db/schema.psql`.
- **[assumed]** Live request availability flags, registered package coverage and account-specific charges were not queried. Evidence — `3579f14:store/server/app.mjs`, `c59af69:chart/app/saas-packages.mjs`.

Licence enforcement (seats and expiry, warnings, grace and suspension): [LICENCE-ENFORCEMENT.md](../LICENCE-ENFORCEMENT.md).
