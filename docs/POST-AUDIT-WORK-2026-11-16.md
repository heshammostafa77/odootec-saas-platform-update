# HMLAB / OdooTec SaaS platform — work after the code-audit fixes

**Period:** 2026-11-16 (after all 11 audit findings H1–L5 were fixed, deployed and recorded)
**Repository:** `heshammostafa77/odootec-saas-platform` — PRs **#32 – #59**, all merged
**Environment:** HMLAB Kubernetes (`k8s-cp01`, `k8s-w01`, `k8s-w02`) on Proxmox host `hmlab2`
**Detailed records:** [CHECKPOINT.md](CHECKPOINT.md) (one section per item below)

---

## 1. Live state at the end of the day

| Component | Before (end of audit fixes) | Now |
| --- | --- | --- |
| Portal (`platform-setup` Helm) | revision 189 | **196** |
| Store (`odootec-store` Helm) | revision 50 | **52** |
| SFTP gateway (`hmlab-sftp` Helm) | revision 4 | **5** |
| Monitoring (`hmlab-monitor` Helm) | revision 2, no Alertmanager | **4**, Alertmanager + e-mail |
| `main` branch | `8ab2733` (PR #31) | **`c8f5478`** (PR #59) |
| etcd database | 647 MB on a hard drive | **181 MB on NVMe SSD** |
| etcd write sync (WAL fsync) | ~30 ms average | **~2.8 ms average** |
| etcd backups | manual only, on the same VM | **daily, encrypted, off-host** |
| Running SaaS instances | Store 4 / portal 7 / Subscriptions page 5 | **4 = 4 = 4** |
| Custom alerts | none (no Alertmanager) | **6 rules + Alertmanager e-mail** |

---

## 2. Task list

| # | Task | Type | PRs | Release / change |
| --- | --- | --- | --- | --- |
| 1 | Registry build credential re-keyed and rotated | Infrastructure | #32 | Secrets only |
| 2 | Store runtime image without npm/corepack/yarn | Code + image | #33, #34 | Store 51, tag `store-51` |
| 3 | SFTP gateway and portal images without npm | Code + image | #35, #36 | SFTP 5, portal 191 |
| 4 | CI publishes runtime images from `main` | CI | #37 | `publish-images.yml` |
| 5 | Monitoring namespace network policies | Infrastructure | #38 | `kubectl apply` |
| 6 | Flaky SFTP gateway test fixed | Code (test) | #39 | — |
| 7 | Stuck failover-pilot PostgreSQL replica fixed | Infrastructure | #40 | live fix |
| 8 | Alertmanager with e-mail alerts | Infrastructure | #41, #42 | monitoring rev 3 |
| 9 | Readable alert e-mail template | Infrastructure | #43 | monitoring rev 4 |
| 10 | Control-plane disk-wait diagnosis + etcd cleanup | Infrastructure | #44 | live cleanup |
| 11 | Portal prunes finished build sources from etcd | Code | #45, #46 | portal 192 → 193 |
| 12 | SaaS data reconciliation + orphan retirement | Operations | #47 | live retirement |
| 13 | "Retire failed subscription" feature | Code | #48, #49 | portal 194, Store 52 |
| 14 | cp01 virtual disk moved to NVMe | Infrastructure | #50 | Proxmox disk move |
| 15 | SaaS PostgreSQL CPU limit 1 → 2 cores | Config + code | #52, #53, #54 | portal 196 |
| 16 | Tenant PostgreSQL shutdown wait 180 s → 15 s | Code + config | #51, #52 | portal 195 |
| 17 | talabat Store record completed | Data | #52 | live data fix |
| 18 | Capacity alerts (volumes, PostgreSQL memory) | Infrastructure | #55, #56 | PrometheusRule |
| 19 | GitHub Actions billing block resolved | CI / account | #56 | $15 Actions budget |
| 20 | Calico tier "errors" investigated | Investigation | — | no change needed |
| 21 | Retired-subscription records reviewed | Investigation | — | kept by design |
| 22 | LimitRange + ResourceQuota for `hmlab-projects` | Infrastructure | #57, #58 | `kubectl apply` |
| 23 | Daily encrypted off-host etcd snapshot | Infrastructure | #59 | CronJob + alert |

---

## 3. Security follow-ups (PRs #32 – #38)

### 3.1 Registry build credential re-keyed and rotated — PR #32
- **Problem:** the image-push credential (`hmlab-platform/hmlab-registry-build`) was still keyed to the retired `registry.cloud.odootec.com`, so every push needed a hand-edited copy.
- **Solution:** new random `hmlab-build` password (bcrypt) in both registry password files; the Secret now holds it for `registry.dev.odootec.com` only; the `last-applied-configuration` annotation that held a base64 copy of the old login was removed.
- **Verified:** new login can read and push; old login gets 401; `hmlab-pull` unchanged; no image-pull failures.

### 3.2 Runtime images without npm, corepack and yarn — PRs #33 – #36
- **Problem:** the Node.js runtime images shipped package managers that are not needed at runtime and carried HIGH-severity scanner findings.
- **Solution:** Store, SFTP gateway and portal-catalog images rebuilt on pinned `node:24-alpine` with npm/npx/corepack/yarn removed; Trivy gate: 0 fixable HIGH/CRITICAL.
- **Releases:** Store 51 (`sha256:d5a0b978…`), SFTP gateway 5 (`hmlab-sftp-import@sha256:c92b2143…`, first registry-published SFTP image), portal 191 (`portal-catalog@sha256:f3136ec2…`). Portal 190 failed harmlessly on a stale pilot-namespace setting, cleared in 191.

### 3.3 CI publishes the runtime images — PR #37
- `.github/workflows/publish-images.yml` builds Store, SFTP gateway and portal-catalog on `main`, scans them (Trivy gate), pushes `registry.dev.odootec.com/<image>:<sha>` and lists digests in the run summary (~75 s). Deploys pin the published digest ([IMAGE-PUBLISHING.md](IMAGE-PUBLISHING.md)).

### 3.4 Monitoring namespace network policies — PR #38
- `providers/hmlab/manifests/monitoring/network-policies.yaml`: default-deny ingress in `hmlab-monitoring`, then explicit allows (Prometheus from Grafana/portal/nodes, operator webhook from the API server, Grafana / kube-state-metrics / Alloy only from Prometheus).
- **Verified:** all 37 Prometheus targets up, Grafana healthy, operator webhook reachable, portal still queries Prometheus, a Store pod is now blocked.

---

## 4. Reliability fixes

### 4.1 Flaky SFTP gateway test — PR #39 (code)
- **Root cause:** not timing. ssh2 1.17.0 generates a malformed 31-byte ed25519 public key about 1 in 256 times; the gateway correctly rejected it (422).
- **Fix:** test helper `keyPair()` discards key pairs that ssh2 cannot parse. Production unaffected (customers supply their own keys).
- **Verified:** 0 malformed keys in 20,000; the old failure reproduced exactly with a bad key; 40/40 local runs pass.

### 4.2 Stuck failover-pilot replica — PR #40 (infrastructure)
- **Root cause:** after a restart the replica's minimum recovery point (`0/16000028`) was just past the idle primary's WAL position (`0/16000000`); with no traffic the primary never wrote more WAL, so the replica waited forever.
- **Fix:** one `CHECKPOINT` on the primary; replica Ready within 15 s, cluster healthy. Runbook item added for two-instance clusters.

---

## 5. Monitoring and alerting

### 5.1 Alertmanager with e-mail — PRs #41, #42
- Alertmanager v0.34.2 enabled in `kube-prometheus-stack` (`providers/hmlab/manifests/monitoring/values.yaml`).
- E-mails **warning and critical** alerts to `hmr@odootec.com` from `saas@odootec.com` through the Google Workspace SMTP relay (IP-authorized, no stored password); grouped by alert and namespace, repeated every 12 h, resolved notices sent; Watchdog and info alerts muted.
- Network policy for Alertmanager added. `PrometheusNotConnectedToAlertmanagers` cleared; relay accepted mail with 0 failures.

### 5.2 Readable alert e-mails — PR #43
- Custom template (`alertmanager.templateFiles.hmlab-email.tmpl`): subject like `[HMLAB] WARNING: KubeJobFailed ×4 in hmlab-projects`, colour by severity, one block per affected object, Cairo times, one "How to fix" link, scrape labels hidden, resolved section, plain-text part.
- Previewed with `amtool template render` inside the live pod before deploying.

### 5.3 Capacity alerts — PR #55
PrometheusRule `hmlab-monitoring/hmlab-capacity` (`providers/hmlab/manifests/monitoring/alerts.yaml`):

| Alert | Condition | Severity |
| --- | --- | --- |
| `HMLABVolumeUsageHigh` | volume 80–90 % full, 15 min | warning |
| `HMLABVolumeAlmostFull` | volume > 90 % full, 5 min | critical |
| `HMLABPostgresMemoryHigh` | PostgreSQL 80–90 % of memory limit, 15 min | warning |
| `HMLABPostgresMemoryCritical` | > 90 % of memory limit, 5 min | critical |
| `HMLABPostgresOOMKilled` | PostgreSQL restarted after an out-of-memory kill | critical |
| `HMLABEtcdSnapshotStale` (PR #59) | no successful etcd snapshot for 36 h | warning |

All six evaluate with `health=ok`; none firing (largest volume 38 %, PostgreSQL ≤ 16 % of its memory limit).

---

## 6. Control plane and etcd

### 6.1 Disk-wait diagnosis — PR #44
- cp01 (2-core VM, one disk) spent ~0.4 cores in I/O wait; etcd WAL fsync averaged 30 ms (p99 ≤ 128 ms; guidance < 10 ms), 93,882 slow applies.
- **Two causes:** (1) all VMs sat on one 16 TB spinning disk on `hmlab2`; (2) etcd was **647 MB of a 2 GiB limit**, 555 MB of it never-deleted build-source ConfigMaps — reaching the limit would make the whole cluster read-only.

### 6.2 etcd cleanup (operations)
- Deleted 765 ConfigMaps of 38 finished, unreferenced builds (372 MB); kept every build mounted by a live Deployment, running pod or active build, and all build records. Manifest of deleted builds saved.
- etcd snapshot, then `etcdctl defrag` (2.95 s): **647 → 181 MB**. All 44 Deployments and 17 database clusters verified healthy.

### 6.3 Automatic build-source pruning — PRs #45, #46 (code, portal 192 → 193)
- `pruneSources()` in `apps/portal/chart/app/builds.mjs`: while the build queue is idle (every 10 min, ≤ 200 per pass) it deletes source ConfigMaps of builds finished ≥ 15 min ago that no `<env>-odoo` Deployment or running pod mounts. Records and record-less sources are kept.
- Portal 192's first pass failed safely (it listed sources *with* data, ~180 MB, over the client's 16 MiB cap; nothing deleted). PR #46 lists sources metadata-only (238 KB); verified from inside the portal pod and in the API audit log.

### 6.4 cp01 disk moved to NVMe — PR #50 (infrastructure)
- `hmlab2` had an idle Samsung PM981a 512 GB NVMe (`local-lvm`, 372 GB free). `qm disk move 201 scsi0 local-lvm` ran **online** (no downtime); the old disk is kept as `unused0` for rollback.

| | Hard drive | NVMe |
| --- | --- | --- |
| etcd WAL fsync average | 30.1 ms | **2.8 ms** |
| fsyncs ≤ 8 ms | 25 % | 86 % |
| etcd commit average | 38.8 ms | **2.7 ms** |
| slow applies (2 min) | 22 | 0 |
| cp01 iowait | 32 % | 2 % |

### 6.5 Daily encrypted off-host etcd snapshot — PR #59
- CronJob `kube-system/etcd-offhost-snapshot`, daily 02:30 UTC on cp01: snapshot → `etcdutl` validation → bundle with `/etc/kubernetes/pki` → **AES-256 encryption** (Secrets are not encrypted inside etcd on this cluster) → upload to RustFS `hmlab-postgres/hmlab-etcd/k8s-cp01/` with a checksum manifest; keeps 14 days, at least 7.
- Encryption key in `kube-system/etcd-snapshot-key`, copy on `hmlab2:/root/hmlab-etcd-snapshot.key` and in the owner's password manager (created by the owner).
- **Restore check passed:** downloaded, all three SHA-256 matched, decrypted, 21 pki files, restored snapshot identical (hash `31e363f`, revision 11593446, 2,619 keys). Restore steps in [CHECKPOINT.md](CHECKPOINT.md#off-host-etcd-snapshots-2026-11-16).

---

## 7. SaaS data consistency

### 7.1 Reconciliation and orphan retirement — PR #47
- **Finding:** the Store had 4 ready subscriptions; the portal ran 7 SaaS instances. Three disposable test projects (`backup restore B`, `backup restore C`, `managed provisioning smoke test`) had no Store subscription; "isolation 58a6ec1e a" had failed and showed "Needs attention".
- **Action:** the 3 orphans retired through the portal's managed retirement (suspend → verified final backup → delete); 4.5 GiB RAM and 2.25 CPU of requests freed, 6 volumes released. The failed one retired by direct database edit (no supported path existed yet).
- **Result:** Store ready = portal active = running instances = **4**.

### 7.2 "Retire failed subscription" feature — PRs #48, #49 (code, portal 194, Store 52)
- **Portal** (`saas-retirement.mjs`, `managed-saas.mjs`): new `discard` action for subscriptions that failed during provisioning (never served a customer, so no final backup); exact-hostname confirmation; cleans up any partial resources with the normal environment cleanup; idempotent.
- **Store** (`server/app.mjs`, `server/jobs.mjs`, `src/main.jsx`): admin "Retire failed subscription" panel; the status job accepts failed subscriptions; a failed subscription that never got an instance is retired in the Store, confirmed by its ID.
- Tests added in both apps (portal 3 new tests; Store managed-flow test with PostgreSQL); Store image published by CI and deployed pinned (`sha256:60a0a9e1…`).

### 7.3 talabat Store record — PR #52
- Store subscription had no company name or subdomain; set company `talabat`, subdomain `talabt` to match the live address `talabt.dev.odootec.com` (owner chose not to rename the address).

### 7.4 Retired-subscription records reviewed (no change)
- The 5 "stale" portal records are retirement tombstones holding the verified final-backup reference; they power restore-from-final-backup and the Store's retired-subscription views. Kept by owner decision.

---

## 8. Tenant resources

### 8.1 SaaS PostgreSQL CPU limit 1 → 2 cores — PRs #52, #53, #54 (portal 196)
- Stored SaaS default and all 4 live subscriptions changed through the portal sizing API; code default in `saas-sizing.mjs` changed to match; test asserts SaaS limits equal Git production projects.

### 8.2 PostgreSQL shutdown wait 180 s → 15 s — PR #51 (portal 195)
- CloudNativePG waited 180 s for Odoo's open connections before restarting a database, so every resize took ~3.5 min. Now `smartShutdownTimeout: 15` (`project-workload.mjs`, constant in `staging-capacity.mjs`); patched live on all 9 tenant databases **without restarting them**. Measured restart: **32 s instead of ~210 s**.

### 8.3 Resulting per-project limits

| | SaaS subscription | Git production | Git staging |
| --- | --- | --- | --- |
| Odoo requested / limit | 0.25 CPU, 512 MiB / 1 CPU, 1 GiB | same | same |
| PostgreSQL requested / limit | 0.5 CPU, 1 GiB / **2 CPU**, 1 GiB | same | 0.1 CPU, 256 MiB / 1 CPU, 1 GiB |
| Volumes | database 2 GiB + rollback backup 2 GiB | same | same |
| Resizable | per subscription (Store admin) | fixed | fixed (max 2 per project, 12 total) |

### 8.4 LimitRange and ResourceQuota — PR #57
`providers/hmlab/manifests/project-limits.yaml` in `hmlab-projects`:
- **ResourceQuota `tenant-capacity`:** requests 20 CPU / 40 GiB, 100 pods, 60 volume claims, 300 GiB storage (about twice the 7-day peak; workers have 36 CPU / 86 GiB).
- **LimitRange `tenant-container-defaults`:** defaults for containers that declare nothing (25m/32Mi → 500m/256Mi); max 16 CPU / 64 GiB per container.
- Every distinct pod spec (11 shapes) admitted in a test namespace; an oversized container rejected; no workload affected.

---

## 9. CI and GitHub account

- PR #55's CI was blocked: GitHub Free's **$12 included Actions compute for November was used up** and no budget allowed overage.
- **Fix (owner):** account-level **Actions budget of $15/month** (stop at the limit); other products stay blocked at $0. CI resumed.
- Owner decision: keep CI running the full pipeline on every PR and on `main`.

---

## 10. Investigations with no change needed

- **Calico tier 409s:** `calico-kube-controllers` v3.33 re-creates its three built-in tiers every ~10 s and treats "already exists" as success. The few 504 timeouts came from the old slow etcd disk and stopped after the NVMe move.

---

## 11. Releases and tags

| Tag | Commit | Contents |
| --- | --- | --- |
| `store-51` | `457ba6d` | Store image without npm |
| `portal-191`, `sftp-5` | `c05e265` | portal and SFTP images without npm |
| `portal-193` | `bb40353` | build-source pruning (incl. 192) |
| `portal-194`, `store-52` | `233f234` | retire failed subscriptions |
| `portal-195` | `ced23e2` | PostgreSQL shutdown wait 15 s |
| `portal-196` | `9e907a9` | SaaS PostgreSQL CPU default 2 cores |

---

## 12. Pending tasks

1. **Tenant backup check** — after 01:00 UTC (03:00 Cairo) on 2026-11-17: confirm the nightly tenant backups ran under the M3 network policies and verify the archives (size, SHA-256, ZIP integrity, manifest). Also confirm the 02:30 UTC etcd snapshot.
2. **Delete old cp01 disk copy** — around 2026-11-19/20, with owner OK (`unused0` on `hmlab2`).
3. **Delete manual etcd snapshots** from 2026-11-16 — after ~2026-11-23, with owner OK.
4. **Restore drills** — Store database backup and one tenant backup restored into isolation (never done yet).
5. **Workers to SSD** — `k8s-w01`/`k8s-w02` (tenant databases) still on the 16 TB hard drive; NVMe has ~290 GB free, not enough for both.

**Possible later:** etcd encryption at rest for Secrets; a quota early-warning alert.
