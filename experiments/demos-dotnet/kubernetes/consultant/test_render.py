"""Offline checks for the create-only consultant stage."""
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

from render import HERE, render, render_capacity, render_public_pool
from render_https import (API, CAPACITY_NAMESPACE, EDGE, GATEWAY, PORTAL, PORTAL_DOMAIN,
                          administrator_migration, capacity_preview, objects, public_pool)


class ConsultantRenderTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.stage = Path(root.name) / "consultant"
        render(self.stage)

    def read(self, name):
        return (self.stage / name).read_text()

    def test_administrator_profile_only_changes_portal_and_api(self):
        baseline = objects(PORTAL_DOMAIN, node_port=True)
        candidate = objects(PORTAL_DOMAIN, node_port=True, administrator=True)
        self.assertEqual(len(baseline), len(candidate))
        changed = [(new["kind"], new["metadata"]["name"])
                   for old, new in zip(baseline, candidate) if old != new]
        self.assertEqual(changed, [("Deployment", API), ("Deployment", PORTAL)])
        containers = {item["metadata"]["name"]: item["spec"]["template"]["spec"]["containers"][0]
                      for item in candidate if item["kind"] == "Deployment"}
        self.assertTrue(all(containers[name]["image"].endswith(":consultant-admin-v1") for name in (API, PORTAL)))
        self.assertTrue(all(containers[name]["image"].endswith(":consultant-portal-v1") for name in (EDGE, GATEWAY)))
        credentials = [env["valueFrom"]["secretKeyRef"] for env in containers[API]["env"]
                       if env["name"].startswith("DemosAdministrator__")]
        self.assertEqual({value["key"] for value in credentials}, {"enabled", "email", "password-hash", "authenticator-key"})
        self.assertTrue(all(value["name"] == "erpunity-administrator" and value["optional"] for value in credentials))
        with self.assertRaises(ValueError):
            objects(administrator=True)

    def test_registration_only_changes_api_and_frontend(self):
        current = objects(PORTAL_DOMAIN, node_port=True, administrator=True)
        candidate = objects(PORTAL_DOMAIN, node_port=True, registration=True)
        self.assertEqual(len(current), len(candidate))
        changed = [(new["kind"], new["metadata"]["name"]) for old, new in zip(current, candidate) if old != new]
        self.assertEqual(changed, [("Deployment", API), ("Deployment", PORTAL)])
        api = next(item for item in candidate if item["kind"] == "Deployment" and item["metadata"]["name"] == API)
        container = api["spec"]["template"]["spec"]["containers"][0]
        self.assertTrue(container["image"].endswith(":consultant-registration-v1"))
        settings = [entry["valueFrom"]["secretKeyRef"] for entry in container["env"]
                    if entry["name"].startswith("DemosRegistration__")]
        self.assertTrue(all(item["name"] == "erpunity-consultant-registration" and item["optional"] for item in settings))
        self.assertEqual({item["key"] for item in settings}, {
            "enabled", "email-domain", "smtp-host", "smtp-port", "smtp-from", "smtp-username", "smtp-password"
        })
        migration = administrator_migration(registration=True)
        self.assertEqual(migration["metadata"]["name"], "erpunity-registration-schema-v1")
        with self.assertRaises(ValueError):
            objects(registration=True)

    def test_capacity_preview_stays_private_and_only_routes_new_slots(self):
        items = capacity_preview()
        self.assertEqual({item["metadata"]["namespace"] for item in items}, {CAPACITY_NAMESPACE})
        self.assertTrue(all(item["spec"].get("type", "ClusterIP") == "ClusterIP"
                            for item in items if item["kind"] == "Service"))
        policies = {item["metadata"]["name"]: item["spec"] for item in items if item["kind"] == "NetworkPolicy"}
        self.assertEqual({port["port"] for port in policies["https-gateway-ingress"]["ingress"][0]["ports"]},
                         {18571, 18572})
        self.assertEqual({peer["podSelector"]["matchLabels"]["app"]
                          for peer in policies["https-gateway-egress"]["egress"][1]["to"]}, {"odoo-c", "odoo-d"})
        self.assertNotIn("https-edge-hmlab2-ingress", policies)

    def test_expiry_is_only_enabled_for_the_disposable_capacity_profile(self):
        stage = self.stage.parent / "expiry"
        render_capacity(stage, expiry=True)
        engine = (stage / "engine.yaml").read_text()
        odoo = (stage / "odoo.yaml").read_text()
        self.assertIn("demos.odootec.com/disposable", odoo)
        self.assertEqual(odoo.count('demos.odootec.com/disposable: "true"'), 8)
        self.assertIn("resourceNames: [odoo-c-postgres, odoo-d-postgres]", engine)
        self.assertIn("resourceNames: [filestore-odoo-c-0, filestore-odoo-d-0, data-odoo-c-postgres-0, data-odoo-d-postgres-0]", engine)
        self.assertNotIn("resourceNames: [odoo-a", engine)
        self.assertEqual(engine.count("verbs: [get, delete]"), 1)
        self.assertIn("resourceNames: [odoo-c-runtime, odoo-d-runtime]\n    verbs: [get, patch]", engine)
        self.assertEqual(odoo.count("replicas: 0"), 4)
        self.assertEqual(odoo.count("name: verify-allocation"), 4)
        self.assertEqual(odoo.count("key: allocation-id"), 4)
        self.assertNotIn("expiry-warning-smtp", self.read("dotnet.yaml"))
        self.assertIn("expiry-warning-smtp", (stage / "worker.yaml").read_text())
        self.assertIn("DemosEngine__RegisteredExpiry", (stage / "worker.yaml").read_text())
        self.assertNotIn("DemosEngine__RegisteredExpiry", self.read("engine.yaml"))
        self.assertNotIn("DemosEngine__RegisteredExpiry", str(capacity_preview()))
        self.assertIn("DemosEngine__RegisteredExpiry", str(capacity_preview(expiry=True)))

    def test_public_pool_keeps_legacy_workloads_out_of_cleanup(self):
        stage = self.stage.parent / "public"
        render_public_pool(stage)
        odoo = (stage / "odoo.yaml").read_text()
        engine = (stage / "engine.yaml").read_text()
        self.assertNotIn("  name: odoo-a", odoo)
        self.assertNotIn("  name: odoo-b", odoo)
        self.assertIn("resourceNames: [odoo-a, odoo-b, odoo-c, odoo-d]", engine)
        self.assertNotIn("filestore-odoo-a-0", engine)
        self.assertNotIn("data-odoo-b-postgres-0", engine)
        self.assertIn('value: "public-pool"', (stage / "worker.yaml").read_text())
        resources = {(item["kind"], item["metadata"]["name"]): item for item in public_pool()}
        deployment = resources["Deployment", API]["spec"]["template"]["spec"]
        self.assertIn({"name": "DemosRegistration__PublicSignup", "value": "false"},
                      deployment["containers"][0]["env"])
        self.assertEqual(resources["Service", EDGE]["spec"]["ports"][0]["nodePort"], 31443)
        self.assertEqual(len(resources["Service", GATEWAY]["spec"]["ports"]), 4)

    def test_administrator_schema_job_has_only_database_credentials(self):
        job = administrator_migration()
        self.assertEqual(job["kind"], "Job")
        self.assertEqual(job["metadata"]["namespace"], "demos-consultant")
        pod = job["spec"]["template"]
        self.assertEqual(pod["metadata"]["labels"], {"pilot-client": "dotnet"})
        self.assertEqual(pod["spec"]["nodeSelector"], {"kubernetes.io/hostname": "hmlab-dotnet-w01"})
        self.assertFalse(pod["spec"]["automountServiceAccountToken"])
        container, = pod["spec"]["containers"]
        self.assertEqual(container["command"][-1], "--migrate")
        self.assertFalse(any(env["name"].startswith("DemosAdministrator__") for env in container["env"]))

    def test_guard_and_namespace(self):
        with self.assertRaises(FileExistsError):
            render(self.stage)
        guard = (HERE.parent / "browser" / "guard-dev.sh").read_text()
        self.assertEqual(self.read("guard.sh"), guard.replace("demos-browser", "demos-consultant"))
        for script in ("deploy-offline", "restrict-role", "guard.sh"):
            subprocess.run(["sh", "-n", str(self.stage / script)], check=True)
        deploy = self.read("deploy-offline")
        steps = [". ./guard.sh", "images=$(offline_images)", "kube create -f namespace.yaml",
                 "lab create -f policies.yaml", "lab create secret generic consultant-runtime",
                 "lab create -f migration.yaml", "lab create -f dotnet.yaml",
                 "lab create -f frontend.yaml", "lab create -f gateway.yaml"]
        positions = [deploy.index(s) for s in steps]
        self.assertEqual(positions, sorted(positions))
        self.assertIn("Database=demos_consultant;Username=demos_consultant;", deploy)
        yaml = "\n---\n".join(p.read_text().strip() for p in self.stage.glob("*.yaml"))
        self.assertNotRegex(yaml, r"NodePort|LoadBalancer|hostNetwork|hostPort|demos-next|demos-browser")
        for doc in yaml.split("\n---\n"):
            if "kind: Namespace\n" in doc:
                self.assertIn("  name: demos-consultant\n", doc)
            else:
                self.assertEqual(set(re.findall(r"^ +namespace: (.+)$", doc, re.M)), {"demos-consultant"})
        self.assertEqual(yaml.count("nodeSelector: {kubernetes.io/hostname: hmlab-dotnet-w01}"), 11)
        images = re.findall(r"^ +image: (.+)$", yaml, re.M)
        self.assertEqual(len(images), yaml.count("imagePullPolicy: Never"))
        for image in images:
            self.assertTrue(image.startswith("localhost/demos-pilot-"))
            self.assertIn(image.split("demos-pilot-")[1], deploy)
        self.assertEqual(yaml.count("DEMOS_PILOT_CONSULTANT"), 6)

    def test_separate_slots(self):
        odoo = self.read("odoo.yaml")
        self.assertEqual(odoo.count("  replicas: 0\n"), 2)
        self.assertEqual(odoo.count("volumeClaimTemplates:"), 4)
        self.assertIn("resourceNames: [odoo-a, odoo-b]", self.read("engine.yaml"))
        self.assertIn("http://odoo-engine.demos-consultant.svc.cluster.local:8080/", self.read("dotnet.yaml"))
        for letter, other in (("a", "b"), ("b", "a")):
            self.assertIn(f"DemosConsultant__Password{letter.upper()}", self.read("dotnet.yaml"))
            self.assertIn(f"consultant-{letter}-password", self.read("deploy-offline"))
            script = self.read(f"odoo-{letter}.py")
            self.assertIn(f'DATABASE = "odoo_consultant_{letter}"', script)
            self.assertIn(f"odoo-{letter}-postgres.demos-consultant.svc.cluster.local", script)
            self.assertIn(f'"--username", "consultant-{letter}"', script)
            self.assertIn(f"odoo-{letter}-postgres-0", self.read("restrict-role"))
            workloads = [d for d in odoo.split("\n---\n") if f"serviceName: odoo-{letter}" in d]
            self.assertEqual(len(workloads), 2)
            for workload in workloads:
                self.assertIn(f"name: odoo-{letter}-runtime,", workload)
                self.assertNotIn(f"odoo-{other}", workload)
            for policy in self.read("policies.yaml").split("\n---\n"):
                if f"app: odoo-{letter}-postgres" in policy:
                    self.assertIn(f"app: odoo-{letter}\n", policy)
                    self.assertNotIn(f"app: odoo-{other}", policy)

    def test_gateway_only(self):
        gateway = self.read("gateway.yaml")
        self.assertIn("command: [node, /app/gateway.mjs]", gateway)
        self.assertIn("containerPort: 18569", gateway)
        self.assertIn("containerPort: 18570", gateway)
        self.assertNotRegex(gateway + self.read("frontend.yaml"), r"pilot-client|secretKeyRef")
        policies = self.read("policies.yaml").split("\n---\n")
        self.assertIn("name: default-deny", policies[0])
        allowed = [doc for doc in policies if "port: 8069" in doc]
        self.assertEqual(len(allowed), 2)
        for doc in allowed:
            self.assertIn("app: demos-gateway", doc)
            self.assertIn("odoo-a", doc)
            self.assertIn("odoo-b", doc)
            self.assertNotIn("app: demos-consultant", doc)


if __name__ == "__main__":
    unittest.main()
