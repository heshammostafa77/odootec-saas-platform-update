# 03 Infrastructure inventory

[Index](00-index.md) · [System overview and release attribution](01-system-overview.md) · [Repository map](02-repository-map.md)

## Verified topology

- **[cluster]** On November 15, 2026, `k8s-cp01` and two workers were Ready at Kubernetes `v1.37.2`. All reported Ubuntu `24.04.5 LTS`, kernel `6.8.0-149-generic` and containerd `2.2.1`. Evidence — [I1](#i1-nodes-and-network), [overview K1](01-system-overview.md#k1-nodes-releases-and-workload-images).
- **[code]** The November 14 Proxmox cutover record places VMs 201 (`k8s-cp01`), 202 (`k8s-w01`), 203 (`k8s-w02`), and 204 (`hmlab-backup`) on `hmlab2`, with management at `10.0.0.70` and storage `hmlab-16tb`. It records the old copies as stopped with autostart disabled on `hmlab`, and describes an ext4 mount with a mountpoint guard on the 16 TB disk. Evidence — `f12bd22:HANDOVER.md` under “Proxmox cutover complete” and `f12bd22:docs/CHECKPOINT.md` under “Second Proxmox host and worker migration” and “Remaining Proxmox VM cutovers”.
- **[cluster]** The Prometheus `ScrapeConfig/proxmox-hosts` lists `10.0.0.50:9100` and `10.0.0.70:9100`, interval `30s`. Evidence — [I4](#i4-host-integration-and-dns). **[code]** The installer defines the host-side systemd service and LAN-bound exporter for these scrapes. Evidence — `c59af69:infra/hmlab/monitoring/proxmox/install-exporter.sh`, `c59af69:infra/hmlab/monitoring/proxmox/hmlab-proxmox-exporter.service`, `c59af69:infra/hmlab/monitoring/proxmox/scrape.yaml`.

| Node | Kubernetes-reported capacity and allocation |
| --- | --- |
| `k8s-cp01` | **[cluster]** 2 CPUs, `16377720Ki` memory capacity, node Pod CIDR `192.168.0.0/24`. Evidence — [I1](#i1-nodes-and-network). |
| `k8s-w01` | **[cluster]** 16 CPUs, `41071652Ki` memory capacity, node Pod CIDR `192.168.1.0/24`. Evidence — [I1](#i1-nodes-and-network). |
| `k8s-w02` | **[cluster]** 20 CPUs, `49327776Ki` memory capacity, node Pod CIDR `192.168.3.0/24`. Evidence — [I1](#i1-nodes-and-network). |

## Network, DNS and ingress

| Area | Live inventory |
| --- | --- |
| CNI and cluster DNS | **[cluster]** Calico `v3.33.0`; `default-ipv4-ippool` covers `192.168.0.0/16`, with VXLAN `CrossSubnet`, IP-in-IP `Never`, outbound NAT `true`; CoreDNS `v1.14.6`. Evidence — [I1](#i1-nodes-and-network), [overview K1](01-system-overview.md#k1-nodes-releases-and-workload-images). |
| Load balancing | **[cluster]** MetalLB `v0.16.1`; L2 advertisement `hmlab-l2` uses `hmlab-pool` (`10.0.0.60–10.0.0.69`). The Envoy Gateway LoadBalancer uses `10.0.0.60` ports 80/443, SFTP uses `10.0.0.61` port 2222, and test Nginx uses `10.0.0.69` port 80. Evidence — [I1](#i1-nodes-and-network), [overview K1](01-system-overview.md#k1-nodes-releases-and-workload-images). |
| Ingress | **[cluster]** `metallb-test/hmlab-gateway` has `http` and `https-dev` listeners. Portal, Store, registry and project HTTPRoutes attach to it. The old Nginx test route still exists for `test.hmlab.local`. Evidence — [overview K2](01-system-overview.md#k2-gateway-routes-and-services). |
| Certificate management | **[cluster]** cert-manager `v1.20.4`, revision 1. `metallb-test/hmlab-dev-wildcard` uses `letsencrypt-prod`, covers `*.dev.odootec.com`, and was Ready with expiry `2027-02-10T06:59:31Z`. `cnpg-system` also has Ready Barman Cloud client and server certificates from `selfsigned-issuer`. Evidence — [overview K1](01-system-overview.md#k1-nodes-releases-and-workload-images), [I1](#i1-nodes-and-network). |
| DNS | **[cluster]** From `k8s-cp01`, the current resolver returned `41.32.30.29` for `portal.dev.odootec.com`, `store.dev.odootec.com` and `registry.dev.odootec.com`, and `41.32.30.30` for `sftp.dev.odootec.com`. Evidence — [I4](#i4-host-integration-and-dns). **[code]** The checkpoint records Cloudflare DNS-only records for the wildcard and SFTP and the removal of legacy registry HTTPS. Evidence — `f12bd22:docs/CHECKPOINT.md` under “HMLAB Odoo domain cutover” and “Registry and SFTP hostnames”. |
| Registry | **[cluster]** `hmlab-platform/hmlab-registry` chart `0.1.0`, revision 5, running `registry:3.0.0` and `nginx:1.30.6-alpine`; one 50 GiB Bound Retain volume under `hmlab-registry-local`. Evidence — [overview K1](01-system-overview.md#k1-nodes-releases-and-workload-images), [I2](#i2-storage). **[code]** The backing PV and HTTP route come from `f12bd22:infra/registry/storage-hmlab.yaml` and `f12bd22:infra/registry/chart/templates/registry.yaml`. |

## Storage and backup

**[cluster]** The 13 live StorageClasses used `kubernetes.io/no-provisioner` and `WaitForFirstConsumer`. Every listed PV had policy `Retain`. A PV count indicates Kubernetes state at the time of inspection. Actual disk mounts, loop image allocation and filesystem capacity require host checks. Evidence — [overview K3](01-system-overview.md#k3-databases-and-storage), [I2](#i2-storage).

| StorageClass | Live PV capacity and phase |
| --- | --- |
| `hmlab-production-capped-local` | **[cluster]** 2 GiB each; 50 Available (20 `k8s-w01`, 30 `k8s-w02`), 4 Bound (2 per worker). Evidence — [I2](#i2-storage). |
| `hmlab-staging-capped-local` | **[cluster]** 2 GiB each; 4 Available, 6 Bound. Evidence — [I2](#i2-storage). |
| `hmlab-saas-capped-local` | **[cluster]** 2 GiB each; 6 Bound. Evidence — [I2](#i2-storage). |
| `hmlab-project-local` | **[cluster]** 10 GiB each; 3 Available, 7 Bound, 19 Released. Evidence — [I2](#i2-storage). |
| `hmlab-c-2gi-rehearsal`, `hmlab-failover-pilot` | **[cluster]** 2 Bound volumes each, at 2 GiB and 5 GiB respectively. Evidence — [I2](#i2-storage). |
| `hmlab-postgres-local`, `hmlab-postgres-restore-local`, `hmlab-odoov20-restore-local` | **[cluster]** 10 GiB each; 2 Bound, 1 Bound and 1 Bound respectively. Evidence — [I2](#i2-storage). |
| `hmlab-odootec-store-local` | **[cluster]** 5 GiB each; 2 Bound. Evidence — [I2](#i2-storage). |
| `hmlab-monitoring-local`, `hmlab-registry-local`, `hmlab-sftp-local` | **[cluster]** One Bound volume each at 10 GiB, 50 GiB and 4 GiB respectively. Evidence — [I2](#i2-storage). |

- **[cluster]** CNPG shows two Ready instances each for the portal and Store, one in each of the 12 project clusters, and one of two Ready in the disposable failover pilot. Project CNPG data claims include both 2 GiB and 10 GiB classes. Evidence — [overview K3](01-system-overview.md#k3-databases-and-storage), [I2](#i2-storage).
- **[cluster]** `hmlab-platform/platform-db-daily` scheduled a Barman Cloud plugin backup at `00:00 UTC` on November 15. ObjectStores named `hmlab-rustfs` exist in `hmlab-platform`, `hmlab-odoov20-restore` and `hmlab-restore-test`. There were nine enabled project backup CronJobs with schedule `0 1 * * *`. Evidence — [I3](#i3-backup-objects-and-job-outcomes). **[code]** The check-in defines the Portal schedule and names an S3-compatible RustFS ObjectStore. Evidence — `f12bd22:infra/hmlab/postgres-daily-backup.yaml`, `f12bd22:infra/hmlab/postgres-backup-store.yaml`, `f12bd22:chart/app/backup-worker.py`.
- **[cluster]** The first post-cutover Talabat and Aqary backups moved beyond the checkpoint's pending job check. Both November 15 CronJob Jobs reported `succeeded=1`, completing at **03:00:42** and **03:00:48** Cairo time, respectively. Evidence — [I3](#i3-backup-objects-and-job-outcomes). **[code]** The remaining checkpoint acceptance includes verifying each archive against its own RustFS prefix, expected length, SHA-256, ZIP and manifest. Evidence — `f12bd22:docs/CHECKPOINT.md` under “Next action”.

## Drift

| Area | Difference or independently applied change |
| --- | --- |
| GitHub `main` versus live app releases | **[code]** `066ef8f` documents backend 124/UI 33 and has no Store tree. **[cluster]** Live revisions are portal 179/UI 64/Store 41. Portal artifacts match the `c59af69` rollout, and the Store runtime digest matches the rollout of `3579f14`. Evidence — `066ef8f:docs/CHECKPOINT.md`, `git ls-tree -d --name-only 066ef8f`, [release attribution](01-system-overview.md#match-deployed-releases-to-git). |
| Live SaaS CPU versus backend package | **[cluster]** Seven managed SaaS CNPG specs request `500m` and limit CPU to `1000m`. The installed `saas-sizing.mjs` still matches `c59af69`; `f12bd22` changes the corresponding Git fallback. **[code]** The newer checkpoint records that the live settings were saved via the sizing API and existing instances updated without a Helm rollout. Evidence — [I2](#i2-storage), [overview K4](01-system-overview.md#k4-monitoring-and-installed-code), `git diff c59af69..f12bd22 -- chart/app/saas-sizing.mjs`, `f12bd22:docs/CHECKPOINT.md` under “SaaS PostgreSQL CPU limit”. |
| Capped storage and tenant placement | **[code]** Root values name the production and staging capped classes; the checked-in `infra/hmlab/project-storage.yaml` describes the older 10 GiB local pool. The checkpoints record operator creation of capped backing files and systemd mounts, staged tenant migrations and expansion on both workers. **[cluster]** Live CNPG specs mix the older 10 GiB pool with 2 GiB production, staging, SaaS and rehearsal classes. The final production pool snapshot is 20 plus 30 Available, compared with 20 plus 20 recorded before the last `k8s-w02` expansion. Evidence — `f12bd22:values-hmlab-github.yaml`, `f12bd22:values-hmlab-capacity.yaml`, `f12bd22:infra/hmlab/project-storage.yaml`, `f12bd22:docs/CHECKPOINT.md` under “Production storage pool expansion”, “Second Proxmox host and worker migration” and tenant storage cutovers, [I2](#i2-storage). |
| Historical manifests and retained environment | **[code]** `infra/hmlab/odoov20-daily-backup.yaml` targets `hmlab-odoo-pilot/odoov20-db-daily`. **[cluster]** The namespace and schedule were absent from the inventory. The restore namespaces `hmlab-odoov20-restore` and `hmlab-restore-test` and their CNPG clusters were present. The isolated failover pilot remains present with one unavailable instance. Evidence — `f12bd22:infra/hmlab/odoov20-daily-backup.yaml`, [I1](#i1-nodes-and-network), [I3](#i3-backup-objects-and-job-outcomes), [overview K3](01-system-overview.md#k3-databases-and-storage). |
| API audit configuration applied to the control plane | **[code]** The operator applied the metadata policy and patched the static Pod, then separately persisted audit flags and mounts in `kubeadm-config`. **[cluster]** The observed Pod args match the seven flags in the repo patch, including blocking file output, max size 128, max backups 32, max age 7 and compression. Evidence — `f12bd22:infra/hmlab/audit/policy.yaml`, `f12bd22:infra/hmlab/audit/kube-apiserver+json.yaml`, `f12bd22:docs/CHECKPOINT.md` under “Live Kubernetes API audit activation” and “API audit follow-up and kubeadm persistence”, [I4](#i4-host-integration-and-dns). |
| Proxmox migration and exporter services | **[code]** Operator activity outside the release charts includes VM memory resizing, cold VM migration, attaching the 16 TB store, keeping old VMs stopped, and installing exporter systemd units on both hosts. **[cluster]** The Kubernetes node capacities and live scrape configuration corroborate parts of those records. Evidence — `f12bd22:docs/CHECKPOINT.md` under “Control-plane memory resize”, “Remaining Proxmox VM cutovers” and “Proxmox host monitoring”, [I1](#i1-nodes-and-network), [I4](#i4-host-integration-and-dns). |
| Ingress, DNS and WAN operating state | **[code]** The checkpoint records Cloudflare DNS and Gateway/certificate changes during the hostname cutover and a separate FortiGate policy review. On November 14 the FortiGate SFTP forward allowed all source IPs, with the source restriction at the Kubernetes LoadBalancer/NetworkPolicy. **[cluster]** The live HTTPS listener, certificate, routes, DNS answers and SFTP Service agree with the new hostnames and frontend ports. Evidence — `f12bd22:docs/CHECKPOINT.md` under “HMLAB Odoo domain cutover” and “Scheduled backup and WAN follow-up”, [I1](#i1-nodes-and-network), [I4](#i4-host-integration-and-dns), [overview K2](01-system-overview.md#k2-gateway-routes-and-services). |
| Project network policy inventory | **[cluster]** The namespace lists the shared backup, build isolation and import validation policies, plus per-environment policies. An Odoo NetworkPolicy named `saas-f0c747aceabc4922864a02608-odoo` appears without a correspondingly named Deployment or CNPG Cluster in the sampled inventories. Its ownership and retention need checking. The Calico global policy query returned no objects at the time. **[code]** The checkpoint describes separate per-project job policies and a Helm enforcement change in revision 167. Evidence — [I1](#i1-nodes-and-network), [overview K1](01-system-overview.md#k1-nodes-releases-and-workload-images), [overview K3](01-system-overview.md#k3-databases-and-storage), `f12bd22:docs/CHECKPOINT.md` under “Namespace-wide job database enforcement”. |

### Field-level comparison

**[cluster]** The November 15 read compared 196 stored object declarations across 9 Helm releases to their live objects. The stored render reflects the package and values used by that release. Evidence — [I5](#i5-render-and-source-comparison).

**[code]** A separate comparison looked up 81 object declarations from 22 checked-in static YAML files at `f12bd22` and `3579f14`. Some files are pilot or recovery records. An absent historical resource does not establish an incident. Evidence — the Git ref/path in each comparison row and [I5](#i5-render-and-source-comparison).

**[cluster]** The comparison checks resource body fields and labels/annotations. It excludes API version, status, identity metadata and `last-applied-configuration`, aligns named lists by name, and reports only names and paths. Secret comparison checks names and namespaces only. Live-added fields can be defaults, controller additions or manual edits. A differing field alone does not identify the actor who wrote it. Evidence — [I5](#i5-render-and-source-comparison).

| Stored release | Exact fields | Live additions only | Changed or missing fields | Missing objects | Secret names present | Unavailable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **[cluster]** `cert-manager/cert-manager@1` | 0 | 48 | 0 | 0 | 0 | 0 |
| **[cluster]** `envoy-gateway-system/eg@1` | 0 | 11 | 1 | 0 | 0 | 0 |
| **[cluster]** `hmlab-monitoring/hmlab-monitor@2` | 0 | 62 | 4 | 0 | 2 | 0 |
| **[cluster]** `hmlab-monitoring/hmlab-odoo-events@2` | 0 | 5 | 0 | 0 | 0 | 0 |
| **[cluster]** `hmlab-platform/hmlab-registry@5` | 0 | 5 | 1 | 0 | 0 | 0 |
| **[cluster]** `hmlab-platform/platform-setup@179` | 0 | 39 | 4 | 0 | 0 | 0 |
| **[cluster]** `hmlab-platform/platform-ui-preview@64` | 0 | 4 | 1 | 0 | 0 | 0 |
| **[cluster]** `hmlab-transfer/hmlab-sftp@4` | 0 | 4 | 1 | 0 | 0 | 0 |
| **[cluster]** `odootec-store/odootec-store@41` | 0 | 4 | 0 | 0 | 0 | 0 |

**[cluster]** Static sources accounted for 19 exact objects, 1 with field differences, 32 with live additions only, 29 absent objects and 0 unavailable checks. An object declared by both Git and Helm can appear twice. Evidence — [I5](#i5-render-and-source-comparison).

<details>
<summary>Changed field paths and missing objects</summary>

#### Helm cert-manager/cert-manager@1

- **[cluster]** `ClusterRole/cert-manager-cainjector` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-cluster-view` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-controller-approve:cert-manager-io` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-controller-certificates` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-controller-certificatesigningrequests` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-controller-challenges` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-controller-clusterissuers` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-controller-ingress-shim` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-controller-issuers` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-controller-orders` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-edit` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-view` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/cert-manager-webhook:subjectaccessreviews` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-cainjector` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-controller-approve:cert-manager-io` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-controller-certificates` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-controller-certificatesigningrequests` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-controller-challenges` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-controller-clusterissuers` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-controller-ingress-shim` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-controller-issuers` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-controller-orders` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/cert-manager-webhook:subjectaccessreviews` — live-added field `/metadata/annotations`.
- **[cluster]** `CustomResourceDefinition/certificaterequests.cert-manager.io` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/spec/conversion`.
- **[cluster]** `CustomResourceDefinition/certificates.cert-manager.io` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/spec/conversion`.
- **[cluster]** `CustomResourceDefinition/challenges.acme.cert-manager.io` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/spec/conversion`.
- **[cluster]** `CustomResourceDefinition/clusterissuers.cert-manager.io` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/spec/conversion`.
- **[cluster]** `CustomResourceDefinition/issuers.cert-manager.io` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/spec/conversion`.
- **[cluster]** `CustomResourceDefinition/orders.acme.cert-manager.io` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/spec/conversion`.
- **[cluster]** `Deployment/cert-manager/cert-manager` — live-added field `/metadata/annotations`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/cert-manager-controller/env/POD_NAMESPACE/valueFrom/fieldRef/apiVersion`, `/spec/template/spec/containers/cert-manager-controller/resources`, `/spec/template/spec/containers/cert-manager-controller/terminationMessagePath`, `/spec/template/spec/containers/cert-manager-controller/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`.
- **[cluster]** `Deployment/cert-manager/cert-manager-cainjector` — live-added field `/metadata/annotations`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/cert-manager-cainjector/env/POD_NAMESPACE/valueFrom/fieldRef/apiVersion`, `/spec/template/spec/containers/cert-manager-cainjector/resources`, `/spec/template/spec/containers/cert-manager-cainjector/terminationMessagePath`, `/spec/template/spec/containers/cert-manager-cainjector/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`.
- **[cluster]** `Deployment/cert-manager/cert-manager-webhook` — live-added field `/metadata/annotations`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/cert-manager-webhook/env/POD_NAMESPACE/valueFrom/fieldRef/apiVersion`, `/spec/template/spec/containers/cert-manager-webhook/resources`, `/spec/template/spec/containers/cert-manager-webhook/terminationMessagePath`, `/spec/template/spec/containers/cert-manager-webhook/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`.
- **[cluster]** `MutatingWebhookConfiguration/cert-manager-webhook` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/webhooks/webhook.cert-manager.io/clientConfig/caBundle`, `/webhooks/webhook.cert-manager.io/clientConfig/service/port`, `/webhooks/webhook.cert-manager.io/namespaceSelector`, `/webhooks/webhook.cert-manager.io/objectSelector`, `/webhooks/webhook.cert-manager.io/reinvocationPolicy`, `/webhooks/webhook.cert-manager.io/rules/0/scope`.
- **[cluster]** `Role/cert-manager/cert-manager-tokenrequest` — live-added field `/metadata/annotations`.
- **[cluster]** `Role/cert-manager/cert-manager-webhook:dynamic-serving` — live-added field `/metadata/annotations`.
- **[cluster]** `Role/kube-system/cert-manager-cainjector:leaderelection` — live-added field `/metadata/annotations`.
- **[cluster]** `Role/kube-system/cert-manager:leaderelection` — live-added field `/metadata/annotations`.
- **[cluster]** `RoleBinding/cert-manager/cert-manager-tokenrequest` — live-added field `/metadata/annotations`.
- **[cluster]** `RoleBinding/cert-manager/cert-manager-webhook:dynamic-serving` — live-added field `/metadata/annotations`.
- **[cluster]** `RoleBinding/kube-system/cert-manager-cainjector:leaderelection` — live-added field `/metadata/annotations`.
- **[cluster]** `RoleBinding/kube-system/cert-manager:leaderelection` — live-added field `/metadata/annotations`.
- **[cluster]** `Service/cert-manager/cert-manager` — live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/sessionAffinity`.
- **[cluster]** `Service/cert-manager/cert-manager-cainjector` — live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/http-metrics/targetPort`, `/spec/sessionAffinity`.
- **[cluster]** `Service/cert-manager/cert-manager-webhook` — live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/sessionAffinity`.
- **[cluster]** `ServiceAccount/cert-manager/cert-manager` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceAccount/cert-manager/cert-manager-cainjector` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceAccount/cert-manager/cert-manager-webhook` — live-added field `/metadata/annotations`.
- **[cluster]** `ValidatingWebhookConfiguration/cert-manager-webhook` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/webhooks/webhook.cert-manager.io/clientConfig/caBundle`, `/webhooks/webhook.cert-manager.io/clientConfig/service/port`, `/webhooks/webhook.cert-manager.io/objectSelector`, `/webhooks/webhook.cert-manager.io/rules/0/scope`.

#### Helm envoy-gateway-system/eg@1

- **[cluster]** `ClusterRole/eg-gateway-helm-envoy-gateway-role` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/eg-gateway-helm-envoy-gateway-rolebinding` — live-added field `/metadata/annotations`.
- **[cluster]** `ConfigMap/envoy-gateway-system/envoy-gateway-config` — live-added field `/metadata/annotations`.
- **[cluster]** `Deployment/envoy-gateway-system/envoy-gateway` — changed value `/spec/template/spec/containers/envoy-gateway/resources/limits/memory` · field missing live `/spec/template/spec/imagePullSecrets` · live-added field `/metadata/annotations`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/envoy-gateway/livenessProbe/failureThreshold`, `/spec/template/spec/containers/envoy-gateway/livenessProbe/httpGet/scheme`, `/spec/template/spec/containers/envoy-gateway/livenessProbe/successThreshold`, `/spec/template/spec/containers/envoy-gateway/livenessProbe/timeoutSeconds`, `/spec/template/spec/containers/envoy-gateway/ports/grpc/protocol`, `/spec/template/spec/containers/envoy-gateway/ports/metrics/protocol`, `/spec/template/spec/containers/envoy-gateway/ports/ratelimit/protocol`, `/spec/template/spec/containers/envoy-gateway/ports/wasm/protocol`, `/spec/template/spec/containers/envoy-gateway/ports/webhook/protocol`, `/spec/template/spec/containers/envoy-gateway/readinessProbe/failureThreshold`, `/spec/template/spec/containers/envoy-gateway/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/envoy-gateway/readinessProbe/successThreshold`, `/spec/template/spec/containers/envoy-gateway/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/envoy-gateway/terminationMessagePath`, `/spec/template/spec/containers/envoy-gateway/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/securityContext`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/volumes/certs/secret/defaultMode`.
- **[cluster]** `Role/envoy-gateway-system/eg-gateway-helm-infra-manager` — live-added field `/metadata/annotations`.
- **[cluster]** `Role/envoy-gateway-system/eg-gateway-helm-leader-election-role` — live-added field `/metadata/annotations`.
- **[cluster]** `RoleBinding/envoy-gateway-system/eg-gateway-helm-infra-manager` — live-added field `/metadata/annotations`.
- **[cluster]** `RoleBinding/envoy-gateway-system/eg-gateway-helm-leader-election-rolebinding` — live-added field `/metadata/annotations`.
- **[cluster]** `Service/envoy-gateway-system/envoy-gateway` — live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/grpc/protocol`, `/spec/ports/metrics/protocol`, `/spec/ports/ratelimit/protocol`, `/spec/ports/wasm/protocol`, `/spec/ports/webhook/protocol`, `/spec/sessionAffinity`.
- **[cluster]** `ServiceAccount/envoy-gateway-system/envoy-gateway` — live-added field `/metadata/annotations`.
- **[cluster]** `ValidatingAdmissionPolicy/safe-upgrades.gateway.networking.k8s.io` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/metadata/labels`, `/spec/matchConstraints/matchPolicy`, `/spec/matchConstraints/namespaceSelector`, `/spec/matchConstraints/objectSelector`, `/spec/matchConstraints/resourceRules/0/scope`.
- **[cluster]** `ValidatingAdmissionPolicyBinding/safe-upgrades.gateway.networking.k8s.io` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/metadata/labels`, `/spec/matchResources/matchPolicy`, `/spec/matchResources/namespaceSelector`, `/spec/matchResources/objectSelector`, `/spec/matchResources/resourceRules/0/scope`.

#### Helm hmlab-monitoring/hmlab-monitor@2

- **[cluster]** `ClusterRole/hmlab-monitor-kube-prometh-operator` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/hmlab-monitor-kube-prometh-prometheus` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRole/hmlab-monitor-kube-state-metrics` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/hmlab-monitor-kube-prometh-operator` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/hmlab-monitor-kube-prometh-prometheus` — live-added field `/metadata/annotations`.
- **[cluster]** `ClusterRoleBinding/hmlab-monitor-kube-state-metrics` — live-added field `/metadata/annotations`.
- **[cluster]** `ConfigMap/hmlab-monitoring/hmlab-monitor-grafana` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`.
- **[cluster]** `ConfigMap/hmlab-monitoring/hmlab-monitor-grafana-config-dashboards` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`.
- **[cluster]** `ConfigMap/hmlab-monitoring/hmlab-monitor-kube-prometh-grafana-datasource` — live-added field `/metadata/annotations`.
- **[cluster]** `DaemonSet/hmlab-monitoring/hmlab-monitor-prometheus-node-exporter` — field missing live `/spec/template/spec/containers/node-exporter/livenessProbe/httpGet/httpHeaders`, `/spec/template/spec/containers/node-exporter/livenessProbe/initialDelaySeconds`, `/spec/template/spec/containers/node-exporter/readinessProbe/httpGet/httpHeaders`, `/spec/template/spec/containers/node-exporter/readinessProbe/initialDelaySeconds`, `/spec/template/spec/hostIPC` · live-added field `/metadata/annotations`, `/spec/template/spec/containers/node-exporter/resources`, `/spec/template/spec/containers/node-exporter/terminationMessagePath`, `/spec/template/spec/containers/node-exporter/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/proc/hostPath/type`, `/spec/template/spec/volumes/root/hostPath/type`, `/spec/template/spec/volumes/sys/hostPath/type`, `/spec/updateStrategy/rollingUpdate/maxSurge`.
- **[cluster]** `Deployment/hmlab-monitoring/hmlab-monitor-grafana` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`, `/spec/progressDeadlineSeconds`, `/spec/strategy/rollingUpdate`, `/spec/template/spec/containers/grafana-sc-dashboard/resources`, `/spec/template/spec/containers/grafana-sc-dashboard/terminationMessagePath`, `/spec/template/spec/containers/grafana-sc-dashboard/terminationMessagePolicy`, `/spec/template/spec/containers/grafana-sc-datasources/resources`, `/spec/template/spec/containers/grafana-sc-datasources/terminationMessagePath`, `/spec/template/spec/containers/grafana-sc-datasources/terminationMessagePolicy`, `/spec/template/spec/containers/grafana/env/POD_IP/valueFrom/fieldRef/apiVersion`, `/spec/template/spec/containers/grafana/livenessProbe/httpGet/scheme`, `/spec/template/spec/containers/grafana/livenessProbe/periodSeconds`, `/spec/template/spec/containers/grafana/livenessProbe/successThreshold`, `/spec/template/spec/containers/grafana/readinessProbe/failureThreshold`, `/spec/template/spec/containers/grafana/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/grafana/readinessProbe/periodSeconds`, `/spec/template/spec/containers/grafana/readinessProbe/successThreshold`, `/spec/template/spec/containers/grafana/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/grafana/resources`, `/spec/template/spec/containers/grafana/terminationMessagePath`, `/spec/template/spec/containers/grafana/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/config/configMap/defaultMode`, `/spec/template/spec/volumes/sc-dashboard-provider/configMap/defaultMode`.
- **[cluster]** `Deployment/hmlab-monitoring/hmlab-monitor-kube-prometh-operator` — field missing live `/spec/template/spec/containers/kube-prometheus-stack/livenessProbe/initialDelaySeconds`, `/spec/template/spec/containers/kube-prometheus-stack/readinessProbe/initialDelaySeconds` · live-added field `/metadata/annotations`, `/spec/progressDeadlineSeconds`, `/spec/strategy`, `/spec/template/spec/containers/kube-prometheus-stack/ports/https/protocol`, `/spec/template/spec/containers/kube-prometheus-stack/terminationMessagePath`, `/spec/template/spec/containers/kube-prometheus-stack/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`.
- **[cluster]** `Deployment/hmlab-monitoring/hmlab-monitor-kube-state-metrics` — field missing live `/spec/template/spec/hostNetwork` · live-added field `/metadata/annotations`, `/spec/progressDeadlineSeconds`, `/spec/strategy/rollingUpdate`, `/spec/template/spec/containers/kube-state-metrics/ports/http/protocol`, `/spec/template/spec/containers/kube-state-metrics/ports/metrics/protocol`, `/spec/template/spec/containers/kube-state-metrics/terminationMessagePath`, `/spec/template/spec/containers/kube-state-metrics/terminationMessagePolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`.
- **[cluster]** `MutatingWebhookConfiguration/hmlab-monitor-kube-prometh-admission` — live-added field `/metadata/annotations`, `/webhooks/prometheusrulemutate.monitoring.coreos.com/clientConfig/caBundle`, `/webhooks/prometheusrulemutate.monitoring.coreos.com/clientConfig/service/port`, `/webhooks/prometheusrulemutate.monitoring.coreos.com/matchPolicy`, `/webhooks/prometheusrulemutate.monitoring.coreos.com/namespaceSelector`, `/webhooks/prometheusrulemutate.monitoring.coreos.com/objectSelector`, `/webhooks/prometheusrulemutate.monitoring.coreos.com/reinvocationPolicy`, `/webhooks/prometheusrulemutate.monitoring.coreos.com/rules/0/scope`.
- **[cluster]** `Prometheus/hmlab-monitoring/hmlab-monitor-kube-prometh-prometheus` — live-added field `/metadata/annotations`, `/spec/evaluationInterval`, `/spec/scrapeInterval`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-alertmanager.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-config-reloaders` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-general.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-k8s.rules.container-cpu-usage-second` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-k8s.rules.container-memory-cache` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-k8s.rules.container-memory-rss` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-k8s.rules.container-memory-swap` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-k8s.rules.container-memory-working-s` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-k8s.rules.container-resource` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-k8s.rules.pod-owner` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kube-apiserver-availability.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kube-apiserver-burnrate.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kube-apiserver-histogram.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kube-apiserver-slos` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kube-prometheus-general.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kube-prometheus-node-recording.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kube-state-metrics` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kubelet.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kubernetes-apps` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kubernetes-resources` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kubernetes-storage` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kubernetes-system` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kubernetes-system-apiserver` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-kubernetes-system-kubelet` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-node-exporter` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-node-exporter.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-node-network` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-node.rules` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-prometheus` — live-added field `/metadata/annotations`.
- **[cluster]** `PrometheusRule/hmlab-monitoring/hmlab-monitor-kube-prometh-prometheus-operator` — live-added field `/metadata/annotations`.
- **[cluster]** `RoleBinding/hmlab-monitoring/hmlab-monitor-grafana` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`.
- **[cluster]** `Service/hmlab-monitoring/hmlab-monitor-grafana` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/sessionAffinity`.
- **[cluster]** `Service/hmlab-monitoring/hmlab-monitor-kube-prometh-operator` — live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/https/protocol`, `/spec/sessionAffinity`.
- **[cluster]** `Service/hmlab-monitoring/hmlab-monitor-kube-prometh-prometheus` — field missing live `/spec/publishNotReadyAddresses` · live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/http-web/protocol`, `/spec/ports/reloader-web/protocol`.
- **[cluster]** `Service/hmlab-monitoring/hmlab-monitor-kube-state-metrics` — live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/sessionAffinity`.
- **[cluster]** `Service/hmlab-monitoring/hmlab-monitor-prometheus-node-exporter` — live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/sessionAffinity`.
- **[cluster]** `Service/kube-system/hmlab-monitor-kube-prometh-coredns` — live-added field `/metadata/annotations`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/sessionAffinity`, `/spec/type`.
- **[cluster]** `ServiceAccount/hmlab-monitoring/hmlab-monitor-grafana` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`.
- **[cluster]** `ServiceAccount/hmlab-monitoring/hmlab-monitor-kube-prometh-operator` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceAccount/hmlab-monitoring/hmlab-monitor-kube-prometh-prometheus` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceAccount/hmlab-monitoring/hmlab-monitor-kube-state-metrics` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceAccount/hmlab-monitoring/hmlab-monitor-prometheus-node-exporter` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-monitor-grafana` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-monitor-kube-prometh-apiserver` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-monitor-kube-prometh-coredns` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-monitor-kube-prometh-kubelet` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-monitor-kube-prometh-operator` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-monitor-kube-prometh-prometheus` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-monitor-kube-state-metrics` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-monitor-prometheus-node-exporter` — live-added field `/metadata/annotations`.
- **[cluster]** `ValidatingWebhookConfiguration/hmlab-monitor-kube-prometh-admission` — live-added field `/metadata/annotations`, `/webhooks/alertmanagerconfigsvalidate.monitoring.coreos.com/clientConfig/caBundle`, `/webhooks/alertmanagerconfigsvalidate.monitoring.coreos.com/clientConfig/service/port`, `/webhooks/alertmanagerconfigsvalidate.monitoring.coreos.com/matchPolicy`, `/webhooks/alertmanagerconfigsvalidate.monitoring.coreos.com/namespaceSelector`, `/webhooks/alertmanagerconfigsvalidate.monitoring.coreos.com/objectSelector`, `/webhooks/alertmanagerconfigsvalidate.monitoring.coreos.com/rules/0/scope`, `/webhooks/prometheusrulevalidate.monitoring.coreos.com/clientConfig/caBundle`, `/webhooks/prometheusrulevalidate.monitoring.coreos.com/clientConfig/service/port`, `/webhooks/prometheusrulevalidate.monitoring.coreos.com/matchPolicy`, `/webhooks/prometheusrulevalidate.monitoring.coreos.com/namespaceSelector`, `/webhooks/prometheusrulevalidate.monitoring.coreos.com/objectSelector`, `/webhooks/prometheusrulevalidate.monitoring.coreos.com/rules/0/scope`.

#### Helm hmlab-monitoring/hmlab-odoo-events@2

- **[cluster]** `ConfigMap/hmlab-monitoring/hmlab-odoo-events-alloy` — live-added field `/metadata/annotations`.
- **[cluster]** `Deployment/hmlab-monitoring/hmlab-odoo-events-alloy` — live-added field `/metadata/annotations`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/alloy/env/HOSTNAME/valueFrom/fieldRef/apiVersion`, `/spec/template/spec/containers/alloy/env/K8S_NODE_NAME/valueFrom/fieldRef/apiVersion`, `/spec/template/spec/containers/alloy/ports/http-metrics/protocol`, `/spec/template/spec/containers/alloy/readinessProbe/failureThreshold`, `/spec/template/spec/containers/alloy/readinessProbe/periodSeconds`, `/spec/template/spec/containers/alloy/readinessProbe/successThreshold`, `/spec/template/spec/containers/alloy/resources`, `/spec/template/spec/containers/alloy/terminationMessagePath`, `/spec/template/spec/containers/alloy/terminationMessagePolicy`, `/spec/template/spec/containers/config-reloader/terminationMessagePath`, `/spec/template/spec/containers/config-reloader/terminationMessagePolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/securityContext`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/config/configMap/defaultMode`.
- **[cluster]** `Service/hmlab-monitoring/hmlab-odoo-events-alloy` — live-added field `/metadata/annotations`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/sessionAffinity`.
- **[cluster]** `ServiceAccount/hmlab-monitoring/hmlab-odoo-events` — live-added field `/metadata/annotations`.
- **[cluster]** `ServiceMonitor/hmlab-monitoring/hmlab-odoo-events-alloy` — live-added field `/metadata/annotations`.

#### Helm hmlab-platform/hmlab-registry@5

- **[cluster]** `ConfigMap/hmlab-platform/hmlab-registry-proxy` — live-added field `/metadata`.
- **[cluster]** `Deployment/hmlab-platform/hmlab-registry` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/template/metadata/annotations/kubectl.kubernetes.io~1restartedAt`, `/spec/template/spec/containers/proxy/imagePullPolicy`, `/spec/template/spec/containers/proxy/ports/web/protocol`, `/spec/template/spec/containers/proxy/readinessProbe/failureThreshold`, `/spec/template/spec/containers/proxy/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/proxy/readinessProbe/successThreshold`, `/spec/template/spec/containers/proxy/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/proxy/terminationMessagePath`, `/spec/template/spec/containers/proxy/terminationMessagePolicy`, `/spec/template/spec/containers/registry/imagePullPolicy`, `/spec/template/spec/containers/registry/readinessProbe/failureThreshold`, `/spec/template/spec/containers/registry/readinessProbe/successThreshold`, `/spec/template/spec/containers/registry/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/registry/startupProbe/successThreshold`, `/spec/template/spec/containers/registry/startupProbe/timeoutSeconds`, `/spec/template/spec/containers/registry/terminationMessagePath`, `/spec/template/spec/containers/registry/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/auth/secret/defaultMode`, `/spec/template/spec/volumes/proxy/configMap/defaultMode`.
- **[cluster]** `HTTPRoute/hmlab-platform/hmlab-registry` — live-added field `/metadata`, `/spec/parentRefs/hmlab-gateway/group`, `/spec/parentRefs/hmlab-gateway/kind`, `/spec/rules/0/backendRefs/hmlab-registry/group`, `/spec/rules/0/backendRefs/hmlab-registry/kind`, `/spec/rules/0/backendRefs/hmlab-registry/weight`, `/spec/rules/0/matches`.
- **[cluster]** `NetworkPolicy/hmlab-platform/hmlab-registry` — field missing live `/spec/egress` · live-added field `/metadata`, `/spec/ingress/0/ports/0/protocol`.
- **[cluster]** `PersistentVolumeClaim/hmlab-platform/hmlab-registry-data` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/metadata/annotations/pv.kubernetes.io~1bind-completed`, `/metadata/annotations/pv.kubernetes.io~1bound-by-controller`, `/metadata/labels`, `/spec/volumeMode`, `/spec/volumeName`.
- **[cluster]** `Service/hmlab-platform/hmlab-registry` — live-added field `/metadata`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/0/protocol`, `/spec/sessionAffinity`, `/spec/type`.

#### Helm hmlab-platform/platform-setup@179

- **[cluster]** `BackendTrafficPolicy/hmlab-projects/project-odoo-proxy` — live-added field `/metadata`.
- **[cluster]** `ClusterRole/hmlab-platform-platform-setup-infrastructure-reader` — live-added field `/metadata`.
- **[cluster]** `ClusterRole/hmlab-platform-platform-setup-storage-reader` — live-added field `/metadata`.
- **[cluster]** `ClusterRoleBinding/hmlab-platform-platform-setup-infrastructure-reader` — live-added field `/metadata`.
- **[cluster]** `ClusterRoleBinding/hmlab-platform-platform-setup-storage-reader` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-platform/platform-setup-app` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-platform/platform-setup-terminal-assets` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/build-maintenance` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-backup-worker` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-import-worker` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-odoo-gateway` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-odoo-storage-metrics` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`.
- **[cluster]** `ConfigMap/hmlab-projects/project-odoo-worker-gateway` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-shared-state` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-shared-state-18` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-shared-state-18-v2` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-shared-state-19` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-shared-state-19-v2` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/project-shared-state-v2` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/subscription-expired` — live-added field `/metadata`.
- **[cluster]** `ConfigMap/hmlab-projects/subscription-suspended` — live-added field `/metadata`.
- **[cluster]** `Deployment/hmlab-platform/platform-setup` — field missing live `/spec/strategy/rollingUpdate` · live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/template/metadata/annotations/kubectl.kubernetes.io~1restartedAt`, `/spec/template/spec/containers/setup/env/NAMESPACE/valueFrom/fieldRef/apiVersion`, `/spec/template/spec/containers/setup/imagePullPolicy`, `/spec/template/spec/containers/setup/ports/0/protocol`, `/spec/template/spec/containers/setup/readinessProbe/failureThreshold`, `/spec/template/spec/containers/setup/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/setup/readinessProbe/periodSeconds`, `/spec/template/spec/containers/setup/readinessProbe/successThreshold`, `/spec/template/spec/containers/setup/terminationMessagePath`, `/spec/template/spec/containers/setup/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/app/configMap/defaultMode`, `/spec/template/spec/volumes/backup-ca/secret/defaultMode`, `/spec/template/spec/volumes/portal-catalog-ca/secret/defaultMode`, `/spec/template/spec/volumes/sftp-ca/secret/defaultMode`, `/spec/template/spec/volumes/terminal-assets/configMap/defaultMode`.
- **[cluster]** `Deployment/hmlab-projects/build-maintenance` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/nginx/imagePullPolicy`, `/spec/template/spec/containers/nginx/ports/web/protocol`, `/spec/template/spec/containers/nginx/readinessProbe/failureThreshold`, `/spec/template/spec/containers/nginx/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/nginx/readinessProbe/periodSeconds`, `/spec/template/spec/containers/nginx/readinessProbe/successThreshold`, `/spec/template/spec/containers/nginx/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/nginx/terminationMessagePath`, `/spec/template/spec/containers/nginx/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/securityContext`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/config/configMap/defaultMode`.
- **[cluster]** `Deployment/hmlab-projects/subscription-expired` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/nginx/imagePullPolicy`, `/spec/template/spec/containers/nginx/ports/http/protocol`, `/spec/template/spec/containers/nginx/readinessProbe/failureThreshold`, `/spec/template/spec/containers/nginx/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/nginx/readinessProbe/periodSeconds`, `/spec/template/spec/containers/nginx/readinessProbe/successThreshold`, `/spec/template/spec/containers/nginx/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/nginx/resources`, `/spec/template/spec/containers/nginx/terminationMessagePath`, `/spec/template/spec/containers/nginx/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/securityContext`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/config/configMap/defaultMode`.
- **[cluster]** `Deployment/hmlab-projects/subscription-suspended` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/nginx/imagePullPolicy`, `/spec/template/spec/containers/nginx/ports/http/protocol`, `/spec/template/spec/containers/nginx/readinessProbe/failureThreshold`, `/spec/template/spec/containers/nginx/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/nginx/readinessProbe/periodSeconds`, `/spec/template/spec/containers/nginx/readinessProbe/successThreshold`, `/spec/template/spec/containers/nginx/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/nginx/resources`, `/spec/template/spec/containers/nginx/terminationMessagePath`, `/spec/template/spec/containers/nginx/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/securityContext`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/config/configMap/defaultMode`.
- **[cluster]** `HTTPRoute/hmlab-platform/platform-setup` — live-added field `/metadata`, `/spec/parentRefs/hmlab-gateway/group`, `/spec/parentRefs/hmlab-gateway/kind`, `/spec/rules/0/backendRefs/platform-setup/group`, `/spec/rules/0/backendRefs/platform-setup/kind`, `/spec/rules/0/backendRefs/platform-setup/weight`, `/spec/rules/1/backendRefs/platform-setup/group`, `/spec/rules/1/backendRefs/platform-setup/kind`, `/spec/rules/1/backendRefs/platform-setup/weight`, `/spec/rules/2/backendRefs/platform-setup/group`, `/spec/rules/2/backendRefs/platform-setup/kind`, `/spec/rules/2/backendRefs/platform-setup/weight`, `/spec/rules/2/matches`.
- **[cluster]** `HTTPRoute/hmlab-platform/platform-setup-redirect` — live-added field `/metadata`, `/spec/parentRefs/hmlab-gateway/group`, `/spec/parentRefs/hmlab-gateway/kind`, `/spec/rules/0/matches`.
- **[cluster]** `HTTPRoute/metallb-test/project-https-redirect` — live-added field `/metadata`, `/spec/parentRefs/hmlab-gateway/group`, `/spec/parentRefs/hmlab-gateway/kind`, `/spec/rules/0/matches`.
- **[cluster]** `Namespace/hmlab-projects` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`, `/metadata/labels/kubernetes.io~1metadata.name`, `/spec`.
- **[cluster]** `NetworkPolicy/hmlab-projects/project-backups` — field missing live `/spec/ingress` · live-added field `/metadata`.
- **[cluster]** `NetworkPolicy/hmlab-projects/project-build-isolation` — field missing live `/spec/ingress` · live-added field `/metadata`.
- **[cluster]** `NetworkPolicy/hmlab-projects/project-import-validation` — field missing live `/spec/ingress` · live-added field `/metadata`.
- **[cluster]** `Role/hmlab-platform/platform-setup` — live-added field `/metadata`.
- **[cluster]** `Role/hmlab-projects/platform-setup-projects` — live-added field `/metadata`.
- **[cluster]** `Role/odootec-construction-pilot/platform-setup-saas-runtime` — live-added field `/metadata`.
- **[cluster]** `RoleBinding/hmlab-platform/platform-setup` — live-added field `/metadata`.
- **[cluster]** `RoleBinding/hmlab-projects/platform-setup-projects` — live-added field `/metadata`.
- **[cluster]** `RoleBinding/odootec-construction-pilot/platform-setup-saas-runtime` — live-added field `/metadata`.
- **[cluster]** `Service/hmlab-platform/platform-setup` — live-added field `/metadata`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/0/protocol`, `/spec/sessionAffinity`, `/spec/type`.
- **[cluster]** `Service/hmlab-projects/build-maintenance` — live-added field `/metadata`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/0/protocol`, `/spec/sessionAffinity`, `/spec/type`.
- **[cluster]** `Service/hmlab-projects/subscription-expired` — live-added field `/metadata`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/0/protocol`, `/spec/sessionAffinity`, `/spec/type`.
- **[cluster]** `Service/hmlab-projects/subscription-suspended` — live-added field `/metadata`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/0/protocol`, `/spec/sessionAffinity`, `/spec/type`.
- **[cluster]** `ServiceAccount/hmlab-platform/platform-setup` — live-added field `/metadata`.

#### Helm hmlab-platform/platform-ui-preview@64

- **[cluster]** `ConfigMap/hmlab-platform/platform-ui-preview-assets` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`.
- **[cluster]** `Deployment/hmlab-platform/platform-ui-preview` — live-added field `/metadata/annotations`, `/metadata/labels/app.kubernetes.io~1managed-by`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/ui-preview/imagePullPolicy`, `/spec/template/spec/containers/ui-preview/livenessProbe/failureThreshold`, `/spec/template/spec/containers/ui-preview/livenessProbe/httpGet/scheme`, `/spec/template/spec/containers/ui-preview/livenessProbe/successThreshold`, `/spec/template/spec/containers/ui-preview/livenessProbe/timeoutSeconds`, `/spec/template/spec/containers/ui-preview/ports/http/protocol`, `/spec/template/spec/containers/ui-preview/readinessProbe/failureThreshold`, `/spec/template/spec/containers/ui-preview/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/ui-preview/readinessProbe/successThreshold`, `/spec/template/spec/containers/ui-preview/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/ui-preview/terminationMessagePath`, `/spec/template/spec/containers/ui-preview/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/assets/configMap/defaultMode`.
- **[cluster]** `HTTPRoute/hmlab-platform/platform-ui-preview` — live-added field `/metadata`, `/spec/parentRefs/hmlab-gateway/group`, `/spec/parentRefs/hmlab-gateway/kind`, `/spec/rules/0/backendRefs/platform-ui-preview/group`, `/spec/rules/0/backendRefs/platform-ui-preview/kind`, `/spec/rules/0/backendRefs/platform-ui-preview/weight`, `/spec/rules/1/backendRefs/platform-ui-preview/group`, `/spec/rules/1/backendRefs/platform-ui-preview/kind`, `/spec/rules/1/backendRefs/platform-ui-preview/weight`.
- **[cluster]** `NetworkPolicy/hmlab-platform/platform-ui-preview` — field missing live `/spec/egress` · live-added field `/metadata`, `/spec/ingress/0/ports/0/protocol`.
- **[cluster]** `Service/hmlab-platform/platform-ui-preview` — live-added field `/metadata`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/0/protocol`, `/spec/sessionAffinity`, `/spec/type`.

#### Helm hmlab-transfer/hmlab-sftp@4

- **[cluster]** `Deployment/hmlab-transfer/hmlab-sftp` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/template/spec/containers/gateway/imagePullPolicy`, `/spec/template/spec/containers/gateway/ports/api/protocol`, `/spec/template/spec/containers/gateway/ports/sftp/protocol`, `/spec/template/spec/containers/gateway/readinessProbe/failureThreshold`, `/spec/template/spec/containers/gateway/readinessProbe/periodSeconds`, `/spec/template/spec/containers/gateway/readinessProbe/successThreshold`, `/spec/template/spec/containers/gateway/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/gateway/terminationMessagePath`, `/spec/template/spec/containers/gateway/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/terminationGracePeriodSeconds`.
- **[cluster]** `NetworkPolicy/hmlab-transfer/hmlab-sftp` — field missing live `/spec/egress` · live-added field `/metadata`.
- **[cluster]** `PersistentVolumeClaim/hmlab-transfer/hmlab-sftp-staging` — live-added field `/metadata`, `/spec/volumeMode`, `/spec/volumeName`.
- **[cluster]** `Service/hmlab-transfer/hmlab-sftp` — live-added field `/metadata`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/api/protocol`, `/spec/ports/sftp/protocol`, `/spec/sessionAffinity`.
- **[cluster]** `Service/hmlab-transfer/hmlab-sftp-sftp` — live-added field `/metadata/annotations/meta.helm.sh~1release-name`, `/metadata/annotations/meta.helm.sh~1release-namespace`, `/metadata/annotations/metallb.io~1ip-allocated-from-pool`, `/metadata/labels`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/healthCheckNodePort`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/sftp/protocol`, `/spec/sessionAffinity`.

#### Helm odootec-store/odootec-store@41

- **[cluster]** `Deployment/odootec-store/odootec-store-web` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/web/imagePullPolicy`, `/spec/template/spec/containers/web/ports/http/protocol`, `/spec/template/spec/containers/web/readinessProbe/failureThreshold`, `/spec/template/spec/containers/web/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/web/readinessProbe/periodSeconds`, `/spec/template/spec/containers/web/readinessProbe/successThreshold`, `/spec/template/spec/containers/web/terminationMessagePath`, `/spec/template/spec/containers/web/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/database-ca/secret/defaultMode`.
- **[cluster]** `Deployment/odootec-store/odootec-store-worker` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/worker/imagePullPolicy`, `/spec/template/spec/containers/worker/terminationMessagePath`, `/spec/template/spec/containers/worker/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/database-ca/secret/defaultMode`.
- **[cluster]** `HTTPRoute/odootec-store/odootec-store` — live-added field `/metadata`, `/spec/parentRefs/hmlab-gateway/group`, `/spec/parentRefs/hmlab-gateway/kind`, `/spec/rules/0/backendRefs/odootec-store/group`, `/spec/rules/0/backendRefs/odootec-store/kind`, `/spec/rules/0/backendRefs/odootec-store/weight`, `/spec/rules/0/matches`.
- **[cluster]** `Service/odootec-store/odootec-store` — live-added field `/metadata`, `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/0/protocol`, `/spec/sessionAffinity`, `/spec/type`.

#### 3579f14:store/infra/hmlab-database.yaml

- **[cluster]** `Cluster/odootec-store/odootec-store-db` — live-added field `/spec/bootstrap/initdb/encoding`, `/spec/bootstrap/initdb/localeCType`, `/spec/bootstrap/initdb/localeCollate`, `/spec/enablePDB`, `/spec/failoverDelay`, `/spec/logLevel`, `/spec/maxSyncReplicas`, `/spec/minSyncReplicas`, `/spec/monitoring`, `/spec/postgresGID`, `/spec/postgresUID`, `/spec/postgresql`, `/spec/primaryUpdateMethod`, `/spec/primaryUpdateStrategy`, `/spec/probes`, `/spec/replicationSlots`, `/spec/smartShutdownTimeout`, `/spec/startDelay`, `/spec/stopDelay`, `/spec/storage/resizeInUseVolumes`, `/spec/switchoverDelay`.
- **[cluster]** `Namespace/odootec-store` — live-added field `/metadata/labels/kubernetes.io~1metadata.name`, `/spec`.
- **[cluster]** `PersistentVolume/hmlab-odootec-store-w01` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.
- **[cluster]** `PersistentVolume/hmlab-odootec-store-w02` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.

#### 3579f14:store/provisioner/pilot.yaml

- **[cluster]** `Deployment/odootec-construction-pilot/construction-provisioner` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/metadata/annotations`, `/spec/template/spec/containers/api/env/POD_NAMESPACE/valueFrom/fieldRef/apiVersion`, `/spec/template/spec/containers/api/imagePullPolicy`, `/spec/template/spec/containers/api/ports/http/protocol`, `/spec/template/spec/containers/api/readinessProbe/failureThreshold`, `/spec/template/spec/containers/api/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/api/readinessProbe/periodSeconds`, `/spec/template/spec/containers/api/readinessProbe/successThreshold`, `/spec/template/spec/containers/api/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/api/terminationMessagePath`, `/spec/template/spec/containers/api/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/code/configMap/defaultMode`, `/spec/template/spec/volumes/release/configMap/defaultMode`.
- **[cluster]** `HTTPRoute/odootec-construction-pilot/construction-provisioner` — live-added field `/spec/parentRefs/hmlab-gateway/group`, `/spec/parentRefs/hmlab-gateway/kind`, `/spec/rules/0/backendRefs/construction-provisioner/group`, `/spec/rules/0/backendRefs/construction-provisioner/kind`, `/spec/rules/0/backendRefs/construction-provisioner/weight`.
- **[cluster]** `Namespace/odootec-construction-pilot` — live-added field `/metadata`, `/spec`.
- **[cluster]** `NetworkPolicy/odootec-construction-pilot/construction-provisioner-ingress` — live-added field `/spec/ingress/0/ports/0/protocol`.
- **[cluster]** `Service/odootec-construction-pilot/construction-provisioner` — live-added field `/spec/clusterIP`, `/spec/clusterIPs`, `/spec/internalTrafficPolicy`, `/spec/ipFamilies`, `/spec/ipFamilyPolicy`, `/spec/ports/0/protocol`, `/spec/sessionAffinity`, `/spec/type`.

#### f12bd22:infra/hmlab/monitoring/construction-disk.yaml

- **[cluster]** `Deployment/hmlab-monitoring/construction-disk` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/collector/imagePullPolicy`, `/spec/template/spec/containers/collector/ports/metrics/protocol`, `/spec/template/spec/containers/collector/readinessProbe/failureThreshold`, `/spec/template/spec/containers/collector/readinessProbe/httpGet/scheme`, `/spec/template/spec/containers/collector/readinessProbe/periodSeconds`, `/spec/template/spec/containers/collector/readinessProbe/successThreshold`, `/spec/template/spec/containers/collector/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/collector/terminationMessagePath`, `/spec/template/spec/containers/collector/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/serviceAccount`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/config/configMap/defaultMode`.

#### f12bd22:infra/hmlab/monitoring/proxmox/scrape.yaml

- **[cluster]** `ScrapeConfig/hmlab-monitoring/proxmox-hosts` — live-added field `/spec/relabelings/0/action`.

#### f12bd22:infra/hmlab/monitoring/scrapes.yaml

- **[cluster]** `PodMonitor/hmlab-monitoring/odoo-envoy` — live-added field `/spec/podMetricsEndpoints/0/relabelings/1/action`.
- **[cluster]** `PodMonitor/hmlab-monitoring/odoo-postgres` — live-added field `/spec/podMetricsEndpoints/0/relabelings/0/action`.

#### f12bd22:infra/hmlab/monitoring/storage.yaml

- **[cluster]** `PersistentVolume/hmlab-prometheus-w02` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.

#### f12bd22:infra/hmlab/odoo-addon-test-db.yaml

- **[cluster]** `Cluster/hmlab-odoo-addon-test/addon-db` — missing object.
- **[cluster]** `PersistentVolume/hmlab-addon-test-w01` — missing object.
- **[cluster]** `StorageClass/hmlab-addon-test-local` — missing object.

#### f12bd22:infra/hmlab/odoo-addon-test.yaml

- **[cluster]** `ConfigMap/hmlab-odoo-addon-test/odoo-gateway` — missing object.
- **[cluster]** `Deployment/hmlab-odoo-addon-test/odoo` — missing object.
- **[cluster]** `HTTPRoute/hmlab-odoo-addon-test/odoov20-addon-test` — missing object.
- **[cluster]** `Namespace/hmlab-odoo-addon-test` — missing object.
- **[cluster]** `Service/hmlab-odoo-addon-test/odoo` — missing object.

#### f12bd22:infra/hmlab/odoo-pilot.yaml

- **[cluster]** `ConfigMap/hmlab-odoo-pilot/odoo-gateway` — missing object.
- **[cluster]** `Deployment/hmlab-odoo-pilot/odoo` — missing object.
- **[cluster]** `Deployment/hmlab-odoo-pilot/postgres` — missing object.
- **[cluster]** `HTTPRoute/hmlab-odoo-pilot/odoov20` — missing object.
- **[cluster]** `Namespace/hmlab-odoo-pilot` — missing object.
- **[cluster]** `Service/hmlab-odoo-pilot/odoo` — missing object.
- **[cluster]** `Service/hmlab-odoo-pilot/postgres` — missing object.

#### f12bd22:infra/hmlab/odoo-shared-state-test.yaml

- **[cluster]** `Deployment/hmlab-odoo-pilot/odoo-shared-state-test` — missing object.
- **[cluster]** `Job/hmlab-odoo-pilot/odoo-shared-state-init` — missing object.

#### f12bd22:infra/hmlab/odoov20-daily-backup.yaml

- **[cluster]** `ScheduledBackup/hmlab-odoo-pilot/odoov20-db-daily` — missing object.

#### f12bd22:infra/hmlab/odoov20-first-restore.yaml

- **[cluster]** `Cluster/hmlab-odoov20-restore/odoov20-first-restore` — live-added field `/spec/affinity`, `/spec/enablePDB`, `/spec/enableSuperuserAccess`, `/spec/externalClusters/odoov20-db/plugin/enabled`, `/spec/externalClusters/odoov20-db/plugin/isWALArchiver`, `/spec/failoverDelay`, `/spec/logLevel`, `/spec/maxSyncReplicas`, `/spec/minSyncReplicas`, `/spec/monitoring`, `/spec/postgresGID`, `/spec/postgresUID`, `/spec/postgresql`, `/spec/primaryUpdateMethod`, `/spec/primaryUpdateStrategy`, `/spec/probes`, `/spec/replicationSlots`, `/spec/resources`, `/spec/smartShutdownTimeout`, `/spec/startDelay`, `/spec/stopDelay`, `/spec/storage/resizeInUseVolumes`, `/spec/switchoverDelay`.
- **[cluster]** `Namespace/hmlab-odoov20-restore` — live-added field `/metadata`, `/spec`.
- **[cluster]** `PersistentVolume/hmlab-odoov20-restore-w01` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.

#### f12bd22:infra/hmlab/odoov20-postgres.yaml

- **[cluster]** `Cluster/hmlab-odoo-pilot/odoov20-db` — missing object.
- **[cluster]** `PersistentVolume/hmlab-odoov20-w01` — missing object.
- **[cluster]** `PersistentVolume/hmlab-odoov20-w02` — missing object.
- **[cluster]** `StorageClass/hmlab-odoov20-local` — missing object.

#### f12bd22:infra/hmlab/odoov20-restore-odoo.yaml

- **[cluster]** `Deployment/hmlab-odoov20-restore/odoov20-restore-odoo` — live-added field `/metadata`, `/spec/progressDeadlineSeconds`, `/spec/revisionHistoryLimit`, `/spec/strategy`, `/spec/template/spec/containers/odoo/imagePullPolicy`, `/spec/template/spec/containers/odoo/readinessProbe/failureThreshold`, `/spec/template/spec/containers/odoo/readinessProbe/successThreshold`, `/spec/template/spec/containers/odoo/readinessProbe/timeoutSeconds`, `/spec/template/spec/containers/odoo/resources`, `/spec/template/spec/containers/odoo/terminationMessagePath`, `/spec/template/spec/containers/odoo/terminationMessagePolicy`, `/spec/template/spec/dnsPolicy`, `/spec/template/spec/restartPolicy`, `/spec/template/spec/schedulerName`, `/spec/template/spec/securityContext`, `/spec/template/spec/terminationGracePeriodSeconds`, `/spec/template/spec/volumes/module/configMap/defaultMode`.
- **[cluster]** `NetworkPolicy/hmlab-odoov20-restore/isolate-restore-odoo` — field missing live `/spec/ingress`.

#### f12bd22:infra/hmlab/postgres-backup-store.yaml

- **[cluster]** `ObjectStore/default/hmlab-rustfs` — missing object.

#### f12bd22:infra/hmlab/postgres-daily-backup.yaml

- **[cluster]** `ScheduledBackup/hmlab-platform/platform-db-daily` — live-added field `/spec/backupOwnerReference`.

#### f12bd22:infra/hmlab/postgres-restore-test.yaml

- **[cluster]** `Cluster/hmlab-restore-test/platform-db-restore` — live-added field `/spec/affinity`, `/spec/bootstrap/recovery/database`, `/spec/bootstrap/recovery/owner`, `/spec/enablePDB`, `/spec/enableSuperuserAccess`, `/spec/externalClusters/platform-db/plugin/enabled`, `/spec/externalClusters/platform-db/plugin/isWALArchiver`, `/spec/failoverDelay`, `/spec/imageName`, `/spec/logLevel`, `/spec/maxSyncReplicas`, `/spec/minSyncReplicas`, `/spec/monitoring`, `/spec/postgresGID`, `/spec/postgresUID`, `/spec/postgresql`, `/spec/primaryUpdateMethod`, `/spec/primaryUpdateStrategy`, `/spec/probes`, `/spec/replicationSlots`, `/spec/resources`, `/spec/smartShutdownTimeout`, `/spec/startDelay`, `/spec/stopDelay`, `/spec/storage/resizeInUseVolumes`, `/spec/switchoverDelay`.
- **[cluster]** `PersistentVolume/hmlab-postgres-restore-w01` — live-added field `/metadata`, `/spec/claimRef`.

#### f12bd22:infra/hmlab/postgres-storage.yaml

- **[cluster]** `PersistentVolume/hmlab-postgres-w01` — live-added field `/metadata`, `/spec/claimRef`.
- **[cluster]** `PersistentVolume/hmlab-postgres-w02` — live-added field `/metadata`, `/spec/claimRef`.

#### f12bd22:infra/hmlab/project-storage.yaml

- **[cluster]** `PersistentVolume/hmlab-project-local-w01-10` — missing object.
- **[cluster]** `PersistentVolume/hmlab-project-local-w01-11` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.
- **[cluster]** `PersistentVolume/hmlab-project-local-w01-12` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.
- **[cluster]** `PersistentVolume/hmlab-project-local-w01-13` — missing object.
- **[cluster]** `PersistentVolume/hmlab-project-local-w01-14` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.
- **[cluster]** `PersistentVolume/hmlab-project-local-w01-15` — missing object.
- **[cluster]** `PersistentVolume/hmlab-project-local-w02-01` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.
- **[cluster]** `PersistentVolume/hmlab-project-local-w02-16` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.
- **[cluster]** `PersistentVolume/hmlab-project-local-w02-17` — missing object.
- **[cluster]** `PersistentVolume/hmlab-project-local-w02-18` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.
- **[cluster]** `PersistentVolume/hmlab-project-local-w02-19` — missing object.
- **[cluster]** `PersistentVolume/hmlab-project-local-w02-20` — missing object.
- **[cluster]** `PersistentVolume/hmlab-project-local-w02-21` — live-added field `/metadata`, `/spec/claimRef`, `/spec/volumeMode`.

#### f12bd22:infra/registry/storage-hmlab.yaml

- **[cluster]** `PersistentVolume/hmlab-registry-w02` — live-added field `/metadata`, `/spec/claimRef`.
- **[cluster]** `StorageClass/hmlab-registry-local` — live-added field `/reclaimPolicy`.

</details>

<details>
<summary>Other live objects in the compared resource kinds</summary>

**[cluster]** These counts cover objects without a matching declaration in the selected stored renders or static Git files. They include operator-generated objects and independently applied resources. The counts do not establish provenance. Evidence — [I5](#i5-render-and-source-comparison).

| Resource kind | Namespace | Live count |
| --- | --- | ---: |
| **[cluster]** `BackendTrafficPolicy.gateway.envoyproxy.io` | `hmlab-projects` | 24 |
| **[cluster]** `Cluster.postgresql.cnpg.io` | `hmlab-failover-pilot` | 1 |
| **[cluster]** `Cluster.postgresql.cnpg.io` | `hmlab-platform` | 1 |
| **[cluster]** `Cluster.postgresql.cnpg.io` | `hmlab-projects` | 12 |
| **[cluster]** `Cluster.postgresql.cnpg.io` | `odootec-construction-pilot` | 1 |
| **[cluster]** `ClusterRole.rbac.authorization.k8s.io` | Cluster scope | 101 |
| **[cluster]** `ClusterRoleBinding.rbac.authorization.k8s.io` | Cluster scope | 79 |
| **[cluster]** `CustomResourceDefinition.apiextensions.k8s.io` | Cluster scope | 84 |
| **[cluster]** `DaemonSet.apps` | `calico-system` | 2 |
| **[cluster]** `DaemonSet.apps` | `kube-system` | 1 |
| **[cluster]** `DaemonSet.apps` | `metallb-system` | 1 |
| **[cluster]** `Deployment.apps` | `calico-system` | 5 |
| **[cluster]** `Deployment.apps` | `cnpg-system` | 2 |
| **[cluster]** `Deployment.apps` | `envoy-gateway-system` | 1 |
| **[cluster]** `Deployment.apps` | `hmlab-failover-pilot` | 1 |
| **[cluster]** `Deployment.apps` | `hmlab-projects` | 12 |
| **[cluster]** `Deployment.apps` | `kube-system` | 1 |
| **[cluster]** `Deployment.apps` | `metallb-system` | 1 |
| **[cluster]** `Deployment.apps` | `metallb-test` | 1 |
| **[cluster]** `Deployment.apps` | `odootec-construction-pilot` | 1 |
| **[cluster]** `Deployment.apps` | `tigera-operator` | 1 |
| **[cluster]** `HTTPRoute.gateway.networking.k8s.io` | `hmlab-projects` | 24 |
| **[cluster]** `HTTPRoute.gateway.networking.k8s.io` | `metallb-test` | 1 |
| **[cluster]** `HTTPRoute.gateway.networking.k8s.io` | `odootec-construction-pilot` | 1 |
| **[cluster]** `Job.batch` | `hmlab-projects` | 164 |
| **[cluster]** `Job.batch` | `odootec-construction-pilot` | 1 |
| **[cluster]** `MutatingWebhookConfiguration.admissionregistration.k8s.io` | Cluster scope | 2 |
| **[cluster]** `Namespace` | Cluster scope | 17 |
| **[cluster]** `NetworkPolicy.networking.k8s.io` | `hmlab-c-2gi-rehearsal` | 1 |
| **[cluster]** `NetworkPolicy.networking.k8s.io` | `hmlab-failover-pilot` | 1 |
| **[cluster]** `NetworkPolicy.networking.k8s.io` | `hmlab-projects` | 34 |
| **[cluster]** `NetworkPolicy.networking.k8s.io` | `odootec-construction-pilot` | 1 |
| **[cluster]** `ObjectStore.barmancloud.cnpg.io` | `hmlab-odoov20-restore` | 1 |
| **[cluster]** `ObjectStore.barmancloud.cnpg.io` | `hmlab-platform` | 1 |
| **[cluster]** `ObjectStore.barmancloud.cnpg.io` | `hmlab-restore-test` | 1 |
| **[cluster]** `PersistentVolume` | Cluster scope | 97 |
| **[cluster]** `PersistentVolumeClaim` | `hmlab-failover-pilot` | 2 |
| **[cluster]** `PersistentVolumeClaim` | `hmlab-monitoring` | 1 |
| **[cluster]** `PersistentVolumeClaim` | `hmlab-odoov20-restore` | 1 |
| **[cluster]** `PersistentVolumeClaim` | `hmlab-platform` | 2 |
| **[cluster]** `PersistentVolumeClaim` | `hmlab-projects` | 24 |
| **[cluster]** `PersistentVolumeClaim` | `hmlab-restore-test` | 1 |
| **[cluster]** `PersistentVolumeClaim` | `odootec-construction-pilot` | 1 |
| **[cluster]** `PersistentVolumeClaim` | `odootec-store` | 2 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `calico-system` | 1 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `cnpg-system` | 1 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `envoy-gateway-system` | 1 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `hmlab-failover-pilot` | 1 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `hmlab-odoov20-restore` | 2 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `hmlab-platform` | 2 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `hmlab-projects` | 12 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `hmlab-restore-test` | 2 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `kube-public` | 2 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `kube-system` | 9 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `metallb-system` | 2 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `odootec-construction-pilot` | 1 |
| **[cluster]** `Role.rbac.authorization.k8s.io` | `odootec-store` | 1 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `calico-system` | 2 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `cnpg-system` | 1 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `envoy-gateway-system` | 1 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `hmlab-failover-pilot` | 1 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `hmlab-odoov20-restore` | 2 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `hmlab-platform` | 2 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `hmlab-projects` | 12 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `hmlab-restore-test` | 2 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `kube-public` | 2 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `kube-system` | 9 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `metallb-system` | 2 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `odootec-construction-pilot` | 1 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `odootec-store` | 1 |
| **[cluster]** `RoleBinding.rbac.authorization.k8s.io` | `tigera-operator` | 1 |
| **[cluster]** `Service` | `calico-system` | 5 |
| **[cluster]** `Service` | `cnpg-system` | 2 |
| **[cluster]** `Service` | `default` | 1 |
| **[cluster]** `Service` | `envoy-gateway-system` | 1 |
| **[cluster]** `Service` | `hmlab-failover-pilot` | 3 |
| **[cluster]** `Service` | `hmlab-monitoring` | 1 |
| **[cluster]** `Service` | `hmlab-odoov20-restore` | 3 |
| **[cluster]** `Service` | `hmlab-platform` | 3 |
| **[cluster]** `Service` | `hmlab-projects` | 48 |
| **[cluster]** `Service` | `hmlab-restore-test` | 3 |
| **[cluster]** `Service` | `kube-system` | 2 |
| **[cluster]** `Service` | `metallb-system` | 1 |
| **[cluster]** `Service` | `metallb-test` | 1 |
| **[cluster]** `Service` | `odootec-construction-pilot` | 4 |
| **[cluster]** `Service` | `odootec-store` | 3 |
| **[cluster]** `ServiceAccount` | `calico-system` | 9 |
| **[cluster]** `ServiceAccount` | `cert-manager` | 1 |
| **[cluster]** `ServiceAccount` | `cnpg-system` | 3 |
| **[cluster]** `ServiceAccount` | `default` | 1 |
| **[cluster]** `ServiceAccount` | `envoy-gateway-system` | 3 |
| **[cluster]** `ServiceAccount` | `hmlab-c-2gi-rehearsal` | 1 |
| **[cluster]** `ServiceAccount` | `hmlab-failover-pilot` | 2 |
| **[cluster]** `ServiceAccount` | `hmlab-monitoring` | 1 |
| **[cluster]** `ServiceAccount` | `hmlab-odoov20-restore` | 2 |
| **[cluster]** `ServiceAccount` | `hmlab-platform` | 2 |
| **[cluster]** `ServiceAccount` | `hmlab-projects` | 13 |
| **[cluster]** `ServiceAccount` | `hmlab-restore-test` | 2 |
| **[cluster]** `ServiceAccount` | `hmlab-transfer` | 1 |
| **[cluster]** `ServiceAccount` | `kube-node-lease` | 1 |
| **[cluster]** `ServiceAccount` | `kube-public` | 1 |
| **[cluster]** `ServiceAccount` | `kube-system` | 43 |
| **[cluster]** `ServiceAccount` | `metallb-system` | 3 |
| **[cluster]** `ServiceAccount` | `metallb-test` | 1 |
| **[cluster]** `ServiceAccount` | `odootec-construction-pilot` | 2 |
| **[cluster]** `ServiceAccount` | `odootec-store` | 2 |
| **[cluster]** `ServiceAccount` | `tigera-operator` | 2 |
| **[cluster]** `StorageClass.storage.k8s.io` | Cluster scope | 6 |
| **[cluster]** `ValidatingAdmissionPolicy.admissionregistration.k8s.io` | Cluster scope | 1 |
| **[cluster]** `ValidatingAdmissionPolicyBinding.admissionregistration.k8s.io` | Cluster scope | 1 |
| **[cluster]** `ValidatingWebhookConfiguration.admissionregistration.k8s.io` | Cluster scope | 3 |

</details>

## Read-only evidence commands

**[cluster]** Run on `k8s-cp01`. `k` stands for `sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf`. These commands expose only the listed fields and omit Secret payloads. Evidence — commands below and `HANDOVER.md` under “Safe management from the other laptop”.

### I1. Nodes and network

```sh
k get nodes -o custom-columns=NAME:.metadata.name,OS:.status.nodeInfo.osImage,KERNEL:.status.nodeInfo.kernelVersion,RUNTIME:.status.nodeInfo.containerRuntimeVersion,PODCIDR:.spec.podCIDR,CPU:.status.capacity.cpu,MEM:.status.capacity.memory
k get ns -o custom-columns=NAME:.metadata.name,PHASE:.status.phase
k get ippools -o custom-columns=NAME:.metadata.name,CIDR:.spec.cidr,VXLAN:.spec.vxlanMode,IPIP:.spec.ipipMode,NAT:.spec.natOutgoing
k -n metallb-system get ipaddresspools,l2advertisements -o custom-columns=KIND:.kind,NAME:.metadata.name,ADDRESSES:.spec.addresses[*],POOLS:.spec.ipAddressPools[*]
k get svc -A -o custom-columns=NS:.metadata.namespace,NAME:.metadata.name,TYPE:.spec.type,IP:.status.loadBalancer.ingress[*].ip,PORTS:.spec.ports[*].port | awk 'NR==1 || /LoadBalancer/'
k get certificates -A -o custom-columns=NS:.metadata.namespace,NAME:.metadata.name,ISSUER:.spec.issuerRef.name,DNS:.spec.dnsNames[*],READY:.status.conditions[*].status,EXPIRY:.status.notAfter
k -n hmlab-projects get networkpolicies -o custom-columns=NAME:.metadata.name,TYPES:.spec.policyTypes[*]
k get globalnetworkpolicies -o custom-columns=NAME:.metadata.name,ORDER:.spec.order,TYPES:.spec.types[*]
```

### I2. Storage

```sh
k get pv -o custom-columns=CLASS:.spec.storageClassName,PHASE:.status.phase,CAP:.spec.capacity.storage,RECLAIM:.spec.persistentVolumeReclaimPolicy --no-headers | sort | uniq -c
k get pv -o custom-columns=CLASS:.spec.storageClassName,PHASE:.status.phase,WORKER:.spec.nodeAffinity.required.nodeSelectorTerms[0].matchExpressions[0].values[0] --no-headers | awk '/hmlab-production-capped-local/' | sort | uniq -c
k -n hmlab-projects get clusters.postgresql.cnpg.io -o custom-columns=NAME:.metadata.name,CLASS:.spec.storage.storageClass,SIZE:.spec.storage.size,CPU_REQUEST:.spec.resources.requests.cpu,CPU_LIMIT:.spec.resources.limits.cpu
```

### I3. Backup objects and job outcomes

```sh
k get scheduledbackups.postgresql.cnpg.io -A -o custom-columns=NS:.metadata.namespace,NAME:.metadata.name,CLUSTER:.spec.cluster.name,METHOD:.spec.method,SCHEDULE:.spec.schedule,LAST:.status.lastScheduleTime
k get objectstores.barmancloud.cnpg.io -A -o custom-columns=NS:.metadata.namespace,NAME:.metadata.name
k get cronjobs -A -o custom-columns=NS:.metadata.namespace,NAME:.metadata.name,SCHEDULE:.spec.schedule,SUSPEND:.spec.suspend,LAST:.status.lastScheduleTime
k -n hmlab-projects get jobs -o custom-columns=NAME:.metadata.name,SUCCEEDED:.status.succeeded,FAILED:.status.failed,COMPLETE:.status.completionTime --no-headers | awk '/saas-786e8cecf4254b169051a3f96-daily|saas-ff65dbe7d73943a3a8c09ae46-daily/'
```

### I4. Host integration and DNS

```sh
k -n hmlab-monitoring get scrapeconfig proxmox-hosts -o custom-columns=NAME:.metadata.name,TARGETS:.spec.staticConfigs[*].targets[*],INTERVAL:.spec.scrapeInterval
k -n kube-system get pod kube-apiserver-k8s-cp01 -o jsonpath='{.spec.containers[0].command[*]}' | tr ' ' '\n' | awk '/^--audit-/'
for host in portal.dev.odootec.com store.dev.odootec.com registry.dev.odootec.com sftp.dev.odootec.com; do
  printf '%s ' "$host"
  getent ahostsv4 "$host" | awk 'NR==1{print $1}'
done
```

### I5. Render and source comparison

**[cluster]** The comparer ran on `k8s-cp01` over SSH. `h` stands for `sudo -n helm --kubeconfig /etc/kubernetes/admin.conf`. It loaded the YAML and live JSON into memory, keyed each object by kind, API group, namespace and name, and emitted only differing field paths and name counts. The Secret command emitted names and namespaces only.

```sh
h list -A -o json
h get manifest RELEASE -n NAMESPACE --revision REVISION
h get values RELEASE -n NAMESPACE --revision REVISION -o json
k get KIND.API_GROUP -A -o json --request-timeout=12s
k get configmap NAME -n NAMESPACE -o json --ignore-not-found --request-timeout=12s
k get secrets -A --no-headers | awk '{print $1, $2}'
```

**[code]** `git ls-tree -r --name-only f12bd22 -- infra/hmlab infra/registry` and `git ls-tree -r --name-only 3579f14 -- store/infra store/provisioner/pilot.yaml` selected static YAML. `git show REF:PATH` read each named file. The comparison excluded Helm templates, Secret manifests, and the audit patch, which is checked separately under [I4](#i4-host-integration-and-dns).

## Unverified

- **[assumed]** A clean rebuild of each exact Git release package remains unverified. The field comparison uses the deployed Helm render plus the selected static Git files. Generated resources outside the selected kinds, hooks, field values omitted from the report, and the actor or mechanism behind undocumented writes are outside that comparison. Evidence — [I5](#i5-render-and-source-comparison) and [artifact provenance](01-system-overview.md#match-deployed-releases-to-git).
- **[assumed]** Current Proxmox package versions, VM placement and disk state, systemd exporter state, RustFS version and underlying archive integrity remain unverified. Direct SSH to `10.0.0.70` timed out from the laptop, and a successful Kubernetes Job confirms process completion only. Evidence — [overview Unverified](01-system-overview.md#unverified), [I3](#i3-backup-objects-and-job-outcomes), `f12bd22:docs/CHECKPOINT.md` under “Next action”.
- **[assumed]** Current FortiGate rule text, authoritative Cloudflare record settings, storage backing mounts, and API audit file rotation need direct read-only checks. Current evidence covers host DNS answers, registered PVs and running API args. Evidence — [I2](#i2-storage), [I4](#i4-host-integration-and-dns), `f12bd22:docs/CHECKPOINT.md` under “Scheduled backup and WAN follow-up” and “API audit follow-up and kubeadm persistence”.
