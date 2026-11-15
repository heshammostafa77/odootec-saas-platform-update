# Odoo Kubernetes platform

Current React source preparation: [docs/REACT-UI-INSTALLER.md](docs/REACT-UI-INSTALLER.md). The maintained package includes the pinned React source and an offline parameterized UI build; cloud UI activation remains disabled pending integration/acceptance.

Portable deployment work for the current HMLAB portal. DigitalOcean Kubernetes
(DOKS) is the first target, but the infrastructure has NOT been created. The user
authorized scripts/tests only: **do not create DigitalOcean resources yet**.
Other providers follow through explicit adapters.

**Status: installer preparation complete; waiting for the decision to start DigitalOcean.**
The separate pilot workflow now includes guarded saved-plan Terraform execution,
resumable Kubernetes bootstrap, fresh credentials and native pilot activation.
The default server remains disabled. Local tests do not certify a real provider
or production deployment. No services, DNS records or image copies were created.
See [current checkpoint](docs/CHECKPOINT.md) and the
[deployment runbook](docs/LIVE-DEPLOYMENT.md).

Current portal https://portal.cloud.odootec.com/ remains unchanged. The new
installation is independent. Recovery scope is the solution and images only,
not existing Odoo databases/data. New credentials will be configured fresh.

## Envoy-only preparation update

Fresh project and Staging workloads now route directly from Envoy to Odoo. The
maintained package adapts worker settings, builds/imports, expiry and CSI cleanup
while preserving ownership, snapshot, rollback and activation gates. The frozen
upstream snapshot stays unchanged. See [evidence and remaining target
checks](docs/ENVOY-ONLY-INSTALLER.md). Cloud creation and live deployment remain
disabled; this update performs no HMLAB operation.

## What is here

- Frozen portal/chart, shared Odoo addons, terminal assets/licenses and regression
  suite from upstream commit `4422bebb59184436c6dfc8765cfc2b8cbf1d366d` under
  `vendor/hmlab`. Approximately 0.86MB of uncompressed source, not image binaries.
- Interactive configuration wizard for context, domain, certificate email, CSI
  class, expected project counts, S3 endpoint/bucket, registry and Secret names.
- Read-only `doctor`, existing Helm release inspection and an update/install plan.
  Existing components are never automatically adopted or reinstalled.
- Structural portal/database `health` checks. These do not certify disaster
  recovery, failover, DNS/TLS or a production-ready provider deployment.
- Four immutable Odoo image references and non-executing transfer plans.
- Offline infrastructure wizard/Terraform JSON: VPC, HA DOKS/worker pool, optional
  private registry and versioned private Spaces bucket for future cloud backups.
- Bootstrap resource/chart rendering and ownership-aware update previews.
- Solution-only source packaging and checksum/OCI image archive audits.

## New infrastructure and bootstrap workflow

```sh
python scripts/infrastructure.py configure --output deployments/infrastructure.json
python scripts/infrastructure.py plan --config deployments/infrastructure.json
python scripts/infrastructure.py render --config deployments/infrastructure.json --output build/infrastructure-v1
python scripts/platform.py configure --output deployments/local.config.json
python scripts/bootstrap.py render --config deployments/local.config.json --output build/bootstrap-v1
python scripts/solution.py template
```

These commands generate local files/intents only. They never execute Terraform
apply, call cloud APIs or create services. Pinned Terraform/provider tooling has passed credential-free local validation;
account catalogs, costs and provider acceptance remain unverified. Platform preview retains the current UI source but disables GitHub/project
provisioning until the separately reviewed pilot is activated; real-provider acceptance is still pending. Follow
[Infrastructure](docs/INFRASTRUCTURE.md), [Bootstrap](docs/BOOTSTRAP.md), and
[solution-only recovery](docs/SOLUTION-RECOVERY.md).

## Management laptop

