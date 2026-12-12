import base64
import json
import subprocess
import time
from contextlib import ExitStack
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

KUBE = ["/usr/local/bin/k3s", "kubectl", "--kubeconfig", "/etc/rancher/k3s/k3s.yaml"]
ORDER_ID = "4c72e2c8-2ad5-4b2a-9ea0-59c902676451"
TEMPLATE = Path("odoo-template.txt").read_text().strip()
HOST = "odoo-test.demos-odoo.svc.cluster.local"
OWNER = "demos.odootec.com/order-id"


def kube(namespace, *args):
    return subprocess.check_output([*KUBE, "-n", namespace, *args], text=True, timeout=20)


def request(port, path, payload=None, headers=None, status=200, read_json=True):
    data = None if payload is None else json.dumps(payload).encode()
    req = Request(f"http://127.0.0.1:{port}{path}", data,
                  headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urlopen(req, timeout=8) as response:
            observed, body = response.status, response.read()
    except HTTPError as error:
        observed, body = error.code, error.read()
    if observed != status:
        raise RuntimeError(f"{path} returned HTTP {observed}, expected {status}")
    return json.loads(body) if read_json and body else body


def until(description, predicate, timeout=45):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if predicate():
                return
        except (URLError, TimeoutError):
            pass
        time.sleep(1)
    raise RuntimeError(f"Timed out waiting for {description}")


def forward(stack, namespace, service, port, target, probe):
    process = subprocess.Popen(
        [*KUBE, "-n", namespace, "port-forward", "--address=127.0.0.1", f"service/{service}", f"{port}:{target}"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    def stop():
        process.terminate()
        process.wait(timeout=10)

    def ready():
        if process.poll() is not None:
            raise RuntimeError(f"Port-forward for {service} exited.")
        request(port, probe, read_json=False)
        return True

    stack.callback(stop)
    until(f"{service} port-forward", ready)


def workload():
    return json.loads(kube("demos-odoo", "get", "statefulset/odoo-test", "-o", "json"))


def credential(namespace, secret, key):
    document = json.loads(kube(namespace, "get", f"secret/{secret}", "-o", "json"))
    return base64.b64decode(document["data"][key]).decode()


def provision(stack):
    previous = workload()
    owner = previous["metadata"].get("annotations", {}).get(OWNER)
    replicas = previous["spec"]["replicas"]
    if owner is None and replicas == 0:
        print("ODOO_PILOT_BEFORE_SUBMIT=ZERO_REPLICAS", flush=True)
    elif owner == ORDER_ID and replicas == 1:
        print("ODOO_PILOT_BEFORE_SUBMIT=EXISTING_ORDER", flush=True)
    else:
        raise RuntimeError("The test slot is assigned to another order or has an unmanaged replica count.")

    forward(stack, "demos-pilot", "demos-api", 15080, 8080, "/healthz")
    order = {"id": ORDER_ID, "template": TEMPLATE, "label": "odoo-test"}
    request(15080, "/api/pilot/demos", order, status=202)
    request(15080, "/api/pilot/demos", order, status=202)
    request(15080, "/api/pilot/demos", {**order, "label": "odoo-test-2"}, status=409)
    print("ODOO_PILOT_ORDER=ACCEPTED", flush=True)

    def ready():
        state = request(15080, f"/api/pilot/demos/{ORDER_ID}")
        if state["status"] == "failed":
            raise RuntimeError("The .NET order reached terminal failure.")
        return state["status"] == "ready" and state["host"] == HOST

    until("the real Odoo demo to be ready", ready, timeout=320)
    actual = workload()
    if actual["metadata"]["annotations"].get(OWNER) != ORDER_ID or actual["spec"]["replicas"] != 1:
        raise RuntimeError("The StatefulSet is not owned by the submitted order.")
    pods = json.loads(kube("demos-odoo", "get", "pods", "-l", "app=odoo-test", "-o", "json"))
    if len(pods["items"]) != 1 or not any(
        value["type"] == "Ready" and value["status"] == "True"
        for value in pods["items"][0]["status"].get("conditions", [])
    ):
        raise RuntimeError("Expected exactly one ready Odoo pod.")
    print("ODOO_PILOT_WORKLOAD=ONE_READY", flush=True)


def verify_login(stack):
    forward(stack, "demos-odoo", "odoo-test", 15069, 8069, "/web/login?db=odoo_pilot")
    page = request(15069, "/web/login?db=odoo_pilot", read_json=False)
    if b'name="login"' not in page:
        raise RuntimeError("The Odoo login form was not returned.")
    print("ODOO_PILOT_HTTP=200_LOGIN", flush=True)
    password = credential("demos-odoo", "odoo-test-runtime", "login-password")
    result = request(15069, "/web/session/authenticate", {
        "jsonrpc": "2.0", "method": "call", "id": 1,
        "params": {"db": "odoo_pilot", "login": "pilot-admin", "password": password},
    })
    session = result.get("result") or {}
    if not isinstance(session.get("uid"), int) or session["uid"] <= 0 or session.get("db") != "odoo_pilot":
        raise RuntimeError("Authentication into the isolated test database failed.")
    if not session.get("server_version", "").startswith("19.0"):
        raise RuntimeError("The authenticated server did not report Odoo 19.0.")
    print("ODOO_PILOT_AUTH=ODOO_19", flush=True)


def verify_replay(stack):
    forward(stack, "demos-pilot", "odoo-engine", 15082, 8080, "/healthz")
    token = credential("demos-pilot", "pilot-runtime", "engine-token")
    authenticated = {"Authorization": "Bearer " + token}
    order = {"id": ORDER_ID, "template": TEMPLATE, "company": "Synthetic Demo",
             "customerEmail": "pilot@example.test", "term": 1, "seats": 1, "odooSubdomain": "odoo-test"}
    before = workload()
    result = request(15082, "/api/internal/managed-saas", order, {**authenticated, "Idempotency-Key": ORDER_ID})
    if result.get("status") != "ready":
        raise RuntimeError("A replay did not return the existing ready order.")
    other = "e3492094-e2fc-4536-84a4-57a752457fb3"
    request(15082, "/api/internal/managed-saas", {**order, "id": other},
            {**authenticated, "Idempotency-Key": other}, status=409)
    after = workload()
    fields = ("uid", "generation", "annotations")
    if any(before["metadata"].get(field) != after["metadata"].get(field) for field in fields):
        raise RuntimeError("Replay or capacity rejection changed the StatefulSet.")
    print("ODOO_PILOT_REPLAY=UNCHANGED", flush=True)


if __name__ == "__main__":
    with ExitStack() as stack:
        provision(stack)
        verify_login(stack)
        verify_replay(stack)
