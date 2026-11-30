# Operation guides

Step-by-step guides with real screenshots, written as HTML and rendered to A4 PDF.

| Guide | Audience | Source | PDF |
| --- | --- | --- | --- |
| SaaS Customer Guide | Store customers (`store.dev.odootec.com`) | `saas-customer-guide.html` | `saas-customer-guide.pdf` |
| SaaS Admin Guide | Store Admin and the platform owner | `saas-admin-guide.html` | `saas-admin-guide.pdf` |
| Portal Project Guide | Project owners and developers (`portal.dev.odootec.com`) | `portal-project-guide.html` | `portal-project-guide.pdf` |
| Demos Guide | Consultants and Demos administrators (`portal.demos.dev.odootec.com`) | `demos-guide.html` | `demos-guide.pdf` |
| Billing Guide | Store administrators: SaaS prices (Pricing tab) and the price calculator | `billing-guide.html` | `billing-guide.pdf` |

Screenshots live in `images/<guide>/` and were taken in November 2026 on the dev
environment. They show only disposable test projects and tenants
(`build-e2e-test`, *Disposable Construction restore drill*, *Disposable isolation…*,
*Disposable resource sizing*). Real customers were blurred or renamed in the
page before capture ("Sample Trading", "Example Builders", `owner@example.com`),
and account names appear as "owner". Keep it that way when replacing a screenshot.
No dialog was confirmed to take a screenshot: Approve, Suspend, Restore, Update,
Rollout, Merge and Delete forms were opened and cancelled.

Screens that need a state no test tenant has (licence warnings, the customer Profile and
sign-in-code setup, recovery codes and the code step at sign-in) were captured from the Store
UI built locally with fictional API data ("Nile Foods", "Delta Builders", an example setup key
and example recovery codes). Their captions say "fictional data". No sign-in code was turned on
or off, and no invitation was sent, to take a screenshot.

The Demos Guide screenshots, the portal Project creators, notification and GitHub-access screens,
and the refreshed Store home and Customers list come from locally built UIs with fictional data
("Laila Fahmy", "Cairo Clinics", `odootec.example`, `sara-dev`, `omar-builds`). No demo, grant or
invitation was created on the live portals to take them.

The Billing Guide screenshots come from the Store and OdooTec Billing run locally with the estimated
prices and an example administrator (`admin@odootec.com`); the Projects portal Pricing screens come from
the portal UI design preview (`?demo=1&screen=pricing`) with the same estimated prices. No live price was
changed to take them.
Extend this guide as later billing phases ship (accounts, invoices, payments).

## Training video

`saas-kit-updates-simulation.mp4` (6 min 20 s) walks through SaaS Kit updates with the
git and gh commands and the Store Admin Updates dashboard. MP4 files are not allowed in this
repository, so it is attached to the private release
[`guide-video-2026-11-18`](https://github.com/heshammostafa77/odootec-saas-platform/releases/tag/guide-video-2026-11-18). Download it with:

```bash
gh release download guide-video-2026-11-18 --repo heshammostafa77/odootec-saas-platform --pattern '*.mp4' --dir ~/Downloads
```

SHA-256: `076107298a5887de0427410f2df3796b30b30d9ec601b20a31d6f7fdfb029162`.
The SaaS Admin Guide (section 6) links to it. To replace it, upload a new file to the same
release with `gh release upload guide-video-2026-11-18 <file> --clobber` and update the checksum
here and in the guide.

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
