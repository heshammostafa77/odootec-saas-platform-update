"""Render an HTTPS preview alongside the isolated consultant loopback pilot."""
import argparse
import json

NAMESPACE = "demos-consultant"
LAB = "demos-lab.erpunity.com"
PORTAL_DOMAIN = "portal.demos.dev.erpunity.com"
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


def app(name, image, uid, ports, variables, domain, command=None, tls_secret=None):
    labels = {"app": name}
    if name == API:
        labels["pilot-client"] = "dotnet"
    container = {
        "name": "app", "image": image, "imagePullPolicy": "Never",
        "ports": [{"containerPort": port} for port in ports],
        "env": [env("CONSULTANT_PUBLIC_HOST", domain), *variables],
        "securityContext": {
            "allowPrivilegeEscalation": False, "readOnlyRootFilesystem": True,
            "capabilities": {"drop": ["ALL"]},
        },
        "readinessProbe": {
            "httpGet": {"path": "/edge-healthz" if tls_secret else "/healthz", "port": ports[0],
                        "scheme": "HTTPS" if tls_secret else "HTTP"},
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
    if tls_secret:
        container["volumeMounts"] = [{"name": "cert", "mountPath": "/tls", "readOnly": True}]
        pod["volumes"] = [{"name": "cert", "secret": {"secretName": tls_secret}}]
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


def objects(domain=LAB, node_port=False):
    requested = domain == PORTAL_DOMAIN
    dotnet = DOTNET.replace("consultant-https-v1", "consultant-portal-v1") if requested else DOTNET
    next_image = NEXT.replace("consultant-https-v1", "consultant-portal-v1") if requested else NEXT
    tls_secret = "consultant-portal-tls" if requested else "consultant-lab-tls"
    dns = {"to": [{
        "namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": "kube-system"}},
        "podSelector": {"matchLabels": {"k8s-app": "kube-dns"}},
    }], "ports": [{"protocol": protocol, "port": 53} for protocol in ("UDP", "TCP")]}
    api_url = env("API_INTERNAL_URL", "http://" + API + ":8080")
    items = [
        *app(API, dotnet, 1654, [8080], [
            env("DEMOS_PILOT_CLUSTER", "1"), env("DEMOS_PILOT_CONSULTANT", "1"),
            reference("DemosEngine__Template", "configMapKeyRef", "fixed-odoo-template", "template"),
            reference("DemosConsultant__PasswordA", "secretKeyRef", "consultant-runtime", "consultant-a-password"),
            reference("DemosConsultant__PasswordB", "secretKeyRef", "consultant-runtime", "consultant-b-password"),
            reference("ConnectionStrings__Demos", "secretKeyRef", "consultant-runtime", "database-connection"),
        ], domain, ["dotnet", "/pilot/Demos.Pilot.dll"]),
        *app(PORTAL, next_image, 1001, [3000], [
            api_url, env("HOSTNAME", "0.0.0.0"), env("PORT", "3000"), env("NEXT_TELEMETRY_DISABLED", "1"),
        ], domain),
        *app(GATEWAY, next_image, 1001, [18569, 18570], [api_url, env("GATEWAY_BIND", "0.0.0.0")],
             domain, ["node", "/app/gateway.mjs"]),
        *app(EDGE, next_image, 1001, [8443], [], domain, ["node", "/app/edge.mjs"], tls_secret=tls_secret),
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
    if node_port:
        edge = next(item for item in items if item["kind"] == "Service" and item["metadata"]["name"] == EDGE)
        edge["spec"].update({"type": "NodePort", "externalTrafficPolicy": "Local"})
        edge["spec"]["ports"][0]["nodePort"] = 31443
        items.append(policy("https-edge-hmlab2-ingress", EDGE, "ingress", {
            "from": [{"ipBlock": {"cidr": "172.31.250.1/32"}}],
            "ports": [{"port": 8443, "protocol": "TCP"}],
        }))
    return items


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hostname", choices=(LAB, PORTAL_DOMAIN), default=LAB)
    parser.add_argument("--node-port", action="store_true", help="allow only the hmlab2 private bridge relay")
    args = parser.parse_args()
    print(json.dumps({"apiVersion": "v1", "kind": "List", "items": objects(args.hostname, args.node_port)}, indent=2))
