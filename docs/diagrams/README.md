# Code diagrams

These diagrams of the OdooTec SaaS platform code were drawn from `main` at `024b153` (2026-11-28).
Every box and arrow names the file it comes from, in a **Sources** table under each diagram.
They describe the code and configuration, not a live cluster snapshot. For live state, follow
`HANDOVER.md` (for example `helm list -A` on `k8s-cp01`).

## Mermaid diagrams (GitHub renders them)

| # | Diagram | What it shows |
| --- | --- | --- |
| 01 | [Overall architecture](01-architecture.md) | Apps, Helm releases, namespaces, databases, registry, GitHub App, CI runners |
| 02 | [Portal backend modules](02-portal-modules.md) | `apps/portal/chart/app` imports, Python workers, Odoo addons |
| 03 | [React portal modules](03-ui-modules.md) | `apps/ui/src` screens, panels and API helpers |
| 04 | [Store modules](04-store-modules.md) | Web and worker processes, schema, provider client |
| 05 | [Demos portal and SFTP gateway](05-demos-and-sftp-modules.md) | Demos modules and lifecycle, SFTP gateway |
| 06 | [Flow: SaaS instance or demo](06-flow-provisioning.md) | Store order → portal; Demos → demo engine |
| 07 | [Flow: platform push → CI → image → deploy](07-flow-platform-ci-images.md) | `ci.yml`, `publish-images.yml`, digest rollout |
| 08 | [Flow: project push → build → rollout](08-flow-project-build.md) | The portal's Odoo.sh-style pipeline for project repositories |
| 09 | [Flow: Staging → Production promotion](09-flow-promotion.md) | Merge gates; code only, databases never copied |

## Interactive views (Archify)

Open these files in a browser. Each one is self-contained and works offline. They offer
search, focus, route tracing, light and dark themes, and image export. Click a box to see the
source files behind it.

| View | HTML | Source JSON |
| --- | --- | --- |
| Overall architecture | [interactive/architecture.html](interactive/architecture.html) | [archify/architecture.json](archify/architecture.json) |
| Managed SaaS provisioning | [interactive/saas-provisioning.html](interactive/saas-provisioning.html) | [archify/saas-provisioning.json](archify/saas-provisioning.json) |
| Project push to rollout | [interactive/project-build.html](interactive/project-build.html) | [archify/project-build.json](archify/project-build.json) |
| Platform push to deploy | [interactive/platform-ci.html](interactive/platform-ci.html) | [archify/platform-ci.json](archify/platform-ci.json) |

GitHub shows `.html` files as source, so download them or open them from a local clone.

### Regenerating the interactive views

Archify ([tt-a1i/archify](https://github.com/tt-a1i/archify), Apache-2.0) is pinned to release
**v3.3.2**, commit `a0199aab7bc1e87821c286f9b297afb8f98894ec`. It is not vendored in this
repository. Clone it outside the repository at that commit. Don't use its "read llms.txt"
agent install.

```bash
git clone --depth 1 --branch v3.3.2 https://github.com/tt-a1i/archify.git ~/tools/archify
git -C ~/tools/archify rev-parse HEAD   # must print a0199aab7bc1e87821c286f9b297afb8f98894ec
```

From the repository root (Node 18+ and Chrome or Chromium). The update check is turned off, so
the run makes no network calls:

```bash
ARCHIFY_UPDATE_CHECK_DISABLED=1 node ~/tools/archify/archify/bin/archify.mjs finalize architecture docs/diagrams/archify/architecture.json docs/diagrams/interactive/architecture.html --repo-root . --quality showcase --out-dir /tmp/archify-evidence
```

Use `sequence` for `saas-provisioning` and `project-build`, and `workflow` for `platform-ci`.
Set `ARCHIFY_CHROME=<path to chrome>` if Chrome is not found. On a Linux host without a user
namespace sandbox, also set `ARCHIFY_CHROME_NO_SANDBOX=1`.

- `finalize` checks that each cited `path:line` exists at the pinned `meta.repository.revision`. After the code moves, update that revision and the line numbers together.
- Don't commit the `*.delivery.json` and evidence files it writes. They hold local paths.

## How the module graphs were made

The arrows in 02–05 are static relative imports, listed with
[tools/import-graph.py](tools/import-graph.py):

```bash
python3 docs/diagrams/tools/import-graph.py apps/portal/chart/app
```

Two links are not static imports, and the diagrams label them:

- `server.mjs` loads `github.mjs` through a gzip loader hook.
- `builds.mjs` and the Helm templates embed the Python workers into Jobs.

## Keeping them current

When a module, release, namespace or workflow job changes, update the matching diagram and its
Sources table in the same pull request. `scripts/check.sh` does not render Mermaid, so preview
it on GitHub or with `@mermaid-js/mermaid-cli`.
