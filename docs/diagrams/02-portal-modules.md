# 02 Portal backend modules (`apps/portal/chart/app`)

[Diagram index](README.md)

The portal is one Node process, `server.mjs`. Helm ships each module from the chart
(`.Files.Get "app/…"` in `apps/portal/chart/templates/setup.yaml`). The larger modules ship as
`.mjs.gz` twins, and a loader hook inside `server.mjs` decompresses `github.mjs` at import time.
Python workers are passed into Kubernetes Jobs as files, not imported.

Arrows are static `import` statements found in the source. They were extracted with the
script described in [README.md](README.md#how-the-module-graphs-were-made). Groups are for
reading only; every module listed is a real file in `apps/portal/chart/app/`.

```mermaid
flowchart TB
  server[server.mjs<br/>HTTP entry, sessions, CSP]
  github[github.mjs<br/>GitHub sign-in, webhooks, project API routes]
  server -- loader hook, github.mjs.gz --> github

  subgraph catalog[Catalog and access]
    pcat[project-catalog.mjs]
    paccess[project-access.mjs]
    pcreators[project-creators.mjs]
    cgh[customer-github.mjs]
    audit[project-audit.mjs]
    revoc[session-revocations.mjs]
  end

  subgraph saas[Managed SaaS]
    msaas[managed-saas.mjs<br/>/api/internal/managed-saas]
    spkg[saas-packages.mjs]
    ssub[saas-subscriptions.mjs]
    supd[saas-updates.mjs]
    sret[saas-retirement.mjs]
    sretry[saas-retry.mjs]
    ssteps[saas-steps.mjs]
    ssize[saas-sizing.mjs]
  end

  subgraph build[Build and rollout]
    builds[builds.mjs<br/>build state machine]
    workload[project-workload.mjs]
    envoy[project-envoy.mjs]
    proxy[project-proxy.mjs]
    runtime[odoo-runtime.mjs / odoo-releases.mjs]
    harden[pod-hardening.mjs]
    merge[project-merge.mjs]
    rollback[project-rollback.mjs]
    cap[staging-capacity.mjs / staging-idle.mjs]
    prt[production-runtime.mjs / production-size.mjs / worker-limits.mjs]
  end

  subgraph data[Backups, imports, storage]
    backups[project-backups.mjs]
    imports[project-imports.mjs]
    sftpimp[project-sftp-imports.mjs / import-sftp.mjs]
    s3[backup-s3.mjs / import-multipart.mjs]
    del[project-delete.mjs / branch-delete.mjs]
    vol[volume-recycling.mjs / pvc-disk-usage.mjs / storage-breakdown.mjs]
    dbpol[database-policy.mjs / job-database-policy.mjs]
  end

  subgraph ops[Operations and monitoring]
    infra[infrastructure.mjs / infrastructure-history.mjs]
    pmon[project-monitor.mjs]
    proxmon[proxmox-monitor.mjs]
    shell[project-shell.mjs / shell-input.mjs]
    status[project-status.mjs / project-history.mjs]
    tenant[tenant-users.mjs / tenant-secrets.mjs / tenant-password.mjs / connect-users.mjs]
    subs[subscriptions.mjs]
  end

  subgraph workers[Python workers in Jobs]
    br[build-runner.py / build-runner-10.py]
    sg[snapshot-guard.py]
    bw[backup-worker.py]
    iw[import-worker.py / import-worker-10.py]
  end

  server --> pcat
  server --> msaas
  server --> infra
  server --> proxmon
  server --> spkg
  github --> catalog
  github --> saas
  github --> build
  github --> data
  github --> ops
  pcat --> spkg
  pcat --> ssub
  msaas --> spkg
  supd --> msaas
  ssteps --> builds
  builds --> envoy
  builds --> s3
  builds --> cap
  builds --> runtime
  builds --> harden
  builds -- embeds --> br
  builds -- embeds --> sg
  workload --> envoy
  workload --> proxy
  workload --> runtime
  workload --> dbpol
  workload --> prt
  imports --> builds
  imports --> sftpimp
  backups --> s3
  del --> s3
  del --> vol
  infra --> pmon
  shell --> builds
  subs --> envoy
  merge --> status
  backups -. Helm template .-> bw
  imports -. Helm template .-> iw
```

## Odoo addons shipped by the chart

`apps/portal/chart/modules/` holds the shared-state addon (PostgreSQL sessions and
attachments, portal Connect) in versions `hmlab_shared_state_v1`, `_v2` and legacy variants.
`apps/portal/chart/templates/project-provisioning.yaml` mounts them into project pods with
`.Files.Glob "modules/…/*.py"`.

## Sources

| Item | Source |
| --- | --- |
| Loader hook for `github.mjs.gz` | `apps/portal/chart/app/server.mjs` lines 20–27 |
| Modules shipped by Helm | `apps/portal/chart/templates/setup.yaml` (`.Files.Get "app/…"`) |
| Build runner and snapshot guard embedded in build sources | `apps/portal/chart/app/builds.mjs` lines 49–52 and 296 |
| Backup and import workers | `apps/portal/chart/templates/project-backups.yaml` |
| Merge rules (Git only, databases never copied) | `apps/portal/chart/app/project-merge.mjs` header comment |
| Import edges | `import … from './…'` statements in each file (exact list in [README.md](README.md#how-the-module-graphs-were-made)) |
