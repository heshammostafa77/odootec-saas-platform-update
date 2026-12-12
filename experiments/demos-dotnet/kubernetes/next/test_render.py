"""Check the Next.js stage without contacting Kubernetes."""
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

from render import BROWSER, render


class NextRenderTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.stage = Path(root.name) / "next"
        render(self.stage)

    def read(self, name):
        return (self.stage / name).read_text()

    def test_guard_and_create_only(self):
        with self.assertRaises(FileExistsError):
            render(self.stage)
        expected = (BROWSER / "guard-dev.sh").read_text().replace("demos-browser", "demos-next")
        self.assertEqual(self.read("guard.sh"), expected)
        for script in ("deploy-offline", "restrict-role", "guard.sh"):
            subprocess.run(["sh", "-n", str(self.stage / script)], check=True)
        deploy = self.read("deploy-offline")
        steps = [". ./guard.sh", "images=$(offline_images)", "kube create -f namespace.yaml",
                 "lab create -f policies.yaml", "lab create secret generic next-runtime",
                 "lab create -f migration.yaml", "lab create -f dotnet.yaml",
                 "lab create -f frontend.yaml"]
        positions = [deploy.index(s) for s in steps]
        self.assertEqual(positions, sorted(positions))
        self.assertIn("Database=demos_next;Username=demos_next;", deploy)
        self.assertIn("next-password=", deploy)
        self.assertIn('DATABASE = "odoo_next"', self.read("odoo-runtime.py"))
        self.assertIn("odoo-postgres.demos-next.svc.cluster.local", self.read("odoo-runtime.py"))

    def test_only_worker_and_offline_images(self):
        yaml = "\n---\n".join(p.read_text().strip() for p in self.stage.glob("*.yaml"))
        self.assertNotRegex(yaml, r"NodePort|LoadBalancer|hostNetwork|hostPort")
        for doc in yaml.split("\n---\n"):
            if "kind: Namespace\n" in doc:
                self.assertIn("  name: demos-next\n", doc)
            else:
                self.assertEqual(set(re.findall(r"^ +namespace: (.+)$", doc, re.M)), {"demos-next"})
        self.assertEqual(yaml.count("nodeSelector: {kubernetes.io/hostname: hmlab-dotnet-w01}"), 8)
        images = re.findall(r"^ +image: (.+)$", yaml, re.M)
        self.assertEqual(len(images), yaml.count("imagePullPolicy: Never"))
        for image in images:
            self.assertTrue(image.startswith("localhost/demos-pilot-"))
            self.assertIn(image.split("demos-pilot-")[1], self.read("deploy-offline"))
        self.assertEqual(yaml.count("DEMOS_PILOT_NEXT"), 4)
        self.assertEqual(yaml.count("DEMOS_PILOT_CLUSTER"), 4)
        self.assertIn("DemosNext__Password", yaml)
        self.assertIn("secretKeyRef: {name: next-runtime, key: next-password}", yaml)
        self.assertIn("http://odoo-engine.demos-next.svc.cluster.local:8080/", yaml)
        self.assertIn("/web/login?db=odoo_next", yaml)
        self.assertIn("  replicas: 0\n", self.read("odoo.yaml"))

    def test_proxy_isolation(self):
        frontend = self.read("frontend.yaml")
        self.assertIn('API_INTERNAL_URL, value: "http://demos-api:8080"', frontend)
        self.assertIn("automountServiceAccountToken: false", frontend)
        self.assertNotRegex(frontend, "pilot-client|secretKeyRef")
        policies = self.read("policies.yaml").split("\n---\n")
        self.assertIn("name: default-deny", policies[0])
        outgoing, incoming = policies[-2:]
        self.assertIn("app: demos-next", outgoing.split("  egress:")[0])
        self.assertIn("app: demos-api", outgoing.split("  egress:")[1])
        self.assertIn("app: demos-api", incoming.split("  ingress:")[0])
        self.assertIn("app: demos-next", incoming.split("  ingress:")[1])
        self.assertEqual(re.findall(r"port: (\d+)", outgoing), ["8080", "53", "53"])
        self.assertEqual(re.findall(r"port: (\d+)", incoming), ["8080"])
        self.assertNotIn("namespaceSelector", incoming)


if __name__ == "__main__":
    unittest.main()
