# OdooTec Demos portal (`apps/demos`)

Consultant self-service for pre-sales Odoo demos at `portal.demos.dev.odootec.com`. Plan and
decisions: `docs/demos-portal/PLAN.md`; the engine API it calls: `docs/demos-portal/ENGINE-API.md`;
screens: `docs/demos-portal/mockups.html`.

It is a separate stack (release `odootec-demos`, namespace `odootec-demos`, own CloudNativePG
database `odootec-demos-db`) and calls only the internal demo engine
(`demos-engine-internal.demos-engine.svc:8081`, a second install of `apps/portal/chart`). It is not
connected to the Store and shares no data with the SaaS/Project portal. The code was copied and
trimmed from `apps/store`; the Store is unchanged.

## Layout

| Path | What |
| --- | --- |
| `server/app.mjs` | Express API: sign-up (allowed domain, email link, admin approval), sessions, MFA, demos, admin |
| `server/engine.mjs` | Demo engine client (bearer token, Idempotency-Key, 10 s timeout, 16 KiB bodies) |
| `server/jobs.mjs` | Durable jobs (provision and poll, stop, resume, remove, emails) and the expiry sweep |
| `server/worker.mjs` | Worker loop: jobs first, the expiry sweep when the queue is idle |
| `server/account-mfa.mjs`, `server/mfa.mjs` | Google Authenticator (TOTP) and ten recovery codes; required for administrators, optional for consultants |
| `server/admin-team.mjs` | Administrator invitations |
| `server/create-admin.mjs`, `server/reset-admin-mfa.mjs` | One-time CLI commands, run in the web pod |
| `db/schema.psql` | Idempotent schema (`accounts`, `sessions`, `pending_signups`, `demos`, `demo_events`, `settings`, `jobs`, …) |
| `src/` | React UI (Vite); `src/console/` holds copies of the Store console tokens, fonts and logo |
| `chart/` | Helm chart: web and worker Deployments, Service, HTTPRoute on listener `https-demos`, NetworkPolicies, schema hook |
| `tests/` | `fake-engine.mjs` implements the engine contract; integration tests need PostgreSQL |

## Demo lifecycle

`requested` → `provisioning` → `ready` → (warning email `warning_days` before expiry) →
`stopped` at expiry (engine lifecycle `suspend`) → `removing` after `grace_days` (engine `remove`,
polled until the engine answers 404) → `deleted`. A demo copies the lifetime, warning and grace
settings when it is created, so changed settings apply to new demos only. Template test demos
(Admin → Templates → Test this commit) are removed one day after creation and sit outside every
limit. Disabling a consultant signs them out and stops their demos at the next sweep.

Limits: per consultant `default_limit` (or the per-consultant override) counts every demo that is
not yet deleted, stopped and failed ones included; the running cap counts requested, provisioning
and ready demos. The engine's own answers (409 address taken or capacity full, 422 not pinned) are
final: the demo becomes `failed` and the consultant can delete it.

## Local development

```bash
npm ci --ignore-scripts
npm run build
DEMOS_TEST_DATABASE_URL=postgres://user:password@127.0.0.1:5432/demos_test npm test
```

Without `DEMOS_TEST_DATABASE_URL` only the database-free tests run. Each test file uses its own
schema in that database.

Runtime environment (set by the chart): `DEMOS_ORIGIN`, `DEMOS_DOMAIN`, `DEMOS_ENGINE_URL`,
`DEMOS_ENGINE_TOKEN` (Secret `demos-provider`, key `token`), `DEMOS_SESSION_KEY` (Secret
`odootec-demos-session`, key `key`), `DEMOS_MFA_KEY` (Secret `odootec-demos-mfa`, key `key`, 32
bytes base64), `SMTP_URL` (Secret `odootec-demos-smtp`), `DEMOS_MAIL_FROM`, `DEMOS_TRUST_PROXY`,
`DEMOS_CSP`, and the PostgreSQL variables from the CloudNativePG `-app` Secret.

## First administrator (after install, a separate approved step)

```bash
kubectl -n odootec-demos exec -i deploy/odootec-demos-web -- node server/create-admin.mjs hmr@odootec.com < password-file
```

Google Authenticator is set up at the first sign-in. After a lost phone:
`node server/reset-admin-mfa.mjs hmr@odootec.com` in the web pod.
