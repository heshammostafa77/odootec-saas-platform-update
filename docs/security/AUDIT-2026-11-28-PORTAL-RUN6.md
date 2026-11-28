# Portal security audit, run 6, 2026-11-28 (quick, scoped revalidation)

Internal record. Not for customers as written. Earlier runs: [run 1](AUDIT-2026-11-28-PORTAL-QUICK.md),
[run 2](AUDIT-2026-11-28-PORTAL-RUN2.md), [run 3](AUDIT-2026-11-28-PORTAL-RUN3.md), [run 4](AUDIT-2026-11-28-PORTAL-RUN4.md);
Store and Demos: [run 5](AUDIT-2026-11-28-STORE-RUN5.md).

**Method.** Cloudflare's `security-audit` skill (commit `c1c8a8c`), `quick` profile, Projects Portal at `475cdfd`:
the changes since run 4 (`992aa70`, deployed as `platform-setup` 330) and the three units run 4's critic deferred.
4 hunters and 1 coverage critic (Sonnet), 5 agent runs. Agents read source only; the parent re-read each lead's path.
Run files: `~/security-audit-skill/odootec-saas-platform/run-6/` on `k8s-cp01`. Ledger (33 units) and findings
validators pass.

## Result

**Every run 4 fix holds:** the import archive sweep in `deleteEnvironment` (exact `<env>/` prefix, fails closed so
the name stays taken), the active-import check on Delete Project, Staging backups removed on Delete Project and on
branch cleanup, the tightened `nameHasBackups` (`-stg-<12 hex>/`), the password hash check over stdin, and the
anchored infrastructure-history patterns. The terminal-assets release and the projected `/app` volume hold (the two
ConfigMaps have disjoint keys, and no lower-trust writer exists). The environment overlays close every open chart
default.

**Four leads to fix (`needs_validation`, source-complete):**

1. **Plain Connect is not owner-only on managed SaaS** (`github/managed-saas-plain-connect-not-owner-gated`). Backups,
   imports, Connect as, size, runtime and the Shell are owner-only on a record with `saasOrderId`, but
   `/github/connect` without `?as` is not. It signs a v2 ticket that opens the customer's Odoo **administrator**.
   This contradicts the code comment "on every route that changes or reads its data". Precondition: the owner gave
   someone an Admin grant on a subscription. Owner check: do any managed SaaS records have non-owner grants?
2. **A non-owner Admin can grant access on managed SaaS** (`github/managed-saas-collaborators-delegation-without-owner`).
   `/api/project-collaborators` has no SaaS check, so one owner-given Admin can add more Admins and Developers.
   Run 4 listed this as hardening.
3. **The owner-only allowlist misses the code, cron and Staging routes**
   (`github/managed-saas-owner-gate-allowlist-misses-cron-and-code-routes`). PATCH `/api/projects` (workers and cron
   threads, which bypasses the owner-only runtime route), code rollback, merge, Staging fork and delete, branch
   delete, and build retry and rebuild. The effect is changes to the platform-owned tenant repository and workload,
   a Staging copy of the customer database, and a blocked Store kit update. No billing, licence or retirement
   change was found.
4. **Settings > Delete Staging leaves that Staging's backups**
   (`project-delete/delete-staging-route-leaves-stage-backups`). Delete Project and branch cleanup call
   `backups.removeExcept(stage, [])`, but the explicit Delete Staging route does not. Nothing expires those folders
   afterwards, and they keep the parent name blocked. Owner check: list `*-stg-<12 hex>/` backup folders with no
   Staging record.

## Proposed fix plan (needs owner approval per step)

1. `github.mjs`: replace the 7-path allowlist with one guard. For a record with `saasOrderId`, refuse every non-GET
   `/api/project-*` route, PATCH `/api/projects`, `/api/staging-*` and `/github/connect` for anyone but the owner.
   Also refuse collaborator writes on such records. Fixes leads 1–3. Tests: an Admin-grant session gets 403 on each.
2. Delete Staging route: call `backups.removeExcept(stage.project, [])` after `deleteEnvironment`, or move that call
   into `deleteEnvironment` for Staging pilots so all three paths share it. Then clean any orphaned Staging folders
   (owner decision, as for the import archives).

## Hardening (full list in the run report)

- `saasWorkspaceOrderId` records are not covered by the owner-only checks (looks intended; say so in code).
- Share one helper for the imports prefix (sweep and creation build it differently; equal for the HMLAB prefix).
- `imports.reserve` could re-check the deleting flag after creating its record.
- A template test asserting the app and pages ConfigMap keys are disjoint.
- The DigitalOcean overlay lacks the workload policy, database egress and catalog blocks set on HMLAB, and its
  placeholders (`ownerId: "0"`) should make an install fail. `postgresImage` is pinned by tag, not digest.

**Deferred (22 units):** units covered in runs 1–4 on unchanged source. The critic accepted no new units. Out of
scope: Store and Demos (run 5), SFTP gateway.
