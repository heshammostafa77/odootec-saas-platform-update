# Offline candidate 0.3.0-offline.1 — clean laptop and future activation

> This document describes the earlier offline preview/design. For the separately
> prepared pilot executor and its current restrictions, read [LIVE-DEPLOYMENT.md](LIVE-DEPLOYMENT.md)
> and [CHECKPOINT-4.md](CHECKPOINT-4.md). No execution is authorized yet.


This is a versioned source candidate for review/testing, **not a deployable cloud
release**. Tasks 1–3 are complete only for offline development. Cloud resources do
not exist. The runtime entry point remains disabled even if config flags change.
This runbook contains no apply/install/destroy command and does not authorize
resource creation, image transfer, a new App, or changes to HMLAB.

## Clean laptop: Windows or Mac

Install Git, Python 3.13, Node.js 24 and Helm **4.3.1** on PATH. Windows needs Git
for Windows/Git Bash for the frozen shell tests; WSL is not required. This installer
repo does not use the lab repo's setup-laptop.sh. Kubernetes credentials, kubectl,
Terraform, Go and Docker are not needed for the ordinary offline test suite.
A fresh clone needs public package/tool download access; the release is not air-gapped.
Use the trusted tool release checksum appropriate to the laptop architecture;
recorded Mac ARM64/Linux AMD64 hashes are in dependencies/tools.lock.json.

Clone with HTTPS/Git Credential Manager, or use that laptop's own SSH key. Never
put a token in a remote URL or copy a private key from the other laptop.

```sh
git clone https://github.com/heshammostafa77/odoo-kubernetes-platform.git
cd odoo-kubernetes-platform
git status --short
git pull --ff-only origin main
```

Mac/Linux shell:

```sh
python3 -m venv .local/venv
.local/venv/bin/python -m pip install -r dependencies/validation-requirements.txt
.local/venv/bin/python scripts/handover.py
.local/venv/bin/python scripts/check.py
.local/venv/bin/python scripts/portal_parity.py
```

Windows PowerShell:

```powershell
py -3.13 -m venv .local/venv
$platformPython = '.\.local\venv\Scripts\python.exe'
& $platformPython -m pip install -r dependencies/validation-requirements.txt
& $platformPython scripts/handover.py
& $platformPython scripts/check.py
& $platformPython scripts/portal_parity.py
```

The commands below use `python`; substitute the venv executable above (or `&
$platformPython` in PowerShell). Work from a clean main; use codex/<new-task> for
changes and push committed checkpoints before switching laptops. No Mac-local
runtime, cached archive or browser session is needed to continue source work.

## Reproduce the exact source candidate

Record `git rev-parse HEAD` and compare it with the trusted GitHub revision before
packaging. The builder refuses a dirty work tree or an existing output directory.
Use a different ignored build directory for each candidate.

```sh
python scripts/release_candidate.py create --output build/candidate-0.3.0-offline.1
python scripts/release_candidate.py verify --output build/candidate-0.3.0-offline.1
```

Output: committed solution-source.tar, deterministic portal-source.tgz, unpacked
maintained chart/tests and candidate.json with exact source revision, file hashes,
dependency/image lock hashes and false activation/provider/image-copy gates. No
image layers, credentials, proprietary source downloads, database dumps or runtime
journals belong in the bundle. It is not a signed distribution: compare its source
revision and checksums through a trusted channel. The verifier detects byte drift;
it cannot authenticate an attacker who rewrites both a bundle and its manifest.
GitHub remains the durable source; generated bundles stay outside Git and can be
regenerated on the other laptop. Do not upload them to a public release.

## Reproduce schemas and installer previews (local only)

These commands use sanitized examples. They do not contact a Kubernetes cluster.
`fetch` downloads checksum-locked public dependency bytes; no provider account is
used. Render outputs are previews, never bulk-apply bundles.

```sh
python scripts/dependencies.py fetch --cache .local/dependencies
python scripts/dependencies.py validate --cache .local/dependencies
python scripts/portal_parity.py --cache .local/dependencies
python scripts/install_plan.py --config examples/digitalocean.config.json --policy examples/installer.policy.json --cache .local/dependencies --output build/install-review-v1
python scripts/portal_config.py --config examples/digitalocean.config.json --installer-policy examples/installer.policy.json --portal-policy examples/portal.policy.json --output build/portal-review-v1.json
python scripts/portal_permissions.py --config examples/digitalocean.config.json
python scripts/smoke_plan.py --config examples/digitalocean.config.json --policy examples/installer.policy.json --test-id 012345abcdef --cluster-uid offline-cloud-cluster --output build/smoke-review-v1.json
```

