#!/usr/bin/env python3
"""Render a submission-only Postfix relay for the isolated ERPUnity K3s lab."""
import argparse
import ipaddress
import json
import re

NAMESPACE = "erpunity-mail"
LABELS = {"app": "erpunity-postfix"}
RELAY_IP = "172.31.250.1"
RELAY_PORT = 1587
SMTP_PORT = 2525


def resource(kind, name, spec=None, *, api_version="v1", data=None):
    metadata = {"name": name}
    if kind != "Namespace":
        metadata["namespace"] = NAMESPACE
    result = {"apiVersion": api_version, "kind": kind, "metadata": metadata}
    if spec is not None:
        result["spec"] = spec
    if data is not None:
        result["data"] = data
    return result


def hostname(value):
    if len(value) > 253 or "." not in value or any(
        not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in value.split(".")
    ):
        raise argparse.ArgumentTypeError("Use the authenticated provider's DNS hostname.")
    try:
        ipaddress.ip_address(value)
    except ValueError:
        return value
    raise argparse.ArgumentTypeError("Use the hostname on the provider's TLS certificate.")


def sender(value):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]{0,62}@[a-z0-9.-]+", value):
        raise argparse.ArgumentTypeError("Use the provider-verified sender email address.")
    name, domain = value.split("@")
    hostname(domain)
    return name + "@" + domain


def manifest(upstream, address, enabled=False):
    upstream = hostname(upstream)
    address = sender(address)
    main = f"""
compatibility_level = 3.10
myhostname = postfix.erpunity-mail.svc.cluster.local
mydestination =
inet_interfaces = all
inet_protocols = ipv4
mynetworks = 127.0.0.0/8, 10.231.1.0/24
smtpd_relay_restrictions = permit_mynetworks, reject
smtpd_sender_restrictions = check_sender_access regexp:/relay/senders
smtpd_tls_security_level = encrypt
smtpd_tls_cert_file = /tls/tls.crt
smtpd_tls_key_file = /tls/tls.key
smtpd_tls_mandatory_protocols = >=TLSv1.2
smtp_host_lookup = native
relayhost = [{upstream}]:{RELAY_PORT}
smtp_tls_security_level = secure
smtp_tls_secure_cert_match = nexthop
smtp_tls_CAfile = /etc/ssl/certs/ca-certificates.crt
smtp_tls_mandatory_protocols = >=TLSv1.2
smtp_sasl_auth_enable = yes
smtp_sasl_password_maps = texthash:/upstream/sasl_passwd
smtp_sasl_security_options = noanonymous,noplaintext
smtp_sasl_tls_security_options = noanonymous
disable_vrfy_command = yes
message_size_limit = 1048576
smtpd_recipient_limit = 2
maximal_queue_lifetime = 4h
maillog_file = /dev/stdout
""".strip() + "\n"
    sources = [{"namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": "demos-consultant"}},
                "podSelector": {"matchLabels": {"app": "demos-api-https"}}}]
    ports = [{"protocol": "TCP", "port": SMTP_PORT}]
    policy = resource("NetworkPolicy", "postfix-submit-and-relay", {
        "podSelector": {"matchLabels": LABELS}, "policyTypes": ["Ingress", "Egress"],
        "ingress": [{"from": sources, "ports": ports}],
        "egress": [{"to": [{"ipBlock": {"cidr": RELAY_IP + "/32"}}],
                    "ports": [{"protocol": "TCP", "port": RELAY_PORT}]}],
    }, api_version="networking.k8s.io/v1")
    deployment = resource("Deployment", "postfix", {
        "replicas": int(enabled), "strategy": {"type": "Recreate"},
        "selector": {"matchLabels": LABELS},
        "template": {"metadata": {"labels": LABELS}, "spec": {
            "automountServiceAccountToken": False,
            "nodeSelector": {"kubernetes.io/hostname": "hmlab-dotnet-w01"},
            "hostAliases": [{"ip": RELAY_IP, "hostnames": [upstream]}],
            "securityContext": {"seccompProfile": {"type": "RuntimeDefault"}},
            "containers": [{
                "name": "postfix", "image": "localhost/erpunity-postfix:relay-v1", "imagePullPolicy": "Never",
                "ports": [{"name": "smtp", "containerPort": SMTP_PORT}],
                "readinessProbe": {"tcpSocket": {"port": "smtp"}},
                "securityContext": {"allowPrivilegeEscalation": False, "capabilities": {
                    "drop": ["ALL"], "add": ["CHOWN", "DAC_OVERRIDE", "FOWNER", "SETGID", "SETUID", "KILL"],
                }},
                "resources": {"requests": {"cpu": "30m", "memory": "48Mi"},
                              "limits": {"cpu": "500m", "memory": "128Mi"}},
                "volumeMounts": [{"name": "config", "mountPath": "/relay", "readOnly": True},
                                 {"name": "tls", "mountPath": "/tls", "readOnly": True},
                                 {"name": "upstream", "mountPath": "/upstream", "readOnly": True},
                                 {"name": "queue", "mountPath": "/var/spool/postfix"}],
            }],
            "volumes": [{"name": "config", "configMap": {"name": "postfix-config"}},
                        {"name": "tls", "secret": {"secretName": "postfix-smtp-tls", "defaultMode": 256}},
                        {"name": "upstream", "secret": {"secretName": "postfix-upstream", "defaultMode": 256}},
                        {"name": "queue", "persistentVolumeClaim": {"claimName": "postfix-queue"}}],
        }},
    }, api_version="apps/v1")
    return {"apiVersion": "v1", "kind": "List", "items": [
        resource("Namespace", NAMESPACE),
        resource("PersistentVolumeClaim", "postfix-queue", {
            "accessModes": ["ReadWriteOnce"], "storageClassName": "local-path",
            "resources": {"requests": {"storage": "1Gi"}},
        }),
        resource("ConfigMap", "postfix-config", data={
            "main.cf": main, "senders": f"/^{re.escape(address)}$/ OK\n/.*/ REJECT Use the verified ERPUnity sender.\n",
        }),
        resource("Service", "postfix", {"type": "ClusterIP", "selector": LABELS, "ports": [
            {"name": "smtp", "port": SMTP_PORT, "targetPort": "smtp"},
        ]}),
        policy, deployment,
    ]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", required=True, type=hostname)
    parser.add_argument("--sender", required=True, type=sender)
    parser.add_argument("--enable", action="store_true", help="start only after the dedicated upstream and TLS Secrets are provisioned")
    args = parser.parse_args()
    print(json.dumps(manifest(args.upstream, args.sender, args.enable), indent=2))
