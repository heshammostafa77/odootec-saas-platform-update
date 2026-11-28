# 04 Store modules (`apps/store`)

[Diagram index](README.md)

There are two processes, both from the image `odootec-store` (`apps/store/Dockerfile`): the web
service (`server/index.mjs`) and the worker (`server/worker.mjs`). Both use the
`odootec-store-db` PostgreSQL database. The Store owns the request, approval and email queue.
The portal owns the tenant's repository, workload, database, hostname and backups.

```mermaid
flowchart TB
  subgraph web[Web process: server/index.mjs]
    index[index.mjs]
    app[app.mjs<br/>Express routes]
    sec[security.mjs]
    amfa[account-mfa.mjs / mfa.mjs]
    team[admin-team.mjs]
    lic[licence.mjs]
    mon[monitoring.mjs]
    steps[provisioning-steps.mjs]
    roll[rollout-history.mjs]
    access[tenant-access.mjs]
    csp[csp-reports.mjs]
  end
  subgraph wk[Worker process: server/worker.mjs]
    worker[worker.mjs]
    jobs[jobs.mjs<br/>durable job queue]
    mail[mail.mjs]
  end
  subgraph shared[Shared]
    db[db.mjs]
    hmlab[hmlab.mjs<br/>managed provider client]
  end
  subgraph cli[One-time CLI in the web pod]
    mig[migrate.mjs]
    cadm[create-admin.mjs / reset-admin-mfa.mjs]
  end
  subgraph ui[React UI: src/main.jsx]
    site[site.jsx / kit-preview.jsx]
    uij[ui.jsx]
    plog[provisioning-log.jsx]
    monj[monitoring.jsx]
    rv[rollout-view.js / subscription-groups.js]
  end
  sdb[(odootec-store-db<br/>db/schema.psql)]
  portal[[Portal /api/internal/managed-saas]]

  index --> app
  index --> hmlab
  app --> sec
  app --> amfa
  app --> team
  app --> lic
  app --> mon
  app --> steps
  app --> roll
  app --> access
  app --> csp
  app --> jobs
  app --> hmlab
  worker --> jobs
  worker --> lic
  worker --> mail
  jobs --> hmlab
  jobs --> mail
  jobs --> access
  app --> db
  jobs --> db
  mig --> db
  cadm --> db
  db --> sdb
  hmlab --> portal
  ui -- same-origin /api --> app
```

Tables in `db/schema.psql`: `accounts`, `sessions`, `password_resets`, `subscriptions`, `jobs`,
`admin_mfa`, `admin_recovery_codes`, `pending_signups`, `admin_invitations`, `admin_events`,
`licence_checks`, `licence_violations`.

## Sources

| Item | Source |
| --- | --- |
| Import edges | `import … from './…'` in `apps/store/server/*.mjs` and `apps/store/src/*` |
| Web and worker Deployments | `apps/store/chart/templates/store.yaml` |
| Schema hook | `apps/store/chart/templates/schema.yaml`, `apps/store/db/schema.psql` |
| Ownership split | `apps/store/README.md`, `docs/MANAGED-SAAS-PROVISIONING.md` |
| Provider endpoint | `apps/store/server/hmlab.mjs` line 33 |
