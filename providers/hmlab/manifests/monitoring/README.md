# HMLAB Odoo monitoring

The `hmlab-monitor` Helm release uses `kube-prometheus-stack` version `92.18.0` in `hmlab-monitoring`. Grafana and Prometheus are internal Kubernetes services. The Prometheus volume is dedicated to monitoring, with retention capped at 14 days or 8 GB.

Prepare `/var/lib/hmlab-volumes/prometheus` on `k8s-w02` with owner 1000:2000 and mode 0770. From a host with cluster access:

```sh
kubectl apply -f providers/hmlab/manifests/monitoring/storage.yaml
kubectl create namespace hmlab-monitoring --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f providers/hmlab/manifests/monitoring/grafana-rbac.yaml
helm upgrade --install hmlab-monitor kube-prometheus-stack \
  --repo https://prometheus-community.github.io/helm-charts \
  --version 92.18.0 -n hmlab-monitoring --create-namespace \
  -f providers/hmlab/manifests/monitoring/values.yaml
kubectl apply -f providers/hmlab/manifests/monitoring/scrapes.yaml
kubectl apply -f providers/hmlab/manifests/monitoring/odoo-worker-metrics.yaml   # CPU by Odoo worker type
python3 providers/hmlab/manifests/monitoring/dashboard.py | kubectl apply -f -
```

