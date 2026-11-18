# Licence enforcement for managed SaaS subscriptions

A Store subscription is sold for a term (`subscriptions.term`, months) and a number of users
(`subscriptions.seats`). The Store worker checks each ready managed subscription and, when
enforcement is on, warns the customer, gives a grace period and then suspends.

## What counts as a user

The portal counts **billable users** inside the tenant's Odoo database
(`apps/portal/chart/app/tenant-users.mjs`, endpoint
`GET /api/internal/managed-saas/managed-<id>/users`):

- counted: `res_users` rows that are `active` and internal (`share = false`);
- not counted: portal and public users (`share = true`), and Odoo's own service records by XML id
  `base.user_root` (`__system__` / OdooBot), `base.public_user`, `base.default_user` and
  `base.template_portal_user`;
- the customer's administrator login (`base.user_admin`) counts as one user. Managed tenants have
  no separate platform login: the portal's Connect sign-in uses that same account.

The count runs as read-only `psql` in the tenant's CNPG primary (`pods/exec`, the same channel as
Production Runtime). Only the number leaves the pod; nothing is logged. Exec requires
`github.provisioning.shellEnabled` (on for HMLAB and DigitalOcean).

## Checks and modes

The Store worker (`apps/store/server/licence.mjs`) runs when its email/provisioning queue is idle.
Each ready managed subscription is checked every `licence.checkMinutes` (default 60), reading the
user count and the portal lifecycle (`suspended`, `expired`, `expiresAt`). Results are stored in
`licence_checks`.

`licence.enforcement` (worker env `STORE_LICENCE_ENFORCEMENT`):

| Mode | Behaviour |
|---|---|
| `off` | No checks. |
| `monitor` (default) | Records users and expiry for the admin and customer views. No email, no suspension. |
| `enforce` | Monitor plus warnings, grace period and automatic suspension below. |

Switching HMLAB to `enforce` is a deliberate deploy decision: review the Customers → **Licence
issues** filter first, because every subscription already over its limit gets a warning at the
first check.

## Stages (enforce)

| Breach | First warning | Grace deadline | Cleared automatically when |
|---|---|---|---|
| Users > seats | email "more users than it includes" with count, limit and deadline | 7 days after the warning | a check counts users ≤ seats |
| Expiry | email at 14, 7 and 1 days before `expiresAt` (only the current stage; missed earlier stages are skipped) | the later of `expiresAt` and 7 days after the first notice | the portal reports a later `expiresAt` (renewed) |

When the deadline passes and a fresh check still shows the breach, the Store calls
`provider.lifecycle(instanceId, 'suspend')` and emails "Your Odoo subscription is suspended".
A failed user count or lifecycle read never suspends; the check retries every 5 minutes after the
deadline. Note that the portal itself stops an expired tenant at `expiresAt` (existing behaviour);
the Store suspension makes the stop explicit so renewal alone does not reopen it.

Emails are Store jobs keyed by the violation id (`licence-warning:<id>`,
`licence-expiry:<id>:<days>`, `licence-suspended:<id>`), so each stage is sent once per violation.
Before sending, the worker re-checks that the subscription is still ready, not deleted, and the
violation is still at that stage. Retired or deleted subscriptions have their violations closed
and receive nothing. Emails contain only counts and dates, never credentials or access links.

## Administrators

- **Customers** list: each instance shows active / included users, the expiry date and labels
  (Over user limit, Expires in N days, Expired, Suspended: user limit / expired); the customer gets
  a red "Licence issue" mark. The **Licence issues** filter lists only affected subscriptions.
- Subscription **Overview → Licence**: users, last check, expiry, each open warning with its first
  warning date and deadline, and **Extend grace period** (3–30 days; API accepts 1–90:
  `POST /api/admin/subscriptions/:id/licence {action:'extend', days}`).
- **Resume access** lifts a licence suspension. If the breach persists, the next check opens a new
  violation with a new warning and grace period. An administrator's own suspension is respected:
  no new warnings are opened while it lasts.

## Customers

The account page shows active users against included users, the expiry date and a notice with the
deadline while a warning is open, or the reason when suspended.

## Data

`licence_checks` (one row per subscription, last observation) and `licence_violations`
(`reason` seats|expiry, `state` open|suspended|cleared, `deadline`, `closed_reason`
fixed|renewed|resumed|retired). At most one non-cleared violation per subscription and reason.
