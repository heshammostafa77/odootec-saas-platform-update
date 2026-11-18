# Managed SaaS provisioning

The Store queues provisioning only after an administrator approves an order.
New approvals use the managed provider when its dedicated URL and Secret are
configured. Earlier orders and queued jobs keep their original provider.
The Store keeps the request, approval and email queue. HMLAB owns the repository,
PRD workload, PostgreSQL cluster, HTTPS hostname and project backups.

## Publish a repository release

In **Settings → SaaS Packages**, enter the private GitHub repository, the
branch or commit to pin, and the Odoo release. For Construction, use
`heshammostafa77/construction-saas-kit`, `main`, and **20.0 Enterprise**.
Saving verifies the repository through the existing GitHub App and pins the
commit and the Odoo image. To publish new code, save the mapping again. Existing
tenant projects retain their own repositories and databases. For updates to
existing subscriptions, use the [Construction Kit rollout runbook](CONSTRUCTION-KIT-UPGRADES.md).

Put the installable bootstrap addon at `initial_database/__manifest__.py` or
`addons/initial_database/__manifest__.py`. Use one location. List the modules
every new customer should receive in the bootstrap manifest's `depends`.
Provisioning starts with an empty PostgreSQL database, skips demo data, and verifies the bootstrap
addon is installed before the first deployment is marked Ready. Enterprise
activation remains separate from the Store subscription.

For rollout, first apply `scripts/saas-package-projects.psql` to the platform
catalog, deploy the compatible Store web and worker, then deploy the portal
backend and UI. Save the Construction mapping and verify a disposable order
before deleting the old `construction-saas-ket` project. Existing legacy
orders still use the release they reserved.

## Legacy project releases

1. Link the template in **Settings → SaaS Packages**. Record its project UID,
   approved PRD commit SHA, repository and pinned Odoo runtime image.
2. Prepare an approved PostgreSQL custom dump from that revision. Use only a
   sanitized template, with attachments already in PostgreSQL. Remove customer
   records, mail credentials, API keys, Enterprise registration data and
   integration secrets before publishing. Don't use a tenant dump as a seed.
3. Split the dump in order into 512 KiB parts (up to 128 parts in this pilot).
   Store each as a separate immutable Secret named `saas-seed-...` in the project
   namespace, with key `part`. Verify the SHA-256 of the concatenated parts.
   Keep dump bytes and Secret material out of Git.
4. Set the portal's `managedSaasSecret` (a dedicated Secret with key `token`)
   and `managedSaasReleases` entry keyed by project UID. The entry fields are
   `package`, `repository`, `revision`, `seedSha256`, `seedSecrets`
   (ordered), `odooRelease` and `image` (digest reference). Deploy the portal
   catalog runtime with Git installed. The GitHub App needs access to the
   template and each new private repository, with repository creation and
   Contents write permission. Keep the existing OAuth and installation.
5. Set Store Helm value `managedHmlabSecret` to a dedicated Secret with
   `HMLAB_MANAGED_API_URL` (portal HTTPS origin) and
   `HMLAB_MANAGED_API_TOKEN` (matching token). Set `managedTestEmail` to the
   controlled pilot mailbox until ready to accept other approvals. Leave the
   legacy provider configuration in place for existing customers.

At approval, HMLAB returns a reference tied to the registered release. A
changed mapping or release cannot silently substitute a different template
before reservation. Retries resume the same order and project. HMLAB creates
an independent private repository, copies the exact approved Git tree to
`main` and `PRD`, and uses the existing capacity, isolated build, safety
snapshot and rollout checks. The seed is restored into an empty database;
the runner clears copied sessions, disables copied human accounts and outgoing
mail servers, and sets a tenant-specific Odoo administrator. Ready requires
the pinned build to succeed, Kubernetes readiness, and a verified HTTPS
login endpoint. Portal owners can open the full managed workspace from
**SaaS Subscriptions**. GitHub SaaS viewers retain report access only.

The managed PRD workspace uses the same tools as other projects, including
Shell, Monitor, Logs, Production backups and neutralized Staging forks.
Provisioning does not create a Staging branch automatically. The Store records
the selected seat count; Odoo user limits are not yet enforced by the Store.

