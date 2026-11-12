# HMLAB private image registry

The Helm chart serves `registry.dev.odootec.com` through the Envoy Gateway `https-dev` listener and wildcard certificate. The HMLAB values retain a temporary route at `registry.cloud.odootec.com` for existing clients and older rollback revisions. It stores image layers on the 50 GiB `hmlab-registry-data` claim. HMLAB uses a local PV on `k8s-w02`; the registry is persistent but single-node and is not highly available. The PV uses Retain and the chart keeps its PVC on uninstall. Arrange registry storage backups separately.

Authentication is required. `hmlab-build` can push and pull; `hmlab-pull` can only read. Credentials remain in Kubernetes Secrets, never in chart values or this repository. The `hmlab-registry-pull` image pull Secret in `hmlab-platform` and `hmlab-projects` covers both hostnames during the transition. Provision the new hostname explicitly for any additional workload namespace.

Chart upgrades use `infra/registry/values-hmlab.yaml`. The existing `hmlab-registry-auth` Secret must contain `htpasswd`, `push-htpasswd`, and `http-secret`. Cloudflare DNS is managed using the existing platform DNS integration; the chart itself does not manage DNS.

## Enterprise images

Images for Odoo 18.0, 19.0, and 20.0 include their matching Enterprise and design theme sources. Immutable tags, registry digests, source commits, archive hashes, and validation results are recorded in `artifacts/enterprise-images/`. Use the published digest references for deployments.

`images/odoo-enterprise/build.py` builds Linux amd64 images from the locally downloaded ZIP archives and a digest-pinned official Odoo base. Source archives and registry passwords are not committed here. Each version passed initialization of a disposable PostgreSQL database with `web_enterprise` and `theme_anelusia`, and a pull/source check on both Kubernetes workers.

These image builds do not change existing Odoo projects or add Enterprise choices to Create Project. Portal integration and compatibility checks for its shared sessions/attachments modules are required before enabling each new Enterprise version there. Enterprise use requires the customer's appropriate Odoo license.
