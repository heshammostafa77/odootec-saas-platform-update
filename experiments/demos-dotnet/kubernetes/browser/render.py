"""Stage an offline, create-only browser lab using the checked-in pilot manifests."""
import argparse
from pathlib import Path
import re
import shutil

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent
NAMESPACE = "demos-browser"
IMAGE = "localhost/demos-pilot-dotnet:browser-v1"


def documents(path):
    return (SOURCE / path).read_text().strip().split("\n---\n")


def save(directory, name, docs):
    for doc in docs:
        if re.findall(r"^  namespace: (.+)$", doc, re.M) != [NAMESPACE]:
            raise ValueError(f"Unexpected resource namespace in {name}")
        if re.search(r"demos-(odoo|expiry)|demos-pilot\.svc|expiry-engine|EXPIRY_FIXTURE", doc):
            raise ValueError(f"Unexpected pilot dependency in {name}")
        images = re.findall(r"^ +image: (.+)$", doc, re.M)
        if len(images) != doc.count("imagePullPolicy: Never") or not set(images) <= {
            IMAGE, "localhost/demos-pilot-postgres:17.12-v1", "localhost/demos-pilot-odoo:19-v1"
        }:
            raise ValueError(f"Unexpected image in {name}")
    (directory / name).write_text("\n---\n".join(docs) + "\n")


def render(directory):
    directory.mkdir()
    for script in ("deploy-offline", "restrict-role", "guard.sh"):
        shutil.copy(HERE / script, directory)
    for source in ("db-init.sh", "odoo-template.txt"):
        shutil.copy(SOURCE / "odoo" / source, directory)
    runtime = (SOURCE / "odoo/odoo-runtime.py").read_text()
    if runtime.count("odoo-postgres.demos-odoo.svc.cluster.local") != 1:
        raise ValueError("Unexpected Odoo database endpoint")
    (directory / "odoo-runtime.py").write_text(runtime.replace("demos-odoo", NAMESPACE).replace("odoo_pilot", "odoo_browser"))
    (directory / "namespace.yaml").write_text(
        (SOURCE / "expiry/namespace.yaml").read_text().replace("demos-expiry", NAMESPACE))

    # Reuse only the queue database and its network rules from the isolated fixture.
    postgres, database, _, _ = documents("expiry/infrastructure.yaml")
    deny, ingress, _, egress, _ = documents("expiry/policies.yaml")
    if "  name: postgres\n" not in postgres or "  name: postgres\n" not in database:
        raise ValueError("Unexpected queue database")
    save(directory, "queue.yaml", [
        s.replace("demos-expiry", NAMESPACE).replace("demos_expiry", "demos_browser")
        .replace("expiry-runtime", "browser-runtime") for s in (postgres, database)
    ])

    pg, db, service, odoo_deny, pg_ingress, app_egress = documents("odoo/odoo-infrastructure.yaml")
    if "  name: default-deny\n" not in odoo_deny:
        raise ValueError("Unexpected Odoo network policy")
    slot, = documents("odoo/odoo-statefulset.yaml")
    if "  replicas: 0\n" not in slot:
        raise ValueError("Odoo slot must start unclaimed")
    slot = slot.replace("odoo_pilot", "odoo_browser")
    save(directory, "odoo.yaml", [s.replace("demos-odoo", NAMESPACE) for s in (pg, db, service, slot)])

    engine = documents("odoo/engine.yaml")
    policies = [deny, ingress, egress, pg_ingress, app_egress, *engine[5:]]
    if len(policies) != 8 or any("kind: NetworkPolicy\n" not in s for s in policies):
        raise ValueError("Unexpected pilot policies")
    save(directory, "policies.yaml", [
        s.replace("demos-expiry", NAMESPACE).replace("demos-odoo", NAMESPACE)
        .replace("demos-pilot", NAMESPACE) for s in policies
    ])
    save(directory, "engine.yaml", [
        s.replace("namespace: demos-pilot", "namespace: demos-browser")
        .replace("namespace: demos-odoo", "namespace: demos-browser")
        .replace("localhost/demos-pilot-dotnet:odoo-v1", IMAGE)
        .replace("pilot-runtime", "browser-runtime")
        .replace("            - name: DemosEngine__Template",
                 '            - {name: DEMOS_PILOT_BROWSER, value: "1"}\n'
                 '            - name: DemosEngine__Template') for s in engine[:5]
    ])

    def workload(doc):
        return (doc.replace("demos-expiry", NAMESPACE)
                .replace("expiry-runtime", "browser-runtime")
                .replace("expiry-schema-v1", "browser-schema-v1")
                .replace("DEMOS_PILOT_EXPIRY_FIXTURE", "DEMOS_PILOT_BROWSER")
                .replace("expiry-engine.", "odoo-engine.")
                .replace("localhost/demos-pilot-dotnet:expiry-v1", IMAGE))

    service, api, worker = documents("expiry/dotnet.yaml")
    if api.count("            - name: ConnectionStrings__Demos") != 1:
        raise ValueError("Unexpected API configuration")
    api = api.replace("            - name: ConnectionStrings__Demos", """            - name: DemosEngine__Template
              valueFrom:
                configMapKeyRef: {name: fixed-odoo-template, key: template}
            - name: DemosBrowser__Password
              valueFrom:
                secretKeyRef: {name: browser-runtime, key: browser-password}
            - name: ConnectionStrings__Demos""")
    save(directory, "dotnet.yaml", [workload(s) for s in (service, api, worker)])
    save(directory, "migration.yaml", [workload(s) for s in documents("expiry/migration.yaml")])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="new output directory outside the repository")
    render(parser.parse_args().directory)
