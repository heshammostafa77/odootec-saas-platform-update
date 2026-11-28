# HMLAB security review — 2026-11-21

Read-only review of the HMLAB lab: the Kubernetes cluster (`k8s-cp01`, `k8s-w01`, `k8s-w02`,
v1.37.2) and the three Ubuntu nodes. It re-checks the
[2026-11-15 audit](../CHECKPOINT.md#store-sign-up-email-verification-deployed) (H1–L5, all
recorded as fixed on 2026-11-16) and the
[post-audit follow-ups](../POST-AUDIT-WORK-2026-11-16.md#3-security-follow-ups-prs-32--38), and
adds new findings.

**Nothing was changed** on the cluster, the nodes or Proxmox. Two commands only looked like
changes: `kubectl label --dry-run=server` (Pod Security preview) and one `kubectl exec` into the
disposable `build-e2e-test` Odoo pod, which counted processes with `--db_password` and did not
print the value. No customer tenant was touched. No secret values were read or printed. Secret
material was compared only by hash prefix, and backup contents were not read.

Live baseline: `platform-setup` 233, `platform-ui-preview` 88, `odootec-store` 74,
`demos-engine` 13, `openebs-lvm` 1 (lvm-localpv 1.10.1), CNPG 1.30.1. The OpenEBS `hmlab-lvm`
database migration was in progress during the review. Its PVCs, PVs and CNPG clusters were only
listed.

## Summary

| ID | Severity | Finding | First fix |
| --- | --- | --- | --- |
| [N1](#n1-portal-identity-can-mount-any-node-path-as-root) | ~~High~~ **Fixed 2026-11-21** | Portal and demos-engine identities can create `local` PVs at any node path. Pod Security does not check PVs, so a compromised portal can mount a node's `/` as root. | ValidatingAdmissionPolicy on PVs |
| [N2](#n2-one-object-store-key-for-every-backup) | ~~High~~ **Mostly fixed 2026-11-21** | One RustFS admin key in 8 namespaces reached every backup. Now each namespace has its own prefix-scoped key, and backups are versioned with a COMPLIANCE lock. Still open: tenants share one key, keys can list names bucket-wide, and there is no client-side encryption. | Per-tenant keys (portal code), encryption |
| [N3](#n3-odoo-database-password-on-the-command-line) | ~~Medium~~ **Fixed 2026-11-21** | The Odoo DB password was on the process command line. It is now off on all HMLAB tenants and in every release image. | `PGPASSWORD` in the pod env (#272), Odoo 18 entrypoint (#281) |
| [N4](#n4-secrets-are-not-encrypted-in-etcd) | Medium | Secrets are not encrypted at rest in etcd. | `EncryptionConfiguration` |
| [N5](#n5-leftover-rehearsal-namespaces-hold-database-copies) | ~~Medium~~ **Fixed 2026-11-21** | Leftover rehearsal namespaces hold database copies, including a restored platform DB, with no NetworkPolicy and no PSA label, and they hold the shared RustFS key. | Retired, data wiped |
| [N6](#n6-production-gateway-and-wildcard-keys-share-a-test-namespace) | ~~Medium~~ **Fixed 2026-11-21** | The production Gateway and wildcard TLS keys are in `metallb-test`, next to a root `nginx:stable` test app that is exposed on its own LoadBalancer. | Moved to `hmlab-gateway` |
| [N7](#n7-portal-rbac-is-broad-inside-hmlab-projects) | Medium → **workload policy live 2026-11-21** | Portal RBAC in `hmlab-projects` covers exec, Secrets and Deployments for every tenant. An admission policy now limits what the portal can create (#327). Still open: exec and Secret access across tenants (tenant isolation, planned for DigitalOcean). | Admission guard on portal-created pods (done), tenant isolation |
| [N8](#n8-pod-security-admission-gaps) | ~~Medium~~ **Fixed 2026-11-22** | `hmlab-projects` and `demos-projects` now enforce `restricted` (portal 244, demos-engine 17). Every namespace now has an explicit level (2026-11-22, #363). | Label the clean namespaces |
| [N9](#n9-namespaces-without-default-deny) | ~~Low~~ **Fixed 2026-11-22** | The projects namespaces deny ingress by default, and every tenant and platform database has an egress allow list (#341, #349). Infrastructure namespaces deny ingress too (2026-11-22, #363). `metallb-test` was retired with N6. | Default-deny ingress |
| [N10](#n10-short-hsts) | ~~Low~~ **Fixed 2026-11-21** | HSTS was `max-age=300`. It is now one year on the portal (242), Store (76) and demos (10). | Done |
| [N11](#n11-images-without-digests) | Low → **pinned 2026-11-22** | Platform-owned images without digests. The UI previews, `construction-disk` and the etcd snapshot job are now pinned; the registry already was. PostgreSQL in HMLAB database Clusters stays on its tag on purpose (DigitalOcean pins it). | Pin digests |
| [N12](#n12-containers-without-limits) | Low → **platform databases fixed 2026-11-21/22** | `platform-db`, the subscription placeholders and the Barman sidecars of all four platform databases have memory limits (#333, this PR). Still open: infrastructure pods, at their charts' next upgrade. | Set limits |
| [N13](#n13-node-hardening) | Low | sshd forwarding is enabled, nodes have no host firewall, and auditd is off. | sshd drop-in and nftables allowlist |
| [N15](#n15-tenant-volumes-are-not-encrypted-at-rest) | Medium | Tenant volumes, both `hmlab-lvm` and the old `local` PVs, are not encrypted at rest. | LUKS under the VG, then an online `pvmove` |
| [N14](#n14-stale-h1-verification-step) | ~~Info~~ **Fixed 2026-11-21** | The H1 runbook expects 404 for a removed path that now returns 401. | Done |

## Re-check of the 2026-11-15 audit

| Finding | Status on 2026-11-21 | Evidence |
| --- | --- | --- |
| H1 internal APIs | **Holds** | `platform-setup-internal:8081` and `odootec-store-internal:4174` are ClusterIP. The public routes are `/`, `/api/projects` and the Shell socket only. Public `/api/internal/managed-saas` and `/api/internal/saas-subscriptions` return 404 (see N14). |
| H2 Store admin codes | Holds (code) | The Store image is from `main`. Not re-tested with an admin account. |
| M1 owner by GitHub id | **Holds** | `github.ownerId` is set in the installed values. |
| M2 Store sign-in limits | **Holds** | `STORE_TRUST_PROXY=1` on `odootec-store-web`. |
| M3 database NetworkPolicies | **Holds** in `hmlab-projects`, `demos-projects`, `hmlab-platform`, `odootec-store`, `odootec-demos` and `demos-engine` | Every tenant DB accepts 5432 only from its own project and job labels. **Not** in the rehearsal namespaces (N5). |
| M4 tenant and session keys | **Holds** | `platform-setup-session` exists. |
| L1 CSP | **Holds** | Enforced CSP, `X-Frame-Options: DENY` and `nosniff` on portal, Store and demos. |
| L2 tenant pod hardening | **Holds** for running Odoo and nginx pods | Build backup Job pods still lack `runAsNonRoot` (N8). |
| L3 Shell audit | Holds (code) | Not re-tested. 2026-11-28: the record also held answers at hidden prompts (passwords); fixed in code so non-echoed input is not recorded and records expire after 90 days (see `docs/SHELL-AUDIT.md`). |
| L4 pilot retired | **Holds** | The `odootec-construction-pilot` namespace is gone. |
| L5 sign-up verification | Holds (code) | Not re-tested. |
| Post-audit 3.4 monitoring NetworkPolicies | **Holds** | 8 policies, default-deny ingress. |
| Post-audit 6.5 encrypted off-host etcd snapshot | **Holds** | CronJob `kube-system/etcd-offhost-snapshot` is present. Same object-store key as everything else (N2). |

## What is in good shape

- **Nodes:** Ubuntu 24.04.5 and kernel `6.8.0-149` on all three nodes. Unattended upgrades are enabled and ran this morning, with **0 pending security updates** and no reboot needed. Only kubeadm, kubelet and kubectl are held, which is intended. SSH password and keyboard-interactive login are off, and no account has a usable password. root has no authorized keys. AppArmor is enabled and NTP is synced.
- **Kubelet:** anonymous auth is off, authorization is `Webhook`, and certificate rotation is on.
- **API server:** `Node,RBAC` authorization and `NodeRestriction` are on. Audit logging is on (`blocking`, 7 days, 32 × 128 MB).
- **Only `system:masters` and `kubeadm:cluster-admins` hold `cluster-admin`.** No application ServiceAccount has wildcard verbs or resources. Wildcards appear only in Kubernetes controllers and in operator CRD groups (MetalLB, OpenEBS).
- **Tenant Odoo pods** accept ingress only from `envoy-gateway-system` on 8069 and 8072. Egress goes only to their own database and DNS, so tenants cannot reach each other, the platform DB or the Kubernetes API. Odoo, nginx and app pods use `automountServiceAccountToken: false`. The Odoo DB manager returns 404, and Odoo runs with `--no-database-list`.
- **TLS:** TLS 1.0 and 1.1 are refused, and TLS 1.2 and 1.3 are accepted. HTTP is redirected to HTTPS with 301. The Let's Encrypt wildcards for `*.dev` and `*.demos.dev` are valid until February 2027. The registry requires authentication (`/v2/` returns 401).
- **Secrets in configuration:** no secret-shaped values in any ConfigMap. The only match was code in `tenant-password.mjs`. Helm values have no plaintext secrets: `seedSecrets` holds Secret names. Git history (all refs) has no private keys or cloud, GitHub or Slack tokens. The one `*_TOKEN` literal is a dictionary-word test placeholder in Store tests.
- **Workload images in `hmlab-projects`** are digest-pinned (Odoo and `nginx-unprivileged`).

## Odoo deployment checklist (2026-11-22)

Compared with Odoo's on-premise security checklist and the OWASP notes on odoo.com/security. The
OWASP items are built into Odoo itself. Tenant environments already have:

- the database manager off: `--no-database-list`, plus `/web/database` returning 404 at the
  gateway. In Odoo 18 and 19, `list_db = False` also refuses dump, drop and restore over `/jsonrpc`,
  whatever master password is sent; Odoo 20 has no database RPC service.
  **Correction (2026-11-25):** Odoo 10 never checks `list_db` before these calls, only the master
  password, which was still its default `admin`: a public `/jsonrpc` `db.dump` was accepted on
  `odoo10-test`. Fixed by `hmlab_shared_state` (Odoo 10 `database_manager.py`: every master-password
  check fails while `list_db` is off) and by the gateway now returning 404 for `/xmlrpc/db` and
  `/xmlrpc/2/db`.
- one database per pod (`-d odoo`);
- `--proxy-mode`, with the client address taken only from the trusted hop;
- TLS and HSTS;
- worker limits;
- no demo data;
- a random admin password;
- a non-superuser database owner;
- egress to its own database and DNS only;
- separate staging;
- daily immutable backups.

The session cookie is `HttpOnly; Secure; SameSite=Lax` (checked live on a demo instance).

Added in #366, **live 2026-11-22** (`demos-engine` 27, `platform-setup` 264):

- **Sign-in throttling** in the tenant gateway: 30 sign-in POSTs a minute per client address,
  burst 20, then 429. It covers `/web/login`, `/web/session/authenticate`, `/web/reset_password` and
  `/web/signup`. Page loads and `/jsonrpc` are not limited; Odoo's own cooldown after 5 failures
  still applies. Tested with the real gateway image: 21 of 40 POSTs passed, every GET passed.
- **The database manager cannot be switched back on:** the workload admission policy refuses an Odoo
  web-server container without `--no-database-list`. This replaces a per-environment master
  password, which Odoo never consults while the manager is off. All 16 live Odoo Deployments comply,
  and 7 sandbox admission cases passed. `scripts/check.sh` guards all three.

## Findings

### N1 Portal identity can mount any node path as root

> **Fixed for the portal on 2026-11-21 (portal 246).** `storage.mode: csi` was tried first and
> rejected: the CSI admission skips workers whose `csinodes` entry has no attach limit, and OpenEBS
> LVM reports none, so every new environment would have been refused.
>
> Instead, `checkLocalCapacity` and `localVolumeRecycling` are off. Every environment is growable on
> `hmlab-lvm`, so both settings no longer did anything. `kubectl auth can-i` shows the portal's
> ServiceAccount can no longer create or delete PVs. It keeps `get`, `list` and `patch`, which
> growable cleanup needs. `scripts/check.sh` fails if HMLAB's values grant create or delete again.
>
> Still open:
>
> - **demos-engine:** fixed the same day (demos-engine 20). Its demos are growable on `hmlab-lvm`. A
>   sweep of every bound ServiceAccount finds only `kube-system/persistent-volume-binder` and the
>   OpenEBS LVM controller able to create PVs.
> - PV `patch` is limited by the ValidatingAdmissionPolicy `<namespace>-<release>-pv-patch`, live
>   since portal 250 and demos-engine 21,
>   (`apps/portal/chart/templates/pv-patch-policy.yaml`). Each release's ServiceAccount may only switch
>   an OpenEBS CSI volume's reclaim policy to `Delete`. A live sandbox test showed that `claimRef`,
>   capacity, class, labels and finalizers are all refused, along with `Delete` on a local PV.

**High.** `platform-setup` (ServiceAccount `hmlab-platform/platform-setup`) and
`demos-engine` have cluster-wide `persistentvolumes` create/delete (and patch for the portal)
through the `*-storage-reader` ClusterRoles. In the namespaces where they also create
PVCs and Deployments (`hmlab-projects`, `demos-projects`), they can:

1. create a `local` (or `hostPath`) PV with `path: /` pinned to a node,
2. bind it with a PVC,
3. run a Deployment as uid 0 (allowed by `baseline`) that mounts it.

Pod Security Admission evaluates only the pod spec, so a PVC-backed host path passes `baseline`
and `restricted`. Because the portal is internet-facing, an RCE or SSRF-to-API in the portal
becomes root on a node, and from there the cluster. The portal legitimately creates only
`local` PVs under `/var/lib/hmlab-volumes/` (`volume-recycling.mjs`), and all 137 live `local` PVs
are there (one `/var/lib/hmlab-operations`). OpenEBS PVs are created by the CSI provisioner, not
the portal.

**Fix:** a `ValidatingAdmissionPolicy` and binding on `persistentvolumes` CREATE/UPDATE, matched
to the two ServiceAccounts, that requires `spec.local.path` to start with `/var/lib/hmlab-volumes/`,
rejects `hostPath` and every other volume source, and requires `persistentVolumeReclaimPolicy:
Retain`. Ship it in the portal chart next to the ClusterRole. Test in a disposable namespace
first: an allowed PV, a `/` PV and a `hostPath` PV. N8 (`restricted`) then also removes uid 0.

**After the OpenEBS migration** the fix is simpler. With every tenant database on `hmlab-lvm`,
the OpenEBS CSI provisioner (`openebs-lvm-controller-sa`) creates the PVs, and the portal no longer
needs to create or patch PVs. Remove `create` and `patch` on `persistentvolumes` from both
`*-storage-reader` ClusterRoles, along with the `local`-PV path in `volume-recycling.mjs`. Keep
`get`/`list`, plus `delete` only if retirement still releases PVs. The admission policy is the
stop-gap until then. It matches only the portal and demos-engine ServiceAccounts, so it does not
affect OpenEBS provisioning.

### N2 One object-store key for every backup

> **Step 1 done on 2026-11-21.** Versioning is **Enabled** on `hmlab-postgres`, with the
> lifecycle rule `hmlab-noncurrent-30d`, which was set first:
>
> - non-current versions expire after 30 days
> - orphaned delete markers are removed
> - incomplete multipart uploads are aborted after 7 days
>
> Checks:
>
> - A probe object that was overwritten and then deleted kept its earlier version readable.
> - A fresh `platform-db` WAL archived with a real version ID, and all four Barman clusters still
>   report `ContinuousArchivingSuccess`.
>
> At enablement the bucket held 2.55 GiB in 1,364 objects (about 0.28 GiB a day) on a 100 GiB
> disk.
>
> **Object lock: COMPLIANCE, 14 days** (11:03 UTC). The shared key was shown to bypass
> GOVERNANCE, so COMPLIANCE was chosen.
>
> - Every object written since then cannot be deleted or overwritten for 14 days, even with the
>   shared key.
> - Barman WAL and the tenant backup Job were both checked writing locked objects.
> - Objects from before 11:03 are protected by versioning only.
>
> **Steps 2–4 done on 2026-11-21** (PR #288, `providers/hmlab/rustfs/scoped_keys.py`). Each
> namespace's `hmlab-rustfs` now holds its own RustFS user, which can read, write and delete only
> its prefixes:
>
> | Namespace | User | Prefixes |
> | --- | --- | --- |
> | `demos-engine` | `hmlab-demos-engine` | `demos-engine/` |
> | `odootec-demos` | `hmlab-odootec-demos` | `odootec-demos/` |
> | `odootec-store` | `hmlab-odootec-store` | `odootec-store-db/` |
> | `kube-system` | `hmlab-etcd-snapshot` | `hmlab-etcd/` |
> | `hmlab-projects` | `hmlab-project-backups` | `portal-project-backups*` |
> | `hmlab-platform` | `hmlab-platform` | `platform-db/` + `portal-project-backups*` (one Secret for Barman and the portal) |
>
> - The rehearsal copies are deleted. A sweep of every Secret found the admin key only in
>   `kube-system/hmlab-rustfs-admin`.
> - **Listing is bucket-wide** (owner decision): RustFS evaluates Barman's HeadBucket as an
>   unconditioned `s3:ListBucket`, so every key sees object names and sizes but not contents.
> - Still open:
>   - Tenants share the `hmlab-project-backups` key. Per-project keys need portal code.
>   - ~~The admin key is still in-cluster.~~ **Done 2026-11-21:** the key is in the password manager
>     ("HMLAB RustFS admin"), and `kube-system/hmlab-rustfs-admin` is deleted. `scoped_keys.py` reads
>     it from the environment for each run (#337). A hash sweep of every Secret finds no copy. Older
>     encrypted external backups on Proxmox still hold it; new ones do not.
>   - Backups have no client-side encryption.

**High.** The Secret `hmlab-rustfs` holds the **same** access key (identical hash) in
`hmlab-platform`, `hmlab-projects`, `odootec-store`, `odootec-demos`, `demos-engine`,
`kube-system`, `hmlab-restore-test` and `hmlab-odoov20-restore`. It reaches the bucket
`hmlab-postgres` on `10.0.0.54:9000`, which holds:

- every tenant's daily dump (all 9 `*-daily` CronJobs in `hmlab-projects` mount it),
- platform, Store, demos and demos-engine WAL and base backups (Barman `ObjectStore`s),
- the encrypted etcd and PKI snapshot (`hmlab-postgres/hmlab-etcd/`).

Anyone who can read one of these Secrets, or run code in one tenant backup pod, can read every
customer's database dump and **delete all backups** (ransomware path). The Barman ObjectStores
set no `data.encryption` or `wal.encryption`. `hmlab-platform`, `hmlab-restore-test` and
`hmlab-odoov20-restore` set no `retentionPolicy`, and three ObjectStores point at the bucket
root. Bucket versioning and object lock were **not checked**, because that would use the
credential.

**Fix, in order:**

1. Turn on bucket versioning and object lock (governance, about 14 days) on RustFS, and check
   whether any older off-host copy exists (see the separate external-backup work).
   **Done 2026-11-21: versioning, noncurrent expiry and COMPLIANCE object lock for 14 days.**
2. Create RustFS users per purpose with prefix-scoped policies: tenant dumps (`PutObject` only on
   `hmlab-postgres/projects/*`), one per CNPG namespace (its prefix only), and etcd (a separate
   bucket). The portal's restore path gets a read-only user.
3. Replace each namespace's `hmlab-rustfs` with its scoped Secret, one namespace at a time, and
   verify the next scheduled backup.
4. Delete the copies in the rehearsal namespaces (N5). Set `retentionPolicy` and per-namespace
   `destinationPath` for `hmlab-platform`.

### N3 Odoo database password on the command line

> **Fixed on 2026-11-21.** PR #272 (`3f12f30`) uses a smaller fix than the one proposed below.
> The image's `/entrypoint.sh` skips `--db_password` when `PGPASSWORD` is set, so
> `hardenOdooPod()` now adds `PGPASSWORD` (same `secretKeyRef` as `PASSWORD`) to every
> Odoo-image container. The start command is unchanged.
>
> - Live in portal `platform-setup` 236 and `demos-engine` 14.
> - All 15 tenants were patched one at a time and show 0 processes with the argument.
> - Odoo 18: upstream's 18.0 entrypoint always passes the password. PR #281 published the 18
>   release image with an entrypoint that skips it when `PGPASSWORD` is set (`@915d204f…`),
>   tested against a real database. The portal has served it since revision 238.
>
> Rollout record:
> [CHECKPOINT.md](../CHECKPOINT.md#odoo-database-password-off-the-command-line-portal-236-demos-14-and-all-tenants-2026-11-21).
> Details: [TENANT-POD-HARDENING.md](../TENANT-POD-HARDENING.md#database-password-not-on-the-command-line-security-review-n3).
>
> The original finding follows.

**Medium. Confirmed.** In the disposable `build-e2e-test-odoo` pod, PIDs 1, 15 and 17 have
`--db_password` in `/proc/<pid>/cmdline`. The portal does not add it.
`apps/portal/chart/app/project-workload.mjs` puts the password in env `PASSWORD` from
`<db>-app` (`env.unshift(fromSecret('PASSWORD', ...))`). `reportUrlStart` then runs
`exec /entrypoint.sh "$@"`. The upstream Odoo `/entrypoint.sh` `check_config "db_password" "$PASSWORD"`
appends `--db_password <value>` to `odoo` and `wait-for-psql.py`. It re-reads `db_password`
from `$ODOO_RC` if one is set and **still passes it as an argument**, so moving the password into
`odoo.conf` alone does not help.

Who can see it: any process in the pod, including portal Shell sessions. `ps` on the worker
shows it to any node user, and so does the `hostPID` node-exporter. It can also end up in crash
reports or process listings collected by monitoring.

**Fix (proposed; superseded by the `PGPASSWORD` fix above):** stop calling `/entrypoint.sh` in `reportUrlStart`. The wrapper already has
`HOST`, `USER` and `PASSWORD`:

```sh
export PGPASSWORD="$PASSWORD"; unset PASSWORD
exec odoo "$@" --db_host "$HOST" --db_port 5432 --db_user "$USER"
```

With no `db_password` option, Odoo connects through psycopg2 and libpq, which read `PGPASSWORD`
from the environment. The environment is readable only by the same uid and root, not through
`ps`. Keep the existing readiness probe in place of `wait-for-psql.py`. `HMLAB_SESSION_DSN`
also carries the password in env. Leave it, or read it from `PGPASSWORD` in the module. Apply
the same change to build Job Odoo containers (`builds.mjs`) and to the demos-engine copy. Roll
out as in [TENANT-POD-HARDENING.md](../TENANT-POD-HARDENING.md): one Staging tenant first, then
one tenant at a time. Each restart takes about a minute of downtime.

### N4 Secrets are not encrypted in etcd

**Medium.** `kube-apiserver` has no `--encryption-provider-config`, so every Secret (DB passwords,
tenant keys, the RustFS key, the GitHub App key) is stored in plaintext in `/var/lib/etcd` on
cp01 and in any unencrypted etcd copy. The off-host snapshots are already AES-256 encrypted.

**Fix:** an `EncryptionConfiguration` with `secretbox` (or `aescbc`) for `secrets`, with the key
file at `/etc/kubernetes/enc/` (0600). Add the flag and mount to the static Pod manifest, then
run `kubectl get secrets -A -o json | kubectl replace -f -` to rewrite the Secrets. Add the key
to the etcd snapshot bundle and the owner's password manager **before** enabling it, or
restores will fail. Back up the etcd snapshot first. This briefly restarts the API server.

### N5 Leftover rehearsal namespaces hold database copies

> **Fixed on 2026-11-21 (13:47 UTC, owner approved).** `hmlab-restore-test`, `hmlab-odoov20-restore`,
> `hmlab-failover-pilot` and `hmlab-c-2gi-rehearsal` are deleted, along with:
>
> - their CNPG clusters (`platform-db-restore`, `odoov20-first-restore`, `odoo-pilot-db`),
> - their Odoo deployments,
> - their 4 local PVs and the 3 storage classes used only by them.
>
> The data directories on w01 and w02 (about 1.7 GB) are removed. The live platform DB and the
> `odoov20-db/` backups in RustFS are untouched. The removal frees the blocks but does not
> overwrite them; disk encryption (N15) is what protects deleted data.

**Medium.** `hmlab-restore-test` (`platform-db-restore`, a restore of the **platform** DB),
`hmlab-odoov20-restore` (`odoov20-first-restore`) and `hmlab-failover-pilot` (`odoo-pilot-db`
×2) run PostgreSQL with **no NetworkPolicy selecting the DB pods** and no PSA label. Any pod in
the cluster can reach 5432 there, though a password is still required. Two of them hold the shared
RustFS key (N2). `hmlab-c-2gi-rehearsal` and `hmlab-transfer` are fine: deny-all, and SFTP with a
policy.

**Fix:** confirm with the owner that the rehearsals are finished. Then retire these namespaces
the usual way (final note in the checkpoint, delete the Cluster and namespace, keep or release the
PVs deliberately). Do this **after** the OpenEBS migration finishes. Until then, apply a
default-deny ingress policy that allows only `cnpg-system` on 8000.

### N6 Production gateway and wildcard keys share a test namespace

> **Fixed on 2026-11-21 (14:28–14:47 UTC).** The Gateway, its EnvoyProxy, both wildcard Certificates
> and their Secrets now live in `hmlab-gateway`, which enforces `restricted`. The test nginx app
> and `metallb-test` are deleted. The cut-over moved `10.0.0.60` between two parallel gateways in
> about 3 s, and a 0.5 s probe saw no failed request. All 41 routes and all 9 releases point at
> `hmlab-gateway/hmlab-gateway`. See the checkpoint entry.

**Medium.** The only public Gateway `hmlab-gateway`, its HTTPS redirects and the wildcard
`hmlab-dev-wildcard-tls` and `hmlab-demos-wildcard-tls` Secrets live in namespace `metallb-test`.
The same namespace runs `nginx:stable` (mutable tag, root, no limits, no NetworkPolicy, no PSA).
It is exposed on LoadBalancer `nginx-lb` at `10.0.0.69:80` and routed on the Gateway as
`test.hmlab.local` (returns 200 through `10.0.0.60`). Two risks follow. A compromise of the test
app lands next to the wildcard private keys. And the namespace's name invites someone to delete
it as a test leftover, which would take every public site and both certificates down.

**Fix:** delete the `nginx` Deployment, the `nginx-lb` Service and the `nginx-test` HTTPRoute,
which is the only test traffic. Label the namespace `restricted`. Later, as a planned change, move
the Gateway, Certificates and redirect routes to a dedicated `hmlab-gateway` namespace, and update
the `allowedRoutes` selector and every HTTPRoute `parentRef`. That move needs a short cutover.

### N7 Portal RBAC is broad inside hmlab-projects

> **2026-11-21, workload policy live** (#327; portal 254, demos-engine 23). `templates/workload-policy.yaml`
> renders four ValidatingAdmissionPolicies per portal: one each for Deployments, Jobs, CronJobs
> and CNPG Clusters. They match only the release ServiceAccount in its projects namespace, on
> CREATE and UPDATE. Every pod template must:
>
> - use an image from `github.provisioning.workloadPolicy`, in init containers too;
> - run as the `default` ServiceAccount with `automountServiceAccountToken: false` and no projected
>   token;
> - reference only the `hmlab-registry-pull` pull Secret.
>
> A Cluster must name an allowed PostgreSQL image and no image catalog.
>
> On HMLAB the allow list has the CNPG `18.6-system-trixie` image by exact tag, and digest-pinned
> `odoo-enterprise`, `odoo-platform`, `docker.io/library/odoo` and `nginx-unprivileged:1.30.6-alpine`.
> `scripts/check.sh` fails if an image in the HMLAB values is missing from that list.
>
> Checks:
>
> - In a throwaway namespace with a test ServiceAccount, 26 admission cases pass. Look-alike
>   repositories, tag suffixes, short digests, other ServiceAccounts, projected tokens, other pull
>   Secrets and image catalogs are all denied. An admin user is not matched.
> - UPDATE is denied for a bad image or another ServiceAccount.
> - All 175 live objects in `hmlab-projects` and `demos-projects` pass a server dry-run:
>   41 Deployments, 123 Jobs, 10 CronJobs and 17 Clusters.
> - No type-check warnings.
>
> `action: Warn` is the rollback.
>
> **Still open:**
>
> - The policy does not separate tenants. The portal can still `get` any Secret by name and exec into
>   any pod, so a compromised portal reaches every tenant. A `secretKeyRef` prefix rule would not
>   change that, so it was left out.
> - Real isolation needs a design change: a namespace per tenant, or separate short-lived identities
>   for the Shell and for provisioning.
> - The DigitalOcean values do not set `workloadPolicy` yet.

**Medium. Known** ([13-known-issues](../handover/13-known-issues-and-shortcuts.md#security-debt-and-unverified-controls)).
Role `platform-setup-projects` grants `pods/exec`, Secrets get/create/patch/delete, and
Deployments, Jobs, CronJobs, Services, HTTPRoutes and CNPG Clusters create/patch/delete. A
Deployment can mount any Secret in the namespace, so in effect the portal can read every
tenant's Secrets and open a shell in any tenant. That is by design for the Shell and
provisioning, but it puts all tenants behind one identity. The same applies to `demos-engine`
in `demos-projects`. Secrets have no `list`, which is good.

**Fix (incremental):** a `ValidatingAdmissionPolicy` for objects created by `platform-setup` in
`hmlab-projects`. Images must come from `registry.dev.odootec.com/` or be the pinned
`nginx-unprivileged` and CNPG digests. `serviceAccountName` must be `default` or `<project>-db`.
`automountServiceAccountToken: false` is required for non-CNPG pods, and `secretKeyRef` names must
start with the pod's `hmlab.io/project` label. In the longer term, move Shell exec to a separate,
short-lived identity.

### N8 Pod Security Admission gaps

> **2026-11-22, last four namespaces live** (#363)
> (`providers/hmlab/manifests/namespace-pod-security.yaml`). Every namespace with workloads already
> had a level. `default`, `kube-public` and `kube-node-lease` run no Pods and get `restricted`.
> `kube-system` gets an explicit `privileged`, with warn and audit at `baseline`. Only the static
> control plane, `kube-proxy` and the etcd snapshot job need more than `baseline`; CoreDNS passes.
>
> **2026-11-21, projects namespaces done.** `hmlab-projects` (portal 244) and `demos-projects`
> (demos-engine 17) enforce, warn and audit at `restricted` (#301). Checks:
>
> - All 143 templates were dry-run.
> - A throwaway CNPG cluster ran its initdb and join Jobs under `restricted`.
> - A real tenant backup Job ran under enforcement.
> - A demo placeholder pod was recreated under enforcement.
>
> **Step 1 done the same day (13:21 UTC):** `cnpg-system`, `cert-manager`, `envoy-gateway-system` and
> `hmlab-transfer` enforce, warn and audit at `restricted`. **Step 3 done:** the registry declares
> `runAsNonRoot` (#306), and `hmlab-platform` has been `restricted` since 13:35 UTC. **Step 4 done (13:38 UTC):**
> `openebs` and `hmlab-monitoring` enforce `privileged` explicitly, with warn and audit at
> `baseline`. Every namespace that runs platform or tenant workloads now has an explicit level.
> Still unlabelled: the Kubernetes system namespaces, `metallb-test` (N6) and the rehearsal
> namespaces (N5).
>
> Earlier: step 2 (code) is live in portal 242 (#291). The build backup Job's `database`
> container sets `runAsNonRoot`: a server dry-run in a `restricted` namespace rejected the old
> spec and accepted the new one. `demos-projects` dry-runs clean. `hmlab-projects` still warns
> about 4 completed pre-fix build backup pods until their Jobs age out. Namespace labels are not
> changed yet.

**Medium.** Enforced: `restricted` on `odootec-store`, `odootec-demos` and `demos-engine`.
`baseline` on `hmlab-projects` and `demos-projects`. `privileged` on `calico-system`,
`tigera-operator` and `metallb-system`. **Unlabelled:** `hmlab-platform`, `hmlab-monitoring`,
`openebs`, `cnpg-system`, `cert-manager`, `envoy-gateway-system`, `hmlab-transfer`,
`metallb-test`, `default`, and the rehearsal namespaces. Server dry-run against `restricted`:

| Namespace | Pods that would violate `restricted` |
| --- | --- |
| `cnpg-system`, `cert-manager`, `envoy-gateway-system`, `hmlab-transfer` | none |
| `hmlab-projects`, `demos-projects` | build `*-backup` Job pods (`runAsNonRoot`) only |
| `hmlab-platform` | `hmlab-registry`: the containers already run as uid 1000 and 101 but did not declare `runAsNonRoot` (corrected 2026-11-21; the first version of this review said they ran as root) |
| `metallb-test` | the test nginx (N6) |
| `openebs`, `hmlab-monitoring` | node plugins, node-exporter, `construction-disk`, Alloy (expected host access) |

**Fix:**

1. Label the four clean namespaces `enforce=restricted` now.
2. Add the L2 security context to the build backup Job (`builds.mjs`, `project-backups.mjs`). Then
   move `hmlab-projects` and `demos-projects` to `restricted`, with `warn=restricted` first for a
   day.
3. Declare `runAsNonRoot` on the registry's two containers, which already run as uid 1000 and 101
   (#306), and pin their images. Then label `hmlab-platform` `restricted`.
4. Label `openebs` and `hmlab-monitoring` `enforce=privileged` explicitly, with
   `warn=baseline`, so that the exception is documented.

### N9 Namespaces without default-deny

> **2026-11-22, infrastructure namespaces live** (#363, applied about 10:20 UTC)
> (`providers/hmlab/manifests/infrastructure-network-policies.yaml`). `cnpg-system`, `cert-manager`,
> `envoy-gateway-system` and `openebs` deny ingress by default. The only allows are:
>
> - the API server (`10.0.0.51` and cp01's VXLAN address) to the CNPG, cert-manager and Envoy
>   Gateway webhooks;
> - the CNPG operator to the Barman plugin;
> - the gateway proxies to the Envoy Gateway xDS services;
> - every client to the public listeners;
> - Prometheus to Envoy metrics.
>
> This is HMLAB only: on DigitalOcean these operators run in the platform namespace, which already
> denies ingress and egress.
>
> **Checks**, one namespace at a time:
>
> - `openebs`: a test volume was provisioned, written and deleted.
> - `cert-manager`: its webhook still rejects a Certificate with no names.
> - `cnpg-system`: its webhook still rejects a fixed parameter, and an on-demand Barman backup
>   completed (operator to plugin).
> - `envoy-gateway-system`: every site still answers, the Gateway stays Programmed and Prometheus
>   still scrapes Envoy. A proxy-labelled test Pod reached xDS; a plain Pod was blocked.
> - From an ordinary Pod in another namespace, the CNPG webhook, the Barman plugin, the
>   cert-manager webhook, Envoy xDS and OpenEBS metrics are all blocked.
>
> **Projects namespaces fixed on 2026-11-21.** `hmlab-projects` (portal 249) and `demos-projects`
> (demos-engine 19) deny ingress by default. The placeholder pages accept only the gateway data
> plane, as confirmed with allowed and blocked test pods. Still open: `cnpg-system`,
> `cert-manager`, `envoy-gateway-system` and `openebs`, plus database egress.
>
> **2026-11-21, project database egress live** (#341; portal 262, demos-engine 25). `project-database-egress`
> (`github.provisioning.databaseEgress`) selects every pod with `cnpg.io/cluster` in the projects
> namespace. These are the instances plus the initdb, join and import Jobs. They may reach only:
>
> - DNS;
> - the API server (`10.96.0.1/32`, `10.0.0.51/32` on 443/6443);
> - other database pods in the namespace, on 5432 and 8000.
>
> Project clusters have no Barman plugin, so they need no RustFS.
>
> **Proven on a throwaway namespace:**
>
> - initdb and a replica join across nodes;
> - a staging-style `initdb.import` clone from `src-rw`;
> - a primary failover with the old primary rejoining.
>
> Probes from a database pod reached the API server and the sibling database, and were blocked to
> RustFS, `1.1.1.1:443`, `platform-db` in another namespace, and the public gateway.
>
> **2026-11-21, platform database egress live** (#349; portal 263, demos-engine 26, Store 78, demos 12). `<release>-database-egress`
> (`networkPolicy.database.egress`) covers `platform-db`, `demos-engine-catalog`,
> `odootec-store-db` and `odootec-demos-db`. These databases may reach DNS, the API server, their
> own replicas and RustFS `10.0.0.54/32:9000`.
>
> **Proven on a throwaway 2-instance Barman cluster:**
>
> - initdb and a replica join;
> - continuous WAL archiving and an on-demand Barman base backup;
> - after a failover, archiving on the new timeline.
>
> Probes reached RustFS and the API server. They were blocked to `1.1.1.1:443`, `10.0.0.54:22`,
> `platform-db` from another namespace, and the Barman plugin service (the database pods do not
> need it).
>
> **Separate finding:** after a failover, the old primary of a Barman-plugin cluster hangs in
> Terminating for up to `stopDelay` (1800 s), with "failed waiting for all runnables to end within
> grace period". A control cluster without any NetworkPolicy hung the same way, so the policy does
> not cause it. Project clusters, which have no plugin, rejoined within a minute.
>
> **2026-11-22, cause found:** a CNPG 1.30.1 instance-manager bug. A blocking shutdown request
> races the SIGTERM shutdown, and the plugin connection it holds keeps the process from exiting.
> A shorter `stopDelay` caps it. See [CNPG-OLD-PRIMARY-SHUTDOWN-HANG.md](CNPG-OLD-PRIMARY-SHUTDOWN-HANG.md).

**Low.** There is no default-deny ingress in `hmlab-projects`, `demos-projects`, `cnpg-system`,
`cert-manager`, `envoy-gateway-system`, `openebs` or `metallb-test`. In `hmlab-projects` the
`build-maintenance`, `staging-stopped` and `subscription-*` nginx pods are not selected by any
policy. Tenant Odoo and DB pods are covered. DB pods have unrestricted egress. The Calico tiers
add no global rules (`kube-admin` and `kube-baseline` pass).

**Fix:** add a default-deny ingress policy per namespace, with allows for the gateway to the
nginx pods (8080), the API server to webhooks, and Prometheus to metrics. Restrict DB egress to
DNS, its own cluster, the API server and RustFS `10.0.0.54/32:9000`.

### N10 Short HSTS

> **Fixed on 2026-11-21.** `max-age=31536000`, host-only, on the portal (revision 242), the Store
> (`odootec-store` 76) and the demos portal (`odootec-demos` 10). Tenant Odoo hosts already sent
> it through the project Envoy policy.

**Low.** `strict-transport-security: max-age=300` on portal, Store and demos. **Fix:** raise it to
`max-age=31536000` once all `*.dev.odootec.com` names are HTTPS-only. Add `includeSubDomains`
after checking the subdomains.

### N11 Images without digests

> **2026-11-22, deployed** (#354, #359) for the UI previews, the etcd snapshot job and
> `construction-disk`. `construction-disk` first needed its two retired hostPath mounts removed.
>
> The registry pod and `metallb-test` are already
> gone from this list: `hmlab-registry` runs `registry:3.0.0` and `nginx:1.30.6-alpine` by digest,
> and the `metallb-test` app was retired with N6. This change pins:
>
> - `node:24-alpine@sha256:116b800c…`, the digest the Dockerfiles already use and the tag's current
>   digest on Docker Hub. This covers the UI chart default (`platform-ui-preview`, `ui-cc`, `ui-pb`
>   and `ui-ss`), the portal chart default (not rendered on HMLAB, which runs the catalog image) and
>   `construction-disk`. The running preview pods are on an older cached build of the tag
>   (`8a32c8cf…`), which shows the drift this finding is about.
> - The tool images in `kube-system/etcd-offhost-snapshot`: `etcd:3.7.0-0` by the digest the control
>   plane runs, and the PostgreSQL client image by its current tag digest.
>
> `scripts/check.sh` fails if a chart default or one of those live manifests names an image
> without `@sha256`.
>
> **PostgreSQL in database Clusters: left on the tag on HMLAB, on purpose.** The `18.6-system-trixie`
> tag has moved: running databases are on `44d17e85…`, and the tag now points to `48a0038f…`. Changing
> `imageName` on a Cluster rolls every instance with a switchover, and the tenant `postgresImage`
> also feeds the N7 admission allow list. Doing that for every tenant database, including customer
> tenants, is a maintenance operation and not worth it on HMLAB. The DigitalOcean installer already
> pins the image by digest (`artifacts.lock.json`), so new environments get a fixed build.

**Low.** Platform-owned workloads pull by tag only:

- `node:24-alpine`: `platform-ui-preview`, `ui-cc`, `ui-pb`, `ui-ss`, `construction-disk`
- `registry:3.0.0` and `nginx:1.30.6-alpine`: the `hmlab-registry` pod
- `nginx:stable`: `metallb-test`
- `ghcr.io/cloudnative-pg/postgresql:18.6-system-trixie`: every database

Infrastructure charts (Calico, cert-manager, Envoy Gateway, OpenEBS, MetalLB, monitoring) use
version tags. That is acceptable, but record the digests at upgrade time. There is no `:latest`.

**Fix:** pin `@sha256` for the preview, registry and `construction-disk` images. Use a CNPG
`ClusterImageCatalog` with a digest for PostgreSQL 18.6, so that new tenants and the migration get
the same image.

### N12 Containers without limits

> **2026-11-21, live** (#333; portal 257, demos-engine 24, `platform-db` patched at 17:08 UTC). It covers:
>
> - **Subscription placeholders:** `subscription-expired` and `subscription-suspended` get the same
>   sizing as the other placeholder pages: request 10m CPU and 16Mi memory, limit 64Mi memory. Their
>   7-day peak was 18 MiB.
> - **`platform-db`:** sized like the Store and demos databases, request 100m CPU and 256Mi memory,
>   limit 1Gi memory. Its 7-day peak was 90 MiB.
> - **Barman sidecar of `platform-db`:** request 128Mi, limit 512Mi; its 7-day peak was 215 MiB.
>   This is set in `providers/hmlab/manifests/postgres-backup-store.yaml`.
> - **New installs:** a new `postgres.resources` chart value means a newly initialized platform
>   database gets limits (`environments/hmlab/values-hmlab.yaml`).
> - **Guard:** `scripts/check.sh` fails if a placeholder Deployment has no memory limit.
>
> CPU limits are left off on purpose, as for the other databases, to avoid throttling.
>
> **2026-11-22, Barman sidecars of the other three databases.** The `hmlab-rustfs` ObjectStores in
> `odootec-store` (`apps/store/infra/hmlab-backup.yaml`), `demos-engine` and `odootec-demos`
> (`providers/hmlab/manifests/demos/backups.yaml`) get the same sizing as `platform-db`: request
> 10m CPU and 128Mi memory, limit 512Mi memory. Their 7-day peaks were 135, 105 and 72 MiB. The plugin
> adds the sidecar when a pod is created, so the limits reach each pod at its next restart; applying
> the ObjectStores restarts nothing. `scripts/check.sh` fails if an HMLAB ObjectStore has no sidecar
> memory limit.
>
> **Still open:** infrastructure charts, at their next upgrade.

**Low.** No limits on `platform-db` PostgreSQL (2 pods), the `subscription-expired` and
`subscription-suspended` nginx pods in `hmlab-projects` and `demos-projects` (created before the
LimitRange), `metallb-test` nginx, and most infrastructure pods. **Fix:** limits on `platform-db`
(it is the portal's state) and on the nginx placeholders. Infrastructure can follow at its
chart's next upgrade.

### N13 Node hardening

**Low.** All three nodes have `X11Forwarding yes`, `AllowTcpForwarding yes` and
`PermitRootLogin without-password` (root has no keys). There is no host firewall (`ufw` is
inactive, the INPUT policy is ACCEPT, and only Calico and kube-proxy chains exist). auditd and
fail2ban are not running. `ubuntu` has `NOPASSWD:ALL`, which is expected for operations.
Listeners on all interfaces: 22, 10250 (kubelet, authenticated), 10256, 9100 (node-exporter),
9120, 179 (BGP), 5473 (Typha), health-check NodePorts 31040 and 32344, and 6443 on cp01.
cp01 also runs a host PostgreSQL 16 for local tests (`127.0.0.1` only).

**Fix:**

1. Add the sshd drop-in `/etc/ssh/sshd_config.d/10-hmlab.conf` with `PermitRootLogin no`,
   `X11Forwarding no`, `AllowTcpForwarding no` (or `local` if the operators rely on it) and
   `AllowUsers ubuntu`. Run `sshd -t` and reload. Keep a second session open while testing.
2. Add a Calico `HostEndpoint` or an nftables allowlist: 22 only from the management LAN, and
   10250, 179, 5473, 9100 and 2379–2380 only from `10.0.0.51–53` (and Prometheus). This is
   defence in depth behind the FortiGate.
3. Install `auditd` with a minimal ruleset (sudo, sshd, `/etc/kubernetes`).

### N15 Tenant volumes are not encrypted at rest

**Medium.** The `hmlab-lvm` volume group is one plain physical volume (`/dev/sdb`, 300 GB) on each
worker. No `crypt` device exists on either worker. The StorageClass creates plain ext4 logical
volumes (`fsType: ext4`, `volgroup: hmlab-lvm`). The older `local` PVs under
`/var/lib/hmlab-volumes/` are plain directories on the root disk. So every customer database
(PGDATA and WAL) sits unencrypted on the Proxmox virtual disks. Anyone with access to `hmlab2`
storage, a copied or backed-up VM disk image, or a discarded physical disk can read it, without
any Kubernetes credentials.

State at the end of the review: all 14 tenant database clusters in `hmlab-projects` were on
`hmlab-lvm` (28 PVCs). `platform-db`, `odootec-store-db`, `odootec-demos-db`,
`demos-engine-catalog`, the demos tenant and the rehearsal clusters were still on `local`
StorageClasses.

Because `hmlab-lvm` is LVM, encryption can be added **underneath the existing logical volumes,
online**. The data does not need to be copied through Kubernetes again, and no tenant restarts.

**Fix options, cheapest first:**

1. **LUKS under the volume group, moved online with `pvmove`.** Per worker, one at a time:
   1. Add a second virtual disk of at least the same size (300 GB) to the worker VM in Proxmox.
      Hot-plug SCSI avoids a reboot if disk hotplug is enabled on the VM; check that first. Check free space on `hmlab2` first.
   2. `cryptsetup luksFormat /dev/sdc`, then `cryptsetup open /dev/sdc hmlab-lvm-crypt`, and add
      it to `/etc/crypttab`.
   3. `pvcreate /dev/mapper/hmlab-lvm-crypt` and `vgextend hmlab-lvm /dev/mapper/hmlab-lvm-crypt`.
   4. `pvmove /dev/sdb /dev/mapper/hmlab-lvm-crypt` copies every LV's blocks while they stay
      mounted and in use. Expect extra I/O load for the duration (about 40 GB used on w01 and 16 GB
      on w02 today). Run it in a quiet period.
   5. `vgreduce hmlab-lvm /dev/sdb` and `pvremove /dev/sdb`. Wipe the old disk with
      `blkdiscard` or by zeroing it, then detach it in Proxmox.

   The VG name, LV names and PVs are unchanged, so OpenEBS, the StorageClass and CNPG notice
   nothing. Unlock at boot with a key file on the root disk, which protects copied disk images
   and discarded disks but not a running host, or with Clevis and a Tang server on the LAN, so
   the disk unlocks only inside the lab network. Store the key in the password manager next to
   the etcd snapshot key. Test a worker reboot (unlock, then the VG appears before kubelet starts)
   after step 2, before any data moves. Take a fresh RustFS backup of every database on that
   worker before step 4.
2. **Proxmox-level encryption** of the storage holding the worker disks (an encrypted ZFS dataset
   or a LUKS-backed LVM-thin pool on `hmlab2`). This covers all VMs, including cp01's etcd (see N4),
   but it means moving the VM disks and planning Proxmox downtime.
3. **Accept the risk** for HMLAB as a lab, and require encrypted block storage on DigitalOcean,
   where volumes are encrypted at rest by the provider. Record the decision in the checkpoint.

Recommendation: option 1, `k8s-w02` first, because it holds less data. It is a disk-level change
only, invisible to Kubernetes, and it can run after the migration. Move the platform, Store and
demos databases to `hmlab-lvm` first, so that one change covers them too. Then wipe the old
`/var/lib/hmlab-volumes/` copies. This needs the owner's decision and approval. Nothing was
changed.

## OpenEBS storage

State during the review (migration in progress, read-only listing only):

| Item | Observed | Assessment |
| --- | --- | --- |
| Release | `openebs-lvm` revision 1, chart `lvm-localpv-1.10.1`, namespace created about 2 h before the review | Current |
| StorageClass `hmlab-lvm` | `local.csi.openebs.io`, `reclaimPolicy: Retain`, `allowVolumeExpansion: true`, `WaitForFirstConsumer`, ext4 on VG `hmlab-lvm` | Good: retirement cannot silently delete data |
| Volume groups | `k8s-w01` 300 GB (259 GB free) and `k8s-w02` 300 GB (284 GB free), one PV each on `/dev/sdb`, no node plugin on cp01 | Unencrypted (N15) |
| Usage | 28 `hmlab-lvm` PVCs, all in `hmlab-projects`, under quota `tenant-capacity` (60 claims, 300 GiB) | The quota is the only cap. Other namespaces have no storage quota |
| Snapshots | No `VolumeSnapshotClass` | Backups still rely on RustFS (N2). A snapshot class would add a fast local restore point, not an off-host copy |
| Node plugin | `openebs-lvm-plugin` privileged with host `/dev` and kubelet paths | Expected for a CSI driver. Label the namespace `enforce=privileged` explicitly (N8) |
| Controller RBAC | `openebs-lvm-controller-sa`: full rights on `local.openebs.io` volumes, snapshots and nodes and on `csistoragecapacities`; cluster-wide Secret `get`/`list` (snapshotter role) | Chart default. The Secret list is broader than needed. Accept it, and review again at the next chart upgrade |
| Network | No NetworkPolicy in `openebs` | Add default-deny ingress. The CSI plugins use local Unix sockets, and the controller needs only egress to the API server (N9) |
| Images | `docker.io/openebs/lvm-driver:1.10.1` and the `sig-storage` sidecars by tag | Record digests (N11) |
| Limits | 9 containers without limits | Set modest limits at the next upgrade (N12) |

What changes when the migration finishes:

- **N1:** remove the portal's PV `create`/`patch` rights (see N1) and retire the `local`-PV
  StorageClasses that no longer have claims.
- **N5:** retire the rehearsal namespaces and their old `local` PVs.
- **N2 steps 2–4:** scope the RustFS keys once the databases are stable on their new volumes.
- **Old volumes:** wipe the released `/var/lib/hmlab-volumes/` directories after the final check,
  rather than leaving them on disk. They are Retain PVs, so they hold full unencrypted copies of
  every migrated database until someone removes them deliberately.

### N14 Stale H1 verification step

> **Fixed on 2026-11-21.** Step 6 of `INTERNAL-API-ISOLATION.md` now expects 401 for
> `/api/saas-packages/source`. Re-checked live: both `/api/internal/*` paths return 404, that path
> returns 401, and `provisioner.dev.odootec.com` returns 404.

**Info.** [INTERNAL-API-ISOLATION.md](../INTERNAL-API-ISOLATION.md) step 6 expects 404 for
`https://portal.dev.odootec.com/api/saas-packages/source`. Today it returns **401**, because the
route was removed in L4 and the portal answers every unknown `/api/*` path with 401 before
routing. It is not a regression: `/api/internal/*` still returns 404. **Fix:** update the
expected code in the runbook.

## What carries over to DigitalOcean

The platform is moving to DigitalOcean (DOKS, installer in `providers/digitalocean/installer`).
Fix in Git what the solution takes with it. Do not spend HMLAB changes on what DigitalOcean
replaces.

**Solution (code and charts): fix now, and it carries over.**

| Finding | Why it carries over | Fix in |
| --- | --- | --- |
| N3 Odoo password on the command line (**fixed**, #272) | The fix is in `pod-hardening.mjs`, so it carries over unchanged. Use release images whose entrypoint supports `PGPASSWORD` | Done (#272, #281) |
| N7 portal RBAC breadth | The same `platform-setup-projects` Role is rendered with the DigitalOcean profile (PR #104) | Admission policy in the portal chart |
| N8 build backup Jobs without `runAsNonRoot`, projects namespace not `restricted` | The installer bootstrap labels only the Store namespace `restricted`. The platform and projects namespaces have no PSA label | `builds.mjs`, `project-backups.mjs`, then `bootstrap.py` labels |
| N2 one backup credential for everything | The bootstrap passes one `backup.existingSecret` to the platform, the Store and every tenant backup Job. Versioning is already in the Terraform, but a single key can still delete the current versions and read every dump | Separate Spaces keys per purpose (tenant Jobs write-only), and client-side or CNPG backup encryption |
| N9 default-deny in the projects namespace | Tenant NetworkPolicies come from the portal chart | Portal chart |
| N10 HSTS `max-age=300` | `portal_release.py` sets the same value | Installer and gateway values |
| N11 and N12 digests and limits for platform images | Charts | Charts and values |
| N14 stale runbook step | Docs | `INTERNAL-API-ISOLATION.md` |

**HMLAB infrastructure: DigitalOcean replaces it, so do not change HMLAB for it.**

| Finding | On DigitalOcean |
| --- | --- |
| N1 PV create at any node path | Not rendered: with `storage.mode: csi` the portal has only PV `get`/`list` (`setup.yaml`) |
| N4 etcd Secret encryption, single control plane | Managed HA control plane (`haControlPlane: true`) with an API firewall allowlist. Confirm DOKS etcd encryption in DigitalOcean's documentation |
| N13 node SSH and host firewall | Managed node pool in a private VPC |
| N15 volume encryption | DigitalOcean volumes are encrypted at rest |
| N6 Gateway in `metallb-test` | The installer creates its own Gateway in the platform namespace |
| N5 rehearsal namespaces, RustFS versioning | Spaces bucket is private, versioned, with no `force_destroy` |
| Site risks (home line, physical security, DDoS) | DigitalOcean data center |

**Interim risk while customers stay on HMLAB.** Until cutover, the real tenants' backups on
RustFS can be deleted with the shared key (N2), and N1 stays open. Two optional, low-effort
HMLAB steps match the DigitalOcean target rather than diverging from it:

- Switch HMLAB to `storage.mode: csi`. All tenant databases are now on `hmlab-lvm`. This removes
  N1 the same way DigitalOcean does.
- Enable RustFS bucket versioning. **Done 2026-11-21.**

Skip both if the cutover is close.

## Proposed order

Each step needs separate approval, because it changes the cluster.

1. **N2 step 1:** done on 2026-11-21: RustFS versioning plus COMPLIANCE object lock for 14 days.
2. **N15 decision:** LUKS under `hmlab-lvm` with an online `pvmove`, worker by worker (no
   tenant downtime), or record that HMLAB accepts the risk.
3. **N1:** add the PV admission policy to the portal chart (a PR, then a portal upgrade with
   `--reset-then-reuse-values`). After the migration, remove the portal's PV create and patch
   rights instead.
4. **N6 and N8 step 1:** delete the `metallb-test` test app, and label `cnpg-system`,
   `cert-manager`, `envoy-gateway-system` and `hmlab-transfer` `restricted`. Both are quick and
   reversible.
5. ~~**N3:**~~ Done on 2026-11-21 (#272, portal 236, all tenants; Odoo 18 image #281, portal 238).
6. ~~**N2 steps 2–4:**~~ Done on 2026-11-21: scoped keys in all six namespaces, and the
   rehearsal copies deleted. **N5:** retire the rehearsal namespaces.
7. **N4**, then **N8** (remaining steps), N7, and the Low items.

## Not covered

FortiGate and NAT rules, and off-LAN reachability (see [SECURITY-READINESS.md](../SECURITY-READINESS.md)).
Proxmox host `hmlab2` and the RustFS host `10.0.0.54` (only TCP 9000 and 22 were seen open from
cp01). Image CVE scans (no Trivy on cp01; CI scans published images). Store and portal
application logic beyond the re-checks above. The GitHub Actions runners (Proxmox VMs, outside the
cluster): no runner identity has RBAC in the cluster.
