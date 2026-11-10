# Prerequisites and wizard inputs

The future target is DOKS; it has not been provisioned. Infrastructure configuration
and offline Terraform rendering are available in INFRASTRUCTURE.md. No cloud
resources are created by these tools. Never use the HMLAB context for cloud tests.

## Management laptop

- Python 3.13 recommended, kubectl compatible with the cluster, locked Helm 4.3.1, authorized kubeconfig
  and network/API access. Node 24+ is needed for regression checks. kubeadm is not
  required for using an existing managed cluster.
- Credentials obtained via the provider's supported flow (doctl is optional).
  Store them outside Git. Every kubectl/Helm call names the saved context.

## Cluster and provider

- At least 3 Ready, schedulable, non-pressured worker nodes, with CPU/memory sized
  for the expected number of projects and all PostgreSQL replicas, operators,
  monitoring, build/restore scratch and reserve. The floor estimate is not final
  admission. Check existing reservations and actual headroom per placement.
- Current Enterprise images have been validated only for linux/amd64. Mixed/ARM
  worker placement needs matching images or explicit selectors and verification.
- Dynamic CSI StorageClass and actual PVC provisioning/expansion/attachment tests.
  DOKS block storage uses ReadWriteOnce; each PostgreSQL instance has its own PVC.
  Confirm quotas, disk size/IOPS, reclaim policy, allowed topology and capacity.
- Cloud LoadBalancer permissions/quota; Gateway API plus compatible Envoy version.
  Required labels/selectors must agree with project network policies.
- Compatible CNPG operator, Barman plugin, cert-manager and Prometheus/logging.
  Inventory existing resources first. Never blindly reinstall shared components.
- Initial install rights for namespaces, CRDs and operator RBAC. Runtime portal
  permissions should be scoped separately from the bootstrap administrator.

## User-owned external prerequisites

- Base domain, portal hostname, DNS mode and certificate notification email.
  Wildcard TLS needs a supported DNS-01 flow; manual DNS mode still requires a
  suitable wildcard certificate and records. Discover the actual LB endpoint.
- A dedicated GitHub App/installation for an independent portal is recommended.
  Configure OAuth callbacks and webhook for the new portal. Reusing the old App
  without routing design can send webhooks to the wrong deployment. Do not modify
  the existing lab App just to create a new cluster. App setup/secret bootstrap
  and installation discovery are pending, not silently automated here.
- Existing private destination registry, push credentials and namespaced pull
  Secret references. Keep Enterprise image/source material private and use the
  authorized source/license entitlements. The new Git repo is not an image store.
- External S3-compatible backup endpoint, bucket, region, TLS trust and credential
  Secret reference. Separate failure domain where possible; retention and restore
  tests are required. Existing RustFS IP/CA is not copied to the cloud profile.
- DNS, registry, backup, bootstrap, GitHub App and Connect secrets provided through
  a trusted bootstrap/secret-manager flow. Wizard files hold names only. Actual
  credential prompting/provisioning remains a later implementation stage.
- DNS/API/registry/object-store network reachability and egress policy. Standard
  NetworkPolicy does not automatically implement arbitrary DNS-name allowlists.

## Repeat runs

Inspect target identity, Helm releases, versions, resource ownership and data
state. Classify fresh install, supported update, unchanged or blocked drift.
Render/diff planned changes without exposing Secret values. Preserve GitHub
identity, signing material, database/PVC state and backup configuration. Serialize
updates and run backups/readiness/rollback gates. Never interpret a missing Helm
release as proof that an operator/CRD is absent. The foundation plan only inspects
and reports; it does not yet perform these updates.
