# DigitalOcean deployment workflow — repository preparation

Current authorization: **prepare source/tests only, then wait for the user's decision
to start DigitalOcean services.** No account inspection, Terraform plan/apply,
Kubernetes connection, Secret upload, pilot activation, DNS change or image copy
was executed. Source version: **0.4.1-envoy-preparation.1**. HMLAB stays unchanged.
This supersedes the Task 3 statement that no native adapters/entry point exist.
Their implementation is now present; real-provider acceptance is still pending.

## What is prepared

| Command/stage | Effect when deliberately run later |
| --- | --- |
| `prepare` | Local immutable bundle, 17-step bootstrap, target settings/Secret references and execution-source hashes; no service calls |
| `review` | Local metadata summary; no authorization or service calls |
| `authorize` | Interactive exact-hash, account/phase/cluster-bound private grant, valid one hour; does not execute the stage |
| `terraform-plan` | Verify the exact provider token's account and existing remote-state workspace, then create a protected saved plan |
| `terraform-apply` | Apply only the separately authorized exact saved plan, with state locking; no implicit plan, destroy or replacement |
| `bootstrap` | Verify DOKS account/name/region/version/endpoint/context/cluster UID; dry-run then create/update owned resources, persist receipts and wait for real readiness |
| `credentials` | No-echo fresh inputs or local TLS/CA file paths; preserve matching owned Secret UIDs/versions and replicate exact required keys |
| `portal-plan` | Offline: render the shared portal charts (`apps/portal/terminal-chart`, `apps/portal/chart`, `apps/ui/chart`) with the DigitalOcean profile and installation values; record the git revision and a digest |
| `portal-install` | After a `portal` grant for that digest and a completed bound bootstrap: re-render, refuse any difference, then `helm upgrade --install --atomic` the three releases |

The portal is the same Helm chart HMLAB runs (docs/PORTAL-PROVIDERS.md); the installer's
former portal copy, cloud runtime and pilot activation were retired on 2026-11-17. No generic
`--enable-live=true` or simulated success receipt authorizes a real operation.
Grant files are operator confirmation records, not cryptographic signatures or
substitutes for Kubernetes/provider permissions. Never create them during this
preparation phase. Commands that mutate check the exact grant before execution;
Kubernetes writes recheck it during the operation as well.

## Prepare on either laptop now (local files only)

Use the installer clone, Python 3.13 recommended, Node 24+, Helm 4.3.1 and OpenSSL
on PATH. Windows also needs Git for Windows/Git Bash for frozen shell tests. Follow
the venv commands in CLOUD-TEST-RUNBOOK.md. Terraform 1.13.5 and a compatible kubectl
are needed only for future execution; Kubernetes 1.36 is the current locked profile.

```sh
git status --short
git pull --ff-only origin main
python scripts/handover.py
python scripts/check.py
python scripts/deploy.py --help
```

When choosing configuration, use the existing configure wizards and ignored
`deployments/` files. Copy installer.policy.json, portal.policy.json and the new
deployment.policy.json examples there and edit non-secret settings. Do not commit
real configuration, authorization, journals, state, images or credential files.

Required decisions before future execution:

- Account UUID, budget/cost review, region, exact offered 1.36 DOKS patch and worker
  pool. These are not account-validated by example files.
- A separate pilot base domain, for example `do.cloud.odootec.com`; never repoint
  existing HMLAB `cloud.odootec.com`. New cloud GitHub App/installation/credentials.
- Dedicated installation-owned Delete/WFFC expandable CSI class, e.g.
  `odoo-platform-csi`. Provider default `do-block-storage` is never adopted/changed.
- Consistent registry/bucket names and regions across infrastructure/platform files;
  independently verified destination Odoo/worker images and real proxy/portal digests.
  Zero-digest placeholders are rejected before authorization/execution.
- Prometheus origin naming an actual rendered service/port, reviewed DNS/API/HTTPS/
  webhook network ranges and public certificate trust. Documentation CIDRs and
  staging ACME chains cannot authorize live execution.
- Explicit review of namespace Secrets/exec/Job rights and `nodes/proxy` telemetry
  read access. Kubernetes RBAC cannot enforce installation labels; nodes/proxy is
  sensitive kubelet access. Use a dedicated pilot cluster/namespaces and trusted
  administrator account. This is not multi-customer authorization isolation.

