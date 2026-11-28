# Portal security audit, run 2, 2026-11-28 (quick, scoped)

Internal record. Not for customers as written. Run 1: [AUDIT-2026-11-28-PORTAL-QUICK.md](AUDIT-2026-11-28-PORTAL-QUICK.md).

**Method.** Cloudflare's [`security-audit`](https://github.com/cloudflare/security-audit-skill) skill (MIT, commit
`c1c8a8c`), `quick` profile, scoped to the Projects Portal (`apps/portal` including the Odoo add-on modules,
`apps/ui`, `scripts/*.psql`, `environments`) at `58507b5`. Source reading only (no OS-enforced sandbox on the host);
no deployed endpoint, cluster or external service contacted. Budget 19 agent runs, 14 used: 4 reconnaissance,
9 hunters (Sonnet), 1 coverage critic (Sonnet); no verifier was needed because no candidate survived hunting.
Builds on run 1's ledger. Full run files stay outside Git (`~/security-audit-skill/odootec-saas-platform/run-2/`
on `k8s-cp01`).

**Result.** No confirmed vulnerability and no lead needing validation. Run 1's two leads, fixed in PR #530 and
deployed in `platform-setup` 321, were revalidated in source: both fixes hold, no regression.

**Covered this run and holding in source:**
- Operation-id endpoints (rollback, merge, branch delete, import confirm, Staging resume/delete/fork): every second id is re-bound to the authorized project.
- Internal SaaS handler bodies: each call is bound to its order id; retirement, purge and restore keep their lifecycle rules.
- SaaS runtime Shell: owner-only, bound to one tenant pod, re-checked every 15 s.
- Creator, SaaS viewer, packages and customer-GitHub routers: grants re-checked per request; tokens sealed per GitHub id.
- Odoo Connect: per-project signing keys (independent for Staging and Production), 35 s expiry, single-use nonce; the weaker v1 verifier is used by no supported release.
- GitHub webhooks: HMAC before any state change, repository-id binding, replays cannot deploy a stale commit.
- Chart RBAC, admission and NetworkPolicies: match the documented N7 scope on HMLAB; N7 for DigitalOcean is planned.
- Backup and restore workers: confined to their own prefix; a Staging restore always disables outgoing mail.

**Hardening worth a follow-up** (not findings; 36 notes in the full report):
- Enable `scopedJobDatabaseEgress`: build Jobs run customer code and can reach every CNPG pod on 5432 (each holds only its own password).
  **Checked 2026-11-28: already enabled on HMLAB** (since revision 167, 14 November; installed value `true` on 322; the
  audit read the chart default). Live: no shared Job policy allows 5432; build isolation allows DNS only; all 9 backup
  CronJob templates carry `hmlab.io/job-database` with a matching `<environment>-job-db` policy (14 such policies) that
  allows 5432 only to that environment's CNPG cluster. The DigitalOcean overlay leaves it unset: part of its N9 work.
- SaaS updates: re-check `busy()` before enqueue in the `promoting` phase, and make retirement `prepare` refuse while an update is active.
  **Done in code 2026-11-28** (lifecycle check before enqueue; full `busy()` is not re-run because the build for the promotion push itself can hold it).
- Tenant password reset patches the Secret before the database; roll back or stage the value on failure. **Done in code 2026-11-28** (rollback).
- Derive per-purpose keys from `PROJECT_CONNECT_KEY` (HKDF) for the repository marker, trial codes and webhook secrets.
  **Assessed 2026-11-28, not changed:** each use already has its own HMAC message prefix (`repo-webhook:<id>`,
  `trial:<id>:<name>`, `<name>:<code>`) whose formats cannot collide; GitHub tokens already use HKDF. Changing the
  derivation would invalidate every installed customer webhook secret, issued trial code and existing repository
  marker, so it needs a migration; revisit with a key rotation.
- Add an explicit Admin check to `POST /api/staging-environment?action=resume` (safe today only through the route gate). **Done in code 2026-11-28.**
- Add regression tests for webhook signature handling and repository binding. **Done 2026-11-28.**
- Refuse Connect-as when the tenant module is the v1 verifier, or drop the v1 bundles. **Done in code 2026-11-28** (Connect as needs the v3 probe).
- Shell record: consider ending the session at the 500-line/64 KB cap; surface audit-write failures. **Done in code 2026-11-28.**
- DigitalOcean readiness: no workload policy or database egress policies render yet (N7/N9).

**Further hardening done in code 2026-11-28 (from the full report):** backups of a managed SaaS subscription (list,
download, create) are refused for anyone but the platform owner; the Store's managed password reset runs under the
subscription lock. Backup download during retirement stays allowed (read-only; the final backup must stay exportable).

**Still deferred (14 units):** project lifecycle (delete, volume recycling, sizing, idle); read and monitoring APIs;
workload pod construction; `.gz` drift (checked directly by the parent: all 16 twins byte-identical); build
pipeline; React UI; owner setup pages; PostgreSQL catalog SQL; proxy, Envoy, DNS and staging mail; and five run 1
units on unchanged source. Out of scope: Store, Demos, SFTP gateway.
