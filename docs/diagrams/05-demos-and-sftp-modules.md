# 05 Demos portal and SFTP gateway modules

[Diagram index](README.md)

## Demos portal (`apps/demos`)

This is a separate stack: release `odootec-demos`, namespace `odootec-demos`, database
`odootec-demos-db`. It was copied and trimmed from the Store. It calls only the internal demo
engine, a second install of `apps/portal/chart` (release `demos-engine`) that puts demo
instances in `demos-projects`.

```mermaid
flowchart TB
  subgraph web[Web: server/index.mjs]
    index[index.mjs]
    app[app.mjs<br/>sign-up, sessions, MFA, demos, admin]
    sec[security.mjs]
    amfa[account-mfa.mjs / mfa.mjs]
    team[admin-team.mjs]
    csp[csp-reports.mjs]
  end
  subgraph wk[Worker: server/worker.mjs]
    worker[worker.mjs<br/>jobs first, expiry sweep when idle]
    jobs[jobs.mjs<br/>provision, stop, resume, remove, emails]
    mail[mail.mjs]
  end
  db[db.mjs]
  engine[engine.mjs<br/>bearer token, Idempotency-Key, 10 s timeout]
  subgraph ui[React UI: src/main.jsx]
    auth[auth.jsx]
    cons[consultant.jsx]
    admin[admin.jsx]
    lib[lib.jsx]
  end
  ddb[(odootec-demos-db<br/>db/schema.psql)]
  eng[[demos-engine<br/>/api/internal/managed-saas]]

  index --> app
  index --> engine
  app --> sec
  app --> amfa
  app --> team
  app --> csp
  app --> jobs
  app --> engine
  team --> jobs
  worker --> jobs
  worker --> mail
  jobs --> engine
  jobs --> mail
  app --> db
  jobs --> db
  db --> ddb
  engine --> eng
  admin --> cons
  cons --> auth
  auth --> lib
  ui -- same-origin /api --> app
```

Demo lifecycle, from `apps/demos/README.md`:

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> provisioning: worker job provision
  provisioning --> ready: engine reports Ready
  ready --> stopped: expiry (engine suspend)
  stopped --> ready: resume
  stopped --> removing: after grace_days (engine remove)
  removing --> deleted: engine answers 404
  deleted --> [*]
```

## SFTP gateway (`apps/sftp-gateway`)

```mermaid
flowchart LR
  client([SFTP client]) -- TCP 2222 --> main[main.mjs]
  main --> server[server.mjs<br/>SFTP transfer + gateway API 9443]
  server -- stage and seal multipart upload --> s3[(S3-compatible backup storage)]
  portal[[Portal project-sftp-imports.mjs]] -- verify upload --> server
```

## Sources

| Item | Source |
| --- | --- |
| Demos layout and lifecycle | `apps/demos/README.md` |
| Demos import edges | `apps/demos/server/*.mjs`, `apps/demos/src/*` |
| Engine endpoint | `apps/demos/server/engine.mjs` line 34; `environments/hmlab-demos/engine.yaml` |
| Demos chart | `apps/demos/chart/templates/demos.yaml`, `network-policies.yaml`, `schema.yaml` |
| SFTP entry and service | `apps/sftp-gateway/main.mjs`, `apps/sftp-gateway/server.mjs`, `apps/sftp-gateway/chart/templates/gateway.yaml` |
| Ports 2222 and 9443 | `docs/handover/01-system-overview.md` (SFTP and backup storage row) |
| Portal side of imports | `apps/portal/chart/app/project-sftp-imports.mjs`, `docs/SFTP-BACKUP-UPLOAD.md` |
