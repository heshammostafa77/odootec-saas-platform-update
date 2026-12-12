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
ADMIN_VERSION = "consultant-admin-v1"
ADMIN_SECRET = "erpunity-administrator"
REGISTRATION_VERSION = "consultant-registration-v1"
REGISTRATION_SECRET = "erpunity-consultant-registration"
CAPACITY_NAMESPACE = "erpunity-consultant-capacity"
CAPACITY_VERSION = "consultant-admin-controls-v2"
CAPACITY_DOTNET_VERSION = "consultant-admin-controls-v2"
PUBLIC_POOL_VERSION = "consultant-admin-controls-v2"
PUBLIC_POOL_TLS = "consultant-portal-pool-tls"
ADMIN_ODOO_SECRET = "erpunity-admin-odoo-engine"


def resource(kind, name, spec):
    return {
        "apiVersion": {"Deployment": "apps/v1", "Job": "batch/v1", "NetworkPolicy": "networking.k8s.io/v1"}.get(kind, "v1"),
        "kind": kind, "metadata": {"name": name, "namespace": NAMESPACE}, "spec": spec,
    }


def env(name, value):
    return {"name": name, "value": value}


def reference(name, kind, resource_name, key, optional=False):
    target = {"name": resource_name, "key": key}
    if optional:
        target["optional"] = True
    return {"name": name, "valueFrom": {kind: target}}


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


def administrator_migration(registration=False):
    version = REGISTRATION_VERSION if registration else ADMIN_VERSION
    container = {
        "name": "migrate", "image": f"localhost/demos-pilot-dotnet:{version}", "imagePullPolicy": "Never",
        "command": ["dotnet", "/pilot/Demos.Pilot.dll", "--migrate"],
        "env": [
            env("DEMOS_PILOT_CLUSTER", "1"), env("DEMOS_PILOT_CONSULTANT", "1"),
            reference("ConnectionStrings__Demos", "secretKeyRef", "consultant-runtime", "database-connection"),
        ],
        "securityContext": {"allowPrivilegeEscalation": False, "readOnlyRootFilesystem": True,
                            "capabilities": {"drop": ["ALL"]}},
        "resources": {"requests": {"cpu": "50m", "memory": "64Mi"},
                      "limits": {"cpu": "500m", "memory": "256Mi"}},
    }
    pod = {
        "nodeSelector": {"kubernetes.io/hostname": "hmlab-dotnet-w01"},
        "automountServiceAccountToken": False, "restartPolicy": "Never",
        "securityContext": {"runAsNonRoot": True, "runAsUser": 1654,
                            "seccompProfile": {"type": "RuntimeDefault"}},
        "containers": [container],
    }
    job = "erpunity-registration-schema-v1" if registration else "erpunity-administrator-schema-v1"
    return resource("Job", job, {
        "backoffLimit": 1, "activeDeadlineSeconds": 90,
        "template": {"metadata": {"labels": {"pilot-client": "dotnet"}}, "spec": pod},
    })


def objects(domain=LAB, node_port=False, administrator=False, registration=False):
    requested = domain == PORTAL_DOMAIN
    administrator = administrator or registration
    if administrator and not requested:
        raise ValueError("Administrator configuration requires the exact ERPUnity HTTPS profile.")
    admin_variables = [
        reference("DemosAdministrator__" + field, "secretKeyRef", ADMIN_SECRET, key, optional=True)
        for field, key in (("Enabled", "enabled"), ("Email", "email"),
                           ("PasswordHash", "password-hash"), ("AuthenticatorKey", "authenticator-key"))
    ] if administrator else []
    dotnet = DOTNET.replace("consultant-https-v1", "consultant-portal-v1") if requested else DOTNET
    next_image = NEXT.replace("consultant-https-v1", "consultant-portal-v1") if requested else NEXT
    relay_image = next_image
    registration_variables = [
        reference("DemosRegistration__" + field, "secretKeyRef", REGISTRATION_SECRET, key, optional=True)
        for field, key in (("Enabled", "enabled"), ("EmailDomain", "email-domain"), ("Smtp__Host", "smtp-host"),
                           ("Smtp__Port", "smtp-port"), ("Smtp__From", "smtp-from"),
                           ("Smtp__Username", "smtp-username"), ("Smtp__Password", "smtp-password"))
    ] if registration else []
    if administrator:
        version = REGISTRATION_VERSION if registration else ADMIN_VERSION
        dotnet = f"localhost/demos-pilot-dotnet:{version}"
        next_image = f"localhost/demos-pilot-next:{version}"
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
            *admin_variables,
            *registration_variables,
        ], domain, ["dotnet", "/pilot/Demos.Pilot.dll"]),
        *app(PORTAL, next_image, 1001, [3000], [
            api_url, env("HOSTNAME", "0.0.0.0"), env("PORT", "3000"), env("NEXT_TELEMETRY_DISABLED", "1"),
        ], domain),
        *app(GATEWAY, relay_image, 1001, [18569, 18570], [api_url, env("GATEWAY_BIND", "0.0.0.0")],
             domain, ["node", "/app/gateway.mjs"]),
        *app(EDGE, relay_image, 1001, [8443], [], domain, ["node", "/app/edge.mjs"], tls_secret=tls_secret),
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



