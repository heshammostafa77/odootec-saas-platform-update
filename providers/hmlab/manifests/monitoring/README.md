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
- `KubeJobFailed` is the HMLAB version in `alerts.yaml` (group `hmlab-jobs`); the chart's own rule is
  disabled in `values.yaml` (`defaultRules.disabled`). It leaves out portal build steps
  `build-<id>-copy|check|backup|refresh|upgrade`: the portal keeps the serving environment unchanged or
  rolls it back and the build card names the cause. Failed build `-restore` Jobs (recovery required),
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

`hmlab-proxmox-exporter` on both Proxmox hosts (`proxmox/`, ScrapeConfig `proxmox-hosts`, job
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
