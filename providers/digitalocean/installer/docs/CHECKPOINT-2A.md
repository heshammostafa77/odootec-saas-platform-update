# 2A — dependency locks and local Terraform validation

Completed for **offline development**, 2026-11-10. No cloud account APIs,
Terraform plan/apply, Kubernetes changes, DNS/current portal changes or existing
Odoo data operations occurred. This supersedes CHECKPOINT-2A-PARTIAL.md.

## Release set and provenance

The reviewed Kubernetes minor is **1.36**, with upstream OpenAPI **1.36.2** for
local validation. No exact DOKS patch slug/account catalog is certified. The
example slug remains a placeholder and must never be presented as account/cost
validation. Support evidence was rechecked on 2026-11-10:

- [DOKS release policy](https://docs.digitalocean.com/products/kubernetes/details/supported-releases/)
- [CNPG 1.30 support](https://cloudnative-pg.io/docs/1.30/supported_releases/): Kubernetes 1.36 and PostgreSQL 18.
- [Barman plugin requirements](https://cloudnative-pg.io/plugin-barman-cloud/docs/intro/): CNPG >=1.26.
- [Envoy matrix](https://gateway.envoyproxy.io/news/releases/matrix/): Gateway 1.9, Envoy 1.39 and Gateway API 1.6.1.
- [cert-manager support](https://cert-manager.io/docs/releases/): 1.21 supports Kubernetes 1.36.
- [Monitoring chart upstream](https://github.com/prometheus-community/helm-charts).

Exact chart/artifact and public OCI manifest hashes are in
`dependencies/artifacts.lock.json`: CNPG chart 0.29.1/operator 1.30.1, Barman chart
0.8.1/plugin 0.15.1, Envoy Gateway 1.9.3/data plane 1.39.3, Gateway API 1.6.1,
cert-manager 1.21.3 and kube-prometheus-stack 93.1.1. PostgreSQL is 18.6.
Release bytes are checked against recorded SHA256, with official repository/OCI
provenance URLs. HTTPS/channel/checksum verification is recorded; no claim of
independent signature verification or vulnerability scanning is made.

`scripts/dependencies.py fetch|verify|validate|render --cache <cache>` never
installs anything. Render also needs `--output <new-directory>` and refuses an
existing output. Unknown rendered images fail closed; container/CR image fields,
image CLI arguments, RELATED_IMAGE values and Envoy embedded configuration are
rewritten to reviewed digests. An explicit data-plane override avoids a hidden
compiled default. The indirect reloader, Thanos and chart-selected ratelimit
images are included. The maintained bootstrap database image is pinned too.

Actual checks: five chart lints/templates, 280 documents and 59 CRDs validated
against pinned upstream schemas. 25 controller/generated configuration image
references were digest-enforced. Optional null fields/int-or-string extensions
are normalized. This does not evaluate CEL, admission/defaulting, real CRD
installation, upgrade behavior, network traffic or controller reconciliation.
Images other than the worker's base/layers were inspected as manifests only;
this is not a verified mirror or an air-gapped release.

## Operator-generated resource accounting

`dependencies/generators/` contains small original test harnesses. The generator
extracts checksum-verified release archives into temporary directories, runs CNPG
1.30.1 NewInstance and Barman 0.15.1's real lifecycle hook with a fake ObjectStore
reader, and applies the returned JSON patch. Go 1.27.1 and upstream go.sum are
used; source and harness hashes are recorded. No operator/API server is started.

`dependencies/operator-contracts/{production,staging}.json` records full synthetic
Pod output, bounded resource projection and source provenance. CNPG's bootstrap
init requests equal the database profile. Barman's native restartable init sidecar
has requests 100m/128Mi/256Mi ephemeral, limits 500m/256Mi/1Gi. All containers are
accounted for by the real runtime's effectiveRequest tests:

| Per database Pod | CPU requests | Memory requests | Ephemeral requests |
|---|---|---|---|
| Production/platform | 600m | 1152Mi | 512Mi |
| Staging | 200m | 384Mi | 512Mi |

These are conservative Barman-enabled budgets, including for logical-only project
clusters where the extra sidecar may not be configured. The planner estimate now
includes that allowance. The generated cluster-specific required anti-affinity is
projected separately: capacity admission enforces distinct workers; unknown
placement extensions are rejected. Source Pod/inputs remain in the contract.
Persistent-volume count is verified as one per database Pod. This is release-code
resource evidence, not a real post-admission Pod contract or proof of physical
fencing/zero RPO. The live transport stays disabled; future target observations
must match pinned images and fit these budgets before provisioning is enabled.

Regenerate in a fresh directory with Go on PATH and Python validation dependencies:

```
python scripts/operator_contracts.py --cache <verified-cache> --output <new-directory>
```

## Snapshot worker and Terraform

`workers/Dockerfile` pins the PostgreSQL base digest. Apt indexes/packages come
from the immutable Debian/security snapshot 20261109T000000Z. Only those sources
are enabled. Debian Release signatures remain mandatory; HTTP transport is used
for signed archive metadata/packages because the base's TLS trust rejected the
snapshot host. Certificate verification was not disabled. Archived Release expiry
is explicitly allowed, and any index failure stops the build. Installed package
versions are recorded inside the image. Python wheels and transitives are hashed
in workers/requirements.lock.txt (Linux amd64/Python 3.13).

A real Linux amd64 BuildKit build passed the network-disabled worker smoke:
PG18.6 tools, Python/imports, psycopg2, boto3/botocore checksum/VersionId APIs and CA
roots. Only synthetic S3 stubs were used; no real S3/PostgreSQL restore acceptance.
The verified 204MiB OCI archive is ignored at
`.local/artifacts/snapshot-worker-2a.oci.tar` on this Mac. All blobs, descriptors,
platform and user passed scripts/worker_artifact.py. workers/image.lock.json
records archive/manifest/config/source hashes. It is not published to a registry;
copy/import/pull verification for a future destination remains a deployment gate.
The build has frozen inputs; bit-for-bit clean rebuild equivalence was not tested.
No HMLAB Odoo image preservation is claimed.

Terraform 1.13.5, provider 2.107.0: fmt, credential-free backend-disabled init,
validate and provider schema passed again. The schema hash matches the prior run
(5a79cc418fcb7620e9afedaa22d771e7a16e59ca2dab5dddb7567ea198431c6a).
`dependencies/terraform.lock.hcl` locks Linux amd64/macOS arm64/Windows amd64.
`scripts/validate_terraform.py` isolates HOME/environment and has no plan/apply path.
Tool/archive/image binaries, provider caches and generated state are excluded from
Git. Initial Helm 3.16.3 rendering was followed by the full suite with Helm 4.3.1,
whose published matrix supports Kubernetes 1.36. Public tool provenance/checksums
are in dependencies/tools.lock.json; target observations still require preflight.

## Continue with 2B

Read the active checkpoint and queue. Expand the saved preflight draft with
reviewed permission/ownership/CSI/quota/version contracts and offline fixtures.
Then continue 2C–2F and Task 3 as subsequently authorized by the user. No cloud
resource creation or live deployment is authorized.

Final regression: 281 tests (68 local Python, 77 local Node, 88 frozen Node,
35 frozen Python, 13 actual-overlay build tests), both Helm lints and rendered
RBAC/worker packaging passed with Helm 4.3.1.
