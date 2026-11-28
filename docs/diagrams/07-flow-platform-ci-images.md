# 07 Flow: platform code push → CI → image → deploy

[Diagram index](README.md)

This flow covers changes to this repository. Customer and tenant repositories have their own
pipeline inside the portal, shown in [08](08-flow-project-build.md).

```mermaid
flowchart LR
  dev([Engineer laptop]) -- scripts/check.sh, push branch --> pr[Pull request to main]
  pr --> ci
  subgraph ci[ci.yml on pull_request and push to main]
    guard[guard<br/>repository guard + gitleaks]
    portal[portal<br/>Node + Python tests, chart]
    ui[ui<br/>React portal]
    store[store<br/>with PostgreSQL]
    demos[demos<br/>with PostgreSQL]
    sftp[sftp-gateway]
    inst[installer<br/>DigitalOcean, offline]
    charts[charts<br/>helm lint]
    deps[dependencies<br/>npm audit]
    images[images<br/>build + Trivy, no push]
  end
  runners[Runners: vars.CI_RUNS_ON<br/>HMLAB single-use VMs or ubuntu-latest]
  runners -. runs .-> ci
  ci -- green, owner approves merge --> main[main]
  main -- "paths: apps/store, apps/demos, apps/sftp-gateway, images/portal-catalog" --> pub
  subgraph pub[publish-images.yml]
    b[build linux/amd64] --> t[Trivy gate HIGH + CRITICAL]
    t --> login[login: registry-publish environment]
    login --> push[push image:sha, record digest]
  end
  push --> reg[(registry.dev.odootec.com)]
  reg -. digest in run summary .-> op([Operator])
  op -- "separate helm upgrade, reset-then-reuse values, pin digest" --> cluster[HMLAB releases]
  main -. portal and UI code ship in the chart itself .-> op
```

- `publish-images.yml` never deploys.
- The portal backend and UI have no runtime image of their own. Their code ships inside their Helm charts (`.Files.Get`), so deploying them is also a `helm upgrade`.
- Run `scripts/portal-smoke-start.sh` before every portal deploy.

## Sources

| Item | Source |
| --- | --- |
| CI jobs and triggers | `.github/workflows/ci.yml` (jobs `guard`, `portal`, `ui`, `store`, `demos`, `sftp-gateway`, `installer`, `charts`, `dependencies`, `images`) |
| Runner selection | `.github/workflows/ci.yml` (`vars.CI_RUNS_ON`), `providers/hmlab/ci-runner/README.md`, `docs/PROXMOX-CI-RUNNERS.md` |
| Publishing, Trivy gate, digest | `.github/workflows/publish-images.yml`, `docs/IMAGE-PUBLISHING.md` |
| Rollout by digest | `docs/IMAGE-PUBLISHING.md` (Rolling out a published image), `AGENTS.md` |
| Charts embed code | `docs/REPOSITORY-LAYOUT.md`, `apps/portal/chart/templates/setup.yaml` |
