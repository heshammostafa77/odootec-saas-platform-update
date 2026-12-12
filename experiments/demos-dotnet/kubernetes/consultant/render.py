"""Stage two owner-bound Odoo slots exclusively for hmlab-dotnet-dev."""
import argparse
from pathlib import Path
import runpy
import shutil
import tempfile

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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="new directory outside the repository")
    render(parser.parse_args().directory)
