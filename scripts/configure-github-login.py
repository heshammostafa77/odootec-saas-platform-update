#!/usr/bin/env python3
"""Store a separately registered OAuth login app in HMLAB; never write credentials locally.
Run interactively on the authorized laptop after creating the app on GitHub.
This only configures a Secret. Helm activation is a separate reviewed operation.
"""
import base64
import getpass
import json
import re
import subprocess
import sys


def main():
    if not sys.stdin.isatty():
        raise SystemExit("Run this command in an interactive terminal; do not put credentials in command arguments.")
    client = input("OAuth Client ID (GitHub OAuth app, not build App): ").strip()
    if not re.fullmatch(r"(?:Ov23|[a-fA-F0-9])[a-zA-Z0-9]{10,80}", client):
        raise SystemExit("Invalid OAuth client ID.")
    secret = getpass.getpass("OAuth Client secret (hidden; do not paste into chat): ").strip()
    if not re.fullmatch(r"[A-Za-z0-9_\-]{20,200}", secret):
        raise SystemExit("Invalid client secret format.")
    command = ["ssh", "-o", "ConnectTimeout=10", "k8s-cp01"]
    expected = "kubernetes-admin@kubernetes"
    context = subprocess.run(command + ["sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf config current-context"], capture_output=True, text=True, check=True).stdout.strip()
    if context != expected:
        raise SystemExit("Unexpected Kubernetes context; no credential was stored.")
    obj = {"apiVersion":"v1", "kind":"Secret", "metadata":{"name":"portal-github-login", "namespace":"hmlab-platform"}, "type":"Opaque", "data":{k:base64.b64encode(v.encode()).decode() for k,v in {"client-id":client,"client-secret":secret}.items()}}
    # server-side apply avoids a last-applied annotation containing duplicated credentials.
    result = subprocess.run(command + ["sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf apply --server-side --field-manager=hmlab-login-setup -f -"], input=json.dumps(obj), text=True, capture_output=True)
    if result.returncode:
        raise SystemExit("Secret could not be configured. No secret details are printed; check access from your terminal.")
    print("Configured hmlab-platform/portal-github-login. Tell Codex to activate this Secret reference; no deployment was changed.")


if __name__ == "__main__":
    main()
