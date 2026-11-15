# Odoo reverse proxy configuration

Illustrated guide: [Traffic flow and Envoy/Nginx settings](architecture/HMLAB-Odoo-Traffic-Flow.pdf).

Reviewed against Odoo 20 System configuration on 2026-11-09:
https://www.odoo.com/documentation/20.0/administration/on_premise/deploy.html
Official source: https://github.com/odoo/documentation/blob/20.0/content/administration/on_premise/deploy.rst
Envoy guidance: https://gateway.envoyproxy.io/v1.8/tasks/traffic/http-timeouts/

## Traffic and responsibilities

Internet -> router -> MetalLB address 10.0.0.60:443 -> Envoy TLS termination ->
project HTTPRoute -> Service:80 -> Pod Nginx:8080 -> Odoo:8069.
Worker-mode WebSocket traffic uses Odoo:8072. Threaded mode uses :8069.
The portal itself has its own routes and upload/import limits.

The lab's HTTP wildcard route redirects *.cloud.odootec.com to HTTPS (301).
More-specific existing portal routes retain precedence. Custom domains outside
that wildcard need their own HTTP redirect and valid TLS routing.
TLS certificates/protocol configuration remains at Envoy, not the Nginx sidecar.

## Project settings

| Setting | Value / behavior |
|---|---|
| Normal HTTPRoute request and backend deadline | 900s (previously 120s request) |
| WebSocket HTTPRoute deadlines | 0s; no HTTP request deadline |
| Envoy stream idle timeout | 900s, scoped by label to project HTTPRoutes |
| Nginx upstream connect timeout | 60s, intentionally fail promptly for localhost |
| Nginx upstream read/send inactivity | 720s |
| Nginx upload body / body inactivity | 128MiB / 120s |
| Session cookie | Force Secure and SameSite=Lax; preserve existing HttpOnly |
| HSTS | max-age=31536000 on Nginx responses including errors |
| Compression | gzip for supported text/JSON/JS/CSS; Vary; minimum 1024 bytes |

A total request deadline differs from a read/send inactivity timeout. Long-running
Odoo work is still subject to Odoo worker limits and finite idle limits; the proxy
does not make arbitrary jobs unlimited. WebSockets should send regular heartbeats.
Uploads above the configured body limit return 413. This is the Odoo request
limit, not the portal's 2GiB backup import limit. Ordinary authorized downloads
and PostgreSQL-backed attachments/sessions continue through Odoo. No filesystem
X-Accel filestore mapping was added: this platform stores attachments in PostgreSQL.

## Client IP trust

Envoy is the direct internet-facing HTTP proxy and appends its observed connection
source to X-Forwarded-For. Nginx real_ip_recursive is OFF: it consumes only the last
address from a trusted immediate peer, then replaces both X-Forwarded-For and
X-Real-IP with that single resolved address. Host and HTTPS scheme are overwritten;
client-supplied prefixes and X-Real-IP are not forwarded as authenticated identity.

environments/hmlab/values-hmlab-github.yaml explicitly trusts the lab Calico pool 192.168.0.0/16.
This depends on the existing project NetworkPolicies restricting ingress to the
Envoy namespace and explicitly trusted internal health peers. Do not expose the
sidecar Service directly to untrusted clients or add untrusted Pods to those peers.
Other providers must configure their proxy ranges; no CIDRs are trusted by default.
This preserves the address visible to Envoy, which can be a NAT address. A CDN or
new upstream proxy requires a separate trust-chain review, not blindly trusting XFF.

## Applying to existing environments

New projects use projectProxyRules in apps/portal/chart/app/project-proxy.mjs. Existing routes
are not replaced automatically during provisioning retries. After intentionally
upgrading the chart with installed values preserved, run on the control plane:

```sh
sudo -n python3 scripts/apply-project-proxy.py --kubeconfig /etc/kubernetes/admin.conf
sudo -n python3 scripts/apply-project-proxy.py --kubeconfig /etc/kubernetes/admin.conf --apply --backup-dir .local/proxy-migration
```

The first command only plans. The second verifies owned routes/deployments, refuses
active rollout/import locks or maintenance/subscription/custom backends, waits for
ConfigMap projection, runs nginx -t, patches routes using resourceVersion and
reloads only Nginx. It preserves route filters/backend ownership, saves original
route objects privately and is repeatable. Odoo Pods and database init containers
are not restarted. After a changed Pod/route or partial failure, inspect and rerun;
completed migrations are safe to repeat. Suspended environments must be migrated
when normal service resumes; they use updated configuration at next startup.

## Rollback and verification

Helm rollback restores chart-owned ConfigMaps/policies, but dynamic project routes
need their saved specs restored with fresh resourceVersion preconditions. Wait for
old ConfigMap projection, validate nginx -t and reload gateway containers. Do not
restart Odoo or touch database volumes for a proxy rollback. HSTS is cached by
browsers for one year: removing its header does not clear it; explicitly serving
max-age=0 over valid HTTPS is required to clear that policy.

Regression coverage checks routing, maintenance backend preservation, migration
idempotency and refusal of custom paths. Isolated live probes use the exact rendered
Nginx configs and both upstream modes, with no project credentials or data.
See docs/CHECKPOINT.md for deployment and final verification evidence.


## Deployed result - 2026-11-09

Portal revision 105 uses chart/application source 5a5fab62dbde. All eight existing
project environments were migrated and verified, with no customer Odoo restarts.
87 Node and 27 Python tests passed. Threaded/worker probes passed a 125-second
response, WebSocket upgrade, forged-header checks and upload boundaries. Live
HTTP/HTTPS, cookie flags, HSTS and compression were verified on all eight hosts.
Original dynamic route backups are root-only on the control plane at
/var/lib/hmlab-operations/proxy-20261109. Raw temporary probes were removed.
The initial portal packaging omission at revision 104 was corrected and covered
by a new dependency-packaging regression test before the final revision 105.
