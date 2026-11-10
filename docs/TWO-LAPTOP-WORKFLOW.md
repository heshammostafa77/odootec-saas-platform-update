# Continue the installer from either laptop

The GitHub `main` branch of `heshammostafa77/odoo-kubernetes-platform` is the
shared source of truth for the new installer. The old `hmlab-odoo-platform` repo
continues to manage the existing lab. Do not implement the cloud installer in
both repositories or deploy these previews onto HMLAB.

## At the start of a session

```sh
git status --short
git switch main
git pull --ff-only origin main
python scripts/handover.py
git switch -c codex/next-offline-review
```

Switch/pull only with a clean work tree. If there are local changes or divergence,
inspect and preserve them; never force/reset another laptop's work. Use a new
`codex/<package>-<description>` branch name if the example branch already exists.
The local repository path can differ between laptops; commands run from its root.
Python 3.10+, Node 24+, Helm and Git Bash on Windows are needed for the existing
checks. `py -3` may replace `python` on Windows. No kubeadm installation is needed
on the management laptop.

Read AGENTS.md, docs/CHECKPOINT.md and the next entry in WORK-PACKAGES.json.
The JSON queue is ordered, dependency-checked and tracked in Git. The handover
command is local/read-only; it does not fetch, create a cluster, or certify that
your branch matches remote main. It prints the exact next eligible package and
whether the working tree is clean. Do not infer progress from chat history.

## Unit of work

The 20 source packages split the four major steps into reviewable checkpoints. Complete
one package with its acceptance tests and evidence; commit/push at every boundary.
If a package needs multiple sessions, record partial work and a precise next
operation in CHECKPOINT.md, keeping its status pending. A planner test is not
completion evidence for runtime integration. Source fixtures are not real-cluster
acceptance. Do not mark dependencies complete merely to enable later packages.

| Major step | Packages |
|---|---|
| 1. Cloud lifecycle | 1A admission planner; 1B cleanup planner; 1C runtime/snapshots/reservations; 1D object-store snapshots; 1E rollout/rollback/deletion integration; 1F RBAC/regression audit |
| 2. Installer | 2A dependency locks/Terraform validation; 2B preflight; 2C fresh credentials; 2D DNS/TLS/network dependencies; 2E resumable update engine; 2F health/smoke plans |
| 4. Prepared pilot execution | 4A saved plans; 4B native bootstrap/credentials; 4C separate native pilot; 4D tests/runbook |
| 3. Portal | 3A maintained package; 3B feature integration; 3C offline parity; 3D cloud-test candidate/runbook |

See WORK-PACKAGES.json for dependencies, acceptance criteria and handover notes.
Current progress: all 20 source packages (1A–1F, 2A–2F, 3A–3D, 4A–4D)
are complete for repository preparation. Read CHECKPOINT-4.md and LIVE-DEPLOYMENT.md.
**Next action: wait for the user's decision to start DigitalOcean services.**
Do not run authorization, provider discovery, Terraform plan/apply, bootstrap,
credentials or activation merely because source preparation is complete. No cloud
resources, DNS changes, image transfers or HMLAB changes are authorized now.
Local prepare/review and synthetic tests remain available on either laptop.

Private runtime journals are excluded from Git. Once a deployment is authorized,
use one operator at a time and transfer its private journals securely before
switching laptops; never recreate state or adopt resources to bypass a lost journal.

## Before leaving a laptop

1. Run `python scripts/check.py`. Record actual test counts, failed/skipped checks,
   and provider/schema/real-cluster checks that have not run.
2. Update CHECKPOINT.md with package, changes, exact next action and blockers.
   Update WORK-PACKAGES.json only when its acceptance criteria are satisfied.
3. Review `git diff`/`git diff --cached --check`, then commit reviewed source.
   Keep configs, state, credentials, source/image archives and runtime evidence
   outside Git. Record sanitized evidence paths/commands, not secret output.
4. Push the task branch, update main by reviewed fast-forward, and push main.
   Verify clean status and local main equals remote main. Do not force push.

```sh
git push -u origin codex/your-package-branch
git switch main
git pull --ff-only origin main
git merge --ff-only codex/your-package-branch
git push origin main
git status --short
```

If a fast-forward fails, stop that publication path and reconcile both laptops'
work; do not reset or overwrite. The next laptop starts by pulling main again.

## What travels outside Git

Each laptop has its own ignored deployment config and authorized credentials.
Context names can differ; select explicitly and verify cluster identity. Never
copy an existing lab kubeconfig into Git or reuse HMLAB as a disposable test.

Odoo image preservation remains a home-LAN task. Copy only the solution images
to an independent private registry or checksum-verified OCI archives and test
pull/import later. Existing databases, attachments, sessions and backups are
excluded. No image binaries are transferred by this development workflow.
