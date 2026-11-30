# Customer infrastructure security overview

`../OdooTec-Infrastructure-Security-Overview.pdf` is the customer-facing security document: applied
controls, verification and the roadmap for production on Oracle Cloud Infrastructure (OCI) in Saudi Arabia. It is built from `report.html` (text and layout)
and the console logo (`apps/ui/src/console/odootec-logo.png`) by `build.mjs` (headless Chromium).

Sources of the facts: `docs/security/HMLAB-SECURITY-REVIEW-2026-11-21.md`, `docs/CHECKPOINT.md`
(2026-11-21/22 entries), `docs/handover/07-security-and-access.md`, the DigitalOcean installer
(`providers/digitalocean/installer/scripts/infrastructure.py`, `install_plan.py`) and live read-only
checks on 2026-11-22 (TLS versions and response headers). Version 1.3 (2026-11-28) adds
`docs/security/AUDIT-2026-11-28-PORTAL-QUICK.md`, `docs/security/AUDIT-2026-11-28-PORTAL-RUN2.md`, `docs/SHELL-AUDIT.md`
and the `docs/CHECKPOINT.md` entries for `platform-setup` 320–324 (including the corrected sign-in throttling).
Version 1.4 (2026-11-28) adds `docs/security/AUDIT-2026-11-28-PORTAL-RUN3.md`, `-RUN4.md`, `-STORE-RUN5.md`,
`-PORTAL-RUN6.md`, `-SFTP-RUN7.md`, `docs/SFTP-BACKUP-UPLOAD.md` and the `docs/CHECKPOINT.md` entries for `platform-setup`
330–332, `odootec-store` 83, `odootec-demos` 16, `demos-engine` 30 and `hmlab-sftp` 6.
Version 1.5 (2026-11-30) replaces the DigitalOcean roadmap with OCI, states that HMLAB is the pre-production environment,
and adds `docs/security/pentest/RESULTS-2026-11-23-signed-out.md`, `RESULTS-2026-11-30-signed-in.md`, audit runs 8–10
(`docs/security/AUDIT-2026-11-28-RUN8.md`, `-RUN9.md`, `AUDIT-2026-11-29-RUN10.md`), and the `docs/CHECKPOINT.md` entries for the
Store restore drill, the provisioning failure drill, the post-deploy smoke test (`platform-setup` 339) and the Proxmox NVMe and
ZFS alerts. The OCI targets in Section 7 are design requirements, not a built environment: re-check them when the OCI design is settled.

**Disclosure rules for this document.** It goes to customers' security teams, so it describes
controls without internal detail: no IP addresses, node or host names, Secret, key, account or
namespace names, exact patch versions, and no other customer's name. Call HMLAB "the pre-production platform" and keep
backup claims to what is true (same-site backup storage until OCI). The PDF footer takes its version from the cover's
"Document version" row. Keep the counts on the
summary page (implemented controls, open items, roadmap items) in step with the tables.
Update it after material changes, and issue a new version for the OCI environment.

## Check the claims before each version

`scripts/report-claims-check.sh` re-checks the report's claims against the live HMLAB platform (read-only: TLS,
redirect and headers on the portals; NetworkPolicies, Pod Security, admission bindings and Odoo Deployment settings;
the sign-in limit on every Envoy-only environment; session revocation store; database replication and archiving;
backup schedules and their compliance-mode object lock; API audit logging). It sends no traffic to customer environments. Run it before issuing a new
version and monthly, and record the result in `docs/CHECKPOINT.md`; a FAIL means the report or the platform must
change before the report is sent. Backup object lock is read per archive: `scripts/report-claims-objectlock.mjs` runs inside the portal pod with its
own scoped credential (it may not read bucket settings) and HEADs the newest three customer backup archives. Add a check
whenever the report gains a claim that can be tested.

**Monthly run.** `scripts/report-claims-monthly.sh` runs from the owner's crontab on the control-plane host
(`0 6 1 * *`, 06:00 UTC on the 1st). It checks out `origin/main` into `~/work/report-claims-main`, keeps the output in
`~/report-claims/<date>.log`, and on any FAIL posts the warning alert `OdooTecReportClaimFailed` to Alertmanager,
whose default route e-mails the owner. `ALERT_DRY_RUN=1` prints the alert instead.

## Rebuild

```sh
npm install --prefix ~/.cache/hmlab-report playwright-core@1.49.1
REPORT_TOOLS=~/.cache/hmlab-report CHROMIUM_PATH=/path/to/chromium node docs/reports/infrastructure-security/build.mjs
```
