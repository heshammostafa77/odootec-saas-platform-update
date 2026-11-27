# OdooTec Projects Portal Tests report

`build_report.py` builds one PDF with every browser test of the projects portal (test plan
`docs/testing/portal-browser-test-plan.md`): pushes, merges and roll backs (scenarios 1–20), backups, restore, Staging
mail, Shell and Odoo 10, the section 11 failure cases and the section 12 interface checks.

```bash
python3 docs/guides/test-report/build_report.py /tmp/OdooTec-Projects-Portal-Tests.pdf
```

- `tests.py`: every test, its plain-language scenario ("What we checked"), steps, result and screenshots.
- `data/builds.json`, `data/imports.json`: build and restore records exported from the cluster (no secrets).
- `data/probe-*.json`, `data/probe-11.7.log`: Production login-page probes every 2 s. The 26 November probes were
  recovered from the earlier PDF (the logs had been cleared); they match the recorded windows within one second.
- `shots/`: Claude in Chrome screenshots (test projects only).

Needs headless Chromium: `CHROME=/path/to/chromium` or the Playwright headless shell under `~/.cache/ms-playwright`.
Add a new run by appending tests to `tests.py` and exporting the new build and restore records into `data/`.