For admin access from the HMLAB Mac, use this tunnel and open [Grafana](http://127.0.0.1:3300/d/hmlab-odoo-instance/hmlab-odoo-instance).

```sh
ssh -L 3300:127.0.0.1:3300 k8s-cp01 \
  'sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf -n hmlab-monitoring port-forward svc/hmlab-monitor-grafana 3300:80'
```

Use the administrator login from the `hmlab-monitor-grafana` Secret. The environment selector discovers Odoo deployments in `hmlab-projects`. It is a dashboard filter for administrators with Grafana access.

Grafana provisions dashboards and the Prometheus datasource from ConfigMaps
in `hmlab-monitoring`. The Grafana service account uses the ConfigMap Role
above. kube-state-metrics omits the Secret collector and its RBAC grant.

The portal’s **Monitor** tab renders the selected Production or Staging dashboard in place. It queries the internal Prometheus service with server-defined queries and requires a signed-in portal owner. Regenerate the shared panel definitions after editing the dashboard generator:

```sh
python3 providers/hmlab/manifests/monitoring/dashboard.py --portal > apps/portal/chart/app/project-monitor.json
```

To install the aggregate event collector:

```sh
kubectl apply -f providers/hmlab/manifests/monitoring/event-rbac.yaml
python3 providers/hmlab/manifests/monitoring/events.py | helm upgrade --install hmlab-odoo-events alloy \
  --repo https://grafana.github.io/helm-charts --version 1.15.0 \
  -n hmlab-monitoring -f -
```

Alloy reads the Odoo container logs in the project namespace and exposes counters and route timing histograms to Prometheus. It has no raw-log destination. Mail panels report Odoo routing, SMTP acceptance and bounce events. A message that matches several inbound aliases can produce several routing events. These panels show only events emitted by Odoo.

The 24-hour and 7-day panels use Prometheus counter estimates from the time collection began. Metrics can have gaps during collector restarts, and a first event before the first scrape may not be reflected in an increase. Route timing is the 95th percentile of Odoo application time excluding SQL, for fixed route groups. The dashboard never exports raw URLs or recipient details.

## Network policies

`network-policies.yaml` denies ingress to `hmlab-monitoring` by default and allows only the
known callers of each pod (Grafana, the portal, the API server, Prometheus). Apply it with
`kubectl apply -f network-policies.yaml`; update its node addresses if nodes change. Grafana is
still reached with `kubectl port-forward`, which policies do not affect.

## Alerting

Alertmanager (one replica, `hmlab-monitor-kube-prometh-alertmanager`, enabled in `values.yaml`)
e-mails **warning** and **critical** alerts to `hmr@odootec.com` through the Google Workspace SMTP
relay (`smtp-relay.gmail.com:587`, STARTTLS required). The relay authorizes HMLAB's public egress IP,
so no SMTP password is stored; the sender `saas@odootec.com` is the registered Workspace sender also
used by the Store. If the egress IP changes, update the relay's allowed IPs in Google Admin.

- Alerts are grouped by `alertname` and `namespace`, sent after 30 s, and repeated every 12 h while
  firing; resolved notices are sent too.
- `Watchdog`, `InfoInhibitor` and `severity=info|none` go to a `null` receiver. Critical inhibits the
  matching warning.
- Capacity alerts (`alerts.yaml`, PrometheusRule `hmlab-capacity`, apply with `kubectl apply -f`):
  `HMLABVolumeUsageHigh` (volume 80–90 % full, warning), `HMLABVolumeAlmostFull` (> 90 %, critical),
  `HMLABPostgresMemoryHigh` (80–90 % of the PostgreSQL memory limit, warning),
  `HMLABPostgresMemoryCritical` (> 90 %, critical) and `HMLABPostgresOOMKilled` (critical). Volumes
  only mounted during builds (`*-build-backups`) report no usage and are not covered.
- Proxmox CPU temperature (`alerts.yaml`, group `hmlab-proxmox-thermal`): `HMLABProxmoxCPUHot`, see
  [Proxmox CPU temperature](#proxmox-cpu-temperature).
- Proxmox NVMe and ZFS health (`alerts.yaml`, group `hmlab-proxmox-disks`), see
  [Proxmox NVMe and ZFS alerts](#proxmox-nvme-and-zfs-alerts).
- Proxmox cluster quorum, replication, backups and the RustFS mirror (`alerts.yaml`, group
  `hmlab-proxmox-cluster`), see [Proxmox cluster, replication and backup alerts](#proxmox-cluster-replication-and-backup-alerts).
- `KubeJobFailed` is the HMLAB version in `alerts.yaml` (group `hmlab-jobs`); the chart's own rule is
  disabled in `values.yaml` (`defaultRules.disabled`). It leaves out portal build steps
  `build-<id>-copy|check|backup|refresh|upgrade`: the portal keeps the serving environment unchanged or
  rolls it back and the build card names the cause. It also leaves out Odoo upgrade requests
  (`odoo-upgrade/up-<time>-<random>`): the Upgrade tab shows the error for the 7 days the Job is kept, and a
  failed request never changes a database. Failed build `-restore` Jobs (recovery required),
  off-site backup Jobs and all other Jobs still alert. Apply `alerts.yaml` before the Helm upgrade so
  there is no gap.
- `KubeContainerWaiting` is replaced the same way (group `hmlab-jobs`, chart rule disabled). It leaves
  out pods of those build steps: a step that fails in its first init container (for example a syntax
  error in the pushed module) keeps its Odoo containers "waiting: PodInitializing" in a finished pod
  for the 7 days its Job is kept. Running build pods cannot wait an hour (`activeDeadlineSeconds`), so
  nothing real is hidden. Build `-restore` pods and all other pods still alert.
- Silences and notification state live in an `emptyDir` and are lost if the pod restarts.
- To silence an alert, port-forward `svc/hmlab-monitor-kube-prometh-alertmanager 9093` and use the UI,
  or add a silence through Grafana's Alertmanager datasource.
- The e-mail layout is `alertmanager.templateFiles.hmlab-email.tmpl` (Cairo times, scrape labels hidden,
  one "How to fix" link). Preview before deploying: copy the template and a JSON alert payload into
  `/alertmanager/` in the pod and run `amtool template render --template.glob=... --template.data=...
  --template.text='{{ template "hmlab.email.html" . }}'`.
- A test notification: post an alert to `/api/v2/alerts` through the API server proxy
  (`kubectl get --raw` is read-only; use `kubectl port-forward` and `curl -XPOST`).

## Proxmox CPU temperature

`hmlab-proxmox-exporter` on the three Proxmox hosts (`proxmox/`, ScrapeConfig `proxmox-hosts`, job
`hmlab-proxmox`) exports the CPU package temperatures (`node_hwmon_temp_celsius`, `chip`
`platform_coretemp_N`, `sensor="temp1"`). They show on the Portal under Infrastructure Monitoring → Proxmox.
`HMLABProxmoxCPUHot` e-mails `hmr@odootec.com`:

| Severity | Condition | Limits reported by the CPUs |
|---|---|---|
| warning | a package at or above 80 °C for 10 minutes | `hmlab2`: high 85 °C, critical 95 °C |
| critical | a package at or above 92 °C for 2 minutes (inhibits the warning) | `hmlab`: high and critical 100 °C |

Baseline (November 16–23, 2026): `hmlab2` packages median 66 °C and 71 °C at about 3 % CPU, with
one-minute boost spikes up to 94 °C; `hmlab` about 40 °C. Replaying that week fired neither alert. An
unreachable exporter raises the chart's `TargetDown` alert for job `hmlab-proxmox`.

If it fires:
1. Open the Proxmox page: check that no fan reads 0 RPM and whether the load explains the heat.
2. Check the room temperature and that the vents are not blocked.
3. Critical: reduce load on that host (CI runners, heavy VMs). The CPU slows itself down at 95 °C
   rather than failing, but sustained heat means the cooling needs attention.
4. Plan a maintenance window (on `hmlab2` it stops the control plane, `k8s-w02` and RustFS): clean the
   heatsinks, fans and front intake, set the BIOS fan mode to increased cooling, and repaste if cleaning
   does not help.

## Proxmox NVMe and ZFS alerts

Group `hmlab-proxmox-disks` in `alerts.yaml` e-mails `hmr@odootec.com` from the disk-health metrics
(next section). The Proxmox page shows the same firing alerts in a banner above the cards.

![Disk alerts banner on the Proxmox page](../../../../docs/guides/images/admin/proxmox-disk-alerts.jpg)

| Alert | Severity | Fires when |
|---|---|---|
| `HMLABZpoolNotOnline` | critical | a pool is DEGRADED, FAULTED, UNAVAIL, SUSPENDED, OFFLINE or REMOVED for 2 minutes |
| `HMLABZpoolDataErrors` | critical | `zpool status` reports permanent data errors |
| `HMLABZpoolDeviceErrors` | warning | any read, write or checksum error on a pool device, or scrub errors (5 minutes) |
| `HMLABZpoolScrubOverdue` | warning | no finished scrub for 40 days (or never, for a pool older than 40 days) |
| `HMLABNvmeFailing` | critical | SMART failed, a critical-warning bit is set, or spare is at its threshold |
| `HMLABNvmeSpareDropped` | warning | a drive's available spare is lower than its highest value in the last 24 hours |
| `HMLABNvmeMediaErrorsRising` | warning | a drive's media error count is higher than its lowest value in the last 24 hours |
| `HMLABNvmeHot` | warning / critical | Composite temperature at the drive's warning limit for 10 minutes / critical limit for 2 |
| `HMLABDiskHealthStale` | warning | the readings are over 30 minutes old, or a drive or pool could not be read |

Spare and media-error alerts compare each drive (by serial) with itself, so the 980 PROs' existing
baseline (spare 52-88 %, 18 and 76 media errors) does not alert; a further drop or new error does, and the
alert resolves after 24 hours without another change. Alertmanager repeats a firing alert every 12 hours.
A critical alert inhibits the warning with the same name.

If one fires:
1. `ssh root@<host> zpool status -v` and `smartctl -H -A /dev/nvmeXn1`; the Proxmox page shows the same.
2. DEGRADED mirror: the pool still works on the other drive. Replace the failed drive soon (autoreplace is
   off, no hot spare): `zpool replace <pool> <old-id> /dev/disk/by-id/<new-id>`, then watch the resilver.
3. Errors on a drive: after fixing the cause (cable, seating, firmware), `zpool clear <pool>` and run a scrub.
4. Spare or media errors rising: plan a replacement of that drive; check its mirror partner first.

Apply after review: `kubectl apply -f providers/hmlab/manifests/monitoring/alerts.yaml` (validate first with
`--dry-run=server`). Both hosts run the disk-health timer. hmlab's `replica` pool is on a SATA SSD, whose
SMART data the collector does not read (NVMe only); its pool state and errors are covered.

## Proxmox NVMe temperatures and health

The Portal page Infrastructure → Proxmox shows, per host:

- **Current NVMe temperatures**: one gauge per drive (Composite sensor), with the warning (`High`) and
  `Critical` limits the drive reports. **NVMe temperatures** charts them over time with the same hover
  crosshair as the other charts. Source: `node_hwmon_temp_celsius{chip=~"nvme_.+",sensor="temp1"}`,
  already exported by `--collector.hwmon`; values are rounded to whole degrees like `smartctl`.
- **NVMe drive health**: SMART self-assessment, critical warning, available spare against its threshold,
  wear (percentage used), media and integrity errors, error log entries, unsafe shutdowns, power-on time,
  data written and read, firmware and serial.
- **ZFS pool health**: state, layout and redundancy, used space, read/write/checksum errors, data errors
  and last scrub.

Each drive and pool shows **Healthy**, **Warning** or **Failing** with an icon and the reasons
(`proxmox-monitor.mjs`, `diskHealth`):

| Status | Drive | Pool |
|---|---|---|
| Failing | SMART check failed; any critical-warning bit; spare at or below threshold; endurance used up; temperature at the critical limit | FAULTED, UNAVAIL or SUSPENDED; permanent data errors |
| Warning | media errors; spare at or below halfway between threshold and 100 %; 80 % wear; temperature at the warning limit; Samsung 980 PRO firmware `3B2QGXA7` | not ONLINE; device or scrub errors; no redundancy; no scrub for 40 days |

SMART and ZFS data come from `proxmox/disk-health-textfile.py`. A root systemd timer
(`hmlab-disk-health.timer`, every 5 minutes) runs it, and it only reads: `smartctl -j -H -A -i` per
NVMe namespace and `zpool status -j`. It never starts a self-test, scrub or trim. It writes
`/var/lib/hmlab-proxmox-exporter/disk-health.prom`, which node_exporter (user `nobody`) reads with
`--collector.textfile`. Metrics are `hmlab_nvme_*`, `hmlab_zpool_*` and
`hmlab_disk_health_collected_timestamp_seconds`; the page flags readings older than 15 minutes.

Install or update on a host (owner approval; it restarts the exporter, a 30 s scrape gap). The hosts are
`hmlab2` (hostname `hmpve`, 10.0.0.70), `hmlab3` (10.0.0.90) and the Mini PC `hmlab` (10.0.0.50);
`install-exporter.sh` checks the hostname matches the address:

```bash
scp -r providers/hmlab/manifests/monitoring/proxmox root@10.0.0.70:/root/hmlab-proxmox
ssh root@10.0.0.70 'sh /root/hmlab-proxmox/install-exporter.sh && cat /var/lib/hmlab-proxmox-exporter/disk-health.prom | head'
```

A new host also needs its target in `proxmox/scrape.yaml` (`kubectl apply -f`).

Read-only check by hand: `smartctl -H -A /dev/nvmeXn1`, `nvme list`, `zpool status -v`.

![Current NVMe temperatures and ZFS pool health](../../../../docs/guides/images/admin/proxmox-nvme-current.jpg)
![NVMe drive health](../../../../docs/guides/images/admin/proxmox-nvme-health.jpg)

## Proxmox cluster, replication and backups

Since 2026-12-02 the two HP Z6 G4 hosts form the Proxmox cluster `hmlab`: `hmlab2` (the Gold, node
`hmpve`) and `hmlab3` (the Platinum). The Mini PC `hmlab` runs only the QDevice (corosync-qnetd), the third
vote. The Portal page Infrastructure → Proxmox shows, above the per-host charts and whichever host is
picked:

- **Cluster**: quorate or not, votes present / expected / needed, the QDevice vote, each node online, and
  which VMs run on each node.
- **Replication**: each Proxmox storage replication job (every 15 minutes to `hmlab3`): last completed copy,
  how long it took, next run, failures and the last error.
- **Backups**: the nightly vzdump job to the backup server (`pbs-hmlab3`, 21:30), the last run per node and
  the newest backup of each VM with its size, how many are kept and the verify result.
- **Backup server**: per host, the PBS datastores (`backup-hdd` on `hmlab3`, `backup-copy` on `hmlab2`) and
  their sync, verify, prune and garbage collection jobs with the last run.
- **RustFS mirror**: the nightly copy of the RustFS buckets to `hmlab3:/hdd-bulk/rustfs-copy` (05:00);
  the newest `@nightly-` ZFS snapshot is the last successful copy, since `rustfs-copy.sh` takes it only
  after the copy succeeds.
- **Storage**: every active Proxmox storage with used and total space.

Source: `proxmox/cluster-health-textfile.py`, run by `hmlab-cluster-health.timer` every 2 minutes as root.
It only reads: `pvesh get` (cluster status, guests, replication, backup jobs and tasks, storage and the PBS
backup list), `corosync-quorumtool -s`, `proxmox-backup-manager ... list`, the PBS task archive
(`/var/log/proxmox-backup/tasks/archive`), `zfs list` and `systemctl show`. It writes
`/var/lib/hmlab-proxmox-exporter/cluster-health.prom` (metrics `hmlab_cluster_*`, `hmlab_guest_*`,
`hmlab_replication_*`, `hmlab_backup_*`, `hmlab_storage_*`, `hmlab_pbs_*`, `hmlab_rustfs_mirror_*`).
Each part reports `hmlab_cluster_health_collect_success{part=...}`; a host without PBS or the mirror writes
fewer metrics. Replication jobs use the label `id`, because Prometheus keeps `job` for the scrape job.
`install-exporter.sh` installs it with the disk health timer.

### Proxmox cluster, replication and backup alerts

Group `hmlab-proxmox-cluster` in `alerts.yaml` e-mails `hmr@odootec.com`; the Proxmox page shows them in
the alert banner whichever host is picked.

| Alert | Severity | Fires when |
|---|---|---|
| `HMLABClusterNotQuorate` | critical | a node reports no quorum for 2 minutes |
| `HMLABClusterNodeOffline` | critical | a node is out of the membership for 3 minutes |
| `HMLABQdeviceNoVote` | warning | the QDevice gives no vote for 10 minutes |
| `HMLABReplicationFailing` | warning | a replication job failed twice in a row (5 minutes) |
| `HMLABReplicationStale` | warning | a job's last completed copy is over an hour old and it is not running (15 minutes) |
| `HMLABBackupFailed` | warning | the newest vzdump run on a node did not end OK |
| `HMLABBackupStale` | warning | a VM's newest backup is over 26 hours old (30 minutes) |
| `HMLABBackupVerifyFailed` | critical | a VM's newest backup failed PBS verification |
| `HMLABPbsJobFailed` | warning | a PBS sync, verify, prune or GC run in the last 8 days failed |
| `HMLABPbsSyncStale` | warning | no PBS pull sync finished on a host for 26 hours |
| `HMLABRustfsMirrorStale` | warning | no successful RustFS mirror for 26 hours |
| `HMLABRustfsMirrorFailed` | warning | the last `hmlab-rustfs-copy.service` run failed |
| `HMLABStorageAlmostFull` | warning | a Proxmox storage is over 85% full for 30 minutes |
| `HMLABClusterHealthStale` | warning | the readings are over 30 minutes old, or a part could not be read |

If one fires:
1. Quorum or a node: `pvecm status` on a Z6 host; the QDevice: `systemctl status corosync-qnetd` on the
   Mini PC and `corosync-qdevice-tool -s` on the Z6 hosts.
2. Replication: `pvesr status` on the source node and the job log in the web UI (Datacenter → Replication).
3. Backups: the task log in the web UI (Datacenter → Backup) and the PBS web UI on port 8007 of that host.
4. RustFS mirror: `journalctl -u hmlab-rustfs-copy` on `hmlab3`.
