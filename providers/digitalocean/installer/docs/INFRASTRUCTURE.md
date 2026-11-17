# Infrastructure setup (offline preparation)

> This document describes the earlier offline preview/design. For the separately
> prepared pilot executor and its current restrictions, read [LIVE-DEPLOYMENT.md](LIVE-DEPLOYMENT.md)
> and [CHECKPOINT-4.md](CHECKPOINT-4.md). No execution is authorized yet.


No DigitalOcean resources have been created. Current user instruction is to build
and test scripts only. There is no apply/destroy command in these tools.

## Commands

```sh
python scripts/infrastructure.py configure --output deployments/infrastructure.json
python scripts/infrastructure.py plan --config deployments/infrastructure.json
python scripts/infrastructure.py render --config deployments/infrastructure.json --output build/infrastructure-v1
python scripts/infrastructure.py review-plan --plan state/review.tfplan.json
```

The wizard asks for cluster name, region, exact DOKS version, worker size/count,
private VPC range, management API allowlist, registry ownership/tier and Spaces
bucket ownership/region. Configuration stores no credentials. The example version,
region, worker slug, bucket names and documentation-range management IP are NOT
account-validated choices; replace them after checking the provider catalog.
Never use the example management IP for a real cluster.

Rendering writes main.tf.json plus an intent report and SHA256. It does not run
Terraform, doctl, cloud APIs, helm install or kubectl apply. Refuses to overwrite
an existing output directory, protecting state/configuration from silent resets.

## Declared infrastructure

- A private VPC and a DOKS cluster with HA control plane, at least three workers,
  fixed node count, API firewall allowlist, surge upgrades and exact version slug.
- Optional private registry, or reference an existing external registry.
- Optional private versioned DigitalOcean Spaces bucket for FUTURE cloud backups. Old object
  versions expire after 30 days and incomplete uploads after 7, so retention still frees storage;
  or reference an existing external bucket. No existing Odoo data is being copied.
- Terraform prevent_destroy on managed resources, no bucket force_destroy and no
  cluster cascading destruction. No automatic version upgrades/downgrades.

The DigitalOcean provider is pinned to 2.107.0, checked against its official
2026-11-04 release. Terraform requires >=1.6,<2. A data-source precondition checks
that the chosen DOKS slug is actually offered when a future Terraform plan runs.
No provider download/schema validation/account plan ran here: Terraform is not
installed on this laptop. JSON generation/unit checks are not Terraform validation.

## Credentials and state

The provider reads DIGITALOCEAN_TOKEN and, for Spaces creation, SPACES_ACCESS_KEY_ID
and SPACES_SECRET_ACCESS_KEY from the operator environment. Never put these in
JSON, tfvars, shell history or Git. Provision keys through a trusted flow.

Terraform's DOKS resource can store kubeconfig credentials in STATE even when
outputs omit them. Select an encrypted, access-controlled, off-lab state backend
and backup/locking strategy before provisioning. Sensitive output flags alone do
not encrypt state. Generated state/plans and .terraform caches are ignored and
blocked by the publication guard. Do not commit Terraform plan JSON.

## Future execution and repeat runs

After future authorization to create resources, verify account, regions, version,
size availability, quotas, CIDR overlap, current prices and capacity. Initialize
Terraform with the reviewed provider lock/state backend; run validate and a saved
plan. Review its JSON locally with review-plan. The review refuses deletion,
replacement, unknown resource types, downgrade, non-HA/too-small worker profiles
and public/destructive backup buckets, and does not print before/after/state
values. This is a policy check, not permission to apply or full safety validation.

Use the same state and module addresses for updates. Existing VPCs/clusters need
reviewed import to that state; names alone never authorize adopting or replacing
resources. External registry/bucket modes do not declare their creation. Quotas,
major upgrades, node-pool changes and recovery need separate reviewed plans.
Never remove prevent_destroy or enable cascade deletion merely to make a plan pass.

Platform installation is a separate stage after infrastructure is provisioned.
No Kubernetes provider is mixed into the Terraform cluster module; obtain fresh
kubeconfig access through the supported doctl flow and use the explicit target
context. Do not print/export kubeconfig in Terraform outputs or reuse lab admin.conf.

References reviewed 2026-11-09:
- https://github.com/digitalocean/terraform-provider-digitalocean/releases/tag/v2.107.0
- https://registry.terraform.io/providers/digitalocean/digitalocean/latest/docs/resources/kubernetes_cluster
- https://registry.terraform.io/providers/digitalocean/digitalocean/latest/docs/resources/spaces_bucket
- https://registry.terraform.io/providers/digitalocean/digitalocean/latest/docs/resources/container_registry
