# HMLAB infrastructure report sources

`../hmlab-infrastructure.pdf` is built from these files:

| File | Content |
| --- | --- |
| `01-overview.dot` | Figure 1: nodes, namespaces, components and external services |
| `02-communication.dot` | Figure 2: communication map (edge IDs match Table 1 in `report.html`) |
| `03-flow-portal-environment.dot` | Figure 3: opening a project environment and Connect sign-in |
| `04-flow-push-build.dot` | Figure 4: GitHub push → build Job → rollout |
| `05-flow-saas-lifecycle.dot` | Figure 5: managed SaaS order, provisioning, backups, Kit updates, retirement |
| `06-flow-tenant-browser.dot` | Figure 6: browser traffic to `<tenant>.dev.odootec.com` |
| `report.html` | Report text and tables; references the rendered `*.svg` files |
| `build.mjs` | Renders `*.dot` → `*.svg` (Graphviz WASM) and prints `report.html` to PDF (headless Chromium) |

The facts come from a read-only snapshot taken on 2026-11-18 (`kubectl get`/`describe`, `helm list`)
and from the repository documentation. Tenant names, customer details and Secret contents are left out.

## Rebuild

The tools are not project dependencies. Install them outside Git:

```sh
npm install --prefix ~/.cache/hmlab-report @viz-js/viz@3.11.0 playwright-core@1.49.1
REPORT_TOOLS=~/.cache/hmlab-report CHROMIUM_PATH=/path/to/chromium node docs/reports/hmlab-infrastructure/build.mjs
```

The diagrams use Helvetica metrics. Make sure Helvetica, Arial or Liberation Sans is installed,
or set an alias in fontconfig, so the labels fit their boxes.
