# Customer infrastructure security overview

`../OdooTec-Infrastructure-Security-Overview.pdf` is the customer-facing security document: applied
controls, verification and the DigitalOcean roadmap. It is built from `report.html` (text and layout)
and the console logo (`apps/ui/src/console/odootec-logo.png`) by `build.mjs` (headless Chromium).

Sources of the facts: `docs/security/HMLAB-SECURITY-REVIEW-2026-11-21.md`, `docs/CHECKPOINT.md`
(2026-11-21/22 entries), `docs/handover/07-security-and-access.md`, the DigitalOcean installer
(`providers/digitalocean/installer/scripts/infrastructure.py`, `install_plan.py`) and live read-only
checks on 2026-11-22 (TLS versions and response headers).

**Disclosure rules for this document.** It goes to customers' security teams, so it describes
controls without internal detail: no IP addresses, node or host names, Secret, key, account or
namespace names, exact patch versions, and no other customer's name. Keep the counts on the
summary page (implemented controls, open items, roadmap items) in step with the tables.
Update it after material changes, and issue a new version after the DigitalOcean migration.

## Rebuild

```sh
npm install --prefix ~/.cache/hmlab-report playwright-core@1.49.1
REPORT_TOOLS=~/.cache/hmlab-report CHROMIUM_PATH=/path/to/chromium node docs/reports/infrastructure-security/build.mjs
```
