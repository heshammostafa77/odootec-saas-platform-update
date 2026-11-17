# DigitalOcean installer

Creates and prepares a DigitalOcean Kubernetes (DOKS) environment for the OdooTec platform,
then installs the **same portal as HMLAB** from this repository with Helm.

**Status:** prepared and tested offline. No DigitalOcean resource exists. Every billable or
outward-facing step needs the user's explicit approval and an exact, one-hour grant.

## What the installer does

| Stage | Command (`scripts/deploy.py`) | What it does |
|---|---|---|
| Bundle | `prepare`, `review` | Local, immutable bundle: infrastructure, configuration, policies, bootstrap plan and the hashes of the execution code. No service calls. |
| Grant | `authorize --phase …` | Interactive, exact-hash confirmation for one phase, valid one hour. Runs nothing. |
| Infrastructure | `terraform-plan`, `terraform-apply` | VPC, HA DOKS cluster with a fixed pool of 3+ workers, private registry, private versioned Spaces bucket (old versions expire after 30 days). Saved plan, reviewed (`scripts/infrastructure.py review-plan`), then applied. |
| Bootstrap | `bootstrap` | Namespaces (platform, projects, Store, transfer), CSI storage class, CRDs, network policies, cert-manager, monitoring, CloudNativePG + Barman, Envoy Gateway, TLS, gateway, DNS check, platform database (2–3 instances) and Store database (2 instances), both with WAL and daily backups to Spaces. Create/update only, resumable, with receipts. |
| Credentials | `credentials` | Fresh Secret values generated or entered without echo, or local TLS/CA/host-key files, for the portal, Store and SFTP gateway. Never stored in Git or the bundle. |
| Platform | `portal-plan`, `portal-install` | Renders the Shell assets, portal (`apps/portal`, with `environments/digitalocean/values-digitalocean.yaml`), Store (`apps/store`), SFTP gateway (`apps/sftp-gateway`) and React UI (`apps/ui`) with installation values, records the git revision and a digest. After a grant for that digest, re-renders, checks nothing changed, and runs `helm upgrade --install --atomic` for each. |

The portal's cloud behaviour is a set of chart settings, not a separate code copy
([docs/PORTAL-PROVIDERS.md](../../../docs/PORTAL-PROVIDERS.md)): CSI storage and node-capacity
admission, Production database HA with synchronous replication, build backups in the bucket,
least-privilege guards. `scripts/portal_config.py` compiles those settings from the
installation configuration and `examples/portal.policy.json`.

## Before a real install

You provide, outside Git and outside chat:

- A DigitalOcean account and a scoped API token in `DIGITALOCEAN_TOKEN`, Spaces keys in
  `SPACES_ACCESS_KEY_ID` / `SPACES_SECRET_ACCESS_KEY`, and a Terraform remote-state workspace.
- `doctl`, Terraform 1.13+, Helm 4.3.1 and kubectl on the management machine.
- Region, domain and DNS plan (Cloudflare DNS-01 or an existing wildcard certificate).
- A GitHub App installation for the portal, SMTP relay settings, and the Odoo images copied
  into the new registry (`python scripts/platform.py image-plan`).
- The React UI packaged from a clean checkout: `npm run package` in `apps/ui`.

Then follow [docs/LIVE-DEPLOYMENT.md](docs/LIVE-DEPLOYMENT.md), one approved stage at a time.

## Checks

```sh
python scripts/check.py      # installer unit tests + Helm render of the shared portal
sh ../../../scripts/check.sh # whole repository, including the portal's own tests
```

Configuration files under `deployments/` and state under `state/` are private and ignored.
Commit only the sanitized examples.

## History

Until 2026-11-17 the installer carried a frozen copy of the old `hmlab-odoo-platform` portal
(`vendor/hmlab` at `4422beb`), text patches (`overlays/`), a separate cloud runtime
(`runtime/`, `workers/`) and a pilot activation path. They fell months behind the live
portal and were retired in phase 7 of [PORTAL-PROVIDERS.md](../../../docs/PORTAL-PROVIDERS.md).
The `docs/CHECKPOINT-*.md` files describe that earlier design and are kept as history.
