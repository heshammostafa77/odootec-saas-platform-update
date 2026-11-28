# Portal security audit, run 3, 2026-11-28 (quick, scoped)

Internal record. Not for customers as written. Earlier runs: [run 1](AUDIT-2026-11-28-PORTAL-QUICK.md),
[run 2](AUDIT-2026-11-28-PORTAL-RUN2.md).

**Method.** Cloudflare's [`security-audit`](https://github.com/cloudflare/security-audit-skill) skill (MIT, commit
`c1c8a8c`), `quick` profile, scoped to the Projects Portal at `7b51959`. Agents read source only (no OS-enforced
sandbox on the host). Budget 19 agent runs, 11 used: 10 hunters (Sonnet) and 1 coverage critic (Sonnet). The scope
came from run 2's deferred units. The parent validated the main lead with read-only live checks on HMLAB. Run files
stay outside Git (`~/security-audit-skill/odootec-saas-platform/run-3/` on `k8s-cp01`). The skill's ledger and
findings validators both pass.

## Result

**One real exposure, fixed and deployed the same day** (PR #548, `platform-setup` 325). The skill records it as
`needs_validation` because it was not reproduced by running the vulnerable code, and it was not exploited.

- **A deleted project's backups and audit log re-attached to a new project with the same name.**
  - Delete Project removed the catalog record, but kept the project's backups (`<prefix>/<name>/`) and its audit rows.
    Both are keyed only by the project name.
  - Self-service sign-up and customer repositories are on, so any GitHub account could create a project with a freed
    name. Its Backups page would then list, download and restore the old project's full database, and its Audit Logs
    would show the old rows.
  - Live, read-only: 8 deleted names (one a former customer project) still had backups and no record. 16 deleted
    `saas-*` names were safe, because creators cannot choose `saas-` names.
  - **Fix:**
    - project creation refuses a name that has stored backups (Production or Staging) but no record, before any trial
      or quota is used;
    - Delete Project removes the project's audit rows;
    - new backups carry the project's record uid (`recordUid`), and list, download and restore skip a backup with
      another uid.
  - Live after the deploy: all 9 backup CronJobs pass the uid, and the backup worker writes it.
  - **Owner decision pending:** keep or delete the 8 orphaned backup folders. They are unreachable through the portal
    now.

**Lower-impact lead (`needs_validation`).** Monitor CPU, memory and disk panels select pods with a name regex
(`<env>-odoo-.+`). A project named `A-odoo-X` would show up in the charts of project `A`. No such pair exists today.
The fix is to match the `hmlab.io/project` label instead.

**Holding in source:**
- **Build pipeline:** pushed refs cannot reach names or shells; customer code gets no S3, database password or token
  in check mode; archives refuse traversal and links; `requirements.txt` is refused.
- **Workload pod construction:** no project input selects image, volumes, security context or env; restricted
  releases stay restricted.
- **Owner setup and infrastructure pages, proxy, Envoy, DNS and Staging mail:** no SSRF; names are slug-validated;
  the Lua filter trusts only the appended peer.
- **PostgreSQL catalog:** every value is a bind parameter; least-privilege grants; `REVOKE ALL FROM PUBLIC`.
- **React UI:** no HTML sinks; Staging mail is shown as text; links are scheme- and host-checked.
- **Everything changed since run 2:** staging resume Admin check, SaaS update and retirement guards, password
  rollback and lock, Connect-as v3 probe, SaaS backups owner-only, Shell record cap.

## Hardening worth a follow-up

Not findings; the full report has 37 notes.

- **Envoy sign-in limit sync rewrites all policies every hour.** The stored spec gains `invert:false` defaults, so the
  comparison never matches. It is harmless, but it is policy churn: compare the meaningful fields only. Seen after
  the deploy of 325.
- **Shell record cap:** one large paste, up to 8 KiB, still reaches the shell before the full-record stop. Count
  pending entries in `full()`.
- **Tenant password reset:** an ambiguous psql failure, where the commit worked but the status frame was lost, rolls the
  Secret back while Odoo already has the new password. Check the stored hash before rolling back.
- **`hardenOdooPod`:** hardens only known container names. Default-deny unknown ones.
- **`/api/project-size`:** lets a trial Admin grow disks to 200 GiB with no entitlement cap.
- **History "Merged by":** trusts any bot author; pin it to this platform's GitHub App.
- **Managed SaaS records:** owner-only is not uniform. Imports, SSH access, size and runtime still accept an Admin
  grant, which only the owner can give.
- **Portal Helm release:** at 943 288 of 943 718 bytes. The next feature needs room (split assets).

**Still deferred (14 units):**
- 11 covered earlier on unchanged source.
- 3 proposed by this run's critic:
  - portal-served static pages (`projects.html`, `infrastructure-ui.js`);
  - infrastructure history PromQL scope;
  - import object retention on delete and name reuse.

Out of scope: Store, Demos, SFTP gateway.
