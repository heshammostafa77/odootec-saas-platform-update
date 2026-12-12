import json
import subprocess
import time
import uuid
from contextlib import ExitStack
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

KUBECTL = ["/usr/local/bin/k3s", "kubectl", "--kubeconfig", "/etc/rancher/k3s/k3s.yaml", "-n", "demos-pilot"]
API = "http://127.0.0.1:15080"
ENGINE = "http://127.0.0.1:15081"


def kube(*args):
    return subprocess.check_output([*KUBECTL, *args], text=True, timeout=20)


def request(base, path, body=None, expected=200):
    payload = None if body is None else json.dumps(body).encode()
    req = Request(base + path, data=payload, headers={"Content-Type": "application/json"})
    try:
        with urlopen(req, timeout=5) as response:
            status = response.status
            data = response.read()
    except HTTPError as error:
        status = error.code
        data = error.read()
    if status != expected:
        raise ValueError(f"{path} returned HTTP {status}, expected {expected}")
    if not data or path == "/healthz":
        return None
    return json.loads(data)


def until(description, check, seconds=45):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            value = check()
            if value:
                return value
        except (URLError, TimeoutError, ValueError):
            pass
        time.sleep(0.25)
    raise RuntimeError(f"Timed out waiting for {description}")


def forward(stack, service, port):
    process = subprocess.Popen(
        [*KUBECTL, "port-forward", "--address=127.0.0.1", f"service/{service}", f"{port}:8080"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    def stop():
        process.terminate()
        process.wait(timeout=10)
    stack.callback(stop)
    def ready():
        if process.poll() is not None:
            raise RuntimeError(f"Port-forward for {service} exited.")
        request(f"http://127.0.0.1:{port}", "/healthz")
        return True
    until(service, ready)


def worker_uids():
    pods = json.loads(kube("get", "pods", "-l", "app=demos-worker", "-o", "json"))
    return {pod["metadata"]["uid"] for pod in pods["items"]}


def check_provisioning_restart():
    order = {
        "id": str(uuid.uuid4()),
        "template": "demo:pilot@" + "a" * 40,
    }
    order["label"] = "pilot-" + order["id"][:8]
    order_path = f"/api/pilot/demos/{order['id']}"
    original = worker_uids()
    if len(original) != 1:
        raise RuntimeError("The restart test requires exactly one worker pod.")
    request(API, "/api/pilot/demos", order, expected=202)
    request(API, "/api/pilot/demos", order, expected=202)
    request(API, "/api/pilot/demos", {**order, "label": order["label"] + "-changed"}, expected=409)
    summary_path = f"/__pilot/summary?id={order['id']}"
    until("the fake engine to accept create and hold its response",
          lambda: request(ENGINE, summary_path)["firstResponseHeld"], seconds=15)
    before = request(API, order_path)
    if before["status"] != "queued" or before["attempts"] != 1:
        raise RuntimeError("The original worker had already processed the response.")
    try:
        kube("scale", "deployment/demos-worker", "--replicas=0")
        until("the original worker to stop", lambda: not worker_uids(), seconds=30)
    finally:
        kube("scale", "deployment/demos-worker", "--replicas=1")
    until("a replacement worker pod", lambda: worker_uids() - original)
    until("the recovered demo to be ready", lambda: request(API, order_path)["status"] == "ready", seconds=75)
    final = request(API, order_path)
    summary = request(ENGINE, summary_path)
    if final["attempts"] < 3 or final["host"] != order["label"] + ".demos.example.test":
        raise RuntimeError("The expected retried create and status poll did not occur.")
    if summary != {"creates": 2, "instances": 1, "firstResponseHeld": True}:
        raise RuntimeError(f"Unexpected fake-engine order summary: {summary}")
    print(f"DEMOS_PILOT_RESTART=READY attempts={final['attempts']} creates=2 instances=1", flush=True)


def check_engine_rejection():
    rejected_id = str(uuid.uuid4())
    request(API, "/api/pilot/demos", {
        "id": rejected_id, "template": "demo:pilot@" + "b" * 40, "label": "reject-" + rejected_id[:8],
    }, expected=202)
    path = f"/api/pilot/demos/{rejected_id}"
    until("the unknown template to fail", lambda: request(API, path)["status"] == "failed")
    if request(API, path)["attempts"] != 1:
        raise RuntimeError("The worker retried a terminal engine rejection.")
    print("DEMOS_PILOT_TERMINAL_422=FAILED_ONCE", flush=True)


if __name__ == "__main__":
    with ExitStack() as stack:
        forward(stack, "demos-api", 15080)
        forward(stack, "fake-engine", 15081)
        check_provisioning_restart()
        check_engine_rejection()
