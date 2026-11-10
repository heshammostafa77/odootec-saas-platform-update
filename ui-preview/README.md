# Projects UI preview

Phase 1 migrates only the Projects catalogue to React and TypeScript with Vite.
It reuses the current portal's CSS palette, cards and existing authenticated
GET `/api/projects`. It makes no API mutations. Open and Create New continue in
the existing portal; branch screens and lifecycle behavior are unchanged.

The separately installed `platform-ui-preview` Helm release serves only
`https://portal.cloud.odootec.com/ui-preview/`. No existing portal release upgrade
is needed. Sign in through the current portal in the same browser, then open or
refresh the preview. The GitHub sign-in link opens the existing login flow in a
new tab; returning focus refreshes the catalogue. Anonymous visitors see sign-in,
not project data. API authorization remains owned by the existing backend.

## Local development (Node 24; macOS or Windows)

```sh
cd ui-preview
npm ci --ignore-scripts
npm run dev
# http://127.0.0.1:5173/ui-preview/?demo=1
npm run package
npm run serve
# http://127.0.0.1:4174/ui-preview/
```

`?demo=1` uses synthetic fixtures only in the Vite development server. Production
builds exclude those fixtures. A standalone local production server has no API
proxy, so sign-in/data require the same-origin HMLAB deployment.

`npm run package` typechecks, tests, builds and creates ignored compressed static
assets under chart/runtime. Keep package-lock.json committed. Never commit
node_modules, generated assets, browser sessions or credentials. The separate
chart has no RBAC, mounted service-account token, Secrets or persistent storage;
its only ingress is Envoy on port 8080 and it has no egress. Static packaging is
bounded to 220 KiB. Its image defaults to the existing cached Node 24 Alpine.

## Intentional deployment

Read root AGENTS.md first; verify context, Helm revisions and capacity. Run root
scripts/check.sh and preview npm run package, then helm lint ui-preview/chart.
Package the preview chart and install **only** release platform-ui-preview in
hmlab-platform using the explicit existing admin kubeconfig on k8s-cp01. Preserve
all platform-setup values and resources. Host/Gateway/namespace are chart values.
Rollback/remove this preview release independently; no Odoo data is involved.

Before migrating the next screen, review the Projects preview with the user.
Create Project is the suggested next screen; retain backend capacity, ownership,
subscription, backup and rollback gates. No cloud resources are authorized.
