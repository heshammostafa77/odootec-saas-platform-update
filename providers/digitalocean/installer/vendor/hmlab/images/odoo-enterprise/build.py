#!/usr/bin/env python3
"""Build private amd64 Enterprise images from verified GitHub ZIP archives."""
import argparse
import hashlib
import json
import pathlib
import shutil
import subprocess
import tempfile
import zipfile

HERE = pathlib.Path(__file__).resolve().parent


def run(*command, capture=False):
    return subprocess.run(command, check=True, text=True,
                          stdout=subprocess.PIPE if capture else None).stdout


def source(archive, repository, version, destination):
    digest = hashlib.file_digest(archive.open("rb"), "sha256").hexdigest()
    root = f"{repository}-{version}/"
    with zipfile.ZipFile(archive) as bundle:
        commit = bundle.comment.decode("ascii")
        if len(commit) != 40 or any(c not in "0123456789abcdef" for c in commit):
            raise ValueError(f"{archive.name} has no valid source commit")
        for entry in bundle.infolist():
            if not entry.filename.startswith(root):
                raise ValueError(f"Unexpected path in {archive.name}")
            relative = pathlib.PurePosixPath(entry.filename[len(root):])
            if relative.is_absolute() or ".." in relative.parts:
                raise ValueError(f"Unsafe archive path in {archive.name}")
            target = destination.joinpath(*relative.parts)
            if entry.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.open(entry) as src, target.open("wb") as output:
                    shutil.copyfileobj(src, output)
    return {"commit": commit, "archive_sha256": digest}


def build(version, args):
    index = json.loads(run("docker", "buildx", "imagetools", "inspect", "--raw",
                           f"docker.io/library/odoo:{version}-20261102", capture=True))
    platforms = [item for item in index["manifests"]
                 if item.get("platform", {}).get("os") == "linux"
                 and item.get("platform", {}).get("architecture") == "amd64"]
    if len(platforms) != 1:
        raise ValueError("Expected exactly one linux/amd64 base image")
    base_digest = platforms[0]["digest"]
    with tempfile.TemporaryDirectory(prefix=f"hmlab-odoo-{version}-") as directory:
        context = pathlib.Path(directory)
        enterprise = source(args.sources / f"enterprise-{version}.zip",
                            "enterprise", version, context / "enterprise")
        themes = source(args.sources / f"design-themes-{version}.zip",
                        "design-themes", version, context / "themes")
        if not (context / "enterprise/web_enterprise/__manifest__.py").is_file():
            raise ValueError("Enterprise web addon is missing")
        tag = (f"{version}-ee{enterprise['commit'][:12]}-th{themes['commit'][:12]}"
               f"-b{base_digest.split(':')[1][:12]}")
        image = f"{args.registry}/odoo-enterprise:{tag}"
        run("docker", "buildx", "build", "--platform", "linux/amd64", "--load",
            "--provenance=false", "--progress=plain", "-f", str(HERE / "Dockerfile"),
            "--build-arg", f"BASE_IMAGE=docker.io/library/odoo@{base_digest}",
            "--build-arg", f"ODOO_VERSION={version}",
            "--build-arg", f"ENTERPRISE_COMMIT={enterprise['commit']}",
            "--build-arg", f"THEMES_COMMIT={themes['commit']}",
            "-t", image, str(context))
        run("docker", "run", "--rm", "--platform", "linux/amd64", "--entrypoint", "odoo", image, "--version")
        result = {"version": version, "image": image, "platform": "linux/amd64",
                  "base_digest": base_digest, "enterprise": enterprise, "themes": themes}
        args.output.mkdir(parents=True, exist_ok=True)
        (args.output / f"{version}.json").write_text(json.dumps(result, indent=2) + "\n")
        print("BUILT", image, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=pathlib.Path, required=True)
    parser.add_argument("--registry", required=True)
    parser.add_argument("--output", type=pathlib.Path, required=True)
    parser.add_argument("--versions", nargs="+", choices=["18.0", "19.0", "20.0"],
                        default=["18.0", "19.0", "20.0"])
    args = parser.parse_args()
    for version in args.versions:
        build(version, args)


if __name__ == "__main__":
    main()
