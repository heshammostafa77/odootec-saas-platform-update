# Portal keys (security finding M4)

## Before

- `PROJECT_CONNECT_KEY` (Secret `hmlab-platform/project-connect`, key `signing-key`)
  derived, by HMAC, every project's Connect signing key, its Odoo admin password and each
  managed customer's initial Odoo password. Anyone holding the key could compute all of
  them, and the key could not be changed without changing every tenant's credentials.
- Portal session cookies were signed with `SETUP_PASSWORD`. They could not be revoked
  before their 8 hours ran out, and a stolen cookie allowed an offline guess of the password.

## After

- New projects get independent random values (32 bytes, base64url) in
  `<project>-connect`: `signing-key`, `odoo-password` and, for managed customers,
  `saas-password`. An existing Secret is never overwritten.
- The portal reads the Connect signing key and the managed customer password from that
  Secret, which is what Odoo already uses. Nothing is derived at request time
  (`apps/portal/chart/app/tenant-secrets.mjs`).
- Existing projects keep their stored values, so no Odoo restart or password change is needed.
  Once `PROJECT_CONNECT_KEY` is replaced, those values can no longer be computed from any
  key in the cluster.
- `PROJECT_CONNECT_KEY` now only signs the repository description marker used while a new
  project is being created. Replacing it during a project creation makes that one creation fail
  its retry, so do it when none is in progress.
- Sessions are signed with `PORTAL_SESSION_KEY` (chart `auth.sessionKeySecret`, key
  `session-key`, at least 32 characters) under a `portal-session-v2:` purpose prefix.
  Deploying this signs everyone out once. Replacing the key signs everyone out again,
  which is how sessions are revoked. Without the setting the portal falls back to
  `SETUP_PASSWORD` and logs a warning.

## Rollout (HMLAB)

1. Check that every portal project has `<project>-connect` with `signing-key`, and that
   managed projects also have `saas-password`.
2. Create `hmlab-platform/platform-setup-session` with a random `session-key`. Generate it
   in the shell; never print it.
3. Upgrade the portal with `--reset-then-reuse-values --set auth.sessionKeySecret=platform-setup-session`.
   Check: the owner signs in again; Connect opens one Production, one Staging and one managed
   project; the managed access API returns the stored password (compare hashes, never print it).
4. Replace `project-connect/signing-key` with a new random value and restart the portal.
   Repeat the step 3 checks. Keep the old value in a mode-600 file outside Git until those
   checks pass, then delete it.

## Rollback

- Session key: `helm rollback platform-setup <previous>`. Everyone signs out once more.
- Connect key: restore the old `signing-key` value. This is only needed to roll the portal back
  to a revision before this change, because older code derived the Connect key from it.

## Residual risk

If the old `PROJECT_CONNECT_KEY` had already leaked, existing tenants' stored values are
still known to whoever has it. Rotating those means changing each tenant's Connect key (Odoo
restart), its admin password and, for managed customers, the customer's own password, which
they can only fetch through the 24-hour link in their ready email. That is not part of this
change.
