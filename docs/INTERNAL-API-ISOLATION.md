# Internal API isolation (security finding H1)

Status: **deployed to HMLAB on 2026-11-15** (portal revision 182, Store revision 43, tokens rotated). See the checkpoint for the record.

## Problem

The Store and the portal call each other's bearer-token APIs through their public
hostnames, so those APIs are reachable from the internet behind a single token:

| Caller → API | Public URL before | Exposure |
| --- | --- | --- |
| Store → portal managed SaaS (`/api/internal/managed-saas`) | `https://portal.dev.odootec.com` | Create, restore, suspend, delete instances; read customer Odoo admin passwords |
| Store → portal package source (`/api/saas-packages/source`) | public portal port | Read release references |
| Portal → Store report (`/api/internal/saas-subscriptions`) | `https://store.dev.odootec.com` | Read subscription list and instance URLs |
| Store → pilot provisioner (`/v1/instances`, `/api/saas-packages/source`) — retired in L4 | `https://provisioner.dev.odootec.com` | Pilot instance lifecycle and credentials |

## Change

- **Portal** (`apps/portal/chart/app/server.mjs`): with `internalApi.port` set, the
  managed SaaS and package-source APIs are served only on that port (8081 in HMLAB),
  through the new `platform-setup-internal` Service. The public port answers 404 for
  them. No HTTPRoute references the internal Service.
- **Store** (`apps/store/server`): the report moves to a separate listener
  (`internalApi.port`, 4174 in HMLAB) and Service `odootec-store-internal`. The Store
  accepts `http://<service>.<namespace>.svc[.cluster.local]` URLs for its HMLAB API
  calls; anything else still needs HTTPS. The `hmlabApi.*` chart values override the
  URLs in the provider Secrets.
- **Pilot provisioner** (`apps/store/provisioner/pilot.yaml`, removed in L4; see `docs/LEGACY-PILOT-RETIREMENT.md`): the HTTPRoute is removed
  and ingress is limited to Store pods.
- **NetworkPolicies** (`networkPolicy.enabled`): the portal accepts the gateway on 8080
  and Store pods on 8081. The Store web pod accepts the gateway on 4173 and the portal
  on 4174, and the Store worker accepts no ingress.

Plain HTTP between in-cluster Services is not a regression: the Envoy-to-backend hop
was already plain HTTP inside the cluster.

`internalApi.publicFallback: true` (portal sets `MANAGED_SAAS_PUBLIC`, Store sets
`STORE_INTERNAL_PUBLIC`) serves the APIs on both ports during the rollout.

## Rollout (HMLAB)

Deployment is a separate, deliberate operation. Verify the cluster context and the
installed Helm revision first, and keep the installed values: the repository's
`apps/store/values-hmlab.yaml` lags the live release, so use `--reuse-values` with
only the keys below.

1. **Portal, both ports.** Upgrade `platform-setup` with
   `--reuse-values --set internalApi.port=8081 --set internalApi.publicFallback=true`.
   Leave `saasStoreReportUrl` and `networkPolicy` unchanged for now. Check that
   `platform-setup-internal` has an endpoint.
2. **Store, both ports.** Build and push a Store image from this commit, then upgrade
   `odootec-store` with `--reuse-values`, the new pinned `image`, the three
   `hmlabApi.*` URLs from `apps/store/values-hmlab.yaml`, `internalApi.port=4174` and
   `internalApi.publicFallback=true`. Check that Store Admin Requests, Customers,
   Usage and the Odoo address check still load.
3. **Portal reads the internal Store report.** Upgrade the portal with
   `--set saasStoreReportUrl=http://odootec-store-internal.odootec-store.svc:4174` and
   check that the SaaS Subscriptions screen loads.
4. **Close the public paths.** Upgrade both releases with
   `internalApi.publicFallback=false` and the `networkPolicy` block from
   `environments/hmlab/values-hmlab-catalog.yaml` (portal) and
   `apps/store/values-hmlab.yaml` (Store). Repeat the checks from steps 2 and 3.
5. **Pilot provisioner.** `kubectl apply -f apps/store/provisioner/pilot.yaml`, then
   `kubectl -n odootec-construction-pilot delete httproute construction-provisioner`.
6. **Verify from outside the cluster.** These must return 404:
   `https://portal.dev.odootec.com/api/internal/managed-saas` and
   `https://store.dev.odootec.com/api/internal/saas-subscriptions`.
   `https://portal.dev.odootec.com/api/saas-packages/source` must return **401**. The route was
   removed with the construction pilot (L4), and the portal answers any unknown `/api/*` path with
   401 before routing, so 401 there means no handler. `provisioner.dev.odootec.com` must no longer
   route: the gateway answers 404. Corrected 2026-11-21 (security review N14); this step
   previously expected 404 for `/api/saas-packages/source`.
7. **Rotate the tokens** that were reachable publicly: the managed SaaS provider
   token (Secret `hmlab-managed-saas-provider` in both namespaces), `saas-store-report`,
   `construction-provisioner-auth` and the package reader token. Update each pair
   together and restart the affected Deployments.

Rollback: set `internalApi.publicFallback=true` on the affected release, or roll back
to the previous Helm revision. Removing the NetworkPolicies restores the old reachability.