def expiry_preview_settings():
    # Deliberately short deadlines for the disposable verification profile.
    return [env("DemosEngine__RegisteredExpiry", "1"), env("DemosEngine__ExpirySeconds", "90"),
            env("DemosEngine__GraceSeconds", "30")]


def capacity_preview(expiry=False):
    """Render the private browser services for the two-slot capacity fixture."""
    items = objects(PORTAL_DOMAIN, registration=True)
    for item in items:
        metadata = item["metadata"]
        metadata["namespace"] = CAPACITY_NAMESPACE
        name = metadata["name"]
        spec = item["spec"]
        if item["kind"] == "Deployment":
            container, = spec["template"]["spec"]["containers"]
            family = "dotnet" if name == API else "next"
            version = CAPACITY_DOTNET_VERSION if name == API else CAPACITY_VERSION
            container["image"] = f"localhost/demos-pilot-{family}:{version}"
            if name == API:
                container["env"].extend([
                    env("DemosEngine__RegisteredCapacity", "1"),
                    env("DemosEngine__ConsultantNamespace", CAPACITY_NAMESPACE),
                ])
                if expiry:
                    container["env"].extend([
                        *expiry_preview_settings(), reference("DemosEngine__AdminOdooToken", "secretKeyRef",
                                                              ADMIN_ODOO_SECRET, "token", optional=True)
                    ])
            else:
                container["env"].extend([
                    env("CONSULTANT_REGISTERED_CAPACITY", "1"),
                    env("CONSULTANT_NAMESPACE", CAPACITY_NAMESPACE),
                ])
            if name == GATEWAY:
                container["ports"].extend({"containerPort": port} for port in (18571, 18572))
        elif item["kind"] == "Service" and name == GATEWAY:
            spec["ports"].extend({"name": f"tcp-{port}", "port": port} for port in (18571, 18572))
        elif name == "https-gateway-ingress":
            spec["ingress"] = [allow("from", [EDGE], 18571, 18572)]
        elif name == "https-gateway-egress":
            spec["egress"][1] = allow("to", ["odoo-c", "odoo-d"], 8069)
        elif name == "https-edge-egress":
            spec["egress"][1] = allow("to", [GATEWAY], 18571, 18572)
        elif name in ("https-odoo-a-ingress", "https-odoo-b-ingress"):
            slot = "c" if name == "https-odoo-a-ingress" else "d"
            metadata["name"] = f"https-odoo-{slot}-ingress"
            spec["podSelector"]["matchLabels"]["app"] = f"odoo-{slot}"
    if expiry:
        for item in admin_odoo_policies():
            item["metadata"]["namespace"] = CAPACITY_NAMESPACE
            items.append(item)
    return items


def admin_odoo_policies():
    return [
        policy("admin-api-to-odoo-engine", API, "egress", allow("to", ["odoo-engine"], 8080)),
        policy("odoo-engine-from-admin-api", "odoo-engine", "ingress", allow("from", [API], 8080)),
    ]


