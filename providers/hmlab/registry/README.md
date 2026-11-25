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

### Odoo 10 Enterprise (OdooTec projects only)

`images/odoo-enterprise/compose.py` builds Odoo 10 without Docker: it copies the official
`docker.io/library/odoo:10.0` linux/amd64 image (`@sha256:7bbade53c6b0…`, built 2019-10-17: Debian
jessie, Python 2.7, Odoo 10.0 nightly 20190816) into the private registry unchanged and adds the
Enterprise and design-themes layers (owner `odoo` 105:109), a config layer (`odoo.conf` and the N3
`entrypoint.sh` from `images/odoo-enterprise/odoo10/`) and, for `odoo-platform`, the Python 2 module
`images/odoo-enterprise/odoo10/hmlab_shared_state`.

**Security:** the base gets no security updates (jessie ended in 2020, Odoo 10 support in 2021), so
these images are for OdooTec's own projects only, never customer, trial, Store or Demos instances.

Odoo 10 differences, and how the portal handles them (`apps/portal/chart/app/odoo-runtime.mjs` maps a
project's `odooVersion` to its runtime):

- Odoo 10 refuses an `--addons-path` folder without modules, so add `/mnt/extra-addons` only when the
  repository has addons; the image's default path is Enterprise, themes and the Community addons.
- Install the module with `-i web_enterprise,hmlab_shared_state` and run Odoo with
  `--load=base,web,hmlab_shared_state` and the usual `HMLAB_SESSION_DSN` / `HMLAB_CONNECT_*` variables.
- To move attachments into PostgreSQL call `env["ir.attachment"]._hmlab_move_to_database()`:
  Odoo 10's `force_storage()` skips field attachments (country flags, partner images). The module
  does this when installed.
- The administrator is `base.user_root` (id 1); there is no `base.user_admin`, no `raw` field and no
  Python 3 in the image. Builds run `build-runner-10.py` and imports run `import-worker-10.py` (validate,
  connect) with Python 2.7; Odoo 10's `pg_dump` (11) cannot dump PostgreSQL 18, so the import's dump and
  ZIP are made by `import-worker.py`'s publish step in the PostgreSQL image.
- The image runs as `odoo` 105:109 (pod hardening pins it per version), and its command line has
  `--no-xmlrpc`/`--xmlrpc-interface` instead of `--no-http`/`--http-interface`, no `--test-tags` (checks
  install and upgrade without running repository tests and say so) and no `--with-demo`.
- A repository without addons gets a non-installable `hmlab_addons_placeholder` in `/work/addons`, so the
  deployment's `/mnt/project-addons` stays a valid addons folder.
- Staging copies and checks are neutralized with SQL (crons, mail servers, payment acquirers), because
  Odoo 10 has no `neutralize_database`. SaaS packages, managed restores and trials are not available.
- The release must set `accounts` (portal: `odooReleases[].accounts`); it is then offered only to the
  platform owner for repositories on those accounts, never to project creators, trials, SaaS packages,
  the Store or Demos.
- Sessions: this Odoo 10 build keeps an HMAC `session_token`, not the password. Connect passes the
  ticket through `check_credentials` (accepted only on the `/hmlab/connect` POST from the portal
  origin, consumed once in `hmlab_connect_ticket`).

`images/odoo-enterprise/odoo10/tests/run.sh` repeats the isolated test (PostgreSQL 18 with SCRAM,
non-root `restricted` Pods): installation, attachments in the database, password and Connect
sessions in PostgreSQL, replay/origin/signature/expiry/database refusals, a ticket refused as a
password on the login form and XML-RPC, and sessions and attachments surviving a server restart.

These image builds do not change existing Odoo projects or add Enterprise choices to Create Project. Portal integration and compatibility checks for its shared sessions/attachments modules are required before enabling each new Enterprise version there. Enterprise use requires the customer's appropriate Odoo license.

### Updating the platform module (`hmlab_shared_state`)

`images/odoo-enterprise/module_layer.py` appends one deterministic layer holding the module at
`/opt/hmlab/addons/hmlab_shared_state` to a digest-pinned `odoo-platform` image, without Docker; everything
else stays byte-identical (label `io.hmlab.platform-module.base` records the previous digest). Odoo 20
(Community and Enterprise) takes `apps/portal/chart/modules/hmlab_shared_state`, 18 and 19 take
`hmlab_shared_state_legacy`, and 10 takes `images/odoo-enterprise/odoo10/hmlab_shared_state`.
`images/odoo-enterprise/tests/connect-as/run.sh name=image ...` tests the result in a throwaway namespace
(`hmlab-connect-as-test`, restricted, with a copy of `hmlab-registry-pull`; delete it afterwards). Then pin
the new digests in `environments/hmlab/values-hmlab-platform-modules.yaml` (a values change that needs the
owner's approval to deploy).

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
