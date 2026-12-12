"""Stage a new offline Next.js pilot exclusively for hmlab-dotnet-dev."""
import argparse
from pathlib import Path
import runpy
import shutil
import tempfile

HERE = Path(__file__).resolve().parent
BROWSER = HERE.parent / "browser"


def replace_once(text, before, after):
    if text.count(before) != 1:
        raise ValueError(f"Browser deployment changed near {before!r}")
    return text.replace(before, after)


def render(directory):
    # Adapt a private copy so the browser pilot's files are never deployable
    # from the output path, even if rendering fails halfway through.
    with tempfile.TemporaryDirectory() as temp:
        stage = Path(temp) / "stage"
        runpy.run_path(str(BROWSER / "render.py"))["render"](stage, "hmlab-dotnet-dev")
        for path in stage.iterdir():
            text = path.read_text()
            for old, new in (("demos-browser", "demos-next"), ("demos_browser", "demos_next"),
                             ("odoo_browser", "odoo_next"), ("browser-runtime", "next-runtime"),
                             ("browser-password", "next-password"), ("browser-schema", "next-schema"),
                             ("dotnet:browser-v1", "dotnet:next-v1"), ("DemosBrowser__", "DemosNext__"),
                             ("DEMOS_PILOT_BROWSER", "DEMOS_PILOT_NEXT")):
                text = text.replace(old, new)
            if path.name == "deploy-offline":
                text = replace_once(text, "dotnet:next-v1; do", "dotnet:next-v1 next:next-v1; do")
                text = replace_once(text, "echo 'Browser pilot ready", """lab create -f frontend.yaml
lab rollout status deployment/demos-next --timeout=120s
echo 'Next.js pilot ready""")
            elif path.name == "restrict-role":
                text = text.replace("Browser Odoo", "Next.js Odoo")
            elif path.name == "policies.yaml":
                text += "---\n" + (HERE / "frontend-policies.yaml").read_text()
            if "browser" in text.lower():
                raise ValueError(f"Unexpected browser dependency in {path.name}")
            path.write_text(text)
        shutil.copy(HERE / "frontend.yaml", stage)
        shutil.copytree(stage, directory)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="new directory outside the repository")
    render(parser.parse_args().directory)
