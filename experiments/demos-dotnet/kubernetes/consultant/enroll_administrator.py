#!/usr/bin/env python3
"""Enroll the first ERPUnity Demos administrator from a trusted terminal."""
import argparse
import base64
import getpass
import hashlib
import hmac
import json
from pathlib import Path
import re
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

PILOT = Path(__file__).resolve().parents[2]
CONTEXT = "hmlab-dotnet-dev"
NAMESPACE = "demos-consultant"
SECRET = "erpunity-administrator"
DEPLOYMENT = "demos-api-https"
HOST = "portal.demos.dev.erpunity.com"
API_PORT = 26443
IMAGE = "localhost/demos-pilot-dotnet:consultant-admin-v1"
EXPECTED_KEYS = {
    "DemosAdministrator__Enabled": "enabled",
    "DemosAdministrator__Email": "email",
    "DemosAdministrator__PasswordHash": "password-hash",
    "DemosAdministrator__AuthenticatorKey": "authenticator-key",
}


def listening():
    try:
        with socket.create_connection(("127.0.0.1", API_PORT), timeout=0.3):
            return True
    except OSError:
        return False


def kubectl(*args, **options):
    return subprocess.run(
        ["kubectl", "--kubeconfig", str(Path.home() / ".kube" / f"{CONTEXT}.yaml"),
         "--context", CONTEXT, "--request-timeout=15s", *args],
        check=True, **options,
    )


def verify_target():
    nodes = json.loads(kubectl("get", "nodes", "-o", "json", capture_output=True, timeout=18).stdout)
    actual = {
        (node["metadata"]["name"], address["address"])
        for node in nodes["items"] for address in node["status"]["addresses"] if address["type"] == "InternalIP"
    }
    if actual != {("hmlab-dotnet-cp01", "172.31.250.2"), ("hmlab-dotnet-w01", "172.31.250.3")}:
        raise RuntimeError("The expected isolated ERPUnity nodes were not found.")
    deployment = json.loads(kubectl("-n", NAMESPACE, "get", "deployment", DEPLOYMENT,
                                   "-o", "json", capture_output=True, timeout=18).stdout)
    container, = deployment["spec"]["template"]["spec"]["containers"]
    references = {
        env["name"]: (env["valueFrom"]["secretKeyRef"]["name"], env["valueFrom"]["secretKeyRef"]["key"])
        for env in container["env"] if env["name"] in EXPECTED_KEYS
    }
    if container["image"] != IMAGE or references != {name: (SECRET, key) for name, key in EXPECTED_KEYS.items()}:
        raise RuntimeError("The administrator-capable ERPUnity API has not been deployed.")
    kubectl("-n", NAMESPACE, "wait", "--for=condition=Complete",
            "job/erpunity-administrator-schema-v1", "--timeout=10s", timeout=15)
    existing = kubectl("-n", NAMESPACE, "get", "secret", SECRET, "--ignore-not-found", "-o", "name",
                       capture_output=True, timeout=18)
    if existing.stdout:
        raise RuntimeError("The first administrator has already been enrolled. Existing credentials were preserved.")


def otp(key, step):
    digest = hmac.digest(key, step.to_bytes(8, "big"), hashlib.sha1)
    offset = digest[-1] & 0x0f
    number = int.from_bytes(digest[offset:offset + 4], "big") & 0x7fff_ffff
    return f"{number % 1_000_000:06}"


def enroll(email):
    with tempfile.TemporaryDirectory(prefix="erpunity-admin-hash-") as directory:
        subprocess.run(
            ["dotnet", "build", str(PILOT / "Demos.Pilot.csproj"), "--no-restore", "-o", directory],
            check=True, timeout=90, stdout=subprocess.DEVNULL,
        )
        password = getpass.getpass("New ERPUnity administrator password (16 or more characters) ")
        confirmation = getpass.getpass("Confirm the password ")
        if password != confirmation or not 16 <= len(password) <= 256:
            raise RuntimeError("The passwords must match and contain 16–256 characters.")
        result = subprocess.run(
            ["dotnet", str(Path(directory) / "Demos.Pilot.dll"), "--hash-administrator-password"],
            input=password + "\n", text=True, capture_output=True, check=True, timeout=15,
        )
        del password, confirmation
    password_hash = result.stdout.strip()
    if not re.fullmatch(r"[A-Za-z0-9+/=]{80,256}", password_hash):
        raise RuntimeError("Could not prepare the password hash.")

    key = secrets.token_bytes(20)
    print(f"Add a time-based account named ERPUnity Demos ({email}) to your authenticator app.")
    print(f"Setup key (enter only in your authenticator) {base64.b32encode(key).decode()}", flush=True)
    code = getpass.getpass("Current six-digit authenticator code ")
    step = int(time.time() // 30)
    if not re.fullmatch(r"[0-9]{6}", code) or not any(
        hmac.compare_digest(code, otp(key, index)) for index in (step - 1, step, step + 1)
    ):
        raise RuntimeError("The authenticator code did not match. No account was created.")

    values = {
        "enabled": "true",
        "email": email,
        "password-hash": password_hash,
        "authenticator-key": base64.b64encode(key).decode(),
    }
    secret = {
        "apiVersion": "v1", "kind": "Secret", "type": "Opaque",
        "metadata": {"name": SECRET, "namespace": NAMESPACE},
        "data": {name: base64.b64encode(value.encode()).decode() for name, value in values.items()},
    }
    kubectl("create", "-f", "-", input=json.dumps(secret).encode(), timeout=18)
    kubectl("-n", NAMESPACE, "rollout", "restart", f"deployment/{DEPLOYMENT}", timeout=18)
    kubectl("-n", NAMESPACE, "rollout", "status", f"deployment/{DEPLOYMENT}", "--timeout=90s", timeout=96)
    with urlopen(f"https://{HOST}/admin", timeout=12) as response:
        if b"Administrator sign-in" not in response.read():
            raise RuntimeError("The deployment rolled out, but the administrator sign-in page did not load.")
    print(f"Administrator sign-in is ready at https://{HOST}/admin")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", args.email) or len(args.email) > 254:
        parser.error("Enter the approved administrator email address.")
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        parser.error("Run enrollment interactively in a trusted terminal.")
    tunnel = None
    try:
        if not listening():
            tunnel = subprocess.Popen(
                [str(Path.home() / ".local/bin/hmlab-dotnet-dev"), "tunnel"],
                stdin=subprocess.DEVNULL, start_new_session=True,
            )
            end = time.monotonic() + 15
            while not listening() and tunnel.poll() is None and time.monotonic() < end:
                time.sleep(0.25)
            if not listening():
                raise RuntimeError("Could not open the isolated management connection.")
        verify_target()
        enroll(args.email)
    finally:
        if tunnel and tunnel.poll() is None:
            tunnel.send_signal(signal.SIGTERM)
            tunnel.wait(timeout=5)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, subprocess.SubprocessError, OSError) as error:
        sys.exit(str(error))
