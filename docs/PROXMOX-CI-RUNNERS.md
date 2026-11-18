# CI on the Proxmox host (self-hosted GitHub Actions runners)

`ci.yml` can run on single-use GitHub Actions runners on a VM on the Proxmox host `hmlab`
instead of GitHub-hosted runners. GitHub does not bill minutes on self-hosted runners. The
switch is one repository variable, so it can be undone without changing the code.

| Workload | Where it runs |
| --- | --- |
| `ci.yml` (guard, portal, UI, Store, SFTP, installer, charts, npm audit, image build and scan) | Proxmox runners when `CI_RUNS_ON` is set, otherwise GitHub-hosted |
| `publish-images.yml` (holds the registry password) | Always GitHub-hosted (see [Security](#security)) |
| Odoo addon build and check jobs (`build-runner.py`, `builds.mjs`) | Unchanged: they already run in the HMLAB cluster on Proxmox (`hmlab2`) |

Code: [`providers/hmlab/ci-runner/`](../providers/hmlab/ci-runner/). The live HMLAB cluster,
its VMs on `hmlab2`, and the GitHub settings stay as they are until an operator runs the steps below.

## Cost

Measured from the GitHub API for 15–18 November 2026, the first four days of this repository:

| | Value |
| --- | --- |
| Workflow runs / jobs | 381 / 4,676 (CI accounts for 98% of minutes) |
| Job runtime | 2,507 minutes |
| **Billed minutes** | **5,698**. GitHub rounds every job up to a whole minute, and most CI jobs take under a minute |
| Busiest days | 1,832 and 1,924 billed minutes |

| Option | Monthly cost at the measured pace (~1,425 billed min/day ≈ 43,000 min) |
| --- | --- |
| GitHub-hosted Linux, $0.006/min (2026 price) | **≈ $256**, less the account's included allowance (≈ $128 if activity halves) |
| Proxmox runners | **$0 GitHub charge.** The extra cost is power for `hmlab`, which is already running. Each 50 W of extra average draw adds about 36 kWh a month. |
| Proxmox runners, if GitHub brings back its postponed $0.002/min self-hosted fee | ≈ $86 |
| `publish-images.yml`, still on GitHub-hosted | ≈ 750 billed min a month (≈ $4.50), normally within the included allowance |

The trade-off is slower feedback. GitHub-hosted runs all ~13 CI jobs in parallel (about 1.5 minutes
per run). With three Proxmox runners, the jobs run in about five waves. Raise `MAX_RUNNERS` if
`hmlab` has spare memory. Merging the many sub-minute jobs would also help: it speeds up the
Proxmox runners and cuts the minutes billed whenever CI falls back to GitHub-hosted.

## How it works

```
GitHub ── job queued for [self-hosted, hmlab-ci]
   ▲
   │ JIT config (one runner, one job)
hmlab (Proxmox host, 10.0.0.50)
   hmlab-ci-controller.service (user hmlab-ci; holds the GitHub token)
   │ ssh root@VM with a forced command: "status" | "start <name>" (JIT on stdin)
   ▼
CI VM (4 vCPU / 8 GiB, Ubuntu cloud template 9000, nftables blocks 10.0.0.0/24)
   hmlab-ci-job@<name>.service, one per job:
     per-job bridge network
     <name>-dind    privileged dockerd, listens on 127.0.0.1:2375 inside the job only
     <name>         runner container (shares that network namespace), runs one job, exits
   then the containers, their volumes and the network are deleted
   hmlab-ci-mirror  Docker Hub pull-through cache (read-only proxy)
   hmlab-ci-refresh daily: rebuild runner image on latest official runner, prune
```

- The controller keeps `MAX_RUNNERS` runners active. It deletes its own offline runners on
  GitHub when they no longer run on the VM, for example after a VM reset.
- Runner image: `ghcr.io/actions/actions-runner:latest`, plus git, Python, `psql`, unzip and
  zstd. These are the tools `ci.yml` uses from `ubuntu-latest`. Node, Python versions, Helm and
  gitleaks are installed by the workflow steps as before.
- Caches work on both runner kinds: npm and pip through `setup-node`/`setup-python`, and Docker
  layers through `type=gha` in the CI image builds. The Docker Hub mirror avoids repeat pulls
  and anonymous rate limits.

## Setup

All commands run as root on `hmlab` from a checkout of this repository (`providers/hmlab/ci-runner`).

1. **Controller** (creates user `hmlab-ci`, its SSH key and the systemd unit; does not start yet):

   ```bash
   sh install-controller.sh <vm-address> 3
   ```

2. **VM.** Choose a free VM ID, the disk storage, a free static LAN address, the router and the
   resolver. The snippet storage must allow `snippets` content. Dry run first:

   ```bash
   VMID=<id> STORAGE=<storage> IPCONFIG='ip=<vm-address>/24,gw=<router>' DNS=<resolver> sh create-vm.sh
   ```

   ```bash
   VMID=<id> STORAGE=<storage> IPCONFIG='ip=<vm-address>/24,gw=<router>' DNS=<resolver> sh create-vm.sh --apply
   ```

   The script pins the VM's SSH host key in `/etc/hmlab-ci/known_hosts`, so the first connection
   needs no trust-on-first-use. First boot installs Docker and builds the runner image, which takes
   a few minutes. Check with:

   ```bash
   qm guest exec <id> -- docker image inspect hmlab-ci-runner:current --format '{{.Created}}'
   ```

3. **GitHub token.** Create a fine-grained personal access token with resource owner
   `heshammostafa77`, only the repository `odootec-saas-platform`, and repository permission
   **Administration: Read and write**. This permission is needed to create JIT runners and delete
   stale ones. Set a 90-day expiry. Store it without echoing it, and never in Git:

   ```bash
   (umask 077; read -rs TOKEN; printf '%s\n' "$TOKEN" > /etc/hmlab-ci/github-token); chown hmlab-ci:hmlab-ci /etc/hmlab-ci/github-token
   ```

   ```bash
   systemctl start hmlab-ci-controller && journalctl -u hmlab-ci-controller -n 20
   ```

   **Settings → Actions → Runners** should list three `hmlab-ci-…` runners as Idle.

4. **Switch CI** (repository variable, which the repository owner sets):

   ```bash
   gh variable set CI_RUNS_ON --body '["self-hosted","hmlab-ci"]'
   ```

   Open a test pull request and compare its CI with a GitHub-hosted run.

## Fallback and rollback

| Situation | Action |
| --- | --- |
| One run must use GitHub-hosted | **Actions → CI → Run workflow**, tick `github_hosted` |
| Runners down or misbehaving | `gh variable delete CI_RUNS_ON`, then re-run the queued jobs (queued self-hosted jobs wait for up to 24 hours otherwise) |
| Stop the runners | `systemctl disable --now hmlab-ci-controller`, then remove them from GitHub (next command) |
| Deregister all | `runuser -u hmlab-ci -- sh -c 'set -a; . /etc/hmlab-ci/controller.env; exec python3 -I /usr/local/lib/hmlab-ci/controller.py --deregister-all'` |
| Remove completely | After the steps above: `qm stop <id> && qm destroy <id>`, delete the `hmlab-ci-runner-<id>.yaml` snippet, revoke the token on GitHub, `rm -r /etc/hmlab-ci /usr/local/lib/hmlab-ci /etc/systemd/system/hmlab-ci-controller.service`, `userdel hmlab-ci` |

Without the variable, the workflow behaves exactly as before, so reverting this code is not
needed for a rollback. Fallback is manual: GitHub cannot reroute a job that was queued for an
unavailable self-hosted label.

## Security

- **Single-use runners.** Each job gets a JIT-registered ephemeral runner, a fresh Docker
  daemon and its own network. All of them are deleted afterwards, so no workspace, image, cache
  or credential carries over to the next job through Docker. Jobs on separate bridge networks
  cannot reach each other.
- **No long-lived secrets on the VM.** The VM never holds the GitHub token or registry
  credentials. It receives a JIT config that registers one runner. The config sits on tmpfs
  (`/run/hmlab-ci`) and is deleted before the runner starts, and it is passed to the container
  as an environment variable rather than in argv. `ci.yml` uses no repository secrets, and its
  `GITHUB_TOKEN` is read-only (`contents: read`).
- **Token on the hypervisor only.** The token is in `/etc/hmlab-ci/github-token` (0600, user
  `hmlab-ci`, read again on every API call so rotation needs no restart). The controller runs
  with systemd hardening and logs API status codes, never the token or JIT configs. The token's
  Administration permission covers repository settings, so root on `hmlab` is equivalent to
  repository admin. Rotate the token before it expires.
- **Privileged Docker-in-Docker.** Image builds need `--privileged`, and a job could use it to
  escape to the VM. The VM is therefore the isolation boundary. It runs only CI, has no
  secrets, and blocks the HMLAB LAN (Kubernetes API, RustFS, Proxmox UIs, the other VMs) except
  DNS to the configured resolvers. SSH is accepted only from `10.0.0.50` and only for the forced
  command. For this reason, **never give a job on these runners a secret**: a job that escaped
  could watch later jobs on the same VM. `publish-images.yml` stays on GitHub-hosted for the same
  reason, and the CI layer cache is never used for publishing.
- **Who can run code.** The repository is private, so only collaborators and Dependabot
  trigger runs. Dependabot PRs install new dependency code, which is the main reason jobs are
  isolated this way. Pull requests from forks always use GitHub-hosted runners (the `runs-on`
  expression checks `head.repo.fork`). If the repository ever becomes public, delete
  `CI_RUNS_ON` first: GitHub recommends against self-hosted runners for public repositories.
- **Firewall outside the guest (optional, stronger).** The nftables rules live inside the VM,
  so a job that escaped to the VM's root could remove them. The Proxmox firewall enforces the
  same policy from the host. Write `/etc/pve/firewall/<id>.fw`:

  ```
  [OPTIONS]
  enable: 1
  policy_in: DROP
  policy_out: ACCEPT

  [RULES]
  IN SSH(ACCEPT) -source 10.0.0.50
  OUT ACCEPT -dest <resolver> -p udp -dport 53
  OUT ACCEPT -dest <resolver> -p tcp -dport 53
  OUT DROP -dest 10.0.0.0/24
  ```

  It applies only when the datacenter firewall is enabled, which also turns on the host
  firewall rules. Check the host rules for the web UI (8006) and SSH before enabling it. The VM's
  `net0` already has `firewall=1`.
- **Freshness.** Unattended security upgrades run in the VM, and the runner image is rebuilt
  daily. To discard any state an escaped job could have left, take a `clean` snapshot after
  first boot (`qm snapshot <id> clean`) and roll back to it periodically
  (`qm rollback <id> clean && qm start <id>`). The controller deletes the stale runners
  afterwards.

## Operations

- Logs: `journalctl -u hmlab-ci-controller` on `hmlab`. In the VM, `qm guest exec <id> -- journalctl -u 'hmlab-ci-job@*' -n 50`.
- Capacity: `MAX_RUNNERS` is set in `/etc/hmlab-ci/controller.env` (restart the controller after a
  change). The per-job caps are `JOB_MEMORY` (default 3g) and `JOB_CPUS` (default 2) in the VM's
  `/etc/hmlab-ci/vm.env`, rendered by `create-vm.sh`.
- Tests: `scripts/check.sh` runs `providers/hmlab/ci-runner/tests` (controller reconcile logic,
  cloud-init rendering and input validation).

## Not yet verified

This change was written and tested offline. Nothing has been created on `hmlab`, and no runner or
repository variable exists on GitHub. The first real run must confirm the following:
`docker:29-dind` starts with the given flags, the store job's PostgreSQL service is reachable on
`localhost` through the shared network namespace, Trivy and Buildx work through
`DOCKER_HOST`, and `setup-python` 3.12 installs on the runner image's Ubuntu release.
