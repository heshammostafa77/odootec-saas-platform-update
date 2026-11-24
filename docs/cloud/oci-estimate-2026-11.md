# Oracle Cloud (OCI) cost estimate, Saudi Arabia region (November 2026)

A paper estimate for running the OdooTec SaaS platform on **one OKE Kubernetes cluster** in an
**OCI Saudi Arabia region**, sized for **10 portal projects + 10 SaaS clients + 10 demo
instances**, with 20+20+20 and 50+50+50 for comparison. No Oracle account was created and nothing
was provisioned.

- **Prices:** Oracle's public price list API
  (`apexapps.oracle.com/pls/apex/cetools/api/v1/products/?currencyCode=USD`, `lastUpdated`
  **2026-11-02**), read on **2026-11-24**. Pay-as-you-go list prices in USD, before VAT; OCI prices
  are the same in every commercial region, egress apart. Oracle's HTML pricing pages refused
  automated reads (HTTP 403), so the lines below come from the API and from Oracle's product pages
  in [Sources](#sources).
- **Usage:** measured read-only on HMLAB on 2026-11-24, from Prometheus (7-day window), `kubectl
  get` and the live CloudNativePG clusters.
- **Method:** the same as the DigitalOcean estimates in
  [`docs/digitalocean-estimates/`](../digitalocean-estimates/): nodes are sized on the Kubernetes
  **requests** of the current HMLAB configuration, not on actual use, so the two clouds can be
  compared line by line.

## Summary

| Size (one cluster) | OCI x86 (E6/E5 Flex), recommended | OCI ARM (A1 Flex) | DigitalOcean, same footprint |
| --- | ---: | ---: | ---: |
| **10 projects + 10 SaaS + 10 demos** | **$984.53 / month** ($11,814 / year) | $695.40 | $874.10 |
| 20 + 20 + 20 | $1,882.16 | $1,360.90 | $1,476.30 |
| 50 + 50 + 50 | $4,320.82 | $3,180.56 | $3,474.90 |

**Cost per unit per month, 10 + 10 + 10 (x86, recommended):**

| Unit | Per month | Per year |
| --- | ---: | ---: |
| **Portal project** (Production with HA database, 2 Staging, branch checks) | **$49.74** | $596.88 |
| **SaaS client** (Production with HA database) | **$31.13** | $373.56 |
| **Demo instance** (Odoo + one database, no standby) | **$17.59** | $211.08 |

On ARM (A1) the same units cost $35.41, $22.16 and $11.97, but ARM needs image changes first
(see [ARM](#arm-a1-flex-are-the-images-multi-arch)).

**Recommendation:** start on OKE **Enhanced** in **Jeddah (`me-jeddah-1`)** with backups copied to
**Riyadh (`me-riyadh-1`)**, so all customer data stays in Saudi Arabia. Use 6 ×
`VM.Standard.E6.Flex` (or E5.Flex: same price) workers at 4 OCPU / 24 GB: **$984.53 a month**.
That is about **13 % more than DigitalOcean** for the same footprint. The difference is the
**50 GB minimum block volume** ($140 a month of mostly empty disk, see
[Storage](#storage-class-volume-size-and-volume-expansion)) and dedicated x86 cores. Moving to A1
later would make OCI about 20 % cheaper than DigitalOcean.

## 1. What the platform uses today (HMLAB, measured 2026-11-24)

### Cluster

- **Nodes:** 3 nodes, `amd64`, Kubernetes v1.37.2:
  - `k8s-cp01`: 2 vCPU / 16 GB;
  - `k8s-w01`: 16 vCPU / 39 GB;
  - `k8s-w02`: 20 vCPU / 47 GB.
- **Workload:** about 184 pods in 20 namespaces (plus leftover test namespaces).

| Measure (all Kubernetes containers) | Value |
| --- | ---: |
| CPU used, 7-day 95th percentile | **1.0 core** |
| CPU used, 7-day peak (5-minute rate) | 2.6 cores |
| Memory working set, 7-day peak | **15.0 GiB** |
| CPU **requested** by running pods | 11.9 cores |
| Memory **requested** by running pods | 23.4 GiB |

Requests are about 5× actual memory use and about 10× actual CPU use. Every estimate below,
like the DigitalOcean one, is sized on requests. Right-sizing requests is the biggest saving
available (see [Assumptions](#assumptions)).

### By component (requests, current working set)

| Component (namespace) | CPU req. | Mem req. | Working set now | Notes |
| --- | ---: | ---: | ---: | --- |
| Customer projects and SaaS (`hmlab-projects`) | 7.74 | 15.8 GiB | 3.6 GiB | 18 deployments: 5 projects with Staging copies, 2 SaaS, placeholder pages. 15 CNPG clusters, 1 instance each on HMLAB |
| Demo instances (`demos-projects`) | 1.54 | 3.1 GiB | 0.55 GiB | 2 demos. Each: Odoo 250m / 512 Mi plus PostgreSQL 500m / 1 Gi, two 1 Gi volumes |
| Portal, UI, registry, platform DB (`hmlab-platform`) | 0.50 | 1.0 GiB | 0.36 GiB | `platform-db` has 2 instances. Registry PV is 50 Gi |
| Store (`odootec-store`) | 0.30 | 0.6 GiB | 0.24 GiB | `odootec-store-db` has 2 instances, 5 Gi each |
| Demos portal + demo engine | 0.35 | 0.8 GiB | 0.25 GiB | 1 database each |
| Envoy Gateway | 0.21 | 0.8 GiB | 0.33 GiB | one Gateway, 22 public hostnames |
| Monitoring (Prometheus, Grafana, Alloy) | 0.04 | 0.1 GiB | 1.9 GiB | 10 Gi PV |
| SFTP gateway (`hmlab-transfer`) | 0.10 | 0.1 GiB | 0.03 GiB | own TCP load balancer IP (port 2222) |
| CloudNativePG operator, cert-manager, OpenEBS | 0.28 | 0.8 GiB | 0.5 GiB | |
| Calico, kube-system (HMLAB only) | 0.85 | 0.2 GiB | 4.4 GiB | replaced by OKE's managed control plane and CNI |

The largest Odoo pod peaked at 751 MiB, and the largest database pod at 425 MiB.

### Outside Kubernetes

- **CI runners:** single-use GitHub Actions runners on a Proxmox VM (24 vCPU / 48 GiB,
  [PROXMOX-CI-RUNNERS.md](../PROXMOX-CI-RUNNERS.md)). They are **not priced** here. On OCI, keep
  them on HMLAB, use GitHub-hosted runners, or add a small VM.
- **Backups:** CloudNativePG Barman Cloud backups go to RustFS (S3) on Proxmox, with a 30-day
  retention policy (`platform-db` has none). An external-disk copy is planned in
  [16-external-disk-backup-plan.md](../handover/16-external-disk-backup-plan.md).
- **Public endpoints:**
  - two load-balancer IPs: the Envoy Gateway (80/443) and SFTP (2222);
  - 43 HTTPRoutes over 22 hostnames (`*.dev.odootec.com`, `*.demos.dev.odootec.com`).
- **Egress:** all traffic sent by the three Kubernetes nodes in 7 days, including LAN traffic to
  Proxmox and backups, totalled 403 GiB. That is an upper bound of about 1.7 TiB a month, well
  under OCI's free 10 TB.

### Unit footprint used for sizing

The platform and unit figures are the same as the DigitalOcean estimate. The demo line is new and
uses the live `demos-projects` requests.

| Unit | CPU | Memory | Volumes |
| --- | ---: | ---: | --- |
| Shared platform (portal, UI, platform DB ×2, Store + DB ×2, SFTP, Envoy, CNPG, cert-manager, monitoring) | 2.40 | 7.0 GiB | 7 |
| Demos portal + demo engine | 0.35 | 0.8 GiB | 2 |
| **Portal project:** Production (Odoo + PostgreSQL primary + standby), 2 Staging, branch checks | 2.05 | 4.25 GiB | 4 (2 Production, 2 Staging) |
| **SaaS client:** Production with PostgreSQL HA | 1.30 | 2.625 GiB | 2 |
| **Demo instance:** Odoo + one PostgreSQL + average backup job | 0.80 | 1.625 GiB | 1 (build backups in Object Storage) |
| **Total, 10 + 10 + 10** | **44.25** | **92.8 GiB** | **79** |

## 2. OCI prices used (list, USD, price list of 2026-11-02)

| Service | Part | Price |
| --- | --- | --- |
| OKE Basic cluster | — | **free** (no control-plane fee and no control-plane SLA) |
| OKE Enhanced cluster | B96545 | $0.10 per cluster-hour = **$74.40 a month** |
| Compute E6 Flex (x86) | B111129 / B111130 | $0.03 per OCPU-hour + $0.002 per GB-hour (1 OCPU = 2 vCPU) |
| Compute E5 Flex (x86) | B97384 / B97385 | $0.03 per OCPU-hour + $0.002 per GB-hour (same as E6) |
| Compute A1 Flex (Ampere ARM) | B93297 / B93298 | $0.01 per OCPU-hour + $0.0015 per GB-hour (1 OCPU = 1 core). First 3,000 OCPU-hours and 18,000 GB-hours a month free |
| Compute A2 / A4 Flex (ARM) | B109529-30 / B112145-6 | A2: $0.014 + $0.002. A4: $0.0138 + $0.0027 |
| Block Volume storage | B91961 | $0.0255 per GB-month (Lower Cost tier, 0 VPU) |
| Block Volume performance units | B91962 | $0.0017 per VPU per GB-month. **Balanced** (10 VPU) = $0.0425 per GB-month. Higher Performance (20 VPU) = $0.0595 |
| Block Volume, Always Free | B91445 | 200 GB in total, boot and block |
| Object Storage Standard | B91628 | first 10 GB free, then $0.0255 per GB-month |
| Object Storage Infrequent Access | B93000 / B93001 | $0.01 per GB-month, plus $0.01 per GB retrieved |
| Archive Storage | B91633 | $0.0026 per GB-month |
| Object Storage requests | B91627 | first 50,000 a month free, then $0.0034 per 10,000 |
| Flexible Load Balancer | B93030 / B93031 | first 744 LB-hours (one LB) and 7,440 Mbps-hours free, then $0.0113 per hour + $0.0001 per Mbps-hour |
| Network Load Balancer | — | **no charge** (Oracle NLB product page) |
| Outbound data transfer, Middle East and Africa | B93456 | **first 10 TB a month free**, then $0.05 per GB |
| Container Registry (OCIR) | — | no service charge. Images are billed as Object Storage Standard |
| OCI Database with PostgreSQL | B99060 / B99062 | $0.098 per OCPU-hour + $0.072 per GB-month of storage (per node; HA adds nodes) |
| Support | — | Oracle Cloud support is included with the subscription, with no separate support line. DigitalOcean's paid support plans are not in its estimate either |

Hours per month: **744** (31 days), the figure Oracle uses for its free load-balancer allowance.
This rounds up: DigitalOcean caps its monthly prices at 672 hours.

## 3. Bill, 10 projects + 10 SaaS + 10 demos (recommended x86)

| Item | How it is calculated | Per month | Per year |
| --- | --- | ---: | ---: |
| Worker nodes | 6 × VM.Standard.E6.Flex, 4 OCPU (8 vCPU) / 24 GB: (4 × $0.03 + 24 × $0.002) × 744 h = $124.99 each | $749.95 | $8,999.40 |
| OKE Enhanced control plane | $0.10 × 744 h | $74.40 | $892.80 |
| Database volumes, Balanced | 46 volumes (Production primary + standby, platform, Store, demos portal) × 50 GB minimum × $0.0425 | $97.75 | $1,173.00 |
| Staging and demo volumes, Lower Cost | 33 volumes × 50 GB × $0.0255 | $42.07 | $504.84 |
| Node boot volumes | 6 × 50 GB × $0.0425 | $12.75 | $153.00 |
| Always Free block storage | −200 GB × $0.0255 | −$5.10 | −$61.20 |
| Object Storage, backups (Jeddah) | 360 GB database and build backups, Standard, first 10 GB free | $8.92 | $107.04 |
| Object Storage, off-site copy (Riyadh) | 250 GB, Infrequent Access | $2.50 | $30.00 |
| Container Registry (OCIR) | about 50 GB of images, billed as Object Storage | $1.27 | $15.24 |
| Load balancing | 2 Network Load Balancers (Envoy 80/443 and SFTP 2222) | $0.00 | $0.00 |
| Outbound transfer | measured upper bound of about 1.7 TB a month, inside the free 10 TB | $0.00 | $0.00 |
| Support | included | $0.00 | $0.00 |
| **Total** | | **$984.53** | **$11,814.36** |

- **Capacity:** the 6 nodes give about 45.6 vCPU and 122 GiB allocatable. CPU is the limit:
  44.25 vCPU requested (97 %), against 92.8 GiB of memory (76 %).
- **Savings:**
  - OKE **Basic** saves $74.40 (total **$910.13**), with no control-plane SLA;
  - A1 workers (6 × 8 OCPU / 24 GB) cost $460.82 after the free allowance, instead of $749.95.

### How the per-unit costs are worked out

1. Each unit gets its share of the node bill: the average of its share of the requested CPU and
   its share of the requested memory.
2. It also gets its own volumes.
3. The shared costs are added in proportion: platform and demo-engine nodes, OKE, platform
   volumes, boot volumes, backups and registry. The units then add up exactly to the total.

| Size | Arch | Portal project | SaaS client | Demo instance | Total per month |
| --- | --- | ---: | ---: | ---: | ---: |
| **10 + 10 + 10** | **x86** | **$49.74** | **$31.13** | **$17.59** | **$984.53** |
| 10 + 10 + 10 | A1 | $35.41 | $22.16 | $11.97 | $695.40 |
| 20 + 20 + 20 | x86 | $47.52 | $29.74 | $16.85 | $1,882.16 |
| 20 + 20 + 20 | A1 | $34.59 | $21.64 | $11.81 | $1,360.90 |
| 50 + 50 + 50 | x86 | $43.67 | $27.32 | $15.43 | $4,320.82 |
| 50 + 50 + 50 | A1 | $32.34 | $20.24 | $11.03 | $3,180.56 |

Larger sizes cost slightly less per unit, because OKE, the platform and the free tiers are spread
over more units. The node count scales almost linearly (6, 12, 28 nodes), so these sizes give
little volume discount.

## 4. The larger sizes

| | 20 + 20 + 20 | 50 + 50 + 50 |
| --- | ---: | ---: |
| Requested CPU / memory | 85.75 vCPU / 177.8 GiB | 210.25 vCPU / 432.8 GiB |
| E6 Flex nodes (4 OCPU / 24 GB) | 12 → $1,499.90 | 28 → $3,499.78 |
| OKE Enhanced | $74.40 | $74.40 |
| Block volumes: 149 and 359 volumes at 50 GB, plus boot volumes, less the free 200 GB | $283.47 | $687.22 |
| Object Storage: backups, off-site copy and OCIR | $24.38 | $59.42 |
| Load balancers, egress, support | $0.00 | $0.00 |
| **Total per month** | **$1,882.16** | **$4,320.82** |

- **Volume attachments:** at 50 + 50 + 50 there are about 13 volumes per node. OCI VM shapes
  allow up to 32 block-volume attachments, so the portal's CSI attach-slot admission is not
  binding.
- **Universal Credits:** at about $1,900 a month and above, an annual Universal Credits commitment
  normally brings a negotiated discount. It is not included here.

## 5. Comparison with DigitalOcean

The repository's DigitalOcean estimates (prices of 2026-11-17, one shared cluster, "estimate B")
cover projects and SaaS only:

- 10 + 10 costs **$679.10**, with 6 × s-8vcpu-16gb;
- 20 + 20 costs $1,276.70, and 50 + 50 costs $2,878.70.

Adding 10 demos to the 10 + 10 footprint with DigitalOcean's own method gives:

- 92.8 GiB ÷ 12.8 GiB usable per droplet = 8 droplets, $768;
- HA control plane $40, DOCR $20, volumes $21.90, one LB $12, Spaces $12.20;
- **$874.10 a month**.

| Line, 10 + 10 + 10 | OCI (x86) | DigitalOcean |
| --- | ---: | ---: |
| Worker nodes | $749.95 (6 × 8 vCPU / 24 GB, dedicated cores) | $768.00 (8 × 8 vCPU / 16 GB, shared CPU) |
| Managed control plane, HA | $74.40 | $40.00 |
| Registry | $1.27 | $20.00 |
| Block volumes | $147.47 (50 GB minimum per volume) | $21.90 (2 GiB volumes) |
| Load balancer | $0.00 (NLB) | $12.00 |
| Backups (object storage, 2 regions) | $11.42 | $12.20 |
| **Total** | **$984.53** | **$874.10** |
| Saudi data residency | **yes** (Jeddah + Riyadh) | **no**: DigitalOcean has no Gulf region (nearest is Frankfurt or Bangalore) |

OCI is cheaper on nodes, load balancers and the registry. The 50 GB volume minimum costs it about
$125 a month, and the Enhanced control plane about $34. On A1, OCI ($695.40) is about 20 % below
DigitalOcean.

## 6. Region choice

| Region | Identifier | Opened | Notes |
| --- | --- | --- | --- |
| **Saudi Arabia West (Jeddah)** | `me-jeddah-1` (JED) | 2020 | Oracle's first Saudi region. Recommended as the primary |
| **Saudi Arabia Central (Riyadh)** | `me-riyadh-1` (RUH) | 31 July 2024 | Second Saudi region. Recommended for the off-site backup copy |
| NEOM | — | announced, not open | |
| UAE (Dubai `me-dubai-1`, Abu Dhabi `me-abudhabi-1`) | | | Outside Saudi Arabia, so excluded by the owner's choice |

- **Single availability domain:** both Saudi regions have one AD each. Spread the node pool across
  the AD's **three fault domains**; CNPG primary and standby already land on different workers.
- **Choosing the primary:** Riyadh is closer to Gulf customers in the central and eastern
  province. If the service check below passes there, it is an equal choice for the primary.
- **Check in each region before ordering:**
  - OKE, Enhanced clusters, `VM.Standard.E6.Flex`, `E5.Flex` and `A1.Flex` are available, with
    their service limits;
  - Network Load Balancer, OCIR and Object Storage replication are available.

  Use the console's *Limits, Quotas and Usage* page or `oci limits value list`. Oracle's region
  pages found in this work did not list per-region services.
- **Always Free A1:** the free A1 hours count only in the tenancy's **home region**, which cannot
  be changed later. Choose Jeddah (or Riyadh) as the home region when the account is created.

## 7. Migration differences to plan for

### Storage class, volume size and volume expansion

- **Storage class:** OKE's CSI class is `oci-bv` (Block Volume). It supports
  `allowVolumeExpansion: true` with online resize, as the platform needs.
- **Two classes:** create two classes, `oci-bv-balanced` (`vpusPerGB: "10"`) for Production
  databases and `oci-bv-lower` (`vpusPerGB: "0"`) for Staging and demos. Set them in
  `github.provisioning.storageClass`, `stagingCapacity.storageClass` and the `storage.mode: csi`
  profile (today `do-block-storage` in
  [`environments/digitalocean/values-digitalocean.yaml`](../../environments/digitalocean/values-digitalocean.yaml)).
- **50 GB minimum (the main cost difference):** an OCI block volume is at least **50 GB**. A
  `2Gi` PVC is created as a 50 GB volume and billed as 50 GB: 79 volumes give 3,950 GB billed
  for about 170 GB requested. Ways to reduce it:
  - keep build backups in Object Storage, not on volumes (already assumed);
  - put Staging copies on the Lower Cost tier (already assumed);
  - longer term, consider fewer, larger shared volumes, or Staging databases as extra databases
    inside one CNPG cluster per project.
- **Request sizes:** raise the default `storageSize` from `2Gi` to `50Gi`, so requests match what
  is billed and capacity admission stays honest.
- **Volume snapshots:** the CSI driver supports snapshots. Check that the portal's rollback
  snapshots work with OKE's `VolumeSnapshotClass`.

### Gateway API and load balancer

- **Envoy Gateway:** it keeps working: OKE is plain Kubernetes, and Envoy Gateway creates a
  `Service type: LoadBalancer`. On OKE that creates a **Flexible Load Balancer** by default.
- **Use NLBs:** add `oci.oraclecloud.com/load-balancer-type: "nlb"` to the Envoy data-plane
  Service and to the SFTP Service to get two **free** Network Load Balancers. NLB preserves the
  client IP, which the portal's rate limits and audit rely on.
- **TLS:** cert-manager HTTP-01 or DNS-01 works unchanged.
- **Public IPs:** reserve them so DNS (`*.odootec.com`) survives Service re-creation.
- **Leave out HMLAB pieces:** do not carry over MetalLB, Calico or OpenEBS LVM. OKE provides
  load balancing and VCN-native or flannel pod networking. Network policies need the Calico add-on
  on OKE, or the VCN-native CNI with network security groups: **check this**, because the
  platform's `DATABASE-NETWORK-POLICIES` and `INTERNAL-API-ISOLATION` rely on NetworkPolicy.

### Private registry

- **Move to OCIR:** replace the in-cluster `hmlab-registry` (50 Gi PV, `providers/hmlab/registry/`)
  with **OCIR**, which has no service charge.
- **Changes needed:**
  - `publish-images.yml` must log in with an OCI auth token, stored as a GitHub secret, never in
    Git;
  - add a Kubernetes `imagePullSecret`, or use OKE workload identity;
  - update image references to `<region-key>.ocir.io/<namespace>/…`.
- **Build pushes:** Odoo builds that push tenant images from inside the cluster need credentials
  that can push to OCIR.

### Backups

- **Where backups go:** CNPG Barman Cloud plugin `ObjectStore` resources point to RustFS today
  (`s3://hmlab-postgres/`). On OCI, point them at Object Storage's **S3-compatible endpoint**:
  `https://<namespace>.compat.objectstorage.me-jeddah-1.oraclecloud.com`.
- **Credentials:** use a Customer Secret Key kept in a Kubernetes Secret.
- **Off-site copy:** use **cross-region replication** to a bucket in Riyadh (Infrequent Access
  tier). Data stays in the Kingdom.
- **Retention:** set a retention policy on `platform-db`; it has none today.
- **Object lock:** OCI retention rules replace RustFS object lock. Test the platform's
  delete-protection assumptions (`providers/hmlab/rustfs/delete_objectlock_test_bucket.py`)
  against OCI.
- **Logical dumps:** the external-disk plan does not apply on OCI. Keep logical `pg_dump`s in a
  separate bucket with a retention rule.

### GitHub App and webhooks

- **New public hostname:** the GitHub App's webhook URL and OAuth callback must point to the new
  portal hostname on OCI. Update the existing App's URLs at cut-over. Do **not** register a
  replacement App, and keep the installation IDs.
- **Reachability:** webhooks arrive over the public NLB. Keep the signature check, which is
  unchanged.

### Things in `providers/` that are HMLAB- or DigitalOcean-specific

| Path | Why it does not carry over to OCI |
| --- | --- |
| `providers/hmlab/manifests/openebs-lvm`, `postgres-storage.yaml`, `project-storage.yaml`, `*-storage.json` | node-local LVM and static PVs. Replace with `oci-bv` classes |
| `providers/hmlab/registry/` | in-cluster registry on a local PV. Replace with OCIR |
| `providers/hmlab/rustfs/`, `manifests/postgres-backup-store.yaml` | RustFS S3 on Proxmox. Replace with OCI Object Storage (S3-compatible) |
| `providers/hmlab/ext-backup/` | Proxmox external-disk backup. Not applicable |
| `providers/hmlab/ci-runner/` | Proxmox CI VMs. Not priced; keep on HMLAB or use GitHub-hosted runners |
| `providers/hmlab/manifests/gateway`, MetalLB pool `10.0.0.60-61` | LAN IPs. Replace with NLB annotations and reserved public IPs |
| `providers/hmlab/manifests/etcd-offhost-snapshot.yaml`, `nodes/` | self-managed control plane and node tuning. OKE manages etcd; node tuning goes into node-pool cloud-init |
| `providers/digitalocean/installer/` and `environments/digitalocean/` | `do-block-storage`, Spaces endpoint `fra1.digitaloceanspaces.com`, DOKS and DOCR. An `environments/oci/values-oci.yaml` profile would copy this file with the OCI class names, the endpoint and OCIR |

### ARM (A1 Flex): are the images multi-arch?

Not yet, so the recommendation is x86 first.

- **OdooTec images are amd64 only:** [IMAGE-PUBLISHING.md](../IMAGE-PUBLISHING.md) builds every
  image for `linux/amd64`, and `publish-images.yml` sets `platforms: linux/amd64`. That covers
  the Odoo Enterprise image, the Store, the SFTP gateway and the portal catalog.
- **Upstream images are multi-arch:** `node:24-alpine` (portal and UI run from it with ConfigMap
  code), CloudNativePG `postgresql`, Envoy, `nginx-unprivileged` and cert-manager publish arm64.
  The official `library/odoo` image also publishes `arm64v8`.
- **Pinned digests:** the platform pins Odoo by digest (`odooImage: …@sha256:a97a…`). A
  single-platform digest would pull the amd64 image on ARM. Pin the **manifest-list** digest
  instead.
- **Enabling A1:**
  1. add `linux/arm64` to `publish-images.yml`, using native ARM runners (QEMU is slow);
  2. pin multi-arch digests;
  3. run the Trivy gate per architecture;
  4. test Odoo report printing (`wkhtmltopdf`) and any addon wheels on arm64.

  A mixed cluster (an x86 pool for anything still amd64 only, an A1 pool for Odoo and PostgreSQL)
  also works, with `nodeSelector: kubernetes.io/arch`.

### OCI Database with PostgreSQL versus CloudNativePG

Keep CloudNativePG.

- **What the portal relies on:** it creates one CNPG cluster per environment. It relies on CNPG
  for Staging copies, failover-aware rollback snapshots, the Barman backups, and sessions and
  attachments in PostgreSQL.
- **Cost of the managed service:** OCI Database with PostgreSQL is billed per DB system at
  $0.098 per OCPU-hour plus $0.072 per GB-month of storage. Twenty Production databases with HA
  at even 1 OCPU per node would cost about **$2,900 a month** in OCPU alone, versus a share of the
  node bill on CNPG.
- **When it might fit:** only the two platform databases (`platform-db`, `odootec-store-db`), and
  only if a managed SLA for them is wanted later.

## Assumptions

- **Requests, not usage:** sizing uses the HMLAB chart **requests**, as the DigitalOcean estimate
  does. Actual use is far lower: peaks of 2.6 cores and 15 GiB today. Halving the CPU requests of
  Odoo and PostgreSQL would let 6 nodes of 2 OCPU / 24 GB carry 10 + 10 + 10. That saves about
  **$268 a month** (x86: about $716 a month in total) once load tests confirm it.
- **Demo instance:** one Odoo plus one PostgreSQL instance (no standby), as in the live
  `demos-projects`. Its build backups go to Object Storage. Demos that auto-stop when idle would
  cost less.
- **Projects and SaaS:**
  - Production databases are HA (primary + standby on different workers);
  - each project has 2 Staging copies;
  - unit footprints are as in the DigitalOcean report.
- **Backups:** 360 GB primary and 250 GB off-site at 10 + 10 + 10 (DigitalOcean's 330 / 230 GB,
  plus demos), scaled linearly with size.
- **Per-node reserve:** 5 % of CPU and 15 % of memory for OKE's kubelet, eviction thresholds and
  daemonsets.
- **Prices:**
  - pay-as-you-go list prices, 744 hours a month;
  - no Universal Credits discount and no Saudi VAT (15 %);
  - no FX effect: OCI bills in USD, or in SAR at Oracle's rate.
- **Not priced:**
  - CI runners;
  - DNS (stays at the current provider);
  - OCI Logging, Monitoring and Vault, whose free tiers cover this size;
  - a bastion or VPN;
  - FastConnect;
  - Odoo Enterprise licences.
- **Egress:** under 10 TB a month, using the measured upper bound of about 1.7 TB.
- **Paper estimate only:** no Oracle account was created and no trial was started. Shape and
  service availability in the Saudi regions must be confirmed in the console before ordering.

## Sources

- **Oracle price list API**, USD, `lastUpdated` 2026-11-02, read 2026-11-24:
  `https://apexapps.oracle.com/pls/apex/cetools/api/v1/products/?currencyCode=USD`. It is the
  source for every part number in section 2.
- **Oracle pricing pages** (the HTML versions refused automated reads on 2026-11-24):
  - [OCI price list](https://www.oracle.com/cloud/price-list/);
  - [Kubernetes Engine pricing](https://www.oracle.com/cloud/cloud-native/kubernetes-engine/pricing),
    for OKE Basic being free and Enhanced at $0.10 per cluster-hour;
  - [Networking pricing](https://www.oracle.com/cloud/networking/pricing).
- **Oracle product pages:**
  - [Flexible Network Load Balancer](https://www.oracle.com/cloud/networking/flexible-network-load-balancer/):
    no charge;
  - [Container Registry](https://www.oracle.com/cloud/cloud-native/container-registry/): no
    separate charge; storage billed at the Object Storage Standard rate; free enterprise support.
- **Saudi regions:**
  - [Release note: new region in Riyadh](https://docs.oracle.com/iaas/releasenotes/changes/45cb2bf5-290f-40fb-af89-b7b9455f35fe/index.htm):
    `me-riyadh-1`, 31 July 2024;
  - [Release note: new region in Jeddah](https://docs.cloud.oracle.com/en-us/iaas/releasenotes/changes/b38848ee-ecd2-4c36-9491-95628f16dffd):
    `me-jeddah-1`;
  - [Oracle Riyadh region page](https://www.oracle.com/sa/cloud/cloud-regions/riyadh/).
- **DigitalOcean comparison:** [`docs/digitalocean-estimates/`](../digitalocean-estimates/),
  prices of 2026-11-17, and [CHECKPOINT.md](../CHECKPOINT.md).
- **HMLAB measurements**, 2026-11-24, read-only:
  - Prometheus `hmlab-monitor` queries over 7 days (`container_cpu_usage_seconds_total`,
    `container_memory_working_set_bytes`, `kube_pod_container_resource_requests`,
    `node_network_transmit_bytes_total`);
  - `kubectl get nodes/pvc/sc/clusters.postgresql.cnpg.io/httproute/svc/objectstores`.
