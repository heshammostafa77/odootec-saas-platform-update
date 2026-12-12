"""Render an HTTPS preview alongside the isolated consultant loopback pilot."""
import json

NAMESPACE = "demos-consultant"
DOMAIN = "demos-lab.erpunity.com"
DOTNET = "localhost/demos-pilot-dotnet:consultant-https-v1"
NEXT = "localhost/demos-pilot-next:consultant-https-v1"
API = "demos-api-https"
PORTAL = "demos-consultant-https"
GATEWAY = "demos-gateway-https"
EDGE = "demos-edge-https"


def resource(kind, name, spec):
    return {
        "apiVersion": {"Deployment": "apps/v1", "NetworkPolicy": "networking.k8s.io/v1"}.get(kind, "v1"),
        "kind": kind, "metadata": {"name": name, "namespace": NAMESPACE}, "spec": spec,
    }


def env(name, value):
    return {"name": name, "value": value}


def reference(name, kind, resource_name, key):
    return {"name": name, "valueFrom": {kind: {"name": resource_name, "key": key}}}


def app(name, image, uid, ports, variables, command=None, tls=False):
    labels = {"app": name}
    if name == API:
        labels["pilot-client"] = "dotnet"
    container = {
        "name": "app", "image": image, "imagePullPolicy": "Never",
        "ports": [{"containerPort": port} for port in ports],
        "env": [env("CONSULTANT_PUBLIC_HOST", DOMAIN), *variables],
        "securityContext": {
            "allowPrivilegeEscalation": False, "readOnlyRootFilesystem": True,
            "capabilities": {"drop": ["ALL"]},
        },
        "readinessProbe": {
            "httpGet": {"path": "/edge-healthz" if tls else "/healthz", "port": ports[0],
                        "scheme": "HTTPS" if tls else "HTTP"},
            "periodSeconds": 3,
        },
        "resources": {"requests": {"cpu": "50m", "memory": "64Mi"},
                      "limits": {"cpu": "500m", "memory": "384Mi"}},
    }
    pod = {
        "nodeSelector": {"kubernetes.io/hostname": "hmlab-dotnet-w01"},
        "automountServiceAccountToken": False,
        "securityContext": {"runAsNonRoot": True, "runAsUser": uid, "seccompProfile": {"type": "RuntimeDefault"}},
        "containers": [container],
    }
    if command:
        container["command"] = command
    if tls:
        container["volumeMounts"] = [{"name": "cert", "mountPath": "/tls", "readOnly": True}]
        pod["volumes"] = [{"name": "cert", "secret": {"secretName": "consultant-lab-tls"}}]
    return [
        resource("Service", name, {"selector": {"app": name},
            "ports": [{"name": f"tcp-{port}", "port": port} for port in ports]}),
        resource("Deployment", name, {"replicas": 1, "minReadySeconds": 3,
            "selector": {"matchLabels": {"app": name}}, "template": {"metadata": {"labels": labels}, "spec": pod}}),
    ]


def policy(name, target, direction, *rules):
    return resource("NetworkPolicy", name, {"podSelector": {"matchLabels": {"app": target}},
        "policyTypes": [direction.title()], direction: list(rules)})


def allow(peer_field, peers, *ports):
    return {peer_field: [{"podSelector": {"matchLabels": {"app": peer}}} for peer in peers],
            "ports": [{"port": port, "protocol": "TCP"} for port in ports]}


def objects():
    dns = {"to": [{
        "namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": "kube-system"}},
        "podSelector": {"matchLabels": {"k8s-app": "kube-dns"}},
    }], "ports": [{"protocol": protocol, "port": 53} for protocol in ("UDP", "TCP")]}
    api_url = env("API_INTERNAL_URL", "http://" + API + ":8080")
    return [
        *app(API, DOTNET, 1654, [8080], [
            env("DEMOS_PILOT_CLUSTER", "1"), env("DEMOS_PILOT_CONSULTANT", "1"),
            reference("DemosEngine__Template", "configMapKeyRef", "fixed-odoo-template", "template"),
            reference("DemosConsultant__PasswordA", "secretKeyRef", "consultant-runtime", "consultant-a-password"),
            reference("DemosConsultant__PasswordB", "secretKeyRef", "consultant-runtime", "consultant-b-password"),
            reference("ConnectionStrings__Demos", "secretKeyRef", "consultant-runtime", "database-connection"),
        ], ["dotnet", "/pilot/Demos.Pilot.dll"]),
        *app(PORTAL, NEXT, 1001, [3000], [
            api_url, env("HOSTNAME", "0.0.0.0"), env("PORT", "3000"), env("NEXT_TELEMETRY_DISABLED", "1"),
        ]),
        *app(GATEWAY, NEXT, 1001, [18569, 18570], [api_url, env("GATEWAY_BIND", "0.0.0.0")],
             ["node", "/app/gateway.mjs"]),
        *app(EDGE, NEXT, 1001, [8443], [], ["node", "/app/edge.mjs"], tls=True),
        policy("https-api-ingress", API, "ingress", allow("from", [PORTAL, GATEWAY], 8080)),
        policy("https-portal-ingress", PORTAL, "ingress", allow("from", [EDGE], 3000)),
        policy("https-portal-egress", PORTAL, "egress", allow("to", [API], 8080), dns),
        policy("https-gateway-ingress", GATEWAY, "ingress", allow("from", [EDGE], 18569, 18570)),
        policy("https-gateway-egress", GATEWAY, "egress",
               allow("to", [API], 8080), allow("to", ["odoo-a", "odoo-b"], 8069), dns),
        policy("https-odoo-a-ingress", "odoo-a", "ingress", allow("from", [GATEWAY], 8069)),
        policy("https-odoo-b-ingress", "odoo-b", "ingress", allow("from", [GATEWAY], 8069)),
        policy("https-edge-egress", EDGE, "egress", allow("to", [PORTAL], 3000),
               allow("to", [GATEWAY], 18569, 18570), dns),
    ]


if __name__ == "__main__":
    print(json.dumps({"apiVersion": "v1", "kind": "List", "items": objects()}, indent=2))
