# Envoy-only lifecycle integration

User authorized the portal rollout and, after disposable tests pass, migration of
all existing Odoo environments on 2026-11-10. DigitalOcean remains disabled.

## Runtime contract

`hmlab.io/proxy-mode=envoy-only` identifies direct deployments and routes.
Project records store `proxyMode`; each staging entry stores its own mode. Missing
values mean legacy Nginx, including old staging entries under a migrated parent.
New environments use `github.provisioning.proxy.mode` (`envoy-only` in HMLAB).

Each direct environment has one Odoo container, a Service with HTTP port 80 to
8069 and WebSocket port 8072, two HTTPRoutes, two BackendTrafficPolicies and one
EnvoyExtensionPolicy. Threaded WebSockets use Service port 80; worker mode uses
8072. The WebSocket route annotation retains the normal port during maintenance.
The shared legacy policy excludes direct routes. Policy ownership uses the same
project label as UID-checked environment cleanup.

Worker settings update the WebSocket port and compensate a failed workload patch.
Builds and imports probe direct Odoo HTTP instead of Nginx `/healthz`. Maintenance,
rollback, expiry and renewal handle both routes, restoring their distinct ports.
Renaming Production updates both hostname routes. Cleanup checks exact owned policy
names even if a previous deletion already removed the deployment or main route.
Legacy helpers and resource ownership safeguards remain supported.

The gateway strips untrusted forwarding/authentication headers, blocks Odoo database
manager paths, adds secure session-cookie flags/HSTS and compresses HTTP responses.
Only normal HTTP requests are buffered, with HMLAB's 128Mi request limit; WebSockets
are never buffered. Envoy 1.8.6 requires the tested legacy `compression` field. Its policies are
Accepted with the expected `DeprecatedField` warning; do not switch to `compressor`
until gzip is verified against the chosen gateway release.

## Rollout and evidence

Portal revision 107 introduced opt-in support; revision 108 enabled the new default
and the final checked integration. Existing environment modes were not implicitly
changed by either upgrade. Installed Helm values and the GitHub installation were
preserved using reuse-values. A private revision-106 values recovery copy stays on
the control plane outside Git.

Fresh disposable `hmlab-envoy-only-check` was provisioned by the actual new resource
generator. Checks passed for public HTTPS, actual portal-issued Connect/replay
protection, trusted headers, database manager blocking (including encoded paths),
gzip/HSTS, 2Mi upload checksum, actual 129Mi rejection, attachment upload/download,
real wkhtml PDF, HTTP 101, and a stable 125.03s request. Official Contacts installation,
real worker API changes 2 -> 0 -> 2, session/attachment survival, both-route maintenance
503, real subscription reconciliation to expiry 410, renewal and restored session/
attachment/WebSocket access passed. Standard cleanup removed its database/claims,
workload, routes, policies, Secrets and DNS. No manual policy deletion was needed.

Repository validation: 97 Node tests, 37 Python tests and Helm lint pass.

Real Enterprise 20 `STG-envoy-lifecycle` fork deployed successfully
(build `03e7ad460253dfe743dc292144d1febf`). Push `6299053` deliberately passed isolated
checks but failed the live upgrade; build `609e2238054b6f65f58c724033571391` restored
the database and old code (`rolled_back`). Both HTTP and WebSocket endpoints showed
503 during actual maintenance. Connect, a record, attachment checksum and HTTP 101
passed after rollback. Revert push `4163a32` deployed normally
(build `b866210152678895fbb2d62e8312a73d`) and passed the same checks. The actual portal
branch-deletion workflow then removed the test GitHub ref, Odoo/PG environment,
volumes, policies and DNS. PRD stayed at `edf8a6f`; no code was merged into PRD.

All eight existing environments were migrated sequentially and verified:

| Production | Existing Staging |
| --- | --- |
| hmlab-ee18-verify | hmlab-ee18-verify-stg-2227b1951efc |
| hmlab-ee19-verify | — |
| hmlab-ee20-verify | hmlab-ee20-verify-stg-ae045e64479e |
| hmlab-project-test | hmlab-project-test-stg-62c6021d77cd |
| shada-custom-addons | — |

Each passed public actual Connect, existing record access, attachment checksum,
release-specific WebSocket HTTP 101 and database-manager path blocking. The final
read-only audit passed: one ready Odoo container per environment, accepted routes/
policies, original Odoo images/resources/environment/source initializers preserved,
existing PostgreSQL Pods/PVCs retained, all three nodes Ready without pressure.
Recent current Odoo logs (last 20 minutes, up to 1,000 lines per environment) had
zero ERROR/CRITICAL/traceback/FileNotFoundError lines. Five fresh full Production
safety backups completed in RustFS. Staging databases
stayed in place; no periodic Staging backup schedule was added. Portal revision
**108**, app source **5893047**, registry revision **3**, GitHub installation identity
and existing worker counts were preserved. No disposable environment remains.

Next action: no pending HMLAB migration. Await the next user task. DigitalOcean
resource creation, image transfers and deployment remain disabled.

## Existing-environment migration

`scripts/apply-envoy-lifecycle.py` plans by default, requires explicit HMLAB targets
and the existing kubeconfig, checks ownership, readiness, locks, active operations,
PostgreSQL sessions and absence of local attachment files. Apply uses a deployment
lock, maintenance page, stopped-data fingerprints and fresh full Production backup
before changing proxy layout. Database specs, Pods and PVCs are preserved. Each
migration waits for Odoo readiness and public HTTPS before releasing the lock.
Private recovery receipts live under `/var/lib/hmlab-operations/envoy-lifecycle`;
never commit them. A failed operation stops with its receipt and lock for reviewed
recovery; do not rerun over an interrupted receipt or advance to the next target.

`scripts/verify-envoy-migration.py` uses ephemeral actual Connect forms and verifies
records, attachment checksums and the installed release's WebSocket protocol.
Credentials and cookies stay in memory. Run only for the listed existing HMLAB test
projects. `envoy-staging-check.mjs` is restricted to the disposable
`STG-envoy-lifecycle` branch on `hmlab-ee20-verify`.

## Limits

These are functional HTTPS-client checks, not a browser verification of the
Working offline banner during installation. The direct policy does not reproduce
the former separate Nginx 120s request-body idle timer. Large uploads now consume
shared Envoy memory; the existing 128Mi cap remains. This change does not certify
adversarial concurrent uploads, load capacity or DigitalOcean/provider behavior.
