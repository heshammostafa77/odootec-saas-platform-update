"""Verify the real isolated pilot's lifecycle without removing Odoo data."""
import base64
from contextlib import ExitStack
import hashlib
import http.cookiejar
import json
import re
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
import uuid

KUBE = ["/usr/local/bin/k3s", "kubectl", "--kubeconfig", "/etc/rancher/k3s/k3s.yaml"]
PILOT = "demos-pilot"
ODOO = "demos-odoo"
DEMO = "4c72e2c8-2ad5-4b2a-9ea0-59c902676451"
API = 15080
WEB = 15069
API_PATH = f"/api/pilot/demos/{DEMO}"
ANONYMOUS = build_opener(ProxyHandler({}))


def kube(namespace, *args):
    return subprocess.check_output([*KUBE, "-n", namespace, *args], text=True, timeout=30)


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def request(port, path, body=None, expected=200, opener=ANONYMOUS, parse=True):
    payload = None if body is None else json.dumps(body).encode()
    request = Request(f"http://127.0.0.1:{port}{path}", payload,
                      headers={"Content-Type": "application/json"})
    try:
        with opener.open(request, timeout=8) as response:
            status, data = response.status, response.read()
    except HTTPError as error:
        status, data = error.code, error.read()
    check(status == expected, f"{path} returned HTTP {status}, expected {expected}")
    return json.loads(data) if parse and data else data


def wait_for(description, condition, timeout=75, interval=0.3):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        try:
            if result := condition():
                return result
        except (URLError, TimeoutError):
            pass
        time.sleep(interval)
    raise RuntimeError(f"Timed out waiting for {description}")


