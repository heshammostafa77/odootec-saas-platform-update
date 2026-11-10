# React UI source and local installer preparation

2026-11-10. Repository-only preparation; no cloud/account/cluster calls or deployment.
HMLAB's live UI cutover is managed independently by hmlab-odoo-platform.

## Pinned source

`overlays/react-ui/UPSTREAM.json` pins 61 text source/configuration/test files to
`heshammostafa77/hmlab-odoo-platform` commit
`6017ed578aee7158a32e61b6050d9910892966b8`, the live React cutover implementation.
It excludes HMLAB's live values, generated assets, node_modules, credentials,
image layers, proprietary addons and existing databases/backups. Every input has
an exact SHA256 and the source inventory rejects changes, extras and symlinks.
Do not replace vendor/hmlab: its frozen 91-file provenance and legacy UI/terminal/
addon bytes remain unchanged. Update the separate pin deliberately with tests.

The maintained portal package is `0.4.2-react-preparation`. It includes the React
source under `react-ui/`, records its upstream identity and hashes it in its exact
file inventory. Offline source candidates also include it. Saved deployment
bundles bind the React TS/TSX/CSS/chart/source files and builder, so source changes
invalidate stale saved execution provenance.

## Local commands, on macOS or Windows

Use Python 3.10+, Node 24/npm and Helm; Git Bash on Windows. Run from the installer
root. Build folders and dependency caches stay outside Git. These commands never
run doctl, Terraform, kubectl, Helm install/upgrade or cloud discovery.

```sh
python scripts/react_ui.py verify-source
python scripts/react_ui.py package-source --output build/react-ui-source
python scripts/react_ui.py prepare \
  --config deployments/platform.json \
  --image REGISTRY/STATIC-NODE-IMAGE@sha256:REVIEWED_DIGEST \
  --envoy-namespace YOUR_ENVOY_NAMESPACE \
  --output build/react-ui-v1 \
  --install-dependencies
helm lint build/react-ui-v1/chart-release
helm template YOUR_INSTALLATION-ui build/react-ui-v1/chart-release \
  --namespace YOUR_PLATFORM_NAMESPACE
```

`--install-dependencies` explicitly runs locked `npm ci --ignore-scripts` in the
new local workspace. Add `--offline` to require a warm npm cache and forbid npm
network downloads. The builder then type-checks, runs all 67 upstream UI tests,
builds Vite assets and packages the bounded compressed static chart. Original
frozen UI reference files and licensed terminal assets support the local parity
checks; they are not substituted for the new React UI. Output directories cannot
be overwritten; use a new one after correcting a failed build.

`--image` must name a nonzero SHA256 in the configured private registry. The image
must contain a compatible Node 24 runtime; no image is built, pulled, published
or certified by this script. The local validation digest is a synthetic fixture,
not a verified registry image. Independent image publication/pulls remain pending.

## Parameterized output and closed activation gates

The chart takes `portal.<baseDomain>`, installation ID, Gateway name/namespace,
platform namespace, Envoy namespace and pull Secret reference from selected target
configuration/arguments. Portable overlays add installation ownership labels and
the pull Secret reference. The static UI has no service-account token, RBAC,
Secrets, volumes or API proxy; it uses the existing same-origin protected backend.

The generated chart defaults to `live.enabled=false` and `live.serve=false`. Its
only route is /ui-preview. An offline test render with live flags enabled verifies
that only exact GET/HEAD /projects[/] and /infrastructure[/] routes are added.
Login, OAuth/callback/webhooks, APIs, terminal assets/socket, setup and subscriptions
remain backend routes. No root catch-all is added. No enablement is performed.

**The React release is not automatically inserted into the native pilot bootstrap
or activation plan.** The existing cloud backend retains its safety gates and
explicit unsupported-operation responses. A later authorized integration must
review API/response parity, administrator/session behavior, supported/blocked
controls, selected image pulls, TLS/Gateway/NetworkPolicy, Shell, backups and
provider acceptance before adding the release to an execution plan. Static
render/unit success does not certify that integration. This avoids replacing the
frozen cloud backend or enabling a new UI against unverified provider behavior.
All build reports retain resourceCreationEnabled=false, liveDeploymentEnabled=false,
backendParityAcceptance=false and providerAcceptance=false.

## Evidence

- Installer suite: 453 tests (158 local Python, 105 local Node, 88 frozen Node,
  35 frozen Python, 13 overlay build, 54 maintained package Node).
- Separate actual React package: TypeScript, 67 UI tests, Vite/package build;
  local `npm ci --ignore-scripts --offline` used cached dependency bytes.
- Both disabled/live test chart renders: 5 objects each, Helm lint and locked
  Kubernetes/Gateway schemas pass. No Secret/RBAC/PV/PVC objects introduced.
- Existing eight release/environment profiles: 72 non-Secret workload objects
  still pass locked schemas. Frozen source and compressed Shell assets preserved.
- No provider calls, deployment, image/data transfer, DNS or live HMLAB change.

The offline source candidate `0.4.2-react-preparation.1` was created and verified
from clean implementation commit `9d01f2413824ea565d4bb7090f7ed7dfb76978e9`.
Its archives stay in ignored local storage; the other laptop can regenerate them
from that commit with scripts/release_candidate.py. No artifact/image transfer is
claimed by Git publication.
