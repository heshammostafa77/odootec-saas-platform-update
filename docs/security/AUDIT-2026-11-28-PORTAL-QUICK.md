# Portal security audit, 2026-11-28 (quick, scoped)

Internal record. Not for customers as written. Run 2 (8 more areas, nothing found): [AUDIT-2026-11-28-PORTAL-RUN2.md](AUDIT-2026-11-28-PORTAL-RUN2.md).

**Method.** Cloudflare's open-source [`security-audit`](https://github.com/cloudflare/security-audit-skill)
skill (MIT, commit `c1c8a8c`). `quick` profile, scoped to the Projects Portal (`apps/portal`, `apps/ui`,
`scripts/*.psql`) at `a0f6285`. Source reading only: this host has no OS-enforced sandbox, so no project code was
executed, and no deployed endpoint, cluster or external service was contacted. Budget 16 agent runs, 15 used:
4 reconnaissance, 7 hunters (Sonnet), 1 coverage critic (Sonnet), 3 verifiers (Opus). This is a partial
pass; later runs add coverage.

**Result.** No confirmed vulnerability.

| Fingerprint | Verdict | Status |
| --- | --- | --- |
| `access.build-retry-rebuild-cross-project-id` | needs validation | Fixed and deployed (platform-setup 321): one build id per request on `/api/project-builds` |
| `shell-input/line-cap-4096-silent-truncation-in-audit-record` | needs validation | Fixed and deployed (platform-setup 321): over-long lines marked `~ … [line truncated]` |
| `project-shell/developer-staging-shell-contradicts-get-only-role` | rejected | Developer Staging Shell is the documented design (`docs/PROJECT-COLLABORATORS.md`) |

**Covered and holding in source:** GitHub sign-in and sessions, CSRF on state-changing routes, the internal
bearer API, database ZIP imports, backup download and restore.

**Hardening notes worth a follow-up** (not findings):
- Set `github.ownerId` on every deployment (known M1). **Checked 2026-11-28:** set on HMLAB (`platform-setup`) and
  the demo engine; the DigitalOcean overlay's placeholder `"0"` is refused at startup until the installer's
  private values supply the real id (fails closed).
- Import validation Job egress defaults to `0.0.0.0/0` on the storage port when `backups.allowedCIDR` is unset.
  **Done 2026-11-28:** HMLAB already pins `10.0.0.54/32`; the chart now takes `backups.egressExcept`, and the
  DigitalOcean overlay (Spaces has no fixed address) excludes private, CGNAT and link-local ranges in the backup,
  build-snapshot and import policies; `scripts/check.sh` asserts it.
- Import, backup and portal share one bucket-wide S3 key; per-prefix credentials would contain a worker escape.
- The internal API falls back to the public port when `internalApi.port` is unset; consider refusing to start.
- CSRF checks are repeated by hand in about 30 routes; a central guard would make them structural.
- OAuth state and session cookies share one HMAC purpose (CR3).
- Shell records name the actor by login only; add the GitHub id.

**Deferred to the next run (13 units):** GitHub webhooks; chart RBAC and policies; build pipeline; React UI;
owner setup pages; operation-id endpoints (rollback, merge, branch delete, imports confirm); internal SaaS
handler bodies; SaaS runtime Shell; creator, SaaS viewer and customer-GitHub routers; Odoo Connect ticket
verification; backup and restore workers; PostgreSQL catalog; proxy, Envoy, DNS and staging mail.
Out of scope: Store, Demos, SFTP gateway.
