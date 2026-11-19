# Odoo capacity test

Measures how many **concurrent users** one Odoo Production environment serves at an acceptable
speed with the platform's standard limits (Odoo 1 CPU / 1 GiB, PostgreSQL 2 CPU / 1 GiB). A SaaS
instance and a project's Production environment use the same Odoo setup, so one result covers both.

Nothing here changes the cluster. The load test talks to Odoo over HTTPS like a browser; the pod
monitor only reads Prometheus. The test creates contacts and draft quotations in the target
database, all named with a run tag, and `cleanup.py` removes them afterwards.

## What a simulated user does

Logs in once, then every 5–15 seconds does one of: open the contacts list or a contact, search
contacts, open products, open quotations or a quotation, open invoices, open transfers, create a
contact, or create a draft quotation (about 1 action in 6 writes). With Helpdesk and Project it also
opens and creates tickets and tasks, and it prints invoice PDFs. Apps that are not installed are
skipped. One simulated user is one person actively working, i.e. one concurrent user.

Load rises in steps: 5, 10, 15, 20, 30, 40, 50 users, three minutes each. After each step it
records requests, failures and the 95th-percentile response time in `results/steps.csv`, and it
stops on its own when p95 passes 4 seconds or more than 5% of requests fail.

## Test instance with the apps under test

A realistic result needs the apps customers use and realistic data. Use a **disposable SaaS
instance made for load testing**, never a customer's: `seed.py` installs Sales, Invoicing,
Inventory, Helpdesk and Project (not cleanly reversible) and adds about 2,000 customers, 500
products with stock, 800 quotations and orders (70% confirmed, with deliveries), 1,000 invoices
(80% posted), 1,500 helpdesk tickets and 2,000 project tasks. It needs an administrator login.

```sh
python3 seed.py --install
python3 seed.py --seed            # --scale 0.5 for half the data, 2 for double
```

The test then also opens tickets and tasks, creates tickets and tasks, and prints invoice PDFs
(the heaviest common action).

## Run

Only against an environment nobody is using, after the operator's go-ahead. Run from a machine
outside the cluster if possible (a laptop), so the load generator does not share the cluster's CPU.

```sh
cd scripts/loadtest
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp loadtest.env.example .env    # then fill it in yourself; .env is ignored by Git
set -a; . ./.env; set +a
mkdir -p results
```

Terminal 1, the pod monitor (needs the cluster context; read-only):

```sh
python3 watch_pods.py --context kubernetes-admin@kubernetes --environment <deployment prefix, e.g. saas-1281...>
```

Terminal 2, the test (about 21 minutes if no limit is reached):

```sh
.venv/bin/locust -f locustfile.py --headless -H "$ODOO_URL" --csv results/run --html results/report.html
```

Afterwards:

```sh
python3 cleanup.py LOADTEST-<run tag printed at the start>            # lists what it would remove
python3 cleanup.py LOADTEST-<run tag printed at the start> --delete   # removes it
```

Settings (environment variables): `LOADTEST_STEPS` (e.g. `5,10,20`), `LOADTEST_STEP_SECONDS`,
`LOADTEST_MAX_P95_MS`, `LOADTEST_MAX_ERROR_RATIO`, `LOADTEST_WRITE_SHARE` (`0` = read-only run).

## Reading the result

