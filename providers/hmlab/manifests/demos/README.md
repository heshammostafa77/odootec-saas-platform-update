# OdooTec Demos on HMLAB: infrastructure and install runbook

This runbook covers the infrastructure for the OdooTec Demos stack. The plan and API are in
`docs/demos-portal/PLAN.md` and `docs/demos-portal/ENGINE-API.md`.

The stack is fully separate from the SaaS/Project portal (`platform-setup`), the Store
and customer projects. **Nothing here is applied automatically.** Each numbered step
is a separate, approved operation.

## Rules for every step

- **Cluster access:** use
  `sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf` and
  `sudo -n helm --kubeconfig /etc/kubernetes/admin.conf`. Confirm the context is
  `kubernetes-admin@kubernetes`.
- **Before you start:** record `helm list -A` and
  `kubectl get gateway hmlab-gateway -n metallb-test -o yaml`.
- **Releases that must not change:** `platform-setup`, `platform-ui-preview`,
  `hmlab-terminal-assets` and `odootec-store` keep their revisions. Compare them again
  at the end.
- **Secrets:** create them from protected files. Never print a Secret value or put it
  in Git, shell history or logs.

## What gets created

| Object | Where | File |
| --- | --- | --- |
| Namespaces `demos-engine` and `odootec-demos` (`demos-projects` belongs to the engine release) | cluster | `namespaces.yaml` |
| StorageClasses `demos-capped-local` (demo instances) and `hmlab-demos-db-local` (the two app databases), plus the two app-database PVs | cluster | `storage.yaml` |
| Demo volume pool PVs, `hmlab-demos-<worker>-pool-NN` | cluster | `pool-pvs.py` (generated) |
| CNPG `demos-engine-catalog` and `odootec-demos-db` | `demos-engine`, `odootec-demos` | `databases.yaml` |
| RustFS ObjectStores and daily ScheduledBackups for the two app databases | same | `backups.yaml` |
| Certificate `hmlab-demos-wildcard` for `*.demos.dev.odootec.com` | `metallb-test` | `certificate.yaml` |
| **Shared:** a new `https-demos` listener on `hmlab-gateway`; the existing listeners are unchanged | `metallb-test` | `gateway-listener.json` |
| DNS: A `*.demos` → `41.32.30.29`, DNS only | Cloudflare zone `odootec.com` | by hand |

## Install order

1. **GitHub App (the user).**
   - Register a private App named **OdooTec Demos**.
     - Permission: Repository contents, read-only.
     - Webhook: inactive.
     - Callback URL: an unused placeholder.
   - Install it on the template repositories only.
   - Save these credential files privately: App ID, client ID, client secret,
     private key, and a random webhook secret.
   - Note the installation ID.

2. **DNS (approved).** In Cloudflare zone `odootec.com`, create A `*.demos` →
   `41.32.30.29`, proxy off (DNS only). Then check that `dig +short x.demos.dev.odootec.com`
   returns `41.32.30.29`.

