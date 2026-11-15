# Envoy-only installer follow-up

2026-11-10. Repository-only work authorized after the HMLAB rollout. No cloud
resources, provider discovery, Terraform execution, DNS changes, image transfers,
Kubernetes operations or HMLAB changes were performed.

## Source and packaging

The frozen 91-file `vendor/hmlab` snapshot remains unchanged at
`4422bebb59184436c6dfc8765cfc2b8cbf1d366d`. The reviewed helper is copied separately
under `overlays/envoy`, with its own upstream commit and SHA256 in UPSTREAM.json
(from HMLAB main `64d1c2f`). The compiler checks that provenance before rendering;
all additional edits use single-match anchors over the maintained cloud package.
The generated package records both upstream identities and hashes its overlay
inputs. Saved deployment bundles also bind the nested helper/provenance files,
so later activation cannot silently substitute an edited helper. Package version: **0.4.1-envoy-preparation** (source candidate **0.4.1-envoy-preparation.1**).

The UI, compressed terminal assets, licenses and shared Odoo addons retain their
frozen byte identity. No downloaded Enterprise/theme source, images, data,
credentials or private runtime artifacts are included.

## Resulting runtime

New cloud environments explicitly select `envoy-only`. Each Odoo workload has one
Odoo container, direct HTTP on 8069 and worker WebSockets on 8072. Service ports
remain 80/8072; threaded WebSockets use port 80. Two HTTPRoutes, two
BackendTrafficPolicies and one EnvoyExtensionPolicy carry installation,
reservation, project and state-owner identities. The normal route buffers up to
128Mi; the WebSocket route has no buffering. HTTPS redirect, trusted-header/path
protection, cookie flags, gzip and HSTS configuration are retained.

The existing `images.nginx` policy reference remains necessary for the shared
maintenance and subscription-expired support services. It is not an Odoo sidecar.

Worker settings and subscription reconciliation use the same installation
coordinator as builds/imports/deletion. Both saved route UIDs are validated before
control writes; active builds/imports/deletion/recovery block those writes. Failed
worker workload patches compensate the WebSocket route. Expiry/renewal restores
its saved worker port. The cloud compiler preserves that annotation when adding
intent hashes.

Builds/imports use direct Odoo HTTP readiness. Maintenance, successful rollout,
failed-upgrade rollback and recovery cover both routes. A changed route identity
blocks pre-rollout work; a conflict during live recovery stops owned Odoo while
retaining the recovery gate and never mutates the foreign route. CSI deletion
checks original policy UIDs before database removal and includes both policies
and the extension policy in its metadata cleanup. No local PV scrub/recycle,
PV deletion, attachment writes or finalizer removal were introduced.

Namespaced Envoy policy permissions are added only to the review proposal and
prepared pilot activation manifests. Default Helm preview permissions remain
read-only. Default lifecycle/production transport, apply and activation gates
remain disabled. Project rename, Retry, recovery unlock, existing-data migration
and business-production enablement retain their separate review requirements.
Existing cloud installations are not automatically migrated or adopted.

## Local evidence

- `python scripts/check.py`: **447 tests pass** (152 local Python, 105 local Node,
  88 frozen Node, 35 frozen Python, 13 actual overlay build, 54 package Node).
- Publication guard, both Helm lints, one-replica/Recreate and actual rendered
  read-only preview RBAC audit pass.
- Actual packaged in-memory tests cover worker 2/0/4, compensated failure,
  expiry/renewal, two-route build/rollback/import behavior, replaced WebSocket and
  policy identities, and CSI cleanup without PV writes.
- `portal_parity.py --cache ...`: eight release/environment profiles, **72
  non-Secret workload objects**, validated against checksum-locked Kubernetes
  1.36.2 and CNPG/Envoy CRD schemas. Odoo 20 Community and Enterprise 18/19/20 each
  render Production and Staging; Production keeps three distinct-worker database
  instances and Staging one. No rollout PVC is reintroduced.

The source-only candidate **0.4.1-envoy-preparation.1** was built and verified from
clean implementation commit `cf5353f`; every resource-creation, production-transport,
provider-acceptance, image-verification and existing-data gate remains false. The
archives are excluded from Git and must be regenerated on the other laptop.

The cache is laptop-local. Reproduce with Python 3.10+, Node 24+, the locked Helm
and validation dependencies; follow TWO-LAPTOP-WORKFLOW.md. Tests use synthetic
and loopback services, not the lab or a DigitalOcean account. No new deployment
bundle is authorized by publishing this source.

## Remaining target acceptance

The installer lock selects Envoy **1.9.3**; the HMLAB functional evidence used
1.8.6. The retained legacy `compression` field passes the locked target schema but
is deprecated. Real compiled gzip, forwarded-client trust, authenticated browser
cookies, HTTP 101, uploads and PDF/long requests must be verified on the selected
target before production use. No live gzip result is claimed for 1.9.3.

The old separate Nginx 120s request-body idle timer is not reproduced. Request
buffering now consumes shared Envoy memory; concurrent large-upload capacity is
unverified. Kubernetes admission/CEL, CNI policies, CSI attach/reclaim, real HA/
fencing, independent image pulls, S3/PG byte restore and browser/provider acceptance
remain future gates. HMLAB tests are reference evidence, not DigitalOcean acceptance.

**Next action: wait for the user's decision to start DigitalOcean services.**
Keep cloud creation and live deployment disabled; do not run provider discovery,
Terraform plan/apply, bootstrap, credentials, activation or transfers now.
