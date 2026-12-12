"""Stage two owner-bound Odoo slots exclusively for hmlab-dotnet-dev."""
import argparse
from pathlib import Path
import runpy
import shutil
import tempfile

from render_https import (ADMIN_ODOO_SECRET, CAPACITY_DOTNET_VERSION, CAPACITY_NAMESPACE, PUBLIC_POOL_VERSION,
                          expiry_preview_settings, public_pool_settings)

HERE = Path(__file__).resolve().parent
NEXT = runpy.run_path(str(HERE.parent / "next" / "render.py"))
replace_once = NEXT["replace_once"]
SLOTS = ("a", "b")


def slot(text, letter):
    return (text.replace("odoo-test", f"odoo-{letter}")
            .replace("odoo-postgres", f"odoo-{letter}-postgres")
            .replace("odoo_next", f"odoo_consultant_{letter}")
            .replace("pilot-admin", f"consultant-{letter}"))


def policies(text):
    result = []
    for document in text.strip().split("\n---\n"):
        if "app: odoo-test" in document:
            for letter in SLOTS:
                result.append(slot(document, letter).replace(
                    "name: odoo-to-database-and-dns", f"name: odoo-{letter}-to-database-and-dns"))
        else:
            result.append(document)
    result.append((HERE / "gateway-policies.yaml").read_text().strip())
    return "\n---\n".join(result) + "\n"


def render(directory):
    with tempfile.TemporaryDirectory() as temp:
        stage = Path(temp) / "stage"
        NEXT["render"](stage)
        for path in list(stage.iterdir()):
            text = path.read_text()
            for old, new in (("demos-next", "demos-consultant"), ("demos_next", "demos_consultant"),
                             ("next-runtime", "consultant-runtime"), ("next-schema", "consultant-schema"),
                             (":next-v1", ":consultant-v1"), ("DEMOS_PILOT_NEXT", "DEMOS_PILOT_CONSULTANT")):
                text = text.replace(old, new)
            if path.name == "odoo-runtime.py":
                for letter in SLOTS:
                    (stage / f"odoo-{letter}.py").write_text(slot(text, letter))
                path.unlink()
                continue
            if path.name == "odoo.yaml":
                text = "---\n".join(slot(text, letter) for letter in SLOTS)
            elif path.name == "engine.yaml":
                text = replace_once(text, "resourceNames: [odoo-test]", "resourceNames: [odoo-a, odoo-b]")
                text = text.replace("scale-odoo-test", "scale-odoo-slots")
            elif path.name == "dotnet.yaml":
                text = replace_once(text, """            - name: DemosNext__Password
              valueFrom:
                secretKeyRef: {name: consultant-runtime, key: next-password}""",
                                    "\n".join(f"""            - name: DemosConsultant__Password{letter.upper()}
              valueFrom:
                secretKeyRef: {{name: consultant-runtime, key: consultant-{letter}-password}}""" for letter in SLOTS))
            elif path.name == "frontend.yaml":
                text = replace_once(text, "          env:\n", '          env:\n            - {name: DEMOS_PILOT_CONSULTANT, value: "1"}\n')
            elif path.name == "policies.yaml":
                text = policies(text)
            elif path.name == "restrict-role":
                head, body = text.split("lab wait", 1)
                text = head + "".join(slot("lab wait" + body, letter).replace(
                    "Next.js Odoo", f"Consultant {letter} Odoo") for letter in SLOTS)
            elif path.name == "deploy-offline":
                text = (HERE / path.name).read_text()
            if any(value in text for value in ("odoo-test", "odoo_next", "demos-next", "next-v1")):
                raise ValueError(f"Unexpected Next pilot dependency in {path.name}")
            path.write_text(text)
        shutil.copy(HERE / "gateway.yaml", stage)
        shutil.copytree(stage, directory)