3. **Volume pool on the workers (approved; run on each of `k8s-w01` and `k8s-w02`).**
   - Each demo needs **two** 2 GiB volumes on the same worker. At the cap of 20 demos,
     that is 10 pairs per worker: 20 volumes and 40 GiB of fully allocated files on each
     worker.
   - Before you start, check that each worker still has more than 60 GiB free.
   - Use the same layout as the production pool (`docs/CHECKPOINT.md`, "Production
     storage pool expansion"): one fully allocated backing file per volume, ext4, a
     systemd mount enabled at boot, and the volume data in a `data` directory inside the
     mount.
   - Applied on 2026-11-19 for the proof of concept with 4 volumes per worker (2 demos per worker),
     exactly matching the production pool unit (`Options=loop,nosuid,nodev`, `data` as `root:tape` 2770
     inside a `root:tape` 710 parent). Raise `n` and `maxRunning` together to grow the pool.

   ```sh
   # From a machine with SSH to the workers. The argument is that worker's app-database folder.
   cat > /tmp/demos-pool.sh <<'SCRIPT'
   set -eu
   db="$1"
   root=/var/lib/hmlab-volumes/demos-capped
   install -d -m 0710 -o root -g tape "$root"
   for n in 01 02 03 04; do
     p="$root/pool-$n"; img="$p.img"; u=$(systemd-escape -p --suffix=mount "$p")
     if [ ! -e "$img" ]; then fallocate -l 2G "$img"; chmod 600 "$img"; mkfs.ext4 -q "$img"; fi
     install -d -m 0755 "$p"
     printf '[Unit]\nDescription=OdooTec Demos capped volume\n\n[Mount]\nWhat=%s\nWhere=%s\nType=ext4\nOptions=loop,nosuid,nodev\n\n[Install]\nWantedBy=local-fs.target\n' "$img" "$p" > "/etc/systemd/system/$u"
   done
   systemctl daemon-reload
   for n in 01 02 03 04; do
     p="$root/pool-$n"
     systemctl enable --now "$(systemd-escape -p --suffix=mount "$p")"
     install -d -m 2770 -o root -g tape "$p/data"
   done
   install -d -m 2770 -o root -g tape "/var/lib/hmlab-volumes/$db"
   SCRIPT
   ssh k8s-w01 'sudo bash -s demos-engine-catalog' < /tmp/demos-pool.sh
   ssh k8s-w02 'sudo bash -s odootec-demos-db' < /tmp/demos-pool.sh
   ```

   Then generate and apply the PVs:

   ```sh
   python3 pool-pvs.py --per-worker 4 > /tmp/demos-pool.yaml
   kubectl apply -f /tmp/demos-pool.yaml
   ```

   The script also creates the two app-database folders (`demos-engine-catalog` on `k8s-w01`,
   `odootec-demos-db` on `k8s-w02`).

4. **Namespaces, storage, certificate (approved).**

   ```sh
   kubectl apply -f namespaces.yaml -f storage.yaml -f certificate.yaml
   ```

   Wait for `kubectl get certificate hmlab-demos-wildcard -n metallb-test` to show
   `READY True`.

5. **Gateway listener (approved; shared object).**

   ```sh
   kubectl get gateway hmlab-gateway -n metallb-test -o json > /tmp/gateway-before.json
   kubectl patch gateway hmlab-gateway -n metallb-test --type=json --patch-file gateway-listener.json
   ```

   - The patch's `test` operation fails safely if the listener order is not the one
     recorded on 2026-11-19 (`http`, `https-dev`).
   - Diff the spec before and after: only the `https-demos` listener may be added.
   - Check that `https-dev` still serves `portal.dev.odootec.com` and a customer
     address.

6. **Secrets (approved; values from protected files).**

   | Namespace | Secret | Keys |
   | --- | --- | --- |
   | `demos-engine` | `demos-engine-auth` | `password` |
   | `demos-engine` | `demos-engine-session` | `session-key` (at least 32 characters) |
   | `demos-engine` | `demos-github-app` | `app-id`, `client-id`, `client-secret`, `private-key`, `webhook-secret` |
   | `demos-engine` | `demos-connect` | as `project-connect` in `hmlab-platform` (new random value) |
   | `demos-engine` | `demos-engine-catalog-portal` | `username` (`portal_catalog_app`), `password`; type `kubernetes.io/basic-auth`. Not `demos-engine-catalog-app`, which CloudNativePG creates for the database owner |
   | `demos-engine` | `demos-engine-catalog-ca` | created by CloudNativePG; nothing to do |
   | `demos-engine` and `odootec-demos` | `demos-provider` | `token`; the **same** random token in both |
   | `demos-engine`, `demos-projects` and `odootec-demos` | `hmlab-registry-pull` | copy of the registry pull Secret |
   | `demos-engine` and `odootec-demos` | `hmlab-rustfs` | copy, as for `odootec-store` |
   | `odootec-demos` | `odootec-demos-session`, `odootec-demos-mfa`, `odootec-demos-smtp` | see `apps/demos` chart values; SMTP for `demos@odootec.com` |

7. **Databases (approved).**

   ```sh
   kubectl apply -f databases.yaml -f backups.yaml
   ```

   - Wait until both clusters are healthy.
   - On the engine catalog's primary, apply the two scripts as `postgres`:
     `kubectl exec -i -n demos-engine demos-engine-catalog-1 -c postgres -- psql -U postgres -d platform -v ON_ERROR_STOP=1 < scripts/platform-catalog-fresh.psql`,
     then the same with `scripts/demo-templates.psql`.

8. **Demo engine (approved).** After PR "Portal: demo engine mode" is merged:

   ```sh
   helm upgrade --install demos-terminal-assets ./apps/portal/terminal-chart -n demos-engine
   helm upgrade --install demos-engine ./apps/portal/chart -n demos-engine \
     -f environments/hmlab-demos/engine.yaml --set-string github.installationId=<id>
   ```

   - The engine must have no public route: `kubectl get httproute -A` shows only
     `demos-https-redirect` in `metallb-test` for it.
   - `/healthz` must answer 200 on the Pod.

9. **Demos portal (approved).** Install `odootec-demos` from `apps/demos/chart` (its own
   PR). Then **the user** creates `hmr@odootec.com` with the admin CLI and enrolls
   Google Authenticator.

10. **Verify:**
    - `https://portal.demos.dev.odootec.com` loads.
    - In Admin → Templates, map one template and run **Test this commit**.
    - With an example consultant account, a demo becomes Ready at
      `<label>.demos.dev.odootec.com`, Odoo cannot send mail, and removing the demo deletes
      its objects and frees its volumes.
    - `helm list -A` shows the four protected releases unchanged, and customer login
      pages answer 200.

## Rollback and removal

Work in reverse order:

1. `helm uninstall odootec-demos -n odootec-demos` and
   `helm uninstall demos-engine -n demos-engine`.
2. Delete namespaces `odootec-demos`, `demos-projects` and `demos-engine`. Take a final
   `pg_dump` first if wanted.
3. Remove the listener: find its index in `spec.listeners`, then
   `kubectl patch gateway hmlab-gateway -n metallb-test --type=json -p '[{"op":"remove","path":"/spec/listeners/<index>"}]'`.
   Delete Certificate `hmlab-demos-wildcard` and Secret `hmlab-demos-wildcard-tls`.
4. Delete the pool and app-database PVs (`hmlab-demos-*`) and both StorageClasses. On
   each worker, disable the `demos-capped` mount units and delete their backing files.
5. Delete the `*.demos` DNS record. The user removes the **OdooTec Demos** GitHub App.

None of these steps touch `hmlab-platform`, `hmlab-projects`, `odootec-store`, the
`https-dev` listener or customer data.