def public_pool_settings():
    return [env("DemosEngine__RegisteredExpiry", "public-pool"),
            env("DemosEngine__ExpirySeconds", "604800"), env("DemosEngine__GraceSeconds", "172800")]


def public_pool():
    """Enable the additional hosts on the established ERPUnity HTTPS services."""
    items = objects(PORTAL_DOMAIN, node_port=True, registration=True)
    for item in items:
        name = item["metadata"]["name"]
        spec = item["spec"]
        if item["kind"] == "Deployment":
            pod = spec["template"]["spec"]
            container, = pod["containers"]
            family = "dotnet" if name == API else "next"
            container["image"] = f"localhost/demos-pilot-{family}:{PUBLIC_POOL_VERSION}"
            if name == API:
                container["env"].extend([
                    env("DemosEngine__RegisteredCapacity", "1"),
                    env("DemosRegistration__PublicSignup", "false"),
                    reference("DemosEngine__AdminOdooToken", "secretKeyRef", ADMIN_ODOO_SECRET, "token"),
                    *public_pool_settings()
                ])
            else:
                container["env"].append(env("CONSULTANT_REGISTERED_CAPACITY", "1"))
            if name == GATEWAY:
                container["ports"].extend({"containerPort": port} for port in (18571, 18572))
            if name == EDGE:
                pod["volumes"][0]["secret"]["secretName"] = PUBLIC_POOL_TLS
        elif item["kind"] == "Service" and name == GATEWAY:
            spec["ports"].extend({"name": f"tcp-{port}", "port": port} for port in (18571, 18572))
        elif name == "https-gateway-ingress":
            spec["ingress"] = [allow("from", [EDGE], 18569, 18570, 18571, 18572)]
        elif name == "https-gateway-egress":
            spec["egress"][1] = allow("to", ["odoo-a", "odoo-b", "odoo-c", "odoo-d"], 8069)
        elif name == "https-edge-egress":
            spec["egress"][1] = allow("to", [GATEWAY], 18569, 18570, 18571, 18572)
    items.extend(policy(f"https-odoo-{slot}-ingress", f"odoo-{slot}", "ingress",
                        allow("from", [GATEWAY], 8069)) for slot in ("c", "d"))
    return items + admin_odoo_policies()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hostname", choices=(LAB, PORTAL_DOMAIN), default=LAB)
    parser.add_argument("--node-port", action="store_true", help="allow only the hmlab2 private bridge relay")
    profiles = parser.add_mutually_exclusive_group()
    profiles.add_argument("--administrator", action="store_true", help="use the administrator-capable images")
    profiles.add_argument("--administrator-migration", action="store_true", help="print only the schema Job")
    profiles.add_argument("--registration", action="store_true", help="use the consultant registration images")
    profiles.add_argument("--registration-migration", action="store_true", help="print only the registration schema Job")
    profiles.add_argument("--public-pool", action="store_true", help="render the ERPUnity HTTPS services with the additional pool")
    profiles.add_argument("--capacity-preview", action="store_true", help="render private capacity fixture services")
    parser.add_argument("--expiry-preview", action="store_true", help="enable expiry on the disposable capacity preview")
    args = parser.parse_args()
    if args.public_pool:
        print(json.dumps({"apiVersion": "v1", "kind": "List", "items": public_pool()}, indent=2))
        raise SystemExit(0)
    if args.expiry_preview and not args.capacity_preview:
        parser.error("expiry requires --capacity-preview")
    if args.capacity_preview and args.node_port:
        parser.error("the capacity preview is private")
    if any((args.capacity_preview, args.administrator, args.administrator_migration, args.registration, args.registration_migration)) and args.hostname != PORTAL_DOMAIN:
        parser.error("the selected profile requires --hostname " + PORTAL_DOMAIN)
    manifest = administrator_migration(registration=args.registration_migration) if (
        args.administrator_migration or args.registration_migration
    ) else {
        "apiVersion": "v1", "kind": "List",
        "items": capacity_preview(expiry=args.expiry_preview) if args.capacity_preview else objects(
            args.hostname, args.node_port, administrator=args.administrator, registration=args.registration),
    }
    print(json.dumps(manifest, indent=2))
