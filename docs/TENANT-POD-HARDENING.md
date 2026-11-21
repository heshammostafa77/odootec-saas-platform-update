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

## Database password not on the command line (security review N3)

The Odoo image's `/entrypoint.sh` turned the `PASSWORD` variable into `odoo --db_password <value>`,
so the password showed in `ps` and `/proc/<pid>/cmdline` inside the pod and on the worker. The
entrypoint skips that argument when `PGPASSWORD` is set, and Odoo (libpq) then reads the password
from the environment, which only the same user and root can read.

- `hardenOdooPod()` (`pod-hardening.mjs`) adds `PGPASSWORD` with the same `secretKeyRef` as
  `PASSWORD` to every Odoo-image container (`odoo`, `source`, `build-addon`). `PASSWORD` stays
  for the report.url sync, the Shell's `psql` and `HMLAB_SESSION_DSN`. Literal local-trust
  passwords in build Jobs are left alone, and an existing `PGPASSWORD` is never overridden.
- New Deployments and every build rollout get it. For existing Deployments,
  `scripts/odoo-pod-hardening.mjs` now also prints the `PGPASSWORD` env entry (env merges by
  name). Each patch restarts that tenant's Odoo, about a minute of downtime.
- Checked on 2026-11-21 in the disposable `build-e2e-test` pod (Odoo 20). With `PGPASSWORD` set,
  `odoo shell` connected and its process had no password argument. Without it, the argument was
  present.
- Image coverage: the entrypoints of `odoo@a97a7665…`, `odoo-platform@1004c6dc…`, `@c33c0afe…`,
  `@36d40fb7…` and `odoo-enterprise@0874db01…` support `PGPASSWORD`. The Odoo 18 release image
  `odoo-platform@95657447…` (`odooReleases[1]`) has an older entrypoint that still passes the
  argument. The extra variable changes nothing there, so that image needs a rebuild on a
  current base before 18 projects are covered. No running tenant used it on 2026-11-21.

Verify after rollout (count only, never print the value):

```sh
kubectl exec -n hmlab-projects deploy/<project>-odoo -c odoo -- sh -c \
  'grep -l -- "--db_pass[w]ord" /proc/[0-9]*/cmdline 2>/dev/null | wc -l'
```

The expected count is 0. The bracket in the pattern keeps `grep` from matching its own command
line.
