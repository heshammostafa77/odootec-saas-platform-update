# Portal security audit, run 4, 2026-11-28 (quick, scoped)

Internal record. Not for customers as written. Earlier runs: [run 1](AUDIT-2026-11-28-PORTAL-QUICK.md),
[run 2](AUDIT-2026-11-28-PORTAL-RUN2.md), [run 3](AUDIT-2026-11-28-PORTAL-RUN3.md).

**Method.** Cloudflare's `security-audit` skill (commit `c1c8a8c`), `quick` profile, Projects Portal and React UI at
`992aa70`. 7 hunters and 1 coverage critic (Sonnet), 8 of 19 agent runs; agents read source only, and the parent
checked both leads with read-only live queries. Run files: `~/security-audit-skill/odootec-saas-platform/run-4/` on
`k8s-cp01`. Ledger (33 units) and findings validators pass.

## Result

**Every change since run 3 holds.** The deleted-name guard and `recordUid` binding hold on all creation paths; the
audit purge, the managed-SaaS owner-only routes, the trial size refusal, the Shell record cap, the anchored Monitor
patterns, the password hash check, the sign-in sync and the pages release with the projected `/app` volume hold. The
portal's own pages, the infrastructure history (owner-only) and the React UI with the new Security section hold; the
Security section's claims match report v1.3.

**One lead to fix (`needs_validation`, live-confirmed):** uploaded import archives (`<backups.prefix>-imports/<env>/`)
outlive Delete Project and Staging deletion: only a per-import record drives their cleanup, and deletion removes the
records. Live: objects remain for 6 environments that no longer exist (5 retired or deleted `saas-*` tenants and one
former customer project with 2 uploaded databases). Not reachable through the portal (random import ids, records gone,
checksum pinned); it is retention of customer data beyond deletion. Fix: sweep the imports prefix in
`deleteEnvironment` (as for build snapshots), check `imports.hasActive` in Delete Project, and clean the 6 folders
(owner decision).

**Rejected:** old audit rows re-attaching to a freed name. Live: all 33 audit rows belong to existing projects.

## Hardening worth a follow-up (28 notes in the full report)
- Delete Project should also remove the project's Staging backups (`removeExcept` per Staging), as Delete Staging does.
- The Staging prefix in `nameHasBackups` should require `-stg-<12 hex>/`, not any `-stg-`.
- Say in the deleted-name error how the owner releases a name; consider keeping one audit marker row with the actor.
- Owner-only parity on managed SaaS: refuse collaborators on records with `saasOrderId` (then no non-owner Admin can
  exist), or one guard for all non-GET `/api/project-*` routes on such records.
- The password hash check sends SQL as a `psql -c` argument; use stdin like the setter (keeps the hash out of the API
  audit log).
- Infrastructure history pod patterns still use `odoo-.+` (owner-only view): anchor them like Monitor.
- Make HSTS structural in the UI and portal charts (fail render when `gateway.hsts` is empty).

**Deferred (18 units):** units covered earlier on unchanged source, and the run 4 critic's three: managed-SaaS
owner-only parity on rollback and restore, the terminal-assets release and projected volume (partly reviewed), and
the environment definitions. Out of scope: Store, Demos, SFTP gateway.
