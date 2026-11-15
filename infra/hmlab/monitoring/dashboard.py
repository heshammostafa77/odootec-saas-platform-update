"""Print the Grafana sidecar ConfigMap for the Odoo instance dashboard."""
import json
import sys

SOURCE = {"type": "prometheus", "uid": "prometheus"}
ODOO = 'namespace="hmlab-projects",pod=~"${environment:regex}-odoo-.+",container="odoo"'
POSTGRES = 'namespace="hmlab-projects",pod=~"${environment:regex}-db-[0-9]+",container="postgres"'
POD_IO = 'namespace="hmlab-projects",pod=~"${environment:regex}-(odoo-.+|db-[0-9]+)",container=""'
PVC = 'namespace="hmlab-projects",persistentvolumeclaim=~"${environment:regex}-db-[0-9]+"'
HTTP = 'envoy_cluster_name=~"httproute/hmlab-projects/${environment:regex}-odoo/rule/.+"'
panels = []
y = 0


def row(title):
    global y
    panels.append({"id": len(panels) + 1, "title": title, "type": "row",
                   "collapsed": False, "gridPos": {"x": 0, "y": y, "w": 24, "h": 1}})
    y += 1


def panel(title, unit, queries, x=0, width=12, kind="timeseries", description=""):
    panels.append({
        "id": len(panels) + 1, "title": title, "description": description, "type": kind,
        "datasource": SOURCE, "gridPos": {"x": x, "y": y, "w": width, "h": 8},
        "fieldConfig": {"defaults": {"unit": unit}, "overrides": []},
        "targets": [{"refId": chr(65 + i), "datasource": SOURCE, "expr": query,
                     "legendFormat": legend, "instant": kind == "stat", "range": kind != "stat"}
                    for i, (legend, query) in enumerate(queries)]
    })


row("System")
panel("Memory working set", "bytes", [(name, f"sum(container_memory_working_set_bytes{{{selector}}})")
      for name, selector in [("Odoo", ODOO), ("PostgreSQL", POSTGRES)]])
panel("CPU usage", "cores", [(name, f"sum(rate(container_cpu_usage_seconds_total{{{selector}}}[$__rate_interval]))")
      for name, selector in [("Odoo", ODOO), ("PostgreSQL", POSTGRES)]], x=12)
y += 8
panel("Pod disk operations", "iops", [(label, f"sum(rate(container_fs_{metric}_total{{{POD_IO}}}[$__rate_interval]))")
      for label, metric in [("Read", "reads"), ("Write", "writes")]],
      description="Combined Odoo and PostgreSQL pod I/O reported by kubelet.")
panel("Pod disk throughput", "Bps", [(label, f"sum(rate(container_fs_{metric}_bytes_total{{{POD_IO}}}[$__rate_interval]))")
      for label, metric in [("Read", "reads"), ("Write", "writes")]], x=12)
y += 8
row("Storage")
panel("Odoo database size", "bytes", [("Database", 'max(cnpg_pg_database_size_bytes{namespace="hmlab-projects",cnpg_cluster="${environment}-db",datname="odoo"})')],
      description="Includes PostgreSQL-backed attachments.")
panel("PostgreSQL volume usage", "bytes", [("Used", f"sum(kubelet_volume_stats_used_bytes{{{PVC}}})"),
      ("Capacity", f"sum(kubelet_volume_stats_capacity_bytes{{{PVC}}})")], x=12)
y += 8
panel("Filestore", "bytes", [("PostgreSQL attachments",
      'max(cnpg_odoo_filestore_database_bytes{namespace="hmlab-projects",cnpg_cluster="${environment}-db"})')],
      description="Attachment payloads stored in PostgreSQL. Collection starts when monitoring is enabled.")