Then render locally using a checksum-verified dependency cache:

```sh
python scripts/deploy.py prepare --infrastructure deployments/infrastructure.json --config deployments/platform.json --installer-policy deployments/installer.policy.json --portal-policy deployments/portal.policy.json --deployment-policy deployments/deployment.policy.json --cache .local/dependencies --output build/deployment-review-v1
python scripts/deploy.py review --bundle build/deployment-review-v1
```

These commands cannot create services. The bundle binds its complete content and
critical execution-source hashes; changed source/settings require a new bundle and
new phase grants. Keep each reviewed output separate. The prepared example policies
leave cost/image/network/permission review false. Do not change these acknowledgments
until the corresponding real reviews and image verification have occurred.

## Future infrastructure execution — wait for the start decision

The optional automatic path uses an **existing HCP Terraform workspace in local
execution mode** for encrypted off-lab remote state/locking. It does not create a
workspace/account. Configure its organization/workspace in deployment.policy.json.
Alternatively, create the reviewed fresh DOKS infrastructure manually later and
start at bootstrap; the account/cluster/context checks remain mandatory.

For Terraform later, supply DIGITALOCEAN_TOKEN, relevant Spaces provider keys and
TF_TOKEN_app_terraform_io through a credential manager/no-echo local environment.
Never put values in command arguments, tfvars, logs or chat. Account verification
uses the same DIGITALOCEAN_TOKEN as the provider, not a different cached doctl login.
HCP workspace verification uses the same environment token as Terraform. Runtime
CLI debug/injected-argument environment settings are stripped, and raw provider
output is suppressed. Saved plans/state may contain credentials; keep them private.
POSIX files use mode 0600; protect the state directory with appropriate Windows ACLs.

The following are future commands, **not instructions to run in this session**:

```sh
python scripts/deploy.py authorize --bundle build/deployment-review-v1 --phase terraform-plan --output state/plan-grant.json
python scripts/deploy.py terraform-plan --bundle build/deployment-review-v1 --authorization state/plan-grant.json --state state/terraform
python scripts/deploy.py authorize --bundle build/deployment-review-v1 --phase terraform-apply --state state/terraform --output state/apply-grant.json
python scripts/deploy.py terraform-apply --bundle build/deployment-review-v1 --authorization state/apply-grant.json --state state/terraform
```

Review the exact saved-plan SHA/action report before apply authorization. The module
has prevent_destroy, no bucket force deletion or cluster cascading destruction;
policy rejects deletion/replacement/unrecognized resource types. An uncertain apply
is marked before invocation and cannot be automatically replayed. Inspect remote
state privately and make a fresh reviewed plan after resolving its outcome. Never
remove protection or erase state merely to make a plan pass. Infrastructure config
migrations/upgrades require a separate reviewed working-directory change preserving
the same remote state/module addresses; no implicit import/adoption exists.

## Future bootstrap and credentials

Obtain fresh DOKS kubeconfig through the supported provider flow. The executor
checks the exact context endpoint with TLS verification before starting a
loopback-only kubectl proxy. The proxy is stopped on exit; no credentials are
placed on argv or exposed through an externally listening proxy. Raw API deletion
is unavailable to the installer. Discovery honors scope and pagination.

In the following commands, replace TARGET_ENDPOINT, CLUSTER_ID and CLUSTER_UID with
verified values. The UID is kube-system's original UID, not the DOKS cluster ID.
The API endpoint must belong to that exact cluster on the selected account.

```sh
python scripts/deploy.py authorize --bundle build/deployment-review-v1 --phase bootstrap --cluster-uid CLUSTER_UID --output state/bootstrap-grant.json
python scripts/deploy.py bootstrap --bundle build/deployment-review-v1 --authorization state/bootstrap-grant.json --endpoint TARGET_ENDPOINT --cluster-id CLUSTER_ID --cluster-uid CLUSTER_UID --journal state/bootstrap.json
```