def render_capacity(directory, expiry=False):
    """Render the isolated queue, worker, engine and two additional slots."""
    def scope(text):
        return text.replace("demos-consultant", CAPACITY_NAMESPACE)

    def capacity_slots(text):
        for previous, added in zip(SLOTS, ("c", "d")):
            for prefix in ("odoo-", "odoo_consultant_", "consultant-"):
                text = text.replace(prefix + previous, prefix + added)
        return text

    def dotnet_image(text):
        return text.replace("localhost/demos-pilot-dotnet:consultant-v1",
                            f"localhost/demos-pilot-dotnet:{CAPACITY_DOTNET_VERSION}")

    def with_expiry(text):
        settings = "\n".join(f'            - {{name: {item["name"]}, value: "{item["value"]}"}}'
                             for item in expiry_preview_settings())
        return replace_once(text, "          env:\n", "          env:\n" + settings + "\n")

    with tempfile.TemporaryDirectory() as temp:
        stage = Path(temp) / "stage"
        render(stage)
        directory.mkdir()
        for filename in ("namespace.yaml", "queue.yaml", "db-init.sh", "odoo-template.txt"):
            (directory / filename).write_text(scope((stage / filename).read_text()))
        odoo = capacity_slots(scope((stage / "odoo.yaml").read_text()))
        if expiry:
            marked = []
            for doc in odoo.split("\n---\n"):
                if "kind: StatefulSet\n" in doc:
                    if "  replicas: 1\n" in doc:
                        doc = replace_once(doc, "  replicas: 1\n", "  replicas: 0\n")
                    workload = next(line.split(": ", 1)[1] for line in doc.splitlines()
                                    if line.startswith("  name: "))
                    runtime = workload.removesuffix("-postgres") + "-runtime"
                    guard = f"""        - name: verify-allocation
          image: localhost/demos-pilot-postgres:17.12-v1
          imagePullPolicy: Never
          command: ["/bin/sh", "-ec", 'test -n "$EXPECTED_ALLOCATION" && test "$EXPECTED_ALLOCATION" = "$SECRET_ALLOCATION"']
          securityContext:
            allowPrivilegeEscalation: false
            capabilities: {{drop: ["ALL"]}}
          env:
            - name: EXPECTED_ALLOCATION
              valueFrom:
                fieldRef:
                  fieldPath: metadata.annotations['demos.odootec.com/allocation']
            - name: SECRET_ALLOCATION
              valueFrom:
                secretKeyRef: {{name: {runtime}, key: allocation-id}}
          resources:
            requests: {{cpu: 10m, memory: 8Mi}}
            limits: {{cpu: 100m, memory: 24Mi}}
"""
                    if "      initContainers:\n" in doc:
                        doc = replace_once(doc, "      initContainers:\n", "      initContainers:\n" + guard)
                    else:
                        doc = replace_once(doc, "      containers:\n",
                                           "      initContainers:\n" + guard + "      containers:\n")
                    doc = replace_once(doc, "metadata:\n  name:",
                                       'metadata:\n  labels: {demos.odootec.com/disposable: "true"}\n  name:')
                    doc = replace_once(doc, "    - metadata:\n        name:",
                                       '    - metadata:\n        labels: {demos.odootec.com/disposable: "true"}\n        name:')
                marked.append(doc)
            odoo = "\n---\n".join(marked)
        (directory / "odoo.yaml").write_text(odoo)
        for previous, added in zip(SLOTS, ("c", "d")):
            (directory / f"odoo-{added}.py").write_text(
                capacity_slots(scope((stage / f"odoo-{previous}.py").read_text())))
        source_policies = (stage / "policies.yaml").read_text()
        cutoff = "\n---\napiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n" \
                 "  namespace: demos-consultant\n  name: next-to-api-and-dns"
        (directory / "policies.yaml").write_text(capacity_slots(scope(source_policies.split(cutoff, 1)[0])) + "\n")
        engine = dotnet_image(capacity_slots(scope((stage / "engine.yaml").read_text())))
        engine = replace_once(engine, '            - {name: DEMOS_PILOT_CONSULTANT, value: "1"}',
                              '            - {name: DEMOS_PILOT_CONSULTANT, value: "1"}\n'
                              '            - {name: DemosEngine__RegisteredCapacity, value: "1"}\n'
                              f'            - {{name: DemosEngine__ConsultantNamespace, value: {CAPACITY_NAMESPACE}}}')
        if expiry:
            extra_rules = """
  - apiGroups: [apps]
    resources: [statefulsets]
    resourceNames: [odoo-c-postgres, odoo-d-postgres]
    verbs: [get, patch]
  - apiGroups: [""]
    resources: [secrets]
    resourceNames: [odoo-c-runtime, odoo-d-runtime]
    verbs: [get, patch]
  - apiGroups: [""]
    resources: [pods]
    resourceNames: [odoo-c-0, odoo-d-0, odoo-c-postgres-0, odoo-d-postgres-0]
    verbs: [get]
  - apiGroups: [""]
    resources: [persistentvolumeclaims]
    resourceNames: [filestore-odoo-c-0, filestore-odoo-d-0, data-odoo-c-postgres-0, data-odoo-d-postgres-0]
    verbs: [get, delete]""".rstrip()
            engine = replace_once(engine, "    verbs: [get, patch]", "    verbs: [get, patch]" + extra_rules)
        if expiry:
            engine = replace_once(with_expiry(engine), "          env:\n", "          env:\n"
                "            - name: DemosEngine__AdminOdooToken\n"
                "              valueFrom:\n"
                f"                secretKeyRef: {{name: {ADMIN_ODOO_SECRET}, key: token, optional: true}}\n")
        (directory / "engine.yaml").write_text(engine)
        worker = dotnet_image(scope((stage / "dotnet.yaml").read_text().rsplit("\n---\n", 1)[-1]))
        worker = replace_once(worker, '            - name: DemosEngine__BaseUrl',
                              f'            - {{name: DemosEngine__ConsultantNamespace, value: {CAPACITY_NAMESPACE}}}\n'
                              '            - name: DemosEngine__BaseUrl')
        if expiry:
            warning_mail = {
                "DemosEngine__WarningSeconds": "lead-seconds",
                "DemosRegistration__Smtp__Host": "host",
                "DemosRegistration__Smtp__Port": "port",
                "DemosRegistration__Smtp__From": "sender",
                "DemosRegistration__Smtp__Username": "username",
                "DemosRegistration__Smtp__Password": "password",
            }
            warning_env = "\n".join(
                f"            - name: {name}\n"
                f"              valueFrom:\n"
                f"                secretKeyRef: {{name: expiry-warning-smtp, key: {key}, optional: true}}"
                for name, key in warning_mail.items()
            )
            worker = replace_once(with_expiry(worker), "          env:\n", "          env:\n" + warning_env + "\n")
        (directory / "worker.yaml").write_text(worker)
        migration = dotnet_image(scope((stage / "migration.yaml").read_text()))
        (directory / "migration.yaml").write_text(migration)