Use Python 3.10+, `kubectl`, the locked Helm 4.3.1 and authorized kubeconfig access. Node.js 24+
provides the upstream application tests. On Windows, install Git for Windows
(Git Bash) for shell regression tests; WSL is not required. `doctl` is useful for obtaining DOKS
credentials; it is not required by the read-only planner. `kubeadm` is a tool for
building self-managed clusters, not the laptop client for DOKS.

Credentials, kubeconfigs and private source/image archives never belong in Git.
The example contains placeholders only. Commands below do not create services:

```sh
python scripts/platform.py configure --output deployments/local.config.json
python scripts/platform.py doctor --config deployments/local.config.json
python scripts/platform.py plan --config deployments/local.config.json
python scripts/platform.py plan --config examples/digitalocean.config.json --offline
python scripts/platform.py health --config deployments/local.config.json
python scripts/platform.py image-plan --destination registry.digitalocean.com/your-registry
python scripts/platform.py image-plan --mode archive
```

A plan always reports `applyReady: false` in this foundation. There is deliberately
no `apply` command until the provider adapters, prerequisites and acceptance tests
are complete and a later user instruction authorizes actual provisioning.
`doctor` can pass its infrastructure checks without making the implementation
ready. Missing cloud/operator dependencies, Secrets and DNS must still be resolved.
The wizard stores references, never password/token/private-key contents. Actual
configurations are ignored under `deployments/`; commit only sanitized examples.
Use a Python executable installed on your laptop; on Windows the launcher may be
`py -3`, or Codex can use its bundled Python. Run checks before publishing:

```sh
python scripts/check.py
```

## Recommended target

Three CNPG instances per Production database, separate dynamically provisioned
PVCs, required separation across at least three Ready worker nodes and failover
verification. Platform PostgreSQL also gets three instances; Staging starts with
one. This is database HA, not a claim that the entire portal is active-active.
Portal workers remain single-replica until distributed coordination is implemented.
Use real zone labels when available; three workers in one region do not provide
region-level disaster recovery. Backups/WAL must be independent of database disks.

Capacity scales with project count. Each HA Production database has three resource
budgets and three PVCs. The planner shows a request floor and explicitly excludes
operators, monitoring, builds, existing workloads and node safety reserves.

## VPN and images

Source/configuration/tests can move now. Image layers may be multiple GB; exact
sizes and archives have not been verified. Prefer registry-to-registry transfer
from a trusted server, or verified offline archives on the home LAN. The laptop
should only send small control commands. No image binaries or credentials are in
this repo. See [image preservation](docs/IMAGES.md) before declaring them backed up.

## Continue between laptops

The three implementation steps are split into 16 dependency-checked packages in
[WORK-PACKAGES.json](docs/WORK-PACKAGES.json). Packages **1A–1F, 2A–2F and 3A–3D** are complete for offline development (16/16).
The versioned **0.3.0-offline.1** source candidate includes selected-target portal
workflows and parity/recovery evidence. Cloud creation/live deployment remain
unavailable. Follow the [clean-laptop/candidate runbook](docs/CLOUD-TEST-RUNBOOK.md)
and [feature parity/limits](docs/PORTAL-PARITY.md). Independent image copies and
real-cloud acceptance remain pending.
See [1F audit and limits](docs/CHECKPOINT-1F.md).

```sh
git status --short
git pull --ff-only origin main
python scripts/handover.py
```

Pull only while clean. Read the [two-laptop workflow](docs/TWO-LAPTOP-WORKFLOW.md)
and [cloud policy contracts](docs/CLOUD-LIFECYCLE.md). Every session must update
its checkpoint and push reviewed source before switching laptops. Credentials,
configs and image binaries stay outside Git. Resource creation remains disabled.

## Continue

Read [architecture and portability gaps](docs/ARCHITECTURE.md),
[prerequisites](docs/PREREQUISITES.md), [acceptance plan](docs/ACCEPTANCE.md) and
[checkpoint](docs/CHECKPOINT.md). The original HMLAB deployment remains managed by
its existing repository; this new repo has not changed it.