The reviewed schema run validated eight release/environment profiles / 40 non-Secret
objects. JSON schema is not server-side admission/CEL, controller defaulting or actual
placement. Credentials.py prepares input only in memory with no echo; no Secret
writer is activated. Never save its input/output as a credential bundle in Git.

For a real account later, use the configure wizards to create ignored config and
reviewed installer/portal policies instead of editing examples in place. Explicitly
select domain, owner, fresh App installation, region/version/worker pool, CSI class,
registry/pull Secret and HTTPS versioned backup store/trust. Zero-digest proxy image
in the example is a placeholder and must be replaced by a reviewed real digest.
Preflight captures are sanitized metadata with explicit context/cluster UID; do not
supply an HMLAB kubeconfig or fabricate an acceptance receipt from these examples.

## External gates before any future deployment

1. Review supported live account versions/catalogs, region/network/CIDRs, quotas,
   storage/IOPS/attach limits, three-worker budgets and actual cloud costs. Recheck
   release support at that time; today's source locks are not account availability.
2. Preserve the four licensed Odoo images in an independent private registry or
   checksum-verified OCI archives and test destination pulls. The lab registry is
   still the only verified location. The local Linux snapshot-worker OCI smoke
   archive was built/audited in 2A, but not published or independently pulled.
   No archive on this Mac is a durable cross-laptop backup.
3. Implement/review the still-disabled live Kubernetes/metrics/SQL/GitHub/S3/DNS/exec
   adapters, exact store report/version evidence, admission restrictions and the
   runtime wiring. Review-only namespace permissions are not sufficient isolation
   by themselves. Review project rename/Retry and recovery commands separately.
4. Present a concrete target plan, resource/cost inventory, credentials references,
   permission/network policy diff and rollback scope for a later explicit resource
   creation/deployment decision. No completion marker in WORK-PACKAGES grants it.
5. After authorization, validate server-side CRDs/webhooks/identity/freshness and run
   ACCEPTANCE.md in a new owned disposable target. Real TLS/SNI/WebSocket, browser
   OAuth/Connect/shell, registry, scheduling/CSI, monitoring, versioned S3, restore,
   rollback and failover/partition fencing evidence is mandatory. Measure RTO/RPO;
   never claim zero loss from asynchronous replication or simulated probes.
6. Re-run the installer for no-op/update and test restart at each operation boundary.
   Clean only exact test-owned UIDs/receipts after storage disappearance. HMLAB and
   existing databases/attachments/sessions/backups remain out of scope.

There is no supported live deployment command in this candidate. Enabling a config
flag, applying generated resources, or running Helm manually is not a supported
way to bypass these gates. Start the next offline adapter/design work in a new
reviewed task; preserve the disabled entry point until acceptance is complete.

## Interruption and recovery rules

- Restart source work by pulling main and reading CHECKPOINT.md. Never reset/force
  another laptop's branch. Git does not synchronize local configs or credentials.
- Installer simulation resumes only with the same reviewed plan hash and saved
  context/cluster/installation/artifact identity. Drift/foreign ownership stops.
  Do not erase its journal to obtain a fresh create plan for existing objects.
- A workflow waiting for CSI/readiness may resume only with original state/object
  UIDs and receipts. Changed identity, rebinding, Retain storage or unknown volumes
  requires review. Never strip finalizers, force-detach, scrub/rebind provider PVs
  or remove old object versions automatically.
- A build/import with uncertain live writes or a changed primary stays in
  maintenance/recovery_required. Retain the exact database/build/state UIDs,
  snapshot VersionIds/checksums and journal. No automatic unlock/replay exists.
  Before any future recovery, independently verify the single writable primary,
  fencing, archive bytes and ownership; restore to an isolated database first.
- Code-only promotion never copies staging data into Production. Rollback requires
  a verified same-environment safety snapshot, compatibility/readiness and explicit
  resource ownership; a code revert alone does not undo schema changes.
- Rebuilding after loss of HMLAB is solution-only, starts with new credentials and
  empty project databases, and depends on independently preserved images. See
  SOLUTION-RECOVERY.md; no old Odoo data export/migration is requested.
