# Envoy-only disposable pilot - 2026-11-10

## Scope and outcome

The administrator authorized one disposable HMLAB environment to test removing
Nginx from the Odoo Pod. The fixed target was `hmlab-envoy-only-check` in
`hmlab-projects`, with a fresh Odoo 20 Community database. No existing database
was copied. No GitHub repository/ref was created or changed. DigitalOcean stayed
disabled. No global portal/chart upgrade or existing project migration occurred.

The direct HTTPS path works, but it is **not a drop-in replacement for the current
portal lifecycle**. Keep Nginx on existing projects until the integration items
below are implemented and separately authorized for rollout. This task adds only
fixed-target experiment tooling, isolation tests and documentation; production
provisioning templates and application modules are unchanged.

## Verified live configuration

- Context `kubernetes-admin@kubernetes`, explicit remote kubeconfig
  `/etc/kubernetes/admin.conf` on `k8s-cp01`; all three nodes Ready.
- Portal Helm revision 106; Envoy Gateway controller v1.8.6.
- Existing staging-sized admission, full disk/memory reserves and current
  telemetry. The normal Production profile was refused before any creation due
  to CPU headroom. The experiment then used the installed Staging-sized placement
  check and matching database requests (100m / 256Mi; limits 1 CPU / 1Gi).
  Odoo requests 250m / 512Mi and limits 2 CPU / 2Gi. No worker VM was resized.
- `hmlab-ee20-verify` supplied read-only admission context; its branches, workload
  and database were unchanged. Standalone test creation used no source import.
- One Odoo container, no gateway/Nginx volume or sidecar. Two HTTP workers first;
  then threaded mode after replacing the Pod. Odoo binds to the Pod interface.
- Service port 80 forwards to 8069; service port 8072 forwards to 8072. NetworkPolicy
  permits those ports from the existing Gateway namespace only, retaining the
  existing database/DNS egress restrictions and no service-account mount.
- Two host-specific HTTPRoutes: normal requests and `/websocket`. Explicit policy
  targets avoid changing global Gateway defaults or existing project policies.
- Normal route: 900s request/backend deadline, 720s stream idle, 60s connect,
  128Mi request buffer, gzip. WebSockets have no HTTP deadline and no request buffer.
- Route-scoped Lua performs trusted last-hop header normalization, removes forged
  forwarding/authentication headers, blocks `/web/database`, sets HSTS and enforces
  session cookie Secure / SameSite=Lax while preserving HttpOnly.

## Live evidence: 31 passing assertions

| Area | Result |
|---|---|
| Public HTTPS / browser | Valid HTTPS and rendered Odoo login screen; no Nginx in Pod |
| Actual portal Connect | Portal-issued form/ticket; login returns 303, secure cookie; ticket replay returns 403 |
| Authenticated data | Existing seeded Contact record opens through the public proxy |
| Header trust | Forged XFF, X-Real-IP, scheme, host, prefix, Forwarded and Authorization are not trusted upstream |
| Protected paths | Database-manager paths, including an encoded variant, return 404 |
| HTTP / compression | HTTP returns 301 to HTTPS; gzip and HSTS verified |
| Uploads | 2,097,144-byte synthetic body matches SHA-256; actual 129Mi upload returns 413 |
| Attachments | Official multipart + CSRF upload and byte-identical download, 8,224 bytes |
| Database storage | Attachment has PostgreSQL db_datas, no store_fname; HTTP session rows present |
| PDF | Real QWeb / wkhtmltopdf report: HTTP 200, 16,396 bytes, approximately 5.44s |
| WebSocket | Real TLS upgrade returns HTTP 101 in worker and threaded modes |
| Long request | 125-second quiet response returns HTTP 200, approximately 125.09s |
| Module install | Official Contacts module installs; session and subsequent WebSocket upgrade remain valid |
| Maintenance | Manual test harness switches BOTH routes to shared maintenance; both return 503 |
| Expiry | Manual test harness switches BOTH routes to shared expiry page; both return 410 |
| Pod replacement | Existing login and the attachment checksum survive replacement and change to threaded mode |

The 31 assertions are grouped in ignored local reports: main 20, module install 4,
maintenance 2, expiry 2, replacement 3. These are functional checks, not sustained
load, browser offline-banner observation during install, or proof of zero disconnects.
Only the public login screen was visually inspected; authenticated Connect and
module operations were verified with an HTTPS client, not by a signed-in browser UI.
No Odoo Enterprise 18/19/20 parity or multi-Pod scale test was performed here.