## Link an existing pilot to its separate workspace

For a rehearsal or other existing tenant with a separate HMLAB project, first
verify the exact Ready Store order ID and its serving HTTPS hostname. In the
platform database, confirm the matching workspace UID and that it is not a
package template. Apply `scripts/link-saas-workspace.psql` with psql variables
`project_uid`, `order_id` and `serving_host`. The binding is presentation only:
the workspace is listed under **SaaS Subscriptions**, **Open** opens its full
workspace for the administrator, and **Open Odoo** still uses the Store's
customer address. The existing pilot remains the source for customer access
and its own runtime tools.

## Verify and roll back

Test with a disposable order and confirm the source project, its repository and
serving tenants were not changed. The local PostgreSQL integration test uses
`STORE_MANAGED_TEST_DATABASE_URL`. `apps/store/tests/live-managed-smoke.mjs`
explicitly creates a disposable project through the live provider using a
local Store database named `managed-smoke` and captures its email in memory.
Supply the dedicated provider token on stdin and set
`STORE_MANAGED_SMOKE_DATABASE_URL` and `STORE_MANAGED_SMOKE_API_URL`.
It checks signup, approval, Ready, the access link and Odoo authentication.

To stop new managed approvals, close intake and retain the managed provider for
existing orders that still need status and access. After the first live managed
order, roll back only to a version that understands managed instance IDs. Wait
for pending managed orders to finish before removing a release. Use the normal managed project deletion workflow for a
disposable test project; it preserves the GitHub repository.

## Reset a customer's Odoo password

Store Admin → Customers → subscription → **Reset Odoo password** (ready subscriptions only). This is the
customer's Odoo login on their instance (`base.user_admin`, login = the customer's email), not their
Store sign-in; that one has **Reset password** on the customer page and uses the normal emailed link.

- The Store calls `POST /api/internal/managed-saas/managed-<order>/password`. The portal refuses while a
  build, restore or import is active, writes a new random `saas-password` to `<project>-connect` first
  (so a later restore applies the same value), then writes Odoo's `pbkdf2_sha512` hash (600 000 rounds)
  for `base.user_admin` through `psql` in the tenant database primary. The SQL goes over exec stdin, so
  the hash is not in the exec request. The password never appears in a response or a log.
- Changing the hash ends the user's Odoo sessions. Two-factor settings in Odoo are unchanged.
- The Store sets `subscriptions.access_reset_at` and emails the customer an access link valid for 24
  hours; it shows the new password through the existing `/access` call. Earlier access links stop working.
- If the Secret was updated but Odoo was not, the reply says so and the old password still works; run
  the reset again.

## Delete a retired subscription

**Store Admin → subscription → danger zone → Delete retired subscription** (type the
Odoo hostname). Only subscriptions in *Retired* state qualify; ready ones are
refused.

1. HMLAB verifies (size and SHA-256) the **final backup and the two newest other
   backups** of that tenant. If any check fails, nothing is deleted and the reason
   is shown; the action can be retried.
2. Every other stored backup of the tenant (archives, metadata and orphans) is
   removed, and the tenant's GitHub repository is **archived** (read-only,
   reversible on GitHub). If the GitHub App lacks permission, the deletion still
   completes and shows "Not archived".
3. The Store then hides the subscription from the customer (`deleted_at`).
   Administrators see it under the **Deleted** filter with its history.
4. The kept backups expire **12 months** after deletion and are then removed by
   the portal's retirement controller. Restore from the final backup works until
   then.

Retired orders of the earlier provider (no HMLAB instance, no backups) are
deleted the same way by typing the subscription ID; only the Store view changes.

Backup retention before deletion: every SaaS tenant uses the same policy as a
portal project. Daily backups keep 7 daily, 4 weekly and 3 monthly points;
manual, pre-update and rollback backups 7 days. There is no per-subscription
retention setting (removed from New subscription defaults; a stored
`saasRetentionDays` or `retentionDays` value is ignored). Retirement keeps the final
backup, and pruning stops at retirement, which is why deletion prunes.