One invocation advances until it must wait; rerun with the same grant/journal after
inspecting the reported state. Namespaces/owned WFFC class precede controllers,
Secrets, TLS/Gateway/DNS, the database and portal. No label-only adoption occurs.
Server-side dry-run precedes writes; UID/resourceVersion and durable operation
annotations handle lost responses. Controller defaults outside managed fields do
not count as drift. Foreign/replaced/changed managed fields stop. The initial
reservation ConfigMap's runtime data is never overwritten on repeat runs.

At the owned Secret-reference gate, authorize credentials separately, then invoke
for each referenced kind (bootstrap/connect/monitoring/alertmanager/github/backup/
registry, DNS if configured, and the Store and SFTP gateway kinds below). Generated keys
stay in Kubernetes and never print:

```sh
python scripts/deploy.py authorize --bundle build/deployment-review-v1 --phase credentials --cluster-uid CLUSTER_UID --output state/credential-grant.json
python scripts/deploy.py credentials --bundle build/deployment-review-v1 --authorization state/credential-grant.json --endpoint TARGET_ENDPOINT --cluster-id CLUSTER_ID --cluster-uid CLUSTER_UID --journal state/bootstrap.json --credential-journal state/credentials.json --kind backup
```

For existing TLS use `--kind tls --cert-file PRIVATE_LOCAL_CERT_PATH --key-file
PRIVATE_LOCAL_KEY_PATH`; only file paths go on argv. For custom backup trust use
`--kind backup-ca --ca-file LOCAL_PUBLIC_CA_PATH`; bytes must match the policy hash.
Standard inputs use a real no-echo terminal and have no argv/stdin value fallback.
Existing credentials are preserved by identity/version; rotation is separate.

Store and SFTP gateway credentials:

| Kind | Input | Namespaces |
|---|---|---|
| `store-tenant`, `saas-report`, `managed-saas`, `sftp-token`, `store-mfa` | generated, never shown | Store and/or platform, transfer |
| `store-smtp` | typed without echo: `SMTP_URL` (`smtp://` or `smtps://`) and `STORE_MAIL_FROM` | Store |
| `sftp-host-key` | `--key-file`: an OpenSSH Ed25519 private key | transfer |
| `sftp-tls` | `--cert-file`, `--key-file`: the gateway's internal API certificate | transfer |
| `sftp-ca` | `--ca-file`: the CA that signed `sftp-tls`, trusted by the portal | platform |

Create the gateway files on the management machine and keep them private:

```sh
ssh-keygen -t ed25519 -N '' -C sftp-host -f state/sftp/host
ssh-keygen -lf state/sftp/host.pub          # SHA256 fingerprint for the portal values below
openssl req -x509 -newkey ed25519 -nodes -days 3650 -subj /CN=sftp-ca -keyout state/sftp/ca.key -out state/sftp/ca.crt
openssl req -newkey ed25519 -nodes -subj /CN=INSTALLATION-sftp -keyout state/sftp/tls.key -out state/sftp/tls.csr
openssl x509 -req -in state/sftp/tls.csr -CA state/sftp/ca.crt -CAkey state/sftp/ca.key -days 825 \
  -extfile <(printf 'subjectAltName=DNS:INSTALLATION-sftp.TRANSFER_NAMESPACE.svc') -out state/sftp/tls.crt
```

Replace `INSTALLATION` and `TRANSFER_NAMESPACE` with the configured values.

DNS-01 certificate issuance uses the selected cert-manager/Cloudflare references.
**A/AAAA routing records are not automatically changed by this executor.** At the
DNS wait, explicitly create/verify the new pilot wildcard/portal records against the
Gateway address through the chosen DNS administration flow; use DNS-only records
for this initial direct-Gateway profile. Do not modify HMLAB records. Native runtime
checks DNS/Gateway/TLS coverage when creating projects; the shared wildcard stays.

Readiness checks CRD/controller generations, certificate SAN/expiry, Gateway address,
DNS match, every configured CNPG instance Ready on its own worker, and Secret
references. They are readiness probes, not restore/failover certification.
A timed-out run stays paused until an explicit `--resume-timeout` with a fresh
matching grant. Eligible completed-run updates use `--new-attempt`; database/image/
bootstrap/storage, CRD and other protected migrations are refused.

## Portal install

