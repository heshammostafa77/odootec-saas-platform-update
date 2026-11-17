# Operation guides

Step-by-step guides with real screenshots, written as HTML and rendered to A4 PDF.

| Guide | Audience | Source | PDF |
| --- | --- | --- | --- |
| SaaS Customer Guide | Store customers (`store.dev.odootec.com`) | `saas-customer-guide.html` | `saas-customer-guide.pdf` |
| SaaS Admin Guide | Store Admin and the platform owner | `saas-admin-guide.html` | `saas-admin-guide.pdf` |
| Portal Project Guide | Project owners and developers (`portal.dev.odootec.com`) | `portal-project-guide.html` | `portal-project-guide.pdf` |

Screenshots live in `images/<guide>/` and were taken in November 2026 on the dev
environment. They show only disposable test projects and tenants
(`build-e2e-test`, *Disposable Construction restore drill*, *Disposable isolation…*,
*Disposable resource sizing*). Real customers were blurred or renamed in the
page before capture ("Sample Trading", "Example Builders", `owner@example.com`),
and account names appear as "owner". Keep it that way when replacing a screenshot.
No dialog was confirmed to take a screenshot: Approve, Suspend, Restore, Update,
Rollout, Merge and Delete forms were opened and cancelled.

## Rebuild the PDFs

`render.mjs` uses Playwright's headless Chromium:

```bash
npm install --prefix /tmp/guide-render playwright@1.48.2
npx --prefix /tmp/guide-render playwright install chromium
cd /tmp/guide-render && node /path/to/repo/docs/guides/render.mjs
```

With no arguments it renders every `*-guide.html` next to it and prints the PDF
sizes. Keep each PDF under the repository's 5 MiB file limit; screenshots are
JPEG (about 100–150 KB each). `scripts/check-repository.py` allows PDFs and
JPEG/PNG images only under `docs/guides/`.