def forward(stack, namespace, service, port, target, path):
    kubectl = subprocess.Popen(
        [*KUBE, "-n", namespace, "port-forward", "--address=127.0.0.1",
         f"service/{service}", f"{port}:{target}"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    def stop():
        if kubectl.poll() is None:
            kubectl.terminate()
            kubectl.wait(timeout=10)

    def ready():
        check(kubectl.poll() is None, f"Port-forward for {service} exited.")
        request(port, path, parse=False)
        return True

    stack.callback(stop)
    wait_for(service, ready)


class OdooSession:
    def __init__(self):
        self.opener = build_opener(ProxyHandler({}), HTTPCookieProcessor(http.cookiejar.CookieJar()))
        secret = json.loads(kube(ODOO, "get", "secret/odoo-test-runtime", "-o", "json"))
        password = base64.b64decode(secret["data"]["login-password"]).decode()
        result = self.rpc("/web/session/authenticate", {
            "db": "odoo_pilot", "login": "pilot-admin", "password": password,
        })
        check(result.get("db") == "odoo_pilot" and result.get("uid"), "Odoo login failed.")

    def rpc(self, endpoint, params):
        response = request(WEB, endpoint, {"jsonrpc": "2.0", "method": "call", "id": 1,
                                          "params": params}, opener=self.opener)
        check("result" in response, f"Odoo rejected {endpoint}.")
        return response["result"]

    def model(self, model, method, *args):
        return self.rpc(f"/web/dataset/call_kw/{model}/{method}",
                        {"model": model, "method": method, "args": args, "kwargs": {}})


def read_attachment(session, attachment_id):
    [row] = session.model("ir.attachment", "read", [attachment_id],
                          ["id", "res_id", "name", "datas", "store_fname"])
    return row


def filestore_hash(path):
    check(re.fullmatch(r"[0-9a-f]{2}/[0-9a-f]{40}", path or ""), "Attachment is not stored in the filestore.")
    return kube(ODOO, "exec", "odoo-test-0", "-c", "odoo", "--",
                "sha256sum", f"/var/lib/odoo/filestore/odoo_pilot/{path}").split()[0]


def data_fixture(session):
    marker = f"Lifecycle pilot verification {uuid.uuid4().hex}"
    contact = session.model("res.partner", "create", {"name": marker})
    blob = f"VM 100 isolated lifecycle check\n{marker}\n".encode()
    attachment = session.model("ir.attachment", "create", {
        "name": "isolated-lifecycle-proof.txt",
        "res_model": "res.partner",
        "res_id": contact,
        "mimetype": "text/plain",
        "datas": base64.b64encode(blob).decode(),
    })
    row = read_attachment(session, attachment)
    expected_hash = hashlib.sha256(blob).hexdigest()
    check(filestore_hash(row["store_fname"]) == expected_hash, "Initial filestore hash mismatch.")
    return contact, attachment, marker, expected_hash, row["store_fname"]


def workload():
    return json.loads(kube(ODOO, "get", "statefulset/odoo-test", "-o", "json"))


def ready_pod_uid():
    pods = json.loads(kube(ODOO, "get", "pods", "-l", "app=odoo-test", "-o", "json"))["items"]
    if len(pods) == 1 and any(condition.get("type") == "Ready" and condition.get("status") == "True"
                             for condition in pods[0]["status"].get("conditions", [])):
        return pods[0]["metadata"]["uid"]
    return None


def storage_uids():
    uids = {}
    for name in ("data-odoo-postgres-0", "filestore-odoo-test-0"):
        claim = json.loads(kube(ODOO, "get", f"pvc/{name}", "-o", "json"))
        check(claim["status"]["phase"] == "Bound", f"{name} is not bound.")
        uids[name] = (claim["metadata"]["uid"], claim["spec"]["volumeName"])
    return uids


def worker_uids():
    pods = json.loads(kube(PILOT, "get", "pods", "-l", "app=demos-worker", "-o", "json"))["items"]
    return {pod["metadata"]["uid"] for pod in pods}


def schedule(action, request_id, expected=202):
    return request(API, f"{API_PATH}/lifecycle", {"action": action, "requestId": request_id}, expected)


def operation(request_id):
    return request(API, f"{API_PATH}/lifecycle/{request_id}")


def wait_status(request_id, expected):
    def condition():
        current = operation(request_id)
        check(current["status"] != "failed", "The .NET worker reported terminal lifecycle failure.")
        return current if current["status"] == expected else None
    return wait_for(expected, condition, timeout=150)


def suspend_and_restart_worker(request_id):
    original = worker_uids()
    check(len(original) == 1, "Expected one original worker pod.")
    schedule("suspend", request_id)
    schedule("suspend", request_id)

    # Observe durable acceptance before stopping the original worker.
    def recorded():
        row = operation(request_id)
        check(row["status"] not in ("failed", "suspended"), "The worker completed before the restart check.")
        return row if row["status"] == "verifying" else None

    before = wait_for("the recorded suspend mutation", recorded, timeout=60, interval=0.12)
    try:
        kube(PILOT, "scale", "deployment/demos-worker", "--replicas=0")
        wait_for("the original worker to stop", lambda: not worker_uids(), timeout=45)
        stopped = operation(request_id)
        check(stopped["status"] == "verifying", "The operation finished before the worker stopped.")
        check(workload()["spec"]["replicas"] == 0, "The real engine did not request scale to zero.")
    finally:
        kube(PILOT, "scale", "deployment/demos-worker", "--replicas=1")
    wait_for("the replacement worker", lambda: worker_uids() - original, timeout=60)
    after = wait_status(request_id, "suspended")
    check(after["attempts"] > before["attempts"], "The replacement worker did not claim the operation.")
    check(request(API, API_PATH)["status"] == "suspended", "The demo record did not become suspended.")
    check(not json.loads(kube(ODOO, "get", "pods", "-l", "app=odoo-test", "-o", "json"))["items"],
          "Odoo pod remains after suspend completed.")
    print("LIFECYCLE_SUSPEND=ZERO_PODS", flush=True)
    print("LIFECYCLE_WORKER_RESTART=RECOVERED", flush=True)


def verify_data(fixture):
    contact, attachment, marker, expected_hash, original_path = fixture
    with ExitStack() as web:
        forward(web, ODOO, "odoo-test", WEB, 8069, "/web/login?db=odoo_pilot")
        session = OdooSession()
        [row] = session.model("res.partner", "read", [contact], ["id", "name"])
        check(row["name"] == marker, "The Odoo test record changed.")
        stored = read_attachment(session, attachment)
        check(stored["res_id"] == contact and stored["store_fname"] == original_path,
              "The attachment is no longer associated with the original record and file.")
        content_hash = hashlib.sha256(base64.b64decode(stored["datas"])).hexdigest()
        check(content_hash == expected_hash == filestore_hash(original_path),
              "Restored attachment or physical filestore data changed.")
    print("LIFECYCLE_DATA=RECORD_AND_FILE_VERIFIED", flush=True)


def restore_service(last_action):
    """Leave the demo available even when a verification assertion fails."""
    def settled():
        status = request(API, API_PATH)["status"]
        return status if status not in ("suspending", "resuming") else None

    state = wait_for("lifecycle to settle during recovery", settled, timeout=150)
    if state == "failed":
        retry = str(uuid.uuid4())
        schedule(last_action, retry)
        state = "ready" if last_action == "resume" else "suspended"
        wait_status(retry, state)
    if state == "suspended":
        resume = str(uuid.uuid4())
        schedule("resume", resume)
        wait_status(resume, "ready")


def run_lifecycle_checks(before, previous_pod, previous_storage, fixture):
    suspend = str(uuid.uuid4())
    action = "suspend"
    try:
        suspend_and_restart_worker(suspend)
        check(storage_uids() == previous_storage, "Suspend replaced a persistent volume.")

        action = "resume"
        resume = str(uuid.uuid4())
        schedule("resume", resume)
        schedule("resume", resume)
        wait_status(resume, "ready")
        check(request(API, API_PATH)["status"] == "ready", "The demo record did not become ready.")
        new_pod = wait_for("the resumed Odoo pod", ready_pod_uid)
        current = workload()
        check(new_pod != previous_pod and current["metadata"]["uid"] == before["metadata"]["uid"],
              "The original workload did not restart.")
        check(current["metadata"]["annotations"]["demos.odootec.com/order-id"] == DEMO,
              "The resumed workload has a different owner.")
        check(storage_uids() == previous_storage, "Resume replaced a persistent volume.")
        print("LIFECYCLE_RESUME=SAME_WORKLOAD_AND_VOLUMES", flush=True)
        verify_data(fixture)

        replay = schedule("suspend", suspend)
        check(replay["status"] == "suspended", "The older request did not return its saved outcome.")
        check(workload()["metadata"]["generation"] == current["metadata"]["generation"] and
              request(API, API_PATH)["status"] == "ready",
              "Replaying old suspend changed the resumed workload.")
        print("LIFECYCLE_REPLAY=UNCHANGED", flush=True)
    except Exception:
        try:
            restore_service(action)
            print("LIFECYCLE_RECOVERY=READY", flush=True)
        except Exception:
            print("LIFECYCLE_RECOVERY=NEEDS_CHECK", flush=True)
        raise


def main():
    with ExitStack() as api:
        forward(api, PILOT, "demos-api", API, 8080, "/healthz")
        check(request(API, API_PATH)["status"] == "ready", "The test demo must start ready.")
        before = workload()
        previous_pod = wait_for("the original Odoo pod", ready_pod_uid)
        previous_storage = storage_uids()
        with ExitStack() as web:
            forward(web, ODOO, "odoo-test", WEB, 8069, "/web/login?db=odoo_pilot")
            fixture = data_fixture(OdooSession())
        print("LIFECYCLE_DATA=FIXTURE_CREATED", flush=True)

        run_lifecycle_checks(before, previous_pod, previous_storage, fixture)


if __name__ == "__main__":
    main()
