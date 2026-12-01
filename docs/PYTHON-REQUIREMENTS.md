# Python packages from requirements.txt (Odoo.sh style)

A non-empty `requirements.txt` at the root of a project repository is installed automatically on every
build: Development checks and instances, Staging and Production all run on the same image with the packages.
Owner decision 2026-12-01 (Hesham): install like Odoo.sh, so pip resolves dependencies and may build source
packages, inside a locked-down pod.

Code: `apps/portal/chart/app/python-deps.mjs` (rules, Job), `apps/portal/chart/app/deps-publisher.py` (layer and
push), `apps/portal/chart/app/builds.mjs` (`installing` phase), `apps/portal/chart/templates/python-dependencies.yaml`
(namespace, PyPI proxy, policies), `providers/hmlab/registry` (`depsPush`).

## What a customer sees

- The build card shows **Installing Python packages…** before the checks the first time a file is built.
  The next builds with the same file (and the same platform image) reuse the image and start the checks at once.
- **Logs → pip.log** (Production, Staging, and Development branches while their instance runs) and the build's **Full log** show pip's output, the packages added and, on failure, pip's own
  error (for example `No matching distribution found for nope==9`). The build fails before any check runs;
  Production is never touched.
- Removing `requirements.txt` (or emptying it) puts the project back on the platform image at the next build.
- A package that breaks Odoo (for example an incompatible upgrade of a library Odoo uses) fails the isolated check
  like any other error.

Accepted lines: PyPI requirements (`name`, extras, version specifiers, markers, `--hash`), comments, and the options
`--pre`, `--prefer-binary`, `--only-binary`, `--no-binary`, `--require-hashes`. Refused with a readable message:
Git/URL/local path requirements, `-e`, `-r`, `-c`, index/link/trusted-host options, environment variables, `odoo`
and `pip`, more than 300 packages or 64 KiB.

Not available (the previous "administrator-built image" rule stays): Odoo 10 projects, SaaS and Demo projects (their
release pins compare the image), and projects whose image is not in the platform registry.

## How it works

1. The portal reads `requirements.txt` from the exact commit archive and checks it.
2. Cache key: `sha256(builder version, platform image digest, sha256 of the file)`. The image is
   `<registry>/project-deps/<production project>@sha256:…`; the cache entry is ConfigMap `pydeps-<key>` in the
   projects namespace. Staging and Development branches of a project share it.
3. On a miss, a Job `<build>-deps` runs in namespace `hmlab-python-deps`:
   - `install` (untrusted, runs pip and package build scripts): the platform Odoo image as uid 100, read-only root,
     no capabilities, no service account token, no Secret. `pip install --user` with `PYTHONUSERBASE=/deps/user`:
     requirements the image already satisfies are kept, others are installed beside the system packages without
     uninstalling them (same as Odoo.sh). Network: the in-namespace PyPI proxy only.
   - `publish` (trusted, `python3 -I`, standard library): reads `/deps` read-only as hostile data (no links followed,
     regular files and directories only, ownership root, no set-id bits, 2 GiB / 200,000 files cap) and writes one
     layer: `site-packages` → `/usr/local/lib/python3.N/dist-packages` (ahead of the system packages on `sys.path`),
     `bin` → `/usr/local/bin`. Base layers are mounted from `odoo-platform` (no download); the image is pushed to
     `project-deps/<project>` with an account that can push nowhere else.
4. The portal records the image in the cache and starts the build again: the checks, the Development instance and
   the rollout use it, and the pod template annotation `hmlab.io/base-image` keeps the platform image so the next
   build starts from it (no stacked layers). Staging follows Production's platform image, not its package image.
5. The build runner accepts a non-empty `requirements.txt` only when `BUILD_REQUIREMENTS_SHA256` (set by the portal
   for an image built for exactly that file) matches; otherwise it refuses it as before.

## Network and accounts

| Pod | Ingress | Egress |
| --- | --- | --- |
| builder (`hmlab.io/python-deps-builder`) | none | DNS, `pypi-proxy:8080`, registry pod `:8080` |
| `pypi-proxy` (nginx, read-only cache) | builder pods | DNS, TCP 443 outside private ranges; it only proxies `pypi.org` and `files.pythonhosted.org` with TLS verification |

The workload admission policy (`templates/workload-policy.yaml`) admits `<host>/project-deps/<project>@sha256:…` when
this feature is enabled; without it the check Job is refused with "may only run allowed images" (found in the first
live test, 2026-12-01).

The portal's Role in `hmlab-python-deps`: create ConfigMaps, get/create Jobs, list pods, read pod logs.

Registry (`providers/hmlab/registry`, `depsPush.enabled`): `location /v2/project-deps/` takes writes only from
`/auth/deps-push-htpasswd`; any request URI there with `..`, `%2e`, `%2f`, `%5c` or `//` is refused (400) at server
level. The registry's NetworkPolicy admits `extraIngressNamespaces` (here `hmlab-python-deps`).

## Setup on HMLAB (one time, before enabling)

Secrets are created by hand on `k8s-cp01`; never put them in Git or chat.

1. Create the builder account `hmlab-deps` with a new random password. Add it to the registry auth Secret
   `hmlab-platform/hmlab-registry-auth`: append its line to `htpasswd` (read access) and put it alone in a new key
   `deps-push-htpasswd`. Use bcrypt like the existing lines (`$2y$`; the registry rejects apr1), for example Python `bcrypt` on k8s-cp01.
2. Upgrade `hmlab-registry` with `providers/hmlab/registry/values-hmlab.yaml` (adds the location and the ingress rule).
   Check that `hmlab-build` still pushes and `hmlab-deps` cannot push to `odoo-platform`.
3. Upgrade `platform-setup` (creates `hmlab-python-deps`, the proxy, the policies and the publisher ConfigMap).
4. In `hmlab-python-deps` create Secret `hmlab-python-deps-push` (keys `username`, `password`) and a copy of
   `hmlab-registry-pull`.
5. Upgrade `platform-ui-preview` (the `Installing Python packages…` label).
6. Test with a project branch: push a `requirements.txt` with one package, check pip.log, the check, and
   `python3 -c "import <package>"` in the Shell; push the same file again (cache hit); remove the file (platform image).

Rollback: `platform-setup` to its previous revision first (builds with a requirements file are refused again;
running projects keep their package images, which stay in the registry), then `hmlab-registry`. The namespace and
its Secrets can stay or be deleted by hand.

## Limits and follow-ups

- Packages that need compilers or system libraries not in the Odoo image fail to build (same as Odoo.sh).
- Project package images are not garbage-collected yet; each is one layer of usually 1-200 MB in the 50 GiB
  registry volume. Deleting a project leaves its `project-deps/<project>` repository.
- The proxy cache is an `emptyDir` (lost on restart).
