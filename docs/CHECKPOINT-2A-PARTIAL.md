# Paused during 2A — 2026-11-09

User explicitly requested stopping all subtasks and continuing tomorrow. Resume
2A first, then finish 2B–2F and stop before Task 3, as the user requested earlier.
All six Task 2 packages remain **pending**; no acceptance was silently waived.
No cloud account APIs, Terraform plan/apply, Kubernetes operations, DNS changes,
HMLAB changes or existing Odoo data exports occurred.

## Saved implementation

- dependencies/artifacts.lock.json: seven exact release artifacts and public image
  manifest digests, reviewed for Kubernetes 1.36. CNPG chart 0.29.1/operator 1.30.1;
  Barman chart 0.8.1/plugin 0.15.1; Envoy Gateway 1.9.3; Gateway API 1.6.1;
  cert-manager 1.21.3; kube-prometheus-stack 93.1.1. PostgreSQL 18.6 images.
  URLs/support sources and SHA256 are recorded. This is not an air-gapped copy.
- scripts/dependencies.py verifies cached checksums, Helm lints/templates the five
  charts and validates built-in/CRD schemas locally. Actual run: 280 documents,
  59 CRDs, including bootstrap resources, passed against Kubernetes 1.36.2 OpenAPI.
  Null optional properties are omitted; int-or-string extensions are normalized.
  CEL, admission, defaulting/controller behavior and operator-generated database
  Pod overhead contracts are NOT certified by this schema check.
- Terraform 1.13.5 and DigitalOcean provider 2.107.0: fmt, backend-disabled init,
  validate and providers schema passed in an isolated, credential-free environment.
  Provider schema SHA256: 5a79cc418fcb7620e9afedaa22d771e7a16e59ca2dab5dddb7567ea198431c6a.
  dependencies/terraform.lock.hcl includes checksums for Linux amd64, macOS arm64,
  Windows amd64. scripts/validate_terraform.py repeats these fixed local commands;
  it has no plan/apply entry point. Example slug 1.36.0-do.0 remains a placeholder;
  actual account catalog, exact DOKS slug, prices/quotas are not validated.
- workers/Dockerfile pins the Postgres base digest. requirements.lock.txt locks
  Linux amd64/Python 3.13 wheels for psycopg2-binary, boto3/botocore and transitives.
  A real linux/amd64 BuildKit build ran workers/smoke.py with networking disabled:
  PG18.6 pg_dump/pg_restore/createdb/psql, CA roots, Python/imports and stubbed S3
  VersionId/checksum APIs passed. No real S3 or PostgreSQL service was contacted.
  The local build manifest was d253b9f24ac16395be9f3913283257530b96a8e9ce5eaf9ba9334bf8899b2fd0;
  config digest 208de4760146153fa2bc79f16547653ba251bd5ab5565d11baf18b86dabfca33.
  No worker was pushed or independently archived. apt packages are not yet locked
  to an immutable snapshot; pin/review them and publish/lock the resulting image
  before enabling runtime. Keep binaries out of Git. .dockerignore allows only
  workers/ into the local build context.
- scripts/preflight.py and tests/test_preflight.py are an initial 2B draft only:
  synthetic target identity/freshness, APIs/tools, ownership/versions, CSI and quota
  checks. No live discovery/client exists. The permission/quota profile and numeric
  floors need review and integration; passing this draft is not install readiness.
- New regression tests cover lock tampering, schema rejection/normalization and
  Terraform environment sanitization. Validation requires PyYAML 6.0.3 and
  jsonschema 4.25.1 in a local virtual environment (not committed binaries).

## Publication validation

The final scripts/check.py run passed all 273 tests (62 local Python, 75 local
Node, 88 frozen Node, 35 frozen Python, 13 actual-overlay build tests), both Helm
lints and rendered RBAC/worker checks. This validates the saved partial source; it
does not mark 2A or the draft 2B complete.

## Resume checks

Read AGENTS.md, CHECKPOINT.md, WORK-PACKAGES.json and this file. Fetch/pull while
clean and inspect status. Do not assume this partial work is deployed. Keep frozen
vendor source and preview/live transport gates unchanged.

1. Review partial lock/source and finish 2A acceptance: generated operator/plugin
   Pod contract/resource accounting, artifact-to-rendered-image enforcement,
   explicit Envoy data-plane image override and worker artifact reproducibility/
   publication status. Do not treat the image inventory as a verified mirror.
2. Repeat scripts/check.py with Helm/Python dependencies available. Separately run
   scripts/dependencies.py validate --cache <verified-cache> and
   scripts/validate_terraform.py --config examples/infrastructure.digitalocean.json
   --output <new-local-directory>. No account credentials are needed.
3. Only mark 2A complete after documenting remaining/deferred artifact checks
   against its acceptance criteria. Then complete 2B–2F sequentially with per-package
   tests/checkpoints; do not start Task 3. No cloud creation is authorized.

Local-only tools/cache on this Mac were under /private/tmp/hmlab-2a; another laptop
must fetch verified public artifacts and rebuild its own environment. Docker
Desktop was started for this test. Three newly created test containers that could
not start were removed by exact name; existing sql_server_container was untouched.
BuildKit's isolated Linux smoke succeeded. No test containers remain running.
No HMLAB image preservation or existing-data recovery was performed.