The answer is the highest step where p95 stayed under about 1–2 seconds with no failures. Compare it
with `results/pods.csv`: Odoo CPU near 1 core with high `cpu_throttled` means the 1-CPU limit is
the bottleneck; memory near 1024 MiB or a restart means the 1-GiB limit is. Repeat with 2 or 3
HTTP workers (the portal's worker setting) to see whether that environment serves more users within
the same limits.

Named users are usually 5–10 times the concurrent figure, depending on how the customer works.

## Results

**2026-11-18, talabt (SaaS, HMLAB), baseline.** Odoo 20 Enterprise, threaded mode, 1 CPU / 1 GiB;
only Invoicing and Project installed, almost no data (3 contacts, no products or invoices), so this
is a best case for the Odoo process itself, not for a working company.

| Concurrent users | Requests | Errors | p95 (working actions) | Odoo CPU (steady) |
|---|---|---|---|---|
| 30 | 509 | 0 | 98 ms | about 0.1 |
| 50 | 945 | 0 | 89 ms | about 0.1 |
| 75 | 1,363 | 0 | 90 ms | about 0.15 |
| 100 | 1,825 | 0 | 88 ms | about 0.18 |

Memory stayed at 270 MiB, PostgreSQL under 0.15 CPU, no restarts. The one weak point is login:
Odoo hashes passwords slowly on purpose (about 0.85 s uncontended). When 10 users logged in within
the same second, Odoo hit its CPU limit (82% throttled), logins queued for up to 20 s and, because
threaded mode is one process, everyone else's requests slowed for those seconds. Next: the same
test on a disposable instance with Sales, Invoicing, Inventory, Helpdesk and Project and seeded
data (`seed.py`), then with 2 HTTP workers.

**2026-11-18, loadtest1 (disposable SaaS, HMLAB), all apps with data.** Same limits, threaded mode.
Sales, Invoicing, Inventory, Helpdesk and Project, seeded with `seed.py` (2,000 customers, 500
products, 800 orders, 1,000 invoices, 1,500 tickets, 2,000 tasks). No errors at any step.

| Concurrent users | Requests | p95 (working actions) | Odoo CPU avg / max | Odoo throttled | PostgreSQL CPU |
|---|---|---|---|---|---|
| 10 | 236 | 150 ms | 0.08 / 0.21 | 0% | 0.04 |
| 20 | 469 | 180 ms | 0.13 / 0.23 | 5% | 0.06 |
| 30 | 710 | 190 ms | 0.16 / 0.30 | 5% | 0.08 |
| 50 | 1,155 | 200 ms | 0.28 / 0.54 | 11% | 0.13 |
| 75 | 1,712 | 620 ms | 0.41 / 0.74 | 25% | 0.18 |
| 100 | 2,275 | 1,300 ms | 0.63 / 1.00 | 47% | 0.22 |

Odoo memory stayed under 330 MiB of 1 GiB, PostgreSQL under 440 MiB, no restarts. Printing an
invoice PDF is the heaviest action (median 2.8 s, p95 5.9 s). The 1-CPU limit is the bottleneck
from 75 users. One simulated action is one request; a real click in the web client usually makes
several, so real concurrent users per instance are likely a half to a third of these figures:
comfortably about 25 (p95 under 200 ms equivalent), up to about 35-50 before it feels slow.

**2026-11-18, loadtest1 with 2 HTTP workers: deadlock on PDF printing.** loadtest1 was switched to
`--workers=2 --gevent-port=8072` with a direct, reverted `kubectl patch` (SaaS projects have no
worker setting in the portal or the Store). The 10-user step was normal (p95 160 ms). At 19:47:43,
two invoice prints arrived together: each worker ran wkhtmltopdf, which fetches the report's CSS
from Odoo itself, and no worker was free to answer, so both waited forever. Odoo stopped serving,
the readiness probe failed and requests got 503 until the test stopped itself at 20 users and the
deployment was reverted to threaded mode. Threaded mode cannot deadlock this way. Any project
switched to 2-4 workers in the portal can hit this when users print PDFs at the same time; a fix
(for example pointing report rendering at the evented port, or more workers plus a hard request
time limit) needs its own test before workers are recommended.

**2026-11-18, loadtest1 with 2 HTTP workers after the PDF fix (PR #161).** Same data and steps, no
errors and no stall (146 PDF prints), but slower than threaded mode from 30 users:

| Concurrent users | 10 | 20 | 30 | 50 | 75 | 100 |
|---|---|---|---|---|---|---|
| Threaded: p95 | 150 ms | 180 ms | 190 ms | 200 ms | 620 ms | 1,300 ms |
| 2 workers: p95 | 150 ms | 180 ms | 880 ms | 1,200 ms | 1,300 ms | 2,500 ms |
| 2 workers: Odoo CPU avg / throttled | 0.09 / 3% | 0.12 / 4% | 0.17 / 6% | 0.28 / 8% | 0.37 / 11% | 0.46 / 17% |

Two workers handle two requests at a time, so a PDF or a login occupies a worker and other clicks
queue; Odoo memory was 530 MiB (threaded 330 MiB). Keep threaded mode at 1 CPU. The full write-up
with the DigitalOcean sizing impact is `docs/odoo-capacity-and-digitalocean-sizing.pdf`.

**2026-11-19, loadtest1 as a Large instance: Odoo 2 CPU / 2 GiB.** Same apps, data and method;
steps up to 200 users; Odoo limits raised with a direct, reverted `kubectl patch` (PostgreSQL
unchanged). Both runs had 0 errors and no restarts.

| Concurrent users | 10 | 20 | 30 | 50 | 75 | 100 | 150 | 200 |
|---|---|---|---|---|---|---|---|---|
| Threaded: p95 | 140 ms | 150 ms | 120 ms | 130 ms | 140 ms | 150 ms | 190 ms | 670 ms |
| Threaded: Odoo CPU avg / throttled | 0.07 / 1% | 0.09 / 1% | 0.12 / 1% | 0.21 / 1% | 0.38 / 3% | 0.49 / 4% | 0.87 / 11% | 1.30 / 33% |
| 4 workers: p95 | 140 ms | 140 ms | 130 ms | 120 ms | 130 ms | 130 ms | 390 ms | 600 ms |
| 4 workers: Odoo CPU avg / throttled | 0.06 / 0% | 0.09 / 0% | 0.14 / 0% | 0.20 / 0% | 0.38 / 0% | 0.43 / 0% | 0.76 / 3% | 0.92 / 6% |

Odoo memory: threaded 240 MiB, 4 workers 770 MiB; PostgreSQL at most 0.48 CPU / 430 MiB. With 4
workers 301 PDFs printed with 0 failures (the PR #161 fix). A Large instance serves about three
times the Standard instance: about 75 concurrent people smoothly, about 100 acceptable. At 2 CPU
threaded and 4 workers are about equal; threaded stays the default. Full write-up with the
one-cluster DigitalOcean costs when every instance is Large (10+10 to 50+50):
`docs/odoo-large-plan-capacity-and-digitalocean-sizing.pdf`.

**2026-11-19, loadtest1 as a Small instance: Odoo 0.5 CPU / 768 MiB.** Same apps, data and method.
Odoo limit 0.5 CPU / 768 MiB (reserved 0.1 / 384 MiB), PostgreSQL limit 1 CPU / 768 MiB (reserved
0.25 / 512 MiB, `shared_buffers` 192 MB), threaded; direct, reverted patches (deployment and
CloudNativePG cluster verified identical afterwards). 0 errors, no restarts, 50 PDFs printed.

| Concurrent users | 2 | 5 | 10 | 15 | 20 | 30 |
|---|---|---|---|---|---|---|
| p95 | 150 ms | 160 ms | 120 ms | 480 ms | 180 ms | 900 ms |
| Odoo CPU avg / throttled | 0.02 / 10% | 0.02 / 2% | 0.04 / 5% | 0.09 / 20% | 0.07 / 9% | 0.16 / 32% |
| Odoo / PostgreSQL memory | 174 / 96 MiB | 174 / 106 MiB | 175 / 112 MiB | 190 / 138 MiB | 178 / 139 MiB | 193 / 170 MiB |

About 10 concurrent people smoothly, about 15 acceptable: the plan for customers with fewer than 10
people working at once. Full write-up with the one-cluster DigitalOcean costs when every instance is
Small (10+10 to 50+50): `docs/odoo-small-plan-capacity-and-digitalocean-sizing.pdf`.
