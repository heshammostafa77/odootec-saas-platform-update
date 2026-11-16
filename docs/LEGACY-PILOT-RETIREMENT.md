# Legacy pilot retirement and leftovers (security finding L4)

## Construction Kit pilot

The pilot provisioner (namespace `odootec-construction-pilot`) was a second provisioning
path next to the managed HMLAB API. Its public route was removed in H1. In L4 it was retired:

- Code removed: `apps/store/provisioner/` (provider, manifests, registration and smoke
  scripts); the Store's `/v1/instances` client and package reader (`HMLAB_STORE_API_*`,
  `HMLAB_PACKAGE_*`, `STORE_PILOT_EMAIL`, chart `hmlabApi.storeUrl`/`packageUrl`); the
  portal's bearer-token `/api/saas-packages/source` route and `saasPackageReaderSecret`.
- The Store provisions only through the managed API. A non-managed instance id or a
  leftover non-managed provision job fails with "The legacy pilot provider has been retired."
  The one pilot subscription (already `retired`) keeps its record.
- `odootec-store-live-pilot` keeps `STORE_TENANT_ACCESS_KEY` (it signs the 24-hour access
  links); its pilot keys are removed.

Cluster cleanup (HMLAB): delete namespace `odootec-construction-pilot`. It held only the
provisioner and the synthetic test kit `kit-54a52f46-…` ("Construction Cycle Pilot",
`example.test`). Its Retain volumes stay `Released` for the recovery window.

## Orphans

The shared gateway's `https-dev` listener (`metallb-test/hmlab-gateway`, managed outside
Git) no longer allows routes from `odootec-construction-pilot`, `hmlab-odoo-pilot` or
`hmlab-odoo-addon-test`.


A deleted project (`saas-f0c747aceabc4922864a02608`) left its `-odoo` NetworkPolicy and its
`-connect` Secret (tenant credentials) in `hmlab-projects`. Both were deleted.

## Build Job retention

The portal shows build logs from the build Job pods, so those Jobs used to be kept forever, and
failed ones kept `KubeJobFailed` firing. Build Jobs now get `ttlSecondsAfterFinished`
(`github.provisioning.buildJobRetentionSeconds`, default 604800 = 7 days, minimum 3600).
After that, Kubernetes deletes the Job and its pods, and the portal reports the logs as no
longer available. Existing finished build Jobs were patched with the same TTL.
