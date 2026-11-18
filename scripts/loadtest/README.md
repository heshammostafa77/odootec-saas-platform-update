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
contact, or create a draft quotation (about 1 action in 6 writes). Apps that are not installed are
skipped. One simulated user is one person actively working, i.e. one concurrent user.

Load rises in steps: 5, 10, 15, 20, 30, 40, 50 users, three minutes each. After each step it
records requests, failures and the 95th-percentile response time in `results/steps.csv`, and it
stops on its own when p95 passes 4 seconds or more than 5% of requests fail.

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
