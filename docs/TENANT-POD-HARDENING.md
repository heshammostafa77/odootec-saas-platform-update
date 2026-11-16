# Tenant pod hardening (security finding L2)

Odoo already ran as `odoo` (uid 100, gid 101) with no effective capabilities, but the pod
specs did not require it, and the three nginx pods ran as root. The hardening is now declared,
so an image that tries to run as root fails to start instead of running as root silently.

| Pod | Settings |
| --- | --- |
| Tenant Odoo Deployment (`odoo`, init `source`, legacy `build-addon`) and build Job Odoo containers | `runAsNonRoot`, `runAsUser: 100`, `runAsGroup: 101`, `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]`; pod `seccompProfile: RuntimeDefault` |
| nginx (`build-maintenance`, `subscription-expired`, `subscription-suspended`, nginx-mode `gateway` sidecar) | `nginxinc/nginx-unprivileged` (pinned), `runAsUser: 101`, `runAsGroup: 101`, same drops; pod `seccompProfile: RuntimeDefault` |

The user is set per container because the Odoo images name their user (`odoo`), and
`runAsNonRoot` needs a number. Every Odoo release image in HMLAB was checked to run as 100:101
(2026-11-16).

## Where it lives

- `apps/portal/chart/app/pod-hardening.mjs`: used by new Deployments (`project-workload.mjs`),
  every build rollout (`builds.mjs` `candidate()`) and build Jobs.
- nginx: `apps/portal/chart/templates/project-provisioning.yaml`; `nginxImage` must be an
  unprivileged nginx listening on 8080.
- Existing Deployments: `scripts/odoo-pod-hardening.mjs` prints strategic-merge patches
  (read-only) and skips Deployments whose build lock is held.

## Rollout (HMLAB)

1. Portal upgrade: the nginx pods restart on the unprivileged image. Check the maintenance and
   subscription pages respond (`/healthz` 200).
2. One Staging tenant: apply its patch, which restarts that Odoo pod, and check the login page and
   Connect.
3. The remaining tenants one at a time, waiting for each rollout. Each restart takes about a minute of
   downtime for that tenant, so do this in a quiet period.

## Rollback

Patch the Deployment back from its saved manifest, or set `nginxImage` back and upgrade the
portal. No data or volumes are affected.