def render_public_pool(directory):
    """Render only the new workloads, scoped engine, worker and schema migration."""
    with tempfile.TemporaryDirectory() as temp:
        preview = Path(temp) / "preview"
        render_capacity(preview, expiry=True)
        directory.mkdir()

        def promote(text):
            text = text.replace(CAPACITY_NAMESPACE, "demos-consultant")
            text = text.replace(CAPACITY_DOTNET_VERSION, PUBLIC_POOL_VERSION)
            for former, current in zip(expiry_preview_settings(), public_pool_settings()):
                text = text.replace(f'{former["name"]}, value: "{former["value"]}"',
                                    f'{current["name"]}, value: "{current["value"]}"')
            return text

        for name in ("odoo.yaml", "db-init.sh", "odoo-c.py", "odoo-d.py", "worker.yaml"):
            (directory / name).write_text(promote((preview / name).read_text()))
        engine = promote((preview / "engine.yaml").read_text())
        engine = replace_once(engine, "resourceNames: [odoo-c, odoo-d]", "resourceNames: [odoo-a, odoo-b, odoo-c, odoo-d]")
        (directory / "engine.yaml").write_text(engine)
        migration = promote((preview / "migration.yaml").read_text()).replace("consultant-schema-v1", "consultant-admin-controls-schema-v1")
        (directory / "migration.yaml").write_text(migration)
        policies = (preview / "policies.yaml").read_text().strip().split("\n---\n")
        pool_policies = [promote(policy) for policy in policies if any(
            f"  name: odoo-{slot}{suffix}" in policy for slot in ("c", "d")
            for suffix in ("-postgres-from-app", "-to-database-and-dns"))]
        if len(pool_policies) != 4:
            raise ValueError("Expected two isolated network policies per additional slot")
        (directory / "policies.yaml").write_text("\n---\n".join(pool_policies) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="new directory outside the repository")
    parser.add_argument("--capacity-preview", action="store_true", help="render the private capacity fixture")
    parser.add_argument("--public-pool", action="store_true", help="render the additive ERPUnity public pool")
    parser.add_argument("--expiry-preview", action="store_true", help="enable expiry only for the disposable capacity fixture")
    args = parser.parse_args()
    if args.public_pool:
        if args.capacity_preview or args.expiry_preview:
            parser.error("--public-pool uses its own expiry policy")
        render_public_pool(args.directory)
        raise SystemExit(0)
    if args.expiry_preview and not args.capacity_preview:
        parser.error("expiry requires --capacity-preview")
    if args.capacity_preview:
        render_capacity(args.directory, expiry=args.expiry_preview)
    else:
        render(args.directory)
