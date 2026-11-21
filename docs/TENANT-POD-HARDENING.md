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
  `@36d40fb7…` and `odoo-enterprise@0874db01…` support `PGPASSWORD`.
- Odoo 18. Upstream's 18.0 entrypoint always passes `--db_password`, because Odoo 17/18 do not
  read `PG*` variables for host, port and user. The password itself is different: Odoo 18 omits
  an empty `db_password` from its connection settings, and libpq then reads `PGPASSWORD`.
  `images/odoo-entrypoint/entrypoint-18.sh` is upstream 18.0 with one check that skips only the
  password argument when `PGPASSWORD` is set.
  - `append_layer.py` published it on 2026-11-21 as one layer on top of the unchanged 18 release
    image `@95657447…`: `registry.dev.odootec.com/odoo-platform@sha256:915d204fe35fea6b0bdbe312da54ee3e6b77a7fcb92beb8e1950e79bb080d954`
    (tag `18-enterprise-n3-b13dcd5`).
  - Read back from the registry: the 13 base layers and the image config are unchanged, plus one
    layer holding only `entrypoint.sh` (0755).
  - `values-hmlab-platform-modules.yaml` lists it for `18-enterprise`. The live portal values
    switch to it in a separate portal upgrade. No running tenant uses Odoo 18.
  - Runtime test on 2026-11-21 in the throwaway namespace `hmlab-n3-odoo18-test` (PSA
    `restricted`, deleted afterwards, no PVs). Each pod had a PostgreSQL 18.6 sidecar with
    SCRAM password authentication and Odoo with `PASSWORD` and `PGPASSWORD` from a random test
    Secret, as the portal sets them.
    - New image: the Odoo server started and installed `base`. `/web/login` and `/web/health`
      returned 200, and `odoo shell` read the database. **0** processes had the password
      argument, and the log had no errors.
    - Old image `@95657447…`: the same, but with 1 process carrying the argument.
  - Rebuild: run `append_layer.py` with `--dry-run` first. The layer is deterministic, so the same
    base and entrypoint give the same digest.

Verify after rollout (count only, never print the value):

```sh
kubectl exec -n hmlab-projects deploy/<project>-odoo -c odoo -- sh -c \
  'grep -l -- "--db_pass[w]ord" /proc/[0-9]*/cmdline 2>/dev/null | wc -l'
```

The expected count is 0. The bracket in the pattern keeps `grep` from matching its own command
line.
