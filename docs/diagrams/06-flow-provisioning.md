# 06 Flow: creating a SaaS instance or a demo

[Diagram index](README.md)

## Managed SaaS order (Store → portal)

```mermaid
sequenceDiagram
  autonumber
  actor C as Customer
  actor A as Store administrator
  participant SW as Store web<br/>server/app.mjs
  participant DB as odootec-store-db
  participant WK as Store worker<br/>server/jobs.mjs
  participant P as Portal<br/>managed-saas.mjs
  participant GH as GitHub App
  participant K as Kubernetes<br/>hmlab-projects
  C->>SW: sign up, choose package, term, seats
  SW->>DB: subscription request
  A->>SW: approve request
  SW->>DB: queue job provision
  WK->>DB: claim job
  WK->>P: POST /api/internal/managed-saas (Idempotency-Key = request id)
  P->>GH: repository from the pinned SaaS package (saas-packages.mjs)
  P->>K: project record, CNPG cluster, first Production build (builds.mjs)
  K-->>P: build phases queued → checking → deploying → succeeded
  loop until ready or failed
    WK->>P: GET status (hmlab.mjs status)
  end
  P-->>WK: ready, instance URL
  WK->>DB: subscription active
  WK-->>C: email (mail.mjs)
  A->>SW: Requests → provisioning log
  SW->>P: details / steps (saas-steps.mjs, read only)
```

Recovery: the Store's `retry` call (`hmlab.mjs`) reaches `saas-retry.mjs`. A subscription's
first Production build may run again after it was rolled back (`builds.mjs`, `firstBuild`).

## Demo (Demos portal → demo engine)

```mermaid
sequenceDiagram
  autonumber
  actor U as Consultant
  participant DW as Demos web<br/>server/app.mjs
  participant DDB as odootec-demos-db
  participant DK as Demos worker<br/>server/jobs.mjs
  participant E as demos-engine<br/>apps/portal/chart
  participant K as demos-projects
  U->>DW: request demo from a template
  DW->>DDB: demo requested + job provision
  DK->>E: POST /api/internal/managed-saas (bearer, Idempotency-Key)
  E->>K: Odoo instance at name.demos.dev.odootec.com
  loop poll
    DK->>E: status
  end
  DK->>DDB: ready
  Note over DK,E: expiry sweep → lifecycle suspend → after grace_days remove (polled until 404)
```

## Sources

| Step | Source |
| --- | --- |
| Approval before provisioning; ownership split | `docs/MANAGED-SAAS-PROVISIONING.md`, `apps/store/README.md` |
| Store job queue and provider client | `apps/store/server/jobs.mjs`, `apps/store/server/hmlab.mjs` (`provision`, `status`, `details`, `retry`) |
| Portal managed provider | `apps/portal/chart/app/managed-saas.mjs`, `saas-packages.mjs`, `saas-steps.mjs`, `saas-retry.mjs` |
| Build phases | `apps/portal/chart/app/saas-steps.mjs` (`buildLabels`), `builds.mjs` |
| Demo flow and lifecycle | `apps/demos/README.md`, `apps/demos/server/engine.mjs`, `apps/demos/server/jobs.mjs`, `environments/hmlab-demos/engine.yaml` |
