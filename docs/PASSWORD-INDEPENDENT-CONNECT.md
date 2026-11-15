# Password-independent Odoo Connect

Implemented and deployed on HMLAB, 2026-11-10. Backend Helm revision **111**;
React remains **24**, registry **3**, GitHub installation **178586792**.

## User behavior

Normal Odoo login uses the administrator's current password (or another Odoo
user's own credentials). Portal Connect uses a signed, short-lived, single-use
assertion instead. Changing the human administrator password does not break
Connect, and Connect does not reset it. Password changes can invalidate older
sessions; opening Connect again obtains a fresh session.

The initial generated `odoo-password` Secret and legacy-named environment variable
remain for fresh database bootstrap and explicit v1 compatibility. They are not
the current password after a user changes it, and v2 Connect never reads them.
Passwords are hashed in Odoo: a future password-management UI should reset a
password, not claim to reveal the current password. No password UI was added.

## Authentication and scope

The portal retains its existing project-role checks before issuing a ticket:
project administrators can Connect to their authorized environments; Developers
can Connect only to assigned Staging environments. No collaborator was added.
The assertion contains a purpose, target hostname, database, authorized GitHub
actor, expiry (30 seconds), and random nonce. The Odoo authentication extension
validates those claims, the signature, exact POST route and portal Origin.
A PostgreSQL unique nonce insertion on the authentication cursor rejects replay
across workers. Ordinary password authentication delegates to Odoo unchanged.
The normal Odoo session/authentication mechanism and default MFA policy remain;
an inactive administrator or pending additional authentication is not bypassed.
Connect still opens the environment's administrator account, not a distinct
per-collaborator Odoo identity.

## Provisioning, imports and rollout

The release catalog defaults to v2 module ConfigMaps. On a fresh Production
database, initialization assigns the bootstrap human password once. A v2 Staging
fork preserves cloned credentials, and a v2 import preserves imported passwords
and the administrator's active state. These lifecycle guards passed source syntax validation; a new full import/fork
was not run for this change.

Immutable ConfigMaps `project-shared-state-v2`, `project-shared-state-18-v2` and
`project-shared-state-19-v2` hold the new module source. The original aliases retain
exact v1 source from the previous release. Revision 110 first deployed the new
issuer/modules with provisioning explicitly pinned to v1. After per-environment
verification, revision 111 enabled `github.provisioning.connectTicketVersion=2`
and deployed the final clone/import/bootstrap guards.

All eight existing Odoo Deployments now reference v2, using the explicit HMLAB-only
`scripts/migrate-connect-v2.py` rollout tool. It checks cluster identity, active
operations, source equality and resourceVersion before changing the module volume.
Each environment restarted briefly. No PostgreSQL resource was changed. All eight
Odoo Deployments and eight CloudNativePG clusters were healthy after rollout.

For an intentional rollback, first inspect installed values and current operations.
The original module ConfigMaps and saved local Deployment specifications allow
individual module rollback. Provisioning can explicitly select version 1. That
restores the old password-dependent behavior; do not reset human passwords as a
routine rollback step. Do not edit an immutable v2 ConfigMap in place: future
module changes require a new versioned ConfigMap and a controlled rollout.

## Verification and test incident

- 110 backend Node tests, 39 Python tests and 70 UI tests pass (219 total), plus
  repository guard, Helm lint, UI checks and diff whitespace checks.
- Runtime checks on all eight environments verify Connect, replay rejection,
  expiry/host/database/purpose/Origin rejection, record access and rejection of an
  incorrect ordinary-login password. Odoo 18, 19 and 20 paths were exercised.
- Public HTTPS tests on Production 18/19/20 and Odoo 20 STG-N-1 used actual
  portal-issued tickets: Connect, record reads, attachment checksum matching,
  WebSocket HTTP 101 and blocked database-manager routes passed.
- On seven environments, before/after fingerprints matched for all users and
  their password hashes/active/login fields, partner IDs/names, and non-asset
  attachment IDs/checksums/sizes. This includes every Production environment.
  These are targeted invariants, not a comparison of every business table.
- Only disposable `hmlab-ee20-verify` STG-N-1 received a temporary random password
  for the independence test. The first test cleanup used an unavailable Odoo 20
  cache API and failed to commit restoration. The user was informed, and the
  Staging administrator was recovered to its existing bootstrap credential.
  The corrected test stored a temporary in-database recovery guard, changed the
  password, verified normal login and independent Connect, restored the credential
  it started with, committed restoration before cache invalidation, and verified
  Connect again. The temporary guard table was removed. Do not claim this Staging
  environment retained its pre-task password hash. Production was untouched.

Raw evidence and temporary probes remain ignored under `.local/connect-v2` or
outside the repository. No passwords, hashes, tickets, keys, cookies or database
backups are committed. Runtime probes used credentials only in process memory.

## Next action

User acceptance: change an authorized test Odoo administrator password through
Odoo, then open Connect again. A reset-password feature can be considered
separately when requested. Installer remains on its earlier reviewed backend/UI;
port collaborator authorization and v2 authentication together before enabling
them there. Cloud resource creation and cloud deployment remain disabled.
