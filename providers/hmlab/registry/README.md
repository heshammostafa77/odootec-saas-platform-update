# HMLAB private image registry

The Helm chart serves `registry.dev.odootec.com` through the Envoy Gateway `https-dev` listener and wildcard certificate. It stores image layers on the 50 GiB `hmlab-registry-data` claim. HMLAB uses a local PV on `k8s-w02`; the registry is persistent but single-node and is not highly available. The PV uses Retain and the chart keeps its PVC on uninstall. Arrange registry storage backups separately.

Authentication is required. `hmlab-build` can push and pull; `hmlab-pull` can only read. Credentials remain in Kubernetes Secrets, never in chart values or this repository. The `hmlab-registry-pull` image pull Secret in `hmlab-platform` and `hmlab-projects` covers the canonical hostname. Provision it explicitly for any additional workload namespace.

Chart upgrades use `providers/hmlab/registry/values-hmlab.yaml`. The existing `hmlab-registry-auth` Secret must contain `htpasswd`, `push-htpasswd`, and `http-secret`. Cloudflare DNS is managed using the existing platform DNS integration; the chart itself does not manage DNS.

## Enterprise images

Images for Odoo 18.0, 19.0, and 20.0 include their matching Enterprise and design theme sources. Immutable tags, registry digests, source commits, archive hashes, and validation results are recorded in `artifacts/enterprise-images/`. Use the published digest references for deployments.

`images/odoo-enterprise/build.py` builds Linux amd64 images from the locally downloaded ZIP archives and a digest-pinned official Odoo base. Source archives and registry passwords are not committed here. Each version passed initialization of a disposable PostgreSQL database with `web_enterprise` and `theme_anelusia`, and a pull/source check on both Kubernetes workers.

### Refreshing Enterprise and theme sources

`images/odoo-enterprise/refresh_sources.py` updates the Enterprise and design-themes sources of a
published image without Docker (`k8s-cp01` has none). It takes the current digest-pinned
`odoo-enterprise` (Demos) or `odoo-platform` (portal and Store) image and replaces only its
`/opt/odoo/enterprise` and `/opt/odoo/themes` layers with layers made by `git archive HEAD` from
clean local checkouts on the matching `18.0`/`19.0`/`20.0` branch. The official Odoo base, the
`addons_path` layer, the platform modules and the Odoo 18 entrypoint fix stay byte-identical. The
labels `io.hmlab.enterprise.commit`, `io.hmlab.themes.commit` and `io.hmlab.sources.refreshed-from`
record the sources and the image it was made from. Layers are deterministic and owned by `odoo`
(100:101); `.git` is never included.

Keep the checkouts outside Git (on HMLAB: `/home/ubuntu/odoo_enterprise/<major>/{enterprise,design-themes}`
on `k8s-cp01`). Write the push credential from the existing `hmlab-platform/hmlab-registry-build`
Secret to a `0600` file outside the repository and delete it afterwards. Tags are
`<major>.0-ee<commit12>-th<commit12>-r<source digest12>` (`odoo-enterprise`) and
`<major>-enterprise-ee<commit12>-th<commit12>-r<source digest12>` (`odoo-platform`); deploy by digest.
Publishing changes nothing live: switching releases is a values change and a Helm upgrade that
needs the owner's approval.

These image builds do not change existing Odoo projects or add Enterprise choices to Create Project. Portal integration and compatibility checks for its shared sessions/attachments modules are required before enabling each new Enterprise version there. Enterprise use requires the customer's appropriate Odoo license.

## Rollback

The six known-good Enterprise Deployment templates are saved on `k8s-cp01`
under `/var/lib/hmlab-operations/registry-dev-rollback-mml6sg9g/`. Each patch is
named after its Deployment and checks the Deployment UID. It restores the
pod template and uses the original image digest at the current registry.

On the control plane, review the stored template against the live Deployment,
confirm that the intended revision is compatible with the current database,
and coordinate with the build and import controllers. Use the normal safety
backup and readiness checks when restoring a production deployment.

```sh
deployment=hmlab-ee20-verify-odoo
patch=/var/lib/hmlab-operations/registry-dev-rollback-mml6sg9g/$deployment.json
sudo kubectl --kubeconfig /etc/kubernetes/admin.conf -n hmlab-projects \
  patch deployment "$deployment" --type=json --patch-file "$patch" --dry-run=server
```

After reviewing the dry run, omit `--dry-run=server` to restore the template
and verify rollout status and Odoo HTTPS readiness. Historical ReplicaSets and
older Helm releases may still reference the retired registry hostname. Use a
reviewed template or chart with `registry.dev.odootec.com` for a restore.
