# Store and Demos security audit, run 5, 2026-11-28 (quick, scoped)

Internal record. Not for customers as written. Earlier runs (Projects Portal): [run 1](AUDIT-2026-11-28-PORTAL-QUICK.md),
[run 2](AUDIT-2026-11-28-PORTAL-RUN2.md), [run 3](AUDIT-2026-11-28-PORTAL-RUN3.md), [run 4](AUDIT-2026-11-28-PORTAL-RUN4.md).
The portal revalidation pass done alongside this run is [run 6](AUDIT-2026-11-28-PORTAL-RUN6.md).

**Method.** Cloudflare's `security-audit` skill (commit `c1c8a8c`), `quick` profile. Scope: the Store (`apps/store`:
sign-up and sign-in, MFA, subscriptions, admin area, worker, chart, the internal report listener and its calls to
the portal's `/api/internal/managed-saas`), and, after the owner widened the scope, the Demos portal (`apps/demos`,
`environments/hmlab-demos`) with the demo-mode paths of the Demos Engine. Source `475cdfd`. 12 hunters and 1 coverage
critic (Sonnet), 13 of 19 agent runs. Agents read source only; the parent re-read every lead's path. A read-only
count on the Store database was refused by the host's permission policy, so the live facts below are owner checks.
Run files: `~/security-audit-skill/odootec-saas-platform/run-5/` on `k8s-cp01`. Ledger (64 units) and findings
validators pass.

## Result

**Most controls hold.** Store: sessions (fresh 256-bit token, `__Host-` cookie, 12 h), lockout, the CSRF guard,
verify and reset tokens (hashed, single use, expiring), MFA (admins always, customers opt in; replay and
recovery-code reuse refused, secret sealed per account), customer isolation by `account_id` on every route, the
24-hour tenant access HMAC, admin route guards and state gates, the managed-SaaS client (stored `managed-<uuid>` ids
only, HTTPS or in-cluster, no redirects), the internal report listener (bearer, fail closed, port 4174 only), the
worker queue (leases, dedupe keys, `Idempotency-Key`), deletion and retention, the chart (NetworkPolicies, Secrets
per container, restricted pods), the image build and the React app. Demos: the same controls plus the
allowed-domain sign-up, admin approval, consultant demo ownership, quota under an advisory lock, and the engine's
demo-mode API (bearer before every route, `/packages` and `/remove` only in demo mode, GitHub accounts limited). The
engine's 2026-11-25 code (revision 29) has no security-relevant difference in the demo token paths.

**Three leads to fix (`needs_validation`, source-complete; only a local test run is missing):**

1. **Removed Store administrators' invitations stay valid**
   (`store-admin-team/removed-admin-pending-invitations-stay-valid`). Removing an administrator demotes the account
   and ends its sessions, but its pending invitations (72 h, up to 10) still create a full administrator. A removed
   or compromised administrator could keep a way back in through an accomplice address. The other administrators
   get a "joined" alert. Owner check: list pending invitations whose inviter is no longer an administrator.
2. **Store sign-up pre-hijack** (`store-signup/verify-link-adopts-requester-password`). The password comes from the
   unauthenticated sign-up request, and the emailed link only proves the mailbox. If the address owner opens an
   unrequested "Confirm your OdooTec Store account" mail, the account is created with a password the requester
   knows. The requester can then read that account and enrol their own authenticator, which locks the owner out
   until an administrator runs the MFA reset. The L5 fix stopped enumeration and direct pre-claiming, but not this.
3. **Demos sign-up pre-hijack** (`demos-auth/signup-attacker-chosen-password-activated-by-victim-email-verification`).
   It is the same flow in Demos, limited to the allowed email domain and followed by administrator approval.

**Rejected:** control characters in the company name in the admin alert mail (customer-chosen display text either
way; no header effect claimed); the Demos quota not counting `removing` demos (a trusted consultant for minutes, with
the engine cap still applying).

## Proposed fix plan (needs owner approval per step)

1. Store `admin-team.mjs`: in the removal transaction, revoke `admin_invitations` with `invited_by = target` that are
   still pending; in lookup and accept, require the inviter to still be an administrator. Test: invite, remove the
   inviter, accept returns 410.
2. Store and Demos sign-up: stop storing a password in `pending_signups`. Ask for the password on the verification
   page (`POST /api/accounts/verify` takes `{token, password}`), or create the account without a usable password and
   send a set-password link. Tests: a requester's password never signs in after someone else verifies.
3. Hardening in the same PRs: reject control characters in the sign-up and subscription company fields (as the
   profile already does); add a per-email cooldown on reset and sign-up mails; purge expired `pending_signups` in the
   worker; count `removing` demos until the engine confirms deletion.

## Hardening worth a follow-up (about 50 notes in the full report)

- Customer MFA enrolment needs only a session (no password), so a stolen session can lock the owner out.
- The web pod holds the full managed-SaaS token. A read-only token for status and details would reduce the blast
  radius, and the same applies to the Demos engine token in demo mode (allowlist the routes Demos uses).
- No egress NetworkPolicy on the Store web and worker pods; the internal port trusts a pod label in the portal
  namespace, and 4173 trusts every pod in the gateway namespace.
- An admin restore from a deleted subscription brings it back into the customer's list (confirm that this is
  intended).
- Demos SMTP egress should also exclude link-local and CGNAT ranges before DigitalOcean.

**Deferred (5 units from the critic):** the portal-side handling of the Store-supplied company string; Demos mail;
Demos pre-authentication work; the Demos CSRF and cookie unit on its own; and demo instances versus the engine and
cluster services (network reachability from `demos-projects`). Out of scope: the SFTP gateway.