An initial test client used the older `ir.attachment.datas` create API and caused
an assertion in this Odoo image. It was corrected to the official multipart upload
with CSRF; the successful run uses that interface. This was not repaired by
changing Odoo or customer databases.

## Required before a wider migration

1. Make proxy mode explicit in project/branch metadata, provisioning, worker
   settings, builds, health/Monitor discovery, import/recovery and deletion.
   The current worker-settings API requires a `gateway` volume and will refuse
   a direct-mode deployment. This was identified in source; not changed globally.
2. Update maintenance/expiry/rollback helpers for BOTH routes and restore the
   correct port. Current helpers address only `<environment>-odoo` and assume
   backend port 80. The experiment's manual transitions do NOT certify those
   existing automatic helpers for direct mode.
3. Own and delete the extra policies/route and update NetworkPolicy and Odoo
   listen addresses. Standard cleanup alone does not know the extra resources.
4. Review per-client upload/body timeout parity. The pilot preserves overall and
   stream deadlines, but does not reproduce Nginx's separate 120s body timeout.
5. Account for shared-edge memory: Envoy fully buffers normal request bodies for
   this limit. Concurrent large uploads can use materially more Gateway RAM;
   removing a 16Mi Nginx request per project does not prove total-memory savings.
6. Check policy version compatibility. The installed controller accepted the newer
   `compressor` field without emitting compression in the sampled compiled route;
   its legacy `compression` field produced verified gzip. That field carries a
   deprecation warning. Review/upgrade intentionally before standardizing it.
7. Repeat target acceptance for all supported Odoo releases and lifecycle paths,
   including real production backup/rollback gates, before changing defaults.

## Cleanup and preservation

Removed the disposable extension policies and WebSocket route using exact UID/RV
preconditions. Restored normal cleanup ownership, then used the existing
`deleteEnvironment` scrub/recycle path to delete the fresh database, Pods, Service,
route, project record, addon, Secret, claims and explicit Cloudflare DNS record.
The two test volume slots were scrubbed and recycled, not made reusable blindly.
Private session files were erased. No experiment resources remained in the checked
project/DB/policy/Secret inventories.

All ten pre-existing Deployment UIDs and spec hashes matched their saved baseline.
All three nodes remained Ready; portal revision stayed 106, registry revision 3.
No customer resources or shared serving templates were changed.

## Source and repeatability

- `scripts/envoy-only-pilot.mjs`: fixed-target policies; no serving-code imports.
- `scripts/envoy-only-pilot-ops.mjs`: administrator-only create/register/Connect/
  cleanup harness, executed from stdin in the existing portal Pod. Requires
  `--disposable-hmlab-only`, its existing mounted Secret references and exact lab
  origin/namespace. Never print the Connect action output: the test client captures
  its short-lived ticket privately. Create refuses an existing target; partial
  failure requires ownership inspection and cleanup, not adoption.
- `scripts/envoy-only-route-state.py`: scoped maintenance/expiry/threaded transitions
  and policy cleanup with resourceVersion / deletion UID checks.
- `scripts/test-envoy-only-pilot.py`: explicit-target HTTPS checks; needs requests
  (tested with 2.32.5 in a temporary venv). Private cookies/evidence stay under
  ignored `.local/envoy-only`; never add them to Git.
- `apps/portal/tests/envoy-only-pilot.test.mjs`: fixed-target refusal and WebSocket/buffer
  separation. Repository checks passed: 90 Node + 35 Python tests and Helm lint.

Re-running is an intentional live lab operation, not a default handover action.
Use one operator, inspect current context/revision/capacity first, and keep the
create/policy/register/client/cleanup sequence scoped to the fixed test name.
The helpers are not a migration installer and must not be wired into production.

Next action: report the pilot result and wait for a separate decision on lifecycle
integration. Keep existing Nginx-based instances and DigitalOcean services unchanged.

References: [Envoy Lua](https://gateway.envoyproxy.io/v1.8/tasks/extensibility/lua/),
[request buffering](https://gateway.envoyproxy.io/v1.8/tasks/traffic/request-buffering/),
and the existing [Odoo proxy baseline](ODOO-PROXY.md).
