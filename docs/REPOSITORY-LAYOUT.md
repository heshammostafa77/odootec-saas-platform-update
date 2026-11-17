# Repository layout

This repository combines `hmlab-odoo-platform` (history up to `f12bd22`) and the
portable installer `odoo-kubernetes-platform` (history up to `767d0c0`). Paths were
reorganized after the import. Older commits, tags (`portal-179`, `store-41`) and
historical records such as `docs/CHECKPOINT.md` use the old paths.

| Old path (hmlab-odoo-platform) | New path |
| --- | --- |
| `chart/` (portal Helm chart with `app/`, `modules/`, `terminal/`, `templates/`) | `apps/portal/chart/` (`terminal/` is packaged by `apps/portal/terminal-chart/`) |
| `tests/` (portal Node and Python tests) | `apps/portal/tests/` |
| `ui-preview/` (React portal, its chart and environments) | `apps/ui/` |
| `store/` | `apps/store/` |
| `sftp-gateway/` | `apps/sftp-gateway/` |
| `values-hmlab*.yaml` | `environments/hmlab/` |
| `infra/hmlab/` (lab storage, databases, backups, monitoring, audit) | `providers/hmlab/manifests/` |
| `infra/registry/` | `providers/hmlab/registry/` |
| `images/`, `scripts/`, `docs/` | unchanged |
| installer repository root | `providers/digitalocean/installer/` |

Each component keeps its Helm chart next to its code because the charts embed the
code (`.Files.Get "app/…"`). The installer no longer carries a platform copy: it installs `apps/portal` and `apps/ui` with
Helm (`providers/digitalocean/installer/scripts/portal_release.py`, docs/PORTAL-PROVIDERS.md).
Its former `vendor/hmlab`, `overlays/` and `runtime/` were removed on 2026-11-17.

To read a file as it was deployed, use the old path at the tag, for example
`git show portal-179:chart/app/server.mjs`.