y += 8
row("HTTP")
panel("Request rate by response class", "reqps", [("{{envoy_response_code_class}}xx",
      f"sum by (envoy_response_code_class) (rate(envoy_cluster_upstream_rq_xx{{{HTTP}}}[$__rate_interval]))")],
      description="Envoy upstream responses. This excludes requests rejected before routing.")
panel("Active upstream requests", "short", [("Active", f"sum(envoy_cluster_upstream_rq_active{{{HTTP}}})")], x=12)
y += 8
panel("Average upstream response time", "ms", [("Mean",
      f"sum(rate(envoy_cluster_upstream_rq_time_sum{{{HTTP}}}[$__rate_interval])) / sum(rate(envoy_cluster_upstream_rq_time_count{{{HTTP}}}[$__rate_interval]))")])
panel("Successful upstream responses", "short", [("2xx",
      f'sum(increase(envoy_cluster_upstream_rq_xx{{{HTTP},envoy_response_code_class="2"}}[$__range]))')], x=12, kind="stat")

y += 8
EVENTS = 'environment="${environment}"'


def event_count(metric, window):
    return f"sum(increase(hmlab_odoo_{metric}_total{{{EVENTS}}}[{window}]))"


row("Mail")
panel("Incoming mail events per day", "short", [
    ("Routed", event_count("mail_routed", "1d")),
    ("Rejected with bounce", event_count("mail_incoming_bounced", "1d")),
], description="Counts Odoo routing events. One message can match multiple aliases.")
panel("Outgoing mail events per day", "short", [
    ("Sent to SMTP", event_count("mail_sent", "1d")),
    ("Bounce notices received", event_count("mail_outgoing_bounced", "1d")),
], x=12, description="SMTP acceptance is not a delivery receipt. Counts only events reported by Odoo.")
y += 8
row("Odoo log statistics")
events = [
    ("Errors", "errors"), ("Warnings", "warnings"), ("Odoo memory limit", "odoo_memory_limit"),
    ("Serialization failures", "serialization_failures"), ("XML-RPC calls", "xmlrpc"),
    ("JSON-RPC calls", "jsonrpc"),
]
for x, title, window in [(0, "Last 24 hours", "24h"), (12, "Last 7 days", "7d")]:
    panel("Occurrences · " + title, "short", [(label, event_count(metric, window)) for label, metric in events],
          x=x, kind="stat", description="Counts observed Odoo log events since collection began.")
y += 8
for x, title, window in [(0, "Last 24 hours", "24h"), (12, "Last 7 days", "7d")]:
    panel("Slowest route groups (p95) · " + title, "s", [("{{route}}",
          f"topk(10, histogram_quantile(0.95, sum by (le, route) (increase(hmlab_odoo_request_duration_seconds_bucket{{{EVENTS}}}[{window}]))))")],
          x=x, kind="stat", description="95th-percentile Odoo application time excluding SQL, for known route groups. URL parameters and record IDs are excluded.")

dashboard = {
    "uid": "hmlab-odoo-instance", "title": "HMLAB Odoo Instance", "schemaVersion": 39,
    "tags": ["HMLAB", "Odoo"], "time": {"from": "now-6h", "to": "now"},
    "refresh": "30s", "panels": panels,
    "templating": {"list": [{
        "name": "environment", "label": "Odoo environment", "type": "query",
        "datasource": SOURCE, "refresh": 1,
        "query": 'label_values(kube_deployment_status_replicas{namespace="hmlab-projects",deployment=~".+-odoo"}, deployment)',
        "regex": "/^(.*)-odoo$/",
    }]}
}
if sys.argv[1:] == ["--portal"]:
    print(json.dumps(panels))
    sys.exit(0)
print(json.dumps({
    "apiVersion": "v1", "kind": "ConfigMap",
    "metadata": {"name": "hmlab-odoo-dashboard", "namespace": "hmlab-monitoring",
                 "labels": {"grafana_dashboard": "1"}},
    "data": {"odoo-instance.json": json.dumps(dashboard)},
}))
