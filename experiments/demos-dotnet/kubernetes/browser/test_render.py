"""Offline checks for the two browser targets. No cluster or images required."""
from pathlib import Path
import subprocess
import tempfile
import unittest

from render import render


class BrowserRenderTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.vm = Path(root.name) / "vm"
        self.dev = Path(root.name) / "dev"
        render(self.vm)
        render(self.dev, "hmlab-dotnet-dev")

    def test_only_scheduling_and_api_addresses_differ(self):
        selector = "      nodeSelector: {kubernetes.io/hostname: hmlab-dotnet-w01}\n"
        docs = []
        for path in self.vm.glob("*.yaml"):
            dev = (self.dev / path.name).read_text()
            docs.extend(dev.split("\n---\n"))
            self.assertEqual(path.read_text(), dev.replace(selector, "")
                             .replace("10.232.0.1/32", "10.43.0.1/32")
                             .replace("172.31.250.2/32", "192.0.2.100/32"))
        workloads = [d for d in docs if d.splitlines()[1] in
                     ("kind: Job", "kind: StatefulSet", "kind: Deployment")]
        self.assertEqual(len(workloads), 7)
        for doc in workloads:
            self.assertIn("\n    spec:\n" + selector, doc)
            if "kind: StatefulSet" in doc:
                self.assertIn("storageClassName: local-path", doc)
        policies = (self.dev / "policies.yaml").read_text()
        self.assertEqual(policies.count("ipBlock:"), 2)
        for ip in ("10.232.0.1", "172.31.250.2"):
            self.assertIn("cidr: " + ip + "/32}", policies)

    def test_guard_before_mutation(self):
        guard = (self.dev / "guard.sh").read_text()
        # Replace the absolute command only in memory, with no kubeconfig or live calls.
        fake = r"""
hostname() { echo "${HOST_OVERRIDE:-hmlab-dotnet-cp01}"; }
fake_k3s() {
  case "$*" in
    *"config view"*) echo "${SERVER:-https://127.0.0.1:6443}" ;;
    *"--server=https://127.0.0.1:6443 get --raw=/readyz"*|*"wait --for=condition=Ready"*) return 0 ;;
    *"get nodes "*) printf '%s\n' node/hmlab-dotnet-cp01 node/hmlab-dotnet-w01; printf '%s' "$EXTRA" ;;
    *"get node hmlab-dotnet-cp01 "*) echo 172.31.250.2 ;;
    *"get node hmlab-dotnet-w01 "*"jsonpath={.status.images[*].names[*]}"*)
      echo 'localhost/demos-pilot-odoo:19-v1 localhost/demos-pilot-dotnet:browser-v1' ;;
    *"get node hmlab-dotnet-w01 "*) echo "${WORKER:-172.31.250.3}" ;;
    *"get service kubernetes "*) echo "${SERVICE:-10.232.0.1:443}" ;;
    *"get endpointslices "*) echo "${API:-172.31.250.2:6443}" ;;
    *) exit 2 ;;
  esac
}
"""
        script = fake + guard.replace("/usr/local/bin/k3s ", "fake_k3s ")
        images = subprocess.run(["sh", "-ec", script + "\noffline_images"], env={"EXTRA": ""},
                                capture_output=True, text=True, check=True)
        self.assertEqual(images.stdout.splitlines(),
                         ["localhost/demos-pilot-odoo:19-v1", "localhost/demos-pilot-dotnet:browser-v1"])
        cases = [
            ({}, 0),
            ({"SERVER": "https://0.0.0.0:6443"}, 0),
            ({"HOST_OVERRIDE": "demos-dotnet-pilot"}, 1),
            ({"SERVER": "https://remote:6443"}, 1),
            ({"EXTRA": "node/third"}, 1),
            ({"WORKER": "172.31.250.4"}, 1),
            ({"SERVICE": "10.43.0.1:443"}, 1),
            ({"API": "192.0.2.100:6443"}, 1),
        ]
        for override, expected in cases:
            with self.subTest(override=override):
                result = subprocess.run(["sh", "-ec", script], env={"EXTRA": "", **override},
                                        capture_output=True, text=True)
                self.assertEqual(result.returncode, expected, result.stderr)


if __name__ == "__main__":
    unittest.main()
