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
