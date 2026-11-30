# Portal post-deploy smoke test

**Why:** a `platform-setup` deploy used to count as good once the portal answered `/healthz` and the login page
loaded. Business defects passed that check (2026-11-30: broken ordering went unnoticed for hours). The smoke test
checks real Projects features after every deploy and rolls the deploy back when they break.

## What it checks

As the platform owner, through the same API calls the project page makes, on the disposable test project
`build-e2e-test` (`environments/hmlab/values-hmlab-smoke.yaml`):

1. The project is listed, provisioned and its Production is ready (`GET /api/projects`).
2. Its branches are listed (`GET /api/project-branches`, plus Production and Staging from the catalogue).
3. Its build history is listed and includes a Production build (`GET /api/project-builds`).
4. The commit history of Production (`PRD`) and Staging (`STG-1`) is listed (`GET /api/project-commits`).
5. Staging `STG-1` can start: if it is running it is stopped first, then started with Resume, and the test waits
   until the portal shows it ready and routed again (default 150 s). It is then left exactly as found: running if
   it was running, stopped again if it was stopped. On any failure the test still tries to put it back.

Nothing else is changed: no builds, pushes, database or file writes. The audit log shows "Stop Staging" and
"Resume Staging" by the owner on `build-e2e-test`. Never point the test at a customer project.

## How it hooks into the deploy

- **Hook, not a separate step.** `apps/portal/chart/templates/smoke-test.yaml` is a Helm `post-upgrade` hook Job.
  Helm runs it after the new portal is ready (`--wait`). A failure fails the upgrade, and the existing deploy
  command's `--rollback-on-failure` makes Helm roll back to the previous revision. This reuses the rollback the
  deploys already rely on; nobody has to remember to run anything, and it travels with the chart to OCI.
- **Owner session.** The Job signs a 15-minute owner session cookie with the portal's own session key
  (`auth.sessionKeySecret`), exactly as the portal does at GitHub sign-in. It has no Kubernetes credentials
  (`automountServiceAccountToken: false`), its NetworkPolicy allows only DNS and the portal on 8080, and the
  portal's ingress policy admits it.
- **Stop Staging.** Starting a Staging that already runs proves nothing, so the portal gained
  `POST /api/staging-environment?action=stop` (project administrators, same request checks as Resume). It does what
  the idle stop does: route to the stopped page, scale to zero, keep the data. It refuses during a build, a
  subscription pause or a start. There is no button for it yet.
- **Alert.** `PortalSmokeTestFailed` (critical) in `providers/hmlab/manifests/monitoring/alerts.yaml` e-mails the
  owner (Alertmanager `owner-email`) as soon as the failed Job shows up in kube-state-metrics. The failed Job and
  its log are kept until the next deploy, which deletes it; a passing deploy therefore also sends the "resolved"
  mail. The generic `KubeJobFailed` leaves this Job out so it does not mail twice. The rule lives with the other
  HMLAB alerts rather than in the chart, so a rollback can never remove it.

## Deploying

Turn it on once (later deploys keep it through `--reset-then-reuse-values`):

```sh
helm upgrade platform-setup apps/portal/chart -n hmlab-platform --reset-then-reuse-values \
  -f environments/hmlab/values-hmlab-smoke.yaml --wait --timeout 5m --rollback-on-failure
```

- Keep `--rollback-on-failure`. Without it a failed smoke test leaves the release `failed` with the new code
  running.
- Keep `--timeout` above the Job's deadline: `stagingStartSeconds` + 90 s (240 s by default).
- Emergency deploy without the test: add `--set smokeTest.enabled=false`. Later deploys keep it off until the smoke
  values file is passed again.

## When it fails

```sh
kubectl -n hmlab-platform logs job/platform-setup-smoke        # PASS/FAIL per check and the reason
helm history platform-setup -n hmlab-platform                   # the failed revision and the rollback
```

A failure can also come from the test project rather than the deploy (GitHub unavailable, a build running on
`STG-1` for more than a minute). Fix that, then deploy again.

## Moving to OCI

Nothing HMLAB-specific is in the chart part: set `smokeTest.project` and `stagingBranch` to that environment's
disposable test project, and copy the `PortalSmokeTestFailed` rule into its monitoring.
