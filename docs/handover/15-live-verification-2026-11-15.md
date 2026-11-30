# 15 Live and source verification (November 15, 2026)

[Index](00-index.md) · [Known issues](13-known-issues-and-shortcuts.md) · [Repository layout](../REPOSITORY-LAYOUT.md)

An independent, read-only check of documents 00–14 against the HMLAB cluster (run on
`k8s-cp01`) and against the two source repositories. Nothing on the cluster was changed.

## Confirmed

| Claim | Result |
| --- | --- |
| Helm releases | Portal 179, UI 64, Store 41, SFTP 4, registry 5, monitoring 2: match. |
| Nodes and versions | Three Ready nodes, Kubernetes `v1.37.2`, CPU and memory as documented. |
| Branches | `main` is `066ef8f`; `codex/proxmox-monitoring` (`f12bd22`) is 165 ahead, 0 behind, and contains every one of the 114 branches. |
| Portal backend 179 | All 47 files in ConfigMap `platform-setup-app` match `c59af69` byte for byte. The plain `server.mjs` is the loader written inline in `chart/templates/setup.yaml`. `f12bd22` differs only in `saas-sizing.mjs` (the newer CPU default, applied live through the API). |
| React UI 64 | Rebuilding `ui-preview/` at `f12bd22` reproduces the live `index-MI38gLs1.js`, `index-j3tLMbZC.css` and `index.html` exactly. This closes the UI provenance gap in documents 01 and 13. |
| Store 41 | Web and worker run `odootec-store@sha256:f3ed56d3…`, as documented. |
| Databases | Portal and Store 2/2; all 12 project clusters 1/1; failover pilot 1/2. |
| Storage, backups, drift items | PV counts, the nine daily project backup CronJobs, the orphaned `saas-f0c747…` NetworkPolicy and the `test.hmlab.local` route are all present. |
| Secret history | Both repositories' full history was scanned for keys, tokens, credential URLs and kubeconfigs. All hits were UI text or synthetic test fixtures, so the history is safe to import. |

## Gaps the earlier documents did not flag

| Priority | Finding | Lab only or carries over |
| --- | --- | --- |
| Critical, **fixed in the lab on 2026-11-15** | **The Store database `odootec-store-db` had no backup**: no ScheduledBackup, no Barman plugin or WAL archiving, no CronJob. It now archives WAL continuously and takes a daily base backup to RustFS, kept for 30 days (`apps/store/infra/hmlab-backup.yaml`). First backup `20261115T135506` completed from the standby; recovery window from 2026-11-15 13:55:15 UTC. A restore drill passed on 2026-11-30 (see the checkpoint). | Carries over: every database needs WAL archiving to object storage. |
| Critical | **No etcd snapshots** on the single control plane (no cron or systemd timer). | Lab only: DOKS manages its control plane. |
| High | **Tenant databases**: one logical dump per day, no WAL archiving, so up to 24 hours of data can be lost. | Carries over. |
| High | **The installer's `vendor/hmlab` copy is 222 commits behind the deployed portal**: none of the 63 deployed `chart/app` files match it (31 differ, 32 missing). | Carries over: the cloud path would ship older code. |
| High | **The SFTP image `localhost/hmlab-sftp-import@sha256:dd40…` is not in any registry.** It was loaded directly into containerd. | Carries over: CI must build it and publish it. |
| Medium | **Worker CPU limits are overcommitted**: `k8s-w01` at 96%, `k8s-w02` at 103%. | Sizing applies to both. |
| Medium | **The failover pilot replica `odoo-pilot-db-1` is stuck.** It streams with zero lag but has not reached a consistent state for about 19 hours. | Lab pilot. |
| High | **The workers image carries an unused `gosu` binary** from the `postgres:18.6-trixie` base image. It was built with Go 1.24.6: 1 critical finding (CVE-2025-68121, crypto/tls) and 25 high. The image also has 2 high Debian findings (zlib) that are fixed after its frozen apt snapshot. Fix: delete `gosu` in `workers/Dockerfile`, move the snapshot date forward, and regenerate `workers/image.lock.json` with `scripts/worker_artifact.py`. Until then CI excludes only that binary from this image's critical gate. | Carries over (the image is not published yet). |
| Low | **Not managed by Helm**: `construction-provisioner` and its kit, `construction-disk`, the `metallb-test` nginx, and the `odoo-module-publish/verify` ConfigMaps. | Lab. |
| Low | **Images by tag, not digest**: `node:24-alpine` (UI), `nginx:stable`, `registry:3.0.0`, the CNPG PostgreSQL image. | Carries over. |
| Low | **Public restore copies**: the `isolation-*` and `*-restore-*` hostnames serve Odoo login pages, which may hold copied tenant data. | Pattern carries over. |

## Controls verified working

- Registry `/v2/` and portal `/api/managed-saas/instances` return 401 without credentials.
- The legacy provisioner requires a bearer token.
- Odoo `/web/database/manager` and `/web/database/selector` return 404 on every sampled tenant.
- The SFTP LoadBalancer accepts only one source address (`loadBalancerSourceRanges`), even though the FortiGate rule is open.
- Control-plane certificates are valid for 353 more days; the wildcard certificate until 2027-02-10.

## Not verified

The Proxmox host (out of the granted access scope), RustFS contents and archive
integrity, external DNS and SMTP, and the two portal PostgreSQL catalog tests,
which need the `portal-catalog` image.
