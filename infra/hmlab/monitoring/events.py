"""Generate the Alloy Helm values. Only aggregate metrics leave the collector."""
import json

config = r'''
discovery.kubernetes "odoo" {
  role = "pod"
  namespaces { names = ["hmlab-projects"] }
  selectors {
    role = "pod"
    label = "hmlab.io/project"
  }
}
discovery.relabel "odoo" {
  targets = discovery.kubernetes.odoo.targets
  rule {
    source_labels = ["__meta_kubernetes_pod_container_name"]
    regex = "odoo"
    action = "keep"
  }
  rule {
    source_labels = ["__meta_kubernetes_pod_label_hmlab_io_project"]
    target_label = "environment"
  }
}
loki.source.kubernetes "odoo" {
  targets = discovery.relabel.odoo.output
  forward_to = [loki.process.odoo.receiver]
}
loki.process "odoo" {
  forward_to = []
'''
patterns = {
    "errors": r"^\d{4}-\d\d-\d\d \S+ \d+ (?P<event>ERROR|CRITICAL) ",
    "warnings": r"^\d{4}-\d\d-\d\d \S+ \d+ (?P<event>WARNING|WARN) ",
    "serialization_failures": r"(?i)(?P<event>could not serialize access|serialization failure)",
    "odoo_memory_limit": r"(?i)(?P<event>virtual memory limit reached|memory limit exceeded)",
    "xmlrpc": r'odoo\.http\.server:.*"POST (?P<event>/xmlrpc(?:/2)?/(?:common|object|db))[ ?]',
    "jsonrpc": r'odoo\.http\.server:.*"POST (?P<event>/(?:jsonrpc|json/2/[^ ?]+))[ ?]',
    "mail_sent": r"odoo\.addons\.mail\.models\.mail_mail: (?P<event>Mail \(mail\.mail\).*successfully sent)$",
    "mail_outgoing_bounced": r"odoo\.addons\.mail\.models\.mail_thread: Routing mail .*: (?P<event>not routing bounce email)",
    "mail_incoming_bounced": r"odoo\.addons\.mail\.models\.mail_thread: Routing mail .*: (?P<event>(?:direct write to catchall|write to catchall \+ other unroutable emails), bounce)",
    "mail_routed": r"odoo\.addons\.mail\.models\.mail_thread: Routing mail .*: (?P<event>direct reply to msg|direct alias match|fallback to model)",
}
# Each counter has its own extraction key to prevent one pattern matching another counter.
for name, pattern in patterns.items():
    config += "  stage.regex { expression = " + json.dumps(pattern.replace("<event>", f"<{name}>")) + " }\n"
config += r'''
  stage.regex {
    expression = "odoo\\.http\\.server:.*\"(?:GET|POST) /(?P<route>web/dataset/(?:call_kw|call_button)|web/webclient/(?:load_menus|translations)|web/login|web/image|web/assets|xmlrpc(?:/2)?/object|jsonrpc|odoo)(?:[/?# ]).*HTTP/[0-9.]+\" [2-5][0-9]{2} [0-9]+ [0-9]+ (?P<sql_seconds>[0-9.]+) (?P<app_seconds>[0-9.]+)"
  }
  stage.label_keep { values = ["environment"] }
  stage.metrics {
'''
for name in patterns:
    config += f'''    metric.counter {{
      name = "{name}_total"
      prefix = "hmlab_odoo_"
      source = "{name}"
      action = "inc"
      max_idle_duration = "168h"
    }}
'''
config += r'''
  }
  stage.labels { values = { route = "" } }
  stage.metrics {
    metric.histogram {
      name = "request_duration_seconds"
      prefix = "hmlab_odoo_"
      source = "app_seconds"
      max_idle_duration = "168h"
      buckets = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 40, 90, 120]
    }
  }
}
'''
print(json.dumps({
    "alloy": {"enableReporting": False, "configMap": {"content": config}},
    "controller": {"type": "deployment", "replicas": 1},
    "rbac": {"create": False},
    "serviceAccount": {"name": "hmlab-odoo-events"},
    "serviceMonitor": {"enabled": True, "additionalLabels": {"release": "hmlab-monitor"}},
}))
