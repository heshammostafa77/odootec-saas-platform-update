# 01 System overview

[Index](00-index.md)

## Scope and baseline

- **[cluster]** Live snapshot taken November 15, 2026 (Africa/Cairo) from the HMLAB control plane `k8s-cp01`. The cluster had three Ready nodes, portal backend revision **179**, React portal revision **64**, and Store revision **41**. Evidence — [K1](#k1-nodes-releases-and-workload-images).
- **[code]** The Downloads checkout's `main` is `066ef8f`, which predates Store and the current portal rollout. The newer HMLAB code is on `codex/proxmox-monitoring`, at `f12bd22` when inspected. The independent `odoo-kubernetes-platform` installer checkout is `767d0c0`; its checkpoint records offline preparation and disabled cloud resource creation. Evidence — `git log -1 --oneline` in both checkouts, `git log -1 --oneline f12bd22`, `git ls-tree -d --name-only 066ef8f` and `git ls-tree -d --name-only f12bd22`, installer `docs/CHECKPOINT.md` under “React source synchronized”.
- **[cluster]** `platform-db` and `odootec-store-db` each had two Ready PostgreSQL instances. All **12** CNPG clusters in `hmlab-projects` had one Ready instance each. The separate `hmlab-failover-pilot/odoo-pilot-db` had **1 of 2** Ready and reported `Waiting for the instances to become active`. Evidence — [K3](#k3-databases-and-storage).

## System diagram

**[cluster]** Solid edges represent observed HTTPRoute backends, the SFTP Service or the installed scrape configuration. **[code]** Dotted edges represent calls and persistence paths traced in the source. Evidence for the individual components and edges appears directly below the diagram. [K2](#k2-gateway-routes-and-services), [K3](#k3-databases-and-storage), [K4](#k4-monitoring-and-installed-code).

```mermaid
flowchart LR
  browser[Browser] --> edge[MetalLB and Envoy Gateway]
  edge --> ui[React portal]
  edge --> portal[Portal API and GitHub webhook]
  edge --> store[Store web]
  edge --> odoo[Odoo environments]
  edge --> registry[Private OCI registry]
  uploader[SFTP client] --> sftp[SFTP gateway Service]
  ui -. API and WebSocket .-> portal
  git[GitHub] -. OAuth and push events .-> portal
  portal -. Provision and build .-> kube[Kubernetes API and jobs]
  portal -. Catalog .-> pdb[(Portal PostgreSQL)]
  store -. Accounts and orders .-> sdb[(Store PostgreSQL)]
  worker[Store worker] -. Job queue .-> sdb
  worker -. Managed SaaS provider API .-> portal
  odoo -. Tenant state .-> odb[(Per-environment PostgreSQL)]
  backup[Backup and import jobs] -. Read and write archives .-> s3[(S3-compatible backup storage)]
  sftp -. Stage and seal uploads .-> s3
  prom[Prometheus] --> prox[Proxmox exporter targets]
  portal -. Infrastructure metrics .-> prom
```

| Component | Responsibility and evidence |
| --- | --- |
| Public ingress and TLS | **[cluster]** Gateway `metallb-test/hmlab-gateway` uses `10.0.0.60`, with listeners on 80 and 443. `https-dev` covers `*.dev.odootec.com`; `hmlab-dev-wildcard` was Ready with issuer `letsencrypt-prod`. Routes attach portal, Store, registry and Odoo to this Gateway. Evidence — [K2](#k2-gateway-routes-and-services). |
| React portal | **[cluster]** On `portal.dev.odootec.com`, `platform-ui-preview` serves the Projects and Infrastructure page routes and the `/ui-preview` asset prefix. The `platform-setup` route includes `/api/projects`, `/api/project-shell/socket` and `/`. Evidence — [K2](#k2-gateway-routes-and-services). **[code]** The chart loads packaged assets and the Node server from a ConfigMap. The UI calls the backend for workspace data and mutations. Evidence — `c59af69:ui-preview/chart/templates/preview.yaml`, `c59af69:ui-preview/server.mjs`, `c59af69:ui-preview/src/projects.ts`, `c59af69:ui-preview/src/shell-session.ts`. |
| Portal API and project control plane | **[code]** The backend handles GitHub sign-in and webhooks, reads and writes the PostgreSQL catalog, and creates jobs and resources for project builds, rollout and maintenance. Evidence — `c59af69:chart/app/server.mjs`, `c59af69:chart/app/github.mjs`, `c59af69:chart/app/project-catalog.mjs`, `c59af69:chart/app/builds.mjs`, `c59af69:chart/app/project-workload.mjs`, `c59af69:chart/templates/project-provisioning.yaml`. **[cluster]** The Portal Deployment had one Ready replica, with `platform-db` at two Ready instances. Evidence — [K1](#k1-nodes-releases-and-workload-images), [K3](#k3-databases-and-storage). |
| Store and managed SaaS | **[cluster]** `store.dev.odootec.com` has its own route, web and worker Deployments, and PostgreSQL cluster in `odootec-store`. A separate Construction pilot provisioner also has a Deployment and route. Evidence — [K1](#k1-nodes-releases-and-workload-images), [K2](#k2-gateway-routes-and-services), [K3](#k3-databases-and-storage). **[code]** The Store persists accounts and subscription requests, queues work after approval, and uses its managed HMLAB provider for eligible orders. The portal owns the managed project repository, workload, database, hostname and backups. Evidence — `3579f14:store/db/schema.psql`, `3579f14:store/server/app.mjs`, `3579f14:store/server/jobs.mjs`, `3579f14:store/server/hmlab.mjs`, `3579f14:docs/MANAGED-SAAS-PROVISIONING.md`. |
| Odoo environments | **[cluster]** `hmlab-projects` had 12 Ready Odoo Deployments. The sampled `hmlab-ee20-verify` and `construction-saas-kit` Production Deployments each had one `odoo` container. Both sampled `hmlab-ee20-verify` routes were Accepted and ResolvedRefs; both targeted Service port 80 at the time of inspection. The Service also exposes port 8072. Evidence — [K1](#k1-nodes-releases-and-workload-images), [K2](#k2-gateway-routes-and-services). **[code]** Envoy-only mode routes normal HTTP and WebSockets separately and chooses WebSocket port 80 for threaded Odoo or 8072 for worker mode. The shared-state addon implements PostgreSQL-backed sessions and attachments and portal Connect. Evidence — `c59af69:docs/ENVOY-LIFECYCLE.md`, `c59af69:chart/app/project-envoy.mjs`, `c59af69:chart/modules/hmlab_shared_state/session_store.py`, `c59af69:chart/modules/hmlab_shared_state/attachment.py`, `c59af69:chart/modules/hmlab_shared_state/connect.py`. |
| SFTP and backup storage | **[cluster]** The `hmlab-sftp-sftp` LoadBalancer exposes TCP 2222; the gateway ClusterIP Service exposes 2222 and 9443. Evidence — [K2](#k2-gateway-routes-and-services). **[code]** The gateway stages and seals backup uploads into private multipart object storage. The portal verifies the upload before isolated import validation. Backup jobs use S3-compatible storage, recorded as RustFS in the HMLAB handover. Evidence — `f12bd22:sftp-gateway/server.mjs`, `f12bd22:chart/app/project-sftp-imports.mjs`, `f12bd22:chart/app/backup-worker.py`, `f12bd22:chart/app/backup-s3.mjs`, `f12bd22:docs/SFTP-BACKUP-UPLOAD.md`, `f12bd22:HANDOVER.md`. |
| Registry | **[cluster]** `registry.dev.odootec.com` routes to the `hmlab-registry` Service. Its Deployment uses Registry and Nginx containers. The portal catalog, Store and project Deployments include private registry image references. Evidence — [K1](#k1-nodes-releases-and-workload-images), [K2](#k2-gateway-routes-and-services). |
| Monitoring and virtualization | **[cluster]** Prometheus, Grafana, Alloy and `ScrapeConfig/proxmox-hosts` were present. Evidence — [K1](#k1-nodes-releases-and-workload-images), [K4](#k4-monitoring-and-installed-code). **[code]** The November 14 handover records the active control-plane, two workers and RustFS VMs on Proxmox `hmlab2`; the monitor collects host data from `hmlab2` and `hmlab`. Evidence — `f12bd22:HANDOVER.md` and `c59af69:infra/hmlab/monitoring/proxmox/scrape.yaml`, `c59af69:chart/app/proxmox-monitor.mjs`. |

## Observed versions

| Component | Exact observed version or immutable identifier |
| --- | --- |
| Kubernetes | **[cluster]** `k8s-cp01`, `k8s-w01`, `k8s-w02`: `v1.37.2`. CoreDNS `v1.14.6`. Evidence — [K1](#k1-nodes-releases-and-workload-images). |
| Pod network and load balancing | **[cluster]** Calico `v3.33.0`, Tigera operator `v1.44.0`, MetalLB controller and speaker `v0.16.1`. Evidence — [K1](#k1-nodes-releases-and-workload-images). |
| Ingress and certificates | **[cluster]** Envoy Gateway `v1.8.6`, `eg` Helm revision 1; Envoy proxy `distroless-v1.38.8`; cert-manager `v1.20.4`, Helm revision 1. Evidence — [K1](#k1-nodes-releases-and-workload-images). |
| PostgreSQL | **[cluster]** CNPG operator `1.30.1`, Barman Cloud plugin `v0.15.1`, PostgreSQL `18.6-system-trixie` in the CNPG status image for all listed clusters. Evidence — [K1](#k1-nodes-releases-and-workload-images), [K3](#k3-databases-and-storage). |
| Portal API | **[cluster]** `hmlab-setup` chart `0.1.0`, revision 179; `registry.dev.odootec.com/portal-catalog@sha256:03491bcc9809b59feb3b1050f894a57f7f7390cd5845ac245b30423aa8e9423a`. Evidence — [K1](#k1-nodes-releases-and-workload-images). |
| React portal | **[cluster]** `hmlab-ui-preview` chart `0.1.0`, revision 64; Deployment image `node:24-alpine`, Pod image ID `docker.io/library/node@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85`. Evidence — [K1](#k1-nodes-releases-and-workload-images), [K4](#k4-monitoring-and-installed-code). |
| Store | **[cluster]** `odootec-store` chart `0.1.0`, revision 41; web and worker Pod image ID `registry.dev.odootec.com/odootec-store@sha256:f3ed56d38061694e91d0f5a762277dec5b32f4bceb3932cb0ee3e1e7e008b2d4`. Evidence — [K1](#k1-nodes-releases-and-workload-images), [K4](#k4-monitoring-and-installed-code). |
| Odoo project images | **[cluster]** `odoo-enterprise@sha256:0874db018c76043dc1c3bfae524fca76bdab945e2591808d492c4bcbf53245ec` on EE verification workloads; `odoo-platform@sha256:1004c6dce084ccb4c79f4421cbb66f32bb7c3bc4d98de4d1ccebd220a0aadd1a` on Construction Kit and managed SaaS workloads. Evidence — [K1](#k1-nodes-releases-and-workload-images). **[code]** The checkpoint identifies them as the Odoo 20 Enterprise base and Odoo 20 platform/build image, respectively. Evidence — `f12bd22:values-hmlab-github.yaml`, `f12bd22:docs/CHECKPOINT.md` under “Release images, RBAC and public security headers”. |
| SFTP gateway | **[cluster]** `hmlab-sftp-import` chart `0.1.0`, revision 4; `localhost/hmlab-sftp-import@sha256:dd4069affe6cd668825a813495f752cddad68c381ce2ca0631d09a83a4e22c81`. Evidence — [K1](#k1-nodes-releases-and-workload-images). |
| Registry | **[cluster]** `hmlab-registry` chart `0.1.0`, revision 5; `registry:3.0.0` and `nginx:1.30.6-alpine`. Evidence — [K1](#k1-nodes-releases-and-workload-images). |
| Monitoring | **[cluster]** `kube-prometheus-stack` chart `92.18.0`, Helm revision 2; Prometheus operator `v0.94.2`, Prometheus `v3.15.1-distroless`, Grafana `13.3.0-distroless`; Alloy chart `1.15.0`, Helm revision 2, Alloy `v1.21.3`. Evidence — [K1](#k1-nodes-releases-and-workload-images). |
| Local storage | **[cluster]** All 13 listed StorageClasses used `kubernetes.io/no-provisioner` and `WaitForFirstConsumer`. The list included separate Production, Staging and SaaS capped classes. Evidence — [K3](#k3-databases-and-storage). |

## Match deployed releases to Git

| Release | Attribution and evidence |
| --- | --- |
| Portal backend 179 | **[code]** Commit [`c59af69`](https://github.com/heshammostafa77/hmlab-odoo-platform/commit/c59af6919bcb1d45c6e9ea0d04cf105de879872d) records the rollout of backend 179 and UI 64 and introduces the Proxmox monitor module. Evidence — `c59af69:docs/CHECKPOINT.md` under “Proxmox host monitoring”, `git diff-tree --no-commit-id --name-only -r c59af69`. **[cluster]** Live copies of `server`, `builds`, `infrastructure`, `managed-saas`, `project-imports`, `project-workload`, `saas-updates`, `proxmox-monitor`, and `saas-sizing` matched the SHA-256 of the corresponding `chart/app/*.mjs` Git blobs at `c59af69`. The installed `saas-sizing` hash `8be235b3e44784f857961d6349ac64b45643783565710ca3c97e914929864faa` differed from `f12bd22` (`e103fe854e37122dc078696598f76093ecc17863a70d2056bd9b9358b667f812`). Evidence — [K4](#k4-monitoring-and-installed-code). |
| React UI 64 | **[code]** The same `c59af69` checkpoint records the UI rollout and the commit adds `ui-preview/src/ProxmoxMonitor.tsx`. **[cluster]** The installed Node server SHA-256 was `ceb94cac216b82f5d75d4174993095824cc1325bf99f30b2d427f8b887565f58`, matching `c59af69:ui-preview/server.mjs`. The server file is shared with later commits. Evidence — `c59af69:docs/CHECKPOINT.md`, `c59af69:ui-preview/scripts/package.mjs`, [K4](#k4-monitoring-and-installed-code). |
| Store 41 | **[code]** The rollout record names source [`3579f14`](https://github.com/heshammostafa77/hmlab-odoo-platform/commit/3579f14459ff5387eecbdc1de6bc0c5d1d778acb) and image digest `f3ed56d38061694e91d0f5a762277dec5b32f4bceb3932cb0ee3e1e7e008b2d4`. **[cluster]** Both running Pod image IDs matched that digest. Evidence — `f12bd22:docs/CHECKPOINT.md` under “Store Admin Customers directory”, [K4](#k4-monitoring-and-installed-code). |
| SFTP 4 and registry 5 | **[code]** The SFTP runbook specifies the same full digest observed live. The registry retirement checkpoint records registry revision 5 and removal of the old HTTPS hostname. **[cluster]** The inspected registry route used `registry.dev.odootec.com`, and the gateway had `http` and `https-dev` listeners. Evidence — `f12bd22:docs/SFTP-BACKUP-UPLOAD.md` under “HMLAB public endpoint”, `066ef8f:docs/CHECKPOINT.md` under “Retirement of cloud HTTPS”, [K1](#k1-nodes-releases-and-workload-images), [K2](#k2-gateway-routes-and-services). |

## Read-only evidence commands

**[cluster]** The following checks ran over SSH on `k8s-cp01`. `k` and `h` below stand for the documented read-only invocation prefixes `sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf` and `sudo -n helm --kubeconfig /etc/kubernetes/admin.conf`. The ConfigMap checks selected only named code keys and returned hashes. Evidence — `HANDOVER.md` under “Safe management from the other laptop” and the commands below.

### K1. Nodes, releases and workload images

```sh
k get nodes
h list -A
k get deployments,statefulsets,daemonsets -A -o custom-columns=KIND:.kind,NS:.metadata.namespace,NAME:.metadata.name,READY:.status.readyReplicas,IMAGES:.spec.template.spec.containers[*].image
```

### K2. Gateway, routes and services

```sh
k get gateways,httproutes -A -o custom-columns=KIND:.kind,NS:.metadata.namespace,NAME:.metadata.name,HOSTS:.spec.hostnames[*],PARENT:.spec.parentRefs[*].name
k -n metallb-test get gateway hmlab-gateway -o custom-columns=ADDRESS:.status.addresses[*].value,LISTENERS:.spec.listeners[*].name,PORTS:.spec.listeners[*].port,HOSTS:.spec.listeners[*].hostname
k -n metallb-test get certificate hmlab-dev-wildcard -o custom-columns=NAME:.metadata.name,ISSUER:.spec.issuerRef.name,DNS:.spec.dnsNames[*],READY:.status.conditions[*].status
k -n hmlab-platform get httproutes -o custom-columns=NAME:.metadata.name,BACKEND:.spec.rules[*].backendRefs[*].name,PATHS:.spec.rules[*].matches[*].path.value
k -n hmlab-projects get httproute hmlab-ee20-verify-odoo hmlab-ee20-verify-odoo-ws -o custom-columns=NAME:.metadata.name,BACKEND:.spec.rules[*].backendRefs[*].name,PORT:.spec.rules[*].backendRefs[*].port,CONDITIONS:.status.parents[*].conditions[*].type,RESULTS:.status.parents[*].conditions[*].status
k -n hmlab-projects get deploy hmlab-ee20-verify-odoo construction-saas-kit-odoo -o custom-columns=NAME:.metadata.name,CONTAINERS:.spec.template.spec.containers[*].name
k -n hmlab-projects get svc hmlab-ee20-verify-odoo -o custom-columns=NAME:.metadata.name,PORTS:.spec.ports[*].port,TARGETS:.spec.ports[*].targetPort
k -n hmlab-transfer get svc -o custom-columns=NAME:.metadata.name,TYPE:.spec.type,PORTS:.spec.ports[*].port
```

### K3. Databases and storage

```sh
k get clusters.postgresql.cnpg.io -A -o custom-columns=NS:.metadata.namespace,NAME:.metadata.name,INSTANCES:.spec.instances,READY:.status.readyInstances,IMAGE:.status.image,PHASE:.status.phase
k get storageclass -o custom-columns=NAME:.metadata.name,PROVISIONER:.provisioner,BINDING:.volumeBindingMode
```

### K4. Monitoring and installed code

```sh
k -n hmlab-monitoring get scrapeconfig proxmox-hosts -o name
k -n odootec-store get pods -o custom-columns=NAME:.metadata.name,IMAGE:.status.containerStatuses[*].imageID
k -n hmlab-platform get pods -l app.kubernetes.io/instance=platform-ui-preview -o custom-columns=NAME:.metadata.name,IMAGE:.status.containerStatuses[*].imageID

set -o pipefail
for module in server builds infrastructure managed-saas project-imports project-workload saas-updates; do
  printf '%s ' "$module"
  k -n hmlab-platform get configmap platform-setup-app \
    -o jsonpath="{.binaryData.${module}\\.mjs\\.gz}" | base64 -d | gzip -dc | sha256sum
done
for module in proxmox-monitor saas-sizing; do
  printf '%s ' "$module"
  k -n hmlab-platform get configmap platform-setup-app \
    -o jsonpath="{.data.${module}\\.mjs}" | sha256sum
done
k -n hmlab-platform get configmap platform-ui-preview-assets \
  -o jsonpath='{.data.server\.mjs}' | sha256sum
```

**[code]** Git-side comparison hashed the raw bytes from `git show <ref>:<path>` using Python `hashlib.sha256` and `subprocess.check_output`. Hashes used the Git blobs rather than Windows worktree line endings. Evidence — `git show c59af69:chart/app/saas-sizing.mjs`, `git show f12bd22:chart/app/saas-sizing.mjs`, `git show c59af69:ui-preview/server.mjs`, and the same command for each listed backend module.

## Unverified

- **[assumed]** Complete artifact provenance for backend 179 and UI 64, including every backend module, React JS/CSS bundle and the exact base image build inputs. Evidence — [K4](#k4-monitoring-and-installed-code) verifies sampled modules and the UI server; the rollout attribution comes from `c59af69:docs/CHECKPOINT.md`.
- **[assumed]** Original image build commits for the portal catalog, Odoo base images and SFTP gateway. The inspected digest and catalog or runbook references identify the deployed artifacts. Evidence — [K1](#k1-nodes-releases-and-workload-images), `f12bd22:docs/SFTP-BACKUP-UPLOAD.md`, `f12bd22:docs/CHECKPOINT.md`.
- **[assumed]** Exact runtime patch version inside the Node and Odoo images, plus Proxmox and RustFS versions and current VM placement. The SSH alias `hmpve` did not resolve from the laptop and `ssh -o BatchMode=yes -o ConnectTimeout=8 root@10.0.0.70 'pveversion; qm list'` timed out. Evidence for last recorded VM placement — `f12bd22:HANDOVER.md` under “Proxmox cutover complete”.
- **[assumed]** Current external DNS, delivery, object-storage behavior, authenticated end-to-end portal/Store flows, and the cause of the failover pilot's missing Ready instance. Evidence — [K2](#k2-gateway-routes-and-services) captures Kubernetes routing and certificate state, and [K3](#k3-databases-and-storage) captures CNPG status.
