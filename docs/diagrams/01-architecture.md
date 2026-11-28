# 01 Overall architecture

[Diagram index](README.md)

Apps, Helm releases, namespaces, databases, registry, GitHub App and CI runners on HMLAB.
Release and namespace names come from the Helm commands and values files named in the
table below; live revisions change, so check `helm list -A` on `k8s-cp01` before relying
on them (see `HANDOVER.md`).

```mermaid
flowchart LR
  subgraph ext[Outside the cluster]
    browser([Browser])
    sftpc([SFTP client])
    gh[GitHub: repositories and the GitHub App]
    proxmox[Proxmox hosts]
  end

  subgraph gwns[ns hmlab-gateway]
    gw[Envoy Gateway hmlab-gateway<br/>listeners https-dev, https-demos]
  end

  subgraph plat[ns hmlab-platform]
    setup[platform-setup<br/>portal backend server.mjs]
    uirel[platform-ui-preview<br/>React portal server.mjs]
    term[hmlab-terminal-assets<br/>Shell assets ConfigMap]
    reg[hmlab-registry<br/>Registry + Nginx]
    pdb[(CNPG platform-db<br/>project catalog)]
  end

  subgraph projns[ns hmlab-projects]
    odoo[Odoo Deployments per environment<br/>Production, Staging, Development]
    jobs[Build, check, backup, import Jobs]
    odb[(CNPG cluster per environment)]
  end

  subgraph storens[ns odootec-store]
    storew[odootec-store web]
    storek[odootec-store worker]
    sdb[(CNPG odootec-store-db)]
  end

  subgraph demons[ns odootec-demos]
    demow[odootec-demos web + worker]
    ddb[(CNPG odootec-demos-db)]
  end

  subgraph engns[ns demos-engine]
    engine[demos-engine<br/>second install of apps/portal/chart]
  end
  demoproj[ns demos-projects<br/>demo Odoo instances]

  subgraph xfer[ns hmlab-transfer]
    sftp[hmlab-sftp<br/>SFTP gateway]
  end

  subgraph mon[ns hmlab-monitoring]
    prom[Prometheus, Grafana, Alloy]
  end

  s3[(RustFS S3-compatible<br/>backup storage)]
  ci[Single-use CI runner VMs<br/>providers/hmlab/ci-runner]

  browser --> gw
  gw -- React pages and assets --> uirel
  gw -- /api, /github, Shell socket --> setup
  gw --> storew
  gw --> demow
  gw --> odoo
  gw --> reg
  gw --> demoproj
  setup --> term
  gh -- OAuth, push webhooks --> setup
  setup -- installation tokens, repo API --> gh
  setup -- create Jobs, Deployments, CNPG --> projns
  setup --> pdb
  jobs --> odb
  odoo --> odb
  jobs -- backups, snapshots --> s3
  storew --> sdb
  storek --> sdb
  storek -- /api/internal/managed-saas --> setup
  setup -- saasStoreReportUrl --> storew
  demow --> ddb
  demow -- /api/internal/managed-saas --> engine
  engine -- creates --> demoproj
  sftpc --> sftp
  sftp -- sealed uploads --> s3
  setup -. verify import .-> sftp
  odoo -. pull images .-> reg
  prom --> proxmox
  setup -. metrics .-> prom
  gh -- workflow jobs --> ci
  ci -- push image by digest --> reg
  proxmox -. hosts .-> ci
```

## Sources

| Box or arrow | Source |
| --- | --- |
| Gateway `hmlab-gateway` in `hmlab-gateway` | `providers/hmlab/manifests/gateway/gateway.yaml`; `gateway.namespace` in `apps/ui/chart/values.yaml`, `apps/store/chart/values.yaml`, `apps/demos/chart/values.yaml`, `providers/hmlab/registry/values-hmlab.yaml` |
| `platform-setup` in `hmlab-platform` | `docs/IMAGE-PUBLISHING.md`, `HANDOVER.md` (`helm upgrade --install platform-setup ./chart -n hmlab-platform`), `apps/portal/chart/templates/setup.yaml` |
| `platform-ui-preview` (static only; the browser calls `/api` on the same host and the Gateway routes it to `platform-setup`) | `apps/ui/server.mjs` header comment, `apps/ui/README.md`, `apps/ui/chart/templates/preview.yaml`, `HANDOVER.md` (rollback command) |
| `hmlab-terminal-assets` | `AGENTS.md`, `apps/portal/terminal-chart/Chart.yaml`, `docs/demos-portal/PLAN.md` §3 |
| `hmlab-registry` | `providers/hmlab/registry/chart/`, `providers/hmlab/registry/values-hmlab.yaml` |
| `platform-db` catalog | `environments/hmlab/values-hmlab-catalog.yaml` (`catalog.host`), `apps/portal/chart/app/project-catalog.mjs` (`pg` Pool) |
| Odoo environments, Jobs, per-environment CNPG | `apps/portal/chart/app/project-workload.mjs`, `builds.mjs`, `project-backups.mjs`, `apps/portal/chart/templates/project-provisioning.yaml`, `project-backups.yaml`; `HANDOVER.md` component table |
| GitHub App and webhooks | `apps/portal/chart/app/github.mjs` (`installationToken`, `/github/repo-webhook`, webhook HMAC check) |
| Store web, worker, `odootec-store-db` | `apps/store/chart/templates/store.yaml`, `apps/store/server/index.mjs`, `worker.mjs`, `db.mjs`; `docs/IMAGE-PUBLISHING.md` |
| Store → portal internal API | `apps/store/server/hmlab.mjs` (`/api/internal/managed-saas`), `apps/portal/chart/app/managed-saas.mjs` |
| Portal → Store report | `environments/hmlab/values-hmlab-catalog.yaml` (`saasStoreReportUrl`) |
| Demos portal, `odootec-demos-db`, engine | `apps/demos/README.md`, `environments/hmlab-demos/portal.yaml`, `environments/hmlab-demos/engine.yaml`, `apps/demos/server/engine.mjs` |
| SFTP gateway `hmlab-sftp` in `hmlab-transfer` | `apps/sftp-gateway/chart/templates/gateway.yaml`, `apps/sftp-gateway/server.mjs`, `docs/CHECKPOINT.md`, `docs/SFTP-BACKUP-UPLOAD.md` |
| Portal import verification | `apps/portal/chart/app/project-sftp-imports.mjs`, `import-sftp.mjs` |
| RustFS backup storage | `apps/portal/chart/app/backup-s3.mjs`, `backup-worker.py`; `HANDOVER.md` component table |
| Monitoring | `providers/hmlab/manifests/monitoring/`, `apps/portal/chart/app/proxmox-monitor.mjs`, `infrastructure.mjs` |
| CI runners and image push | `providers/hmlab/ci-runner/README.md`, `.github/workflows/ci.yml` (`vars.CI_RUNS_ON`), `.github/workflows/publish-images.yml` |
