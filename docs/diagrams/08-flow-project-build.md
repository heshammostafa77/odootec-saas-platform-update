# 08 Flow: project push → build → check → rollout

[Diagram index](README.md)

This is the Odoo.sh-style pipeline that the portal runs for every project repository: managed
SaaS tenants, Construction Kit and customer repositories. Phase names are the build record
phases in `builds.mjs` and `saas-steps.mjs`.

```mermaid
sequenceDiagram
  autonumber
  participant GH as GitHub push
  participant G as Portal github.mjs
  participant B as builds.mjs
  participant J as Build Job<br/>build-runner.py
  participant BK as Backup Job<br/>backup-worker.py
  participant W as project-workload.mjs
  participant O as Odoo Deployment
  GH->>G: POST /github/repo-webhook (per-repo HMAC)<br/>or App webhook
  G->>G: verify signature, installation, ref, sha
  G->>B: deployPush → build queued
  opt Staging fresh copy or Rebuild
    B->>J: copying Production data (neutralized)
  end
  B->>J: checking: isolated check on a snapshot copy
  J-->>B: checked (module plan: install / upgrade)
  alt code-only (nothing to install or upgrade)
    B->>W: deploying: pod-by-pod rollout, no maintenance window
  else Production with module changes
    B->>O: quiescing: stop Odoo
    B->>J: backing_up: local rollback dump
    B->>BK: off-node pre-update backup (update-<hash>) to RustFS
    B->>J: upgrading: module upgrade
    B->>W: deploying: rollout and readiness
  end
  alt readiness fails
    B->>J: restoring previous database
    B->>W: recovering previous revision → rolled_back
  else ready
    B-->>G: succeeded
  end
```

## Sources

| Step | Source |
| --- | --- |
| Webhook verification and push handling | `apps/portal/chart/app/github.mjs` (webhook HMAC check, `/github/repo-webhook`, `deployPush`) |
| Phases | `apps/portal/chart/app/saas-steps.mjs` (`buildLabels`), `apps/portal/chart/app/builds.mjs` |
| Code-only rollouts | `apps/portal/chart/app/builds.mjs` (`codeOnly`), `docs/ENVIRONMENT-LIFECYCLE.md` |
| Pre-update backup | `docs/ENVIRONMENT-LIFECYCLE.md` (Pre-update backup), `apps/portal/chart/app/builds.mjs` comment at line 134 |
| Staging fresh copy | `apps/portal/chart/app/builds.mjs` (Odoo.sh Rebuild comment), `docs/ENVIRONMENT-LIFECYCLE.md` |
| Rollback | `apps/portal/chart/app/builds.mjs`, `apps/portal/chart/app/project-rollback.mjs` |