After the bootstrap completed, package the React UI from a clean checkout
(`npm run package` in `apps/ui`), then render and review the portal plan offline. An optional
private values file (never committed) can add values such as `github.ownerId`:

```sh
python scripts/deploy.py portal-plan --bundle build/deployment-review-v1 --output state/portal-plan [--values state/portal.private.yaml]
python scripts/deploy.py authorize --bundle build/deployment-review-v1 --phase portal --cluster-uid CLUSTER_UID --portal-plan state/portal-plan --output state/portal-grant.json
python scripts/deploy.py portal-install --bundle build/deployment-review-v1 --authorization state/portal-grant.json --endpoint TARGET_ENDPOINT --cluster-id CLUSTER_ID --cluster-uid CLUSTER_UID --journal state/bootstrap.json --portal-plan state/portal-plan [--values state/portal.private.yaml]
```

The plan holds five releases: Shell assets, portal, Store (`odootec-store` in the Store
namespace, using the bootstrap's `odootec-store-db`), SFTP gateway (its own DigitalOcean load
balancer on port 2222, open only to `sftpSourceCIDRs` from the deployment policy, about $12 a
month) and React UI. The portal's private values file must set the gateway's host key
fingerprint (from `ssh-keygen -lf`):

```yaml
github:
  provisioning:
    backups:
      sftp:
        hostFingerprint: SHA256:...
```

Review `state/portal-plan/*.yaml` (the exact manifests) and `*.values.json` first. The install
refuses if the git revision, the DigitalOcean profile, the private values file or any rendered
manifest changed since the plan, if the bootstrap journal is incomplete or bound to another
bundle or cluster, or if the cluster identity does not match. It installs the Shell assets, the
portal, Store, SFTP gateway and React UI in that order, each with `--atomic --wait`. Later portal updates follow
the HMLAB workflow: merge to `main`, then a new plan, grant and install.

## State, interruption and acceptance

Use one deployment operator at a time. The local bootstrap journal has an OS lock,
not a distributed deployment lease. API CAS/receipts fail closed on competing or
stale attempts. Before switching laptops, securely preserve the exact private
bundle/grants/journals outside Git and close the proxy/process; do not copy an
active journal to run concurrent installers. Terraform's remote state is separate
from these metadata journals. Losing a journal requires an explicit recovery/import
review, never an automatic label-based adoption or empty reset. Runtime project
coordination uses the cluster reservation journal and Pod/container identity.

Run ACCEPTANCE.md on new disposable `pilot-` projects after the user starts services:
GitHub delivery/builds, selected images, staging copy/neutralization, code-only PRD
promotion, Connect/shell/WebSockets, monitoring, sessions/attachment bytes across
replacement, full backup/isolated restore and upgrade rollback. Test failover and
partition/fencing, measure RTO/RPO and review telemetry/NetworkPolicy behavior on
actual DOKS. Historical mail/log collection and metric availability require that
live verification; adapter routing tests do not prove populated dashboards.

No fake observation or successful readiness screen permits removing these gates.
Production use, broad tenant access and existing-data migration remain outside
this preparation. No old databases, attachment/session bytes or backup archives
were exported or copied. Independent image publication/pull tests are still needed.

## Source/test evidence

Local tests exercise the real HTTP transport against a loopback API, lost responses,
no-op/update/drift/timeout, Secret recovery and saved-plan execution with mocked
provider/tool responses. Native HTTPS/S3/WebSocket tests use a self-signed loopback
server and synthetic bytes. Actual cached locked render validated 17 steps / 270
bootstrap objects plus 34 pilot objects (304 schema validations); the largest
ConfigMap was 641,427 bytes at that checkpoint, below the 1 MiB data limit. Final
source sizes may differ slightly; run the recorded checks again before activation.
UI/addon/compressed-terminal bytes and the full frozen baseline remain preserved.
No real provider plan/apply, API write, DNS operation, image copy, PostgreSQL test or
production acceptance ran. See CHECKPOINT-4.md for final regression counts.

Implementation references: [kubectl proxy](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_proxy/),
[Terraform saved plans](https://developer.hashicorp.com/terraform/cli/commands/plan),
[saved-plan apply](https://developer.hashicorp.com/terraform/cli/commands/apply).
