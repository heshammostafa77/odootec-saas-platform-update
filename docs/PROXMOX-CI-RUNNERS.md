# CI on the Proxmox host (self-hosted GitHub Actions runners)

`ci.yml` can run on single-use GitHub Actions runners on VM **210** (`hmlab-ci-runner`, 10.0.0.80) on the Proxmox
host `hmlab2` (`hmpve`, 10.0.0.70) instead of GitHub-hosted runners. GitHub does not bill minutes on self-hosted runners. The
switch is one repository variable, so it can be undone without changing the code.

| Workload | Where it runs |
| --- | --- |
| `ci.yml` (guard, portal, UI, Store, SFTP, installer, charts, npm audit, image build and scan) | Proxmox runners when `CI_RUNS_ON` is set, otherwise GitHub-hosted |
| `publish-images.yml` (holds the registry password) | On-demand runners on the separate publishing VM 211 when `PUBLISH_RUNNER=hmlab`, otherwise GitHub-hosted (see [Publishing runner](#publishing-runner)) |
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
| Proxmox runners | **$0 GitHub charge.** The extra cost is power for `hmlab2`, which is already running. Each 50 W of extra average draw adds about 36 kWh a month. |
| Proxmox runners, if GitHub brings back its postponed $0.002/min self-hosted fee | ≈ $86 |
| `publish-images.yml`, still on GitHub-hosted | ≈ 750 billed min a month (≈ $4.50), normally within the included allowance |

The trade-off is slower feedback. GitHub-hosted runs all ~13 CI jobs in parallel (about 1.5 minutes
per run). With three runners, a run took about 18.5 minutes, so the pool now has eight
runners on a 16 vCPU / 32 GiB VM, and since 2026-11-19 fourteen runners on 24 vCPU / 48 GiB, so a
full run (13 jobs) no longer waits for a free runner (`hmlab2` has 80 threads and about 180 GiB free). Merging the many sub-minute jobs would also help: it speeds up the
Proxmox runners and cuts the minutes billed whenever CI falls back to GitHub-hosted.

**2026-12-02:** VM 210 moved to the Proxmox host `hmlab3` (HP Z6 G4 Platinum, 112 threads) and grew to
48 vCPU / 96 GiB; each job now gets 4 CPUs / 6 GiB (`JOB_CPUS=4`, `JOB_MEMORY=6g`, edited in the VM's
`/etc/hmlab-ci/vm.env`), and the pool has 20 runners. The controller still runs on `hmlab2` and reaches
the VM over the LAN. The cloud-init snippet was left unchanged on purpose: changing it changes the instance ID
and reruns cloud-init. Rebuild with `JOB_CPUS=4 JOB_MEMORY=6g CORES=48 MEMORY=98304` to keep these values.
Layout: [handover 18](handover/18-proxmox-two-host-cluster.md).

## How it works

```
GitHub ── job queued for [self-hosted, hmlab-ci]
   ▲
   │ JIT config (one runner, one job)
hmlab2 / hmpve (Proxmox host, 10.0.0.70)
   hmlab-ci-controller.service (user hmlab-ci; holds the GitHub token)
   │ ssh root@VM with a forced command: "status" | "start <name>" (JIT on stdin)
   ▼
CI VM 210 on hmlab3 (10.0.0.80, 48 vCPU / 96 GiB, 120 GB nvme-fast, Ubuntu 24.04 template 9000,
        nftables blocks 10.0.0.0/24)
   hmlab-ci-job@<name>.service, one per job:
     per-job bridge network
     <name>-dind    privileged dockerd, listens on 127.0.0.1:2375 inside the job only
     <name>         runner container (shares that network namespace), runs one job, exits
   then the containers, their volumes and the network are deleted
   hmlab-ci-mirror  Docker Hub pull-through cache (read-only proxy)
   hmlab-ci-pkg-cache  npm, PyPI and Alpine cache (nginx, read-only proxy; VM 210 only)
   hmlab-ci-refresh daily: rebuild runner image on latest official runner, prune
   hmlab-ci-mirror-check every 15 min: drop mirror layer entries whose file expired, restart mirror
   unbound          caching resolver on 127.0.0.1 and 169.254.53.53 (dummy interface hmlab-dns)
```

- Mirror expiry (2026-12-09): the mirror records a cached layer once per repository that pulled it but
  stores the file once. When one repository's 7-day entry (`REGISTRY_PROXY_TTL=168h`) expires, the file is
  deleted while the other repositories still list it, and the mirror answers 200 with 0 bytes. Image jobs
  then fail in `setup-buildx-action` with "short read: expected N bytes but got 0" (an alpine layer shared
  by `moby/buildkit`, `node` and `postgres`). `hmlab-ci-mirror-check` (timer, every 15 minutes) removes
  those `_layers/sha256/<digest>` entries and restarts the mirror only when it removed one; the next pull
  fetches the layer from Docker Hub again.
- The controller keeps `MAX_RUNNERS` runners active. It deletes its own offline runners on
  GitHub when they no longer run on the VM, for example after a VM reset.
- Each runner unit stops after 6 hours (`RuntimeMaxSec`). The controller removes an idle runner
  from GitHub and stops it once it is `RECYCLE_SECONDS` old (default 5 hours; `0` turns this
  off), one per pass, oldest first, and starts a replacement. Before this, a pool started in one
  burst sat idle and expired all at once: on 2026-11-20 at 10:38 UTC three image jobs were
  assigned to runners in their last seconds and failed with "lost communication with the
  server". A runner that GitHub reports busy is never retired; if a job reaches it between the
  list and the removal, GitHub refuses the removal (422) and the runner is left alone.
- A runner unit still running 10 minutes after it started (`ORPHAN_SECONDS`, `0` turns this
  off) whose runner GitHub no longer lists is stopped and replaced. It can never get a job but
  would hold a pool slot until the 6-hour limit. On 2026-11-21 VM 210's launcher had no `stop`,
  so 10 retired runners kept their slots for an hour. A JIT runner is listed as soon as its
  config is made, so a starting runner is not mistaken for one.
- Runner image: `ghcr.io/actions/actions-runner:latest`, plus git, Python, `psql`, unzip and
  zstd. The image also holds the latest Node 24 (checked against nodejs.org's SHASUMS256) and
  Python 3.12 (the actions/python-versions build) in `/opt/hostedtoolcache`, so `setup-node` and
  `setup-python` do not download them over the HMLAB link. Downloads that stalled there for 10
  minutes cancelled two jobs on 2026-11-18. These are the tools `ci.yml` uses from `ubuntu-latest`. Node, Python versions, Helm and
  gitleaks are installed by the workflow steps as before.
- DNS: each VM runs Unbound. The HMLAB link loses plain DNS for about a minute at a time, which
  failed `actions/checkout` and downloads with "Could not resolve host". Unbound asks Cloudflare,
  Google and Quad9 over DNS-over-TLS (port 853), keeps answering names it has seen from its cache
  during an outage (`serve-expired`, up to a day), and resolves from the root servers itself if
  all three providers are unreachable. The VM uses it first in `/etc/resolv.conf` (the configured
  `DNS` resolver is the fallback). The job's Docker daemon and every container it starts get
  `--dns 169.254.53.53`; the firewall accepts port 53 on that address from containers only.
- Packet size: the HMLAB internet link carries at most 1492-byte packets (the ISP router at
  41.32.30.25 answers "mtu = 1492"), while all interfaces use 1500. Large transfers then depend on
  the router's "fragmentation needed" replies, and when one is lost the download hangs mid-way
  (seen as cache downloads stuck at 0 bytes, a 17-minute `apk add` ending in a TLS error, a hung
  `npm prune`). The VM firewall clamps the TCP MSS of every new connection from the VM, its jobs
  and builds inside jobs to 1452 (`chain clamp`, `--mss` in `render-user-data.py`), and
  `net.ipv4.tcp_mtu_probing=1` lets the VM's own connections recover. GitHub-hosted runners never
  used this link, which is why it did not show before. Other HMLAB machines (laptop, Kubernetes
  VMs) have the same exposure; the general fix is MSS clamping on the FortiGate.
- npm and pip on the Proxmox runners come from the VM's package cache, not the GitHub cache.
  GitHub cache lookups and downloads stalled for 6–10 minutes on the HMLAB link on 2026-11-19 and
  cancelled jobs. `hmlab-ci-pkg-cache` (nginx, `vm/pkg-cache.conf`) is connected to each job network
  as `pkgcache`, and `hmlab-ci-job` sets `NPM_CONFIG_REGISTRY=http://pkgcache:4873/` and
  `PIP_INDEX_URL=http://pkgcache:3141/simple/`. It fetches from registry.npmjs.org, pypi.org and
  files.pythonhosted.org over verified HTTPS, keeps package files for 30 days and indexes for 10
  minutes, and serves stale indexes while upstream fails (limit 20 GB). Jobs can only make it fetch
  from those registries; they cannot store content, so it cannot be poisoned by a pull request, and
  `npm ci` still checks every package against `package-lock.json`. Lockfiles keep their
  registry.npmjs.org URLs. If the container is missing, jobs use the registries directly.
- Alpine packages in image builds come from the same cache (port 8073, `/alpine/`, from
  dl-cdn.alpinelinux.org; indexes 10 minutes, packages 30 days). BuildKit cannot resolve
  `pkgcache`, so `scripts/ci/hmlab-buildkit-mirror.sh` passes its address as the build argument
  `ALPINE_MIRROR=http://<address>:8073/alpine`, and a Dockerfile that runs `apk add` rewrites a
  copy of `/etc/apk/repositories` and uses it with `--repositories-file` (the image keeps the
  standard repositories). apk checks the signed index and every package's hash. Without the cache
  (or one without the Alpine server, checked on port 8073) the argument is empty and apk uses
  dl-cdn directly. On 2026-11-23 dl-cdn gave HMLAB about
  34 KB/s: `apk add git` in the portal-catalog build ran past the 20-minute job limit and
  cancelled main's CI. Tested on VM 210: the first build fetched in 5 minutes, the second in 3 s.
- `ci.yml` uses the GitHub npm/pip cache only on GitHub-hosted runners (`GITHUB_CACHE`, same rule
  as `runs-on`). Docker layers use `type=gha` in the CI image builds on GitHub-hosted runs only.
  The Proxmox runners neither save that cache (uploading it stalled for 12+ minutes: HMLAB is on
  home ADSL with a slow uplink) nor read it: a fully cached build still downloads every layer
  from it to load the image, and on 2026-11-19 the 57 MB base layer took up to 15 minutes. They
  rebuild from the VM's Docker Hub mirror instead (about a minute per image). For the same reason the Trivy steps use the GitHub cache
  only on GitHub-hosted runners and download the vulnerability database otherwise. Downloads use
  `SEGMENT_DOWNLOAD_TIMEOUT_MINS=2` so a stalled download is dropped. The checkout's git fetch
  likewise aborts after 30 s under 100 KB/s (`GIT_HTTP_LOW_SPEED_LIMIT`/`_TIME`) and actions/checkout
  retries it: evening fetches had hung for 7-9 minutes (2026-11-24/25). `docker/build-push-action`
  writes no build summary and uploads no build record there either (`DOCKER_BUILD_SUMMARY`,
  `DOCKER_BUILD_RECORD_UPLOAD`): its post step once spent 16 minutes uploading 31 KB to GitHub. The Docker Hub mirror avoids
  repeat pulls and anonymous rate limits.
- Base images for image builds: the job's Docker daemon uses the mirror, but the image builder
  (BuildKit, started by `docker/setup-buildx-action` in its own container) did not, so every
  image job downloaded `node:24-alpine` (a 57 MB layer) from Docker Hub. On the evening of
  2026-11-19, with the copper line losing packets, that one download took 8–15 minutes per job.
  `scripts/ci/hmlab-buildkit-mirror.sh` (Proxmox runners only, before `setup-buildx-action`)
  resolves the mirror's address in the job network and passes it as `buildkitd-config-inline`;
  BuildKit cannot resolve the name `mirror` itself (its resolver is the VM's Unbound). Tested on
  VM 210: the layer came from the mirror in 0.5 s. Without a mirror the step writes no
  configuration; if the mirror fails mid-build BuildKit falls back to Docker Hub. Base images are
  pinned by digest, so the mirror cannot change what is built or published. In the first run,
  three of the four image jobs still downloaded the layer slowly: from the GitHub layer cache
  (`cache-from: type=gha`), which the Proxmox runners therefore no longer read.
- Checkout stalls: a connection to github.com sometimes hangs in the TLS handshake on the HMLAB
  link, and libcurl then waits its built-in 300-second connect timeout, which git cannot shorten
  (`http.lowSpeedTime` only applies once data flows; tested). On 2026-11-19 three checkouts hung
  exactly 5 minutes before `actions/checkout`'s retry succeeded in seconds. The runner image
  installs `vm/git-watchdog` as `/usr/bin/git` (the real git is `/usr/bin/git.hmlab-real`;
  `actions/checkout` calls git by that path). For `fetch`, `clone`, `ls-remote` and `pull` it
  adds `http.lowSpeedLimit=1000`/`http.lowSpeedTime=30` and stops the command (exit 128) when git
  and its helpers have read or written nothing for 60 seconds (`/proc/<pid>/io`); GitHub sends
  keep-alive data while it prepares a pack, so a working fetch keeps moving. `actions/checkout`
  then retries. Other git commands run the real git directly. `HMLAB_GIT_WATCHDOG=0` turns it
  off; `HMLAB_GIT_STALL_SECONDS` changes the limit.
- Slow connections: on 2026-12-09 a test from VM 210, its host and a LAN PC at the same time
  showed that each new connection to GitHub either runs at 2-7 MB/s or crawls at 30-150 KB/s for
  its whole life, about half of them crawling (the ISP path, not the VM). `ci.yml` stops a fetch
  under 100 KB/s for 30 s (curl 28), and `actions/checkout` gave up after three crawling
  connections; about 15 jobs failed that way from 2026-12-03 to 2026-12-09. `vm/git-watchdog` now
  also retries `fetch` and `ls-remote` on a new connection when they fail with a network error
  (curl 28, early EOF, a reset, a stall stop), up to `HMLAB_GIT_FETCH_ATTEMPTS` (default 4) times
  per call. Other failures, such as a missing ref, are not retried, and neither are `clone` and
  `pull`. git's own error lines stay in the job log, followed by
  `hmlab git: network error on attempt N of 4; retrying on a new connection`.
- Trivy and GitHub Actions come from local copies on the VM. Every image job used to install
  Trivy by cloning its repository from GitHub, download its vulnerability database (~30 s) and
  download 8 actions (~14 s); the Trivy install timed out twice on 2026-11-19 and failed the run.
  - The runner image contains Trivy (`TRIVY_VERSION` in `vm/Dockerfile`, checked against the
    release checksums; keep it at the version the pinned `trivy-action` installs).
  - The runner image also contains gitleaks (`GITLEAKS_VERSION` and `GITLEAKS_SHA256` in
    `vm/Dockerfile`, equal to the guard job's in `ci.yml`; the runner test checks this). The guard
    job uses it when the version matches and downloads otherwise, dropping a stalled download
    after 60 s under 1 KB/s. On 2026-11-23 the download took 4–6 minutes several times and once
    held the guard job until its 10-minute limit.
  - `hmlab-ci-cache-refresh` (timer: 5 minutes after boot and at 01:30, 07:30, 13:30 and 19:30
    UTC, after the database's 6-hourly publishing) downloads the database into `/var/lib/hmlab-ci/trivy/db-<time>` and
    switches the `current` link only after a complete download, keeping one previous copy. It
    also runs `hmlab-ci-prefetch-actions`, which keeps GitHub's tarballs of the actions in
    `/etc/hmlab-ci/actions.list` (rendered from `.github/workflows`), and the actions they use,
    in `/var/lib/hmlab-ci/actions`, and removes archives no longer listed.
  - `hmlab-ci-job` mounts both read-only into the runner and sets
    `ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE`, so the runner reads those actions instead of downloading
    them; any action not in the cache is downloaded as before.
  - `scripts/ci/hmlab-trivy.sh` (Proxmox runners only, before the first Trivy step) has the Trivy
    steps skip `setup-trivy` and read the VM's database in place (it is 1.7 GB unpacked, too much
    to copy per job): `cache-dir` points at the read-only copy, with `TRIVY_SKIP_DB_UPDATE=true`
    and `TRIVY_CACHE_BACKEND=memory`, only if it was built less than 24 hours ago. An image that
    needed Trivy's separate Java database would fail the scan visibly (it cannot be written
    there); none of the current images does. Otherwise Trivy
    downloads it, so a failing refresh never makes a scan use an old database. What is scanned and
    what fails a run do not change.
  - Jobs cannot write either copy. After a workflow changes a pinned action, copy a freshly
    rendered `actions.list` to the VMs; until then that action is downloaded per job.

## Setup

The scripts run as root on the Proxmox host (`hmlab` or `hmlab2`; the guard checks the host's own
address) from a copy of `providers/hmlab/ci-runner`. **Steps 1–3 were done on `hmlab2` on
2026-11-18** (see [Current state](#current-state)); steps 4–5 are pending.

1. **Template** (Ubuntu 24.04 cloud image, checked against Ubuntu's `SHA256SUMS`). The `local`
   storage must allow `snippets` content (`pvesm set local --content vztmpl,import,backup,iso,snippets`):

   ```bash
   TEMPLATE=9000 STORAGE=local-lvm sh create-template.sh --apply
   ```

2. **Controller** (creates user `hmlab-ci`, its SSH key and the systemd unit; does not start yet):

   ```bash
   sh install-controller.sh 10.0.0.80 8
   ```

3. **VM.** Dry run without `--apply` first:

   ```bash
   VMID=210 STORAGE=local-lvm IPCONFIG='ip=10.0.0.80/24,gw=10.0.0.1' DNS=1.1.1.1 sh create-vm.sh --apply
   ```

   The script pins the VM's SSH host key in `/etc/hmlab-ci/known_hosts`, so the first connection
   needs no trust-on-first-use. First boot installs Docker and builds the runner image, which
   takes a few minutes. Check with:

   ```bash
   qm guest exec 210 -- docker image inspect hmlab-ci-runner:current --format '{{.Created}}'
   ```

4. **GitHub token.** Create a fine-grained personal access token with resource owner
   `heshammostafa77`, only the repository `odootec-saas-platform`, and repository permission
   **Administration: Read and write** (create JIT runners, delete stale ones) and **Actions:
   Read-only** (the publishing controller reads queued workflow jobs). Set a 90-day expiry. On `hmlab2`, store it without echoing it, and never in Git:

   ```bash
   (umask 077; read -rs TOKEN; printf '%s\n' "$TOKEN" > /etc/hmlab-ci/github-token); chown hmlab-ci:hmlab-ci /etc/hmlab-ci/github-token
   ```

   ```bash
   systemctl start hmlab-ci-controller && journalctl -u hmlab-ci-controller -n 20
   ```

   **Settings → Actions → Runners** should list eight `hmlab-ci-…` runners as Idle.

5. **Switch CI** (repository variable, which the repository owner sets):

   ```bash
   gh variable set CI_RUNS_ON --body '["self-hosted","hmlab-ci"]'
   ```

   Open a test pull request and compare its CI with a GitHub-hosted run.

## Publishing runner

`publish-images.yml` receives the registry login, so it never shares a machine with CI, which runs
pull-request and Dependabot code. It has its own VM and its own controller on `hmlab2`:

| | CI | Publishing |
| --- | --- | --- |
| VM | 210 `hmlab-ci-runner`, 10.0.0.80, 48 vCPU / 96 GiB (on `hmlab3` since 2026-12-02) | 211 `hmlab-ci-publish`, 10.0.0.81, 8 vCPU / 16 GiB / 60 GB |
| Controller | `hmlab-ci-controller` (`MODE=pool`, 20 runners always waiting) | `hmlab-ci-publish-controller` (`MODE=on-demand`, at most 3) |
| Runner names / labels | `hmlab-ci-…` / `self-hosted, linux, x64, hmlab-ci` | `hmlab-pub-<run id>-…` / only `hmlab-publish-<run id>` |
| Switch | `CI_RUNS_ON` | `PUBLISH_RUNNER=hmlab` |

How the publishing controller works:
- It starts a runner only when `publish-images.yml` has a **queued job on `main`** (a push or
  manual run) that asks for `hmlab-publish-<that run's id>`. No runner waits idle.
- Each runner is labelled for that run only. A JIT runner gets exactly the labels it is given,
  with no `self-hosted`, `linux` or `x64` (checked on 2026-11-18). A workflow from a branch cannot
  be scheduled onto it unless it names that exact run id while the runner exists, and no runner
  is started for branch runs.
- Runners of finished runs that are still idle are stopped (`hmlab-ci-launch stop`).
- The registry login lives in the job and is deleted with the runner container; nothing is
  stored on the VM. The VM reaches `registry.dev.odootec.com` through its public address (HTTP 401
  from inside), so its LAN-blocking firewall needs no exception.

The publishing controller also reads workflow runs and jobs, so the token needs
**Actions: Read-only** in addition to Administration: Read and write.

Setup (done on 2026-11-18): `sh install-publish-controller.sh 10.0.0.81 3`, then
`ROLE=publish VMID=211 STORAGE=local-lvm IPCONFIG='ip=10.0.0.81/24,gw=10.0.0.1' DNS=1.1.1.1 sh create-vm.sh --apply`,
then `systemctl start hmlab-ci-publish-controller` and `gh variable set PUBLISH_RUNNER --body hmlab`.
In use since 2026-11-19: the first trial lost one image to a HMLAB link outage and was rolled
back; the second
([44484131831](https://github.com/heshammostafa77/odootec-saas-platform/actions/runs/44484131831))
published all three images on VM 211 in about 2 minutes.
Rollback: `gh variable delete PUBLISH_RUNNER` (back to GitHub-hosted), then optionally
`systemctl disable --now hmlab-ci-publish-controller` and `qm stop 211 && qm destroy 211`.

## Fallback and rollback

| Situation | Action |
| --- | --- |
| One run must use GitHub-hosted | **Actions → CI → Run workflow**, tick `github_hosted` |
| Runners down or misbehaving | `gh variable delete CI_RUNS_ON`, then re-run the queued jobs (queued self-hosted jobs wait for up to 24 hours otherwise) |
| Stop the runners | `systemctl disable --now hmlab-ci-controller`, then remove them from GitHub (next command) |
| Deregister all | `runuser -u hmlab-ci -- sh -c 'set -a; . /etc/hmlab-ci/controller.env; exec python3 -I /usr/local/lib/hmlab-ci/controller.py --deregister-all'` |
| Remove completely | After the steps above: `qm stop 210 && qm destroy 210`, delete the `/var/lib/vz/snippets/hmlab-ci-runner-210.yaml` snippet, revoke the token on GitHub, `rm -r /etc/hmlab-ci /usr/local/lib/hmlab-ci /etc/systemd/system/hmlab-ci-controller.service`, `userdel hmlab-ci` |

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
  Administration permission covers repository settings, so root on `hmlab2` is equivalent to
  repository admin. Rotate the token before it expires.
- **Privileged Docker-in-Docker.** Image builds need `--privileged`, and a job could use it to
  escape to the VM. The VM is therefore the isolation boundary. It runs only CI, has no
  secrets, and blocks the HMLAB LAN (Kubernetes API, RustFS, Proxmox UIs, the other VMs) except
  DNS to the configured resolvers. SSH is accepted only from `10.0.0.70` and only for the forced
  command. For this reason, **never give a job on these runners a secret**: a job that escaped
  could watch later jobs on the same VM. For the same reason `publish-images.yml`, which holds the
  registry password, never runs on the CI VM: it uses GitHub-hosted runners or the separate
  publishing VM 211, and the CI layer cache is never used for publishing.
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
  IN SSH(ACCEPT) -source 10.0.0.70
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
  change). The per-job caps are `JOB_MEMORY` (default 3g, live 6g) and `JOB_CPUS` (default 2, live 4) in the VM's
  `/etc/hmlab-ci/vm.env`, rendered by `create-vm.sh`.
- Package cache: `docker logs hmlab-ci-pkg-cache` on VM 210; responses carry `X-Hmlab-Cache`
  (`HIT`, `MISS`, `STALE`). The daily refresh recreates it when `pkg-cache.conf` or the image
  changes, then reattaches it (alias `pkgcache`) to every runner network already waiting for a
  job. Before that step existed, the 2026-11-23 rollout left 11 waiting runners without
  `pkgcache` and their pip installs failed. Rollback: remove the `pkgcache` block from `/usr/local/sbin/hmlab-ci-job` (new jobs use
  the registries) and `docker rm -f hmlab-ci-pkg-cache`. Jobs then install straight from the
  registries: slower, but correct.
- DNS: `qm guest exec <id> -- unbound-control stats_noreset` (cache hits, `num.expired` answers
  served during outages); `ss -tn '( dport = :853 )'` shows the DNS-over-TLS connections.
  Rollback on a VM: remove the two `--dns "$DNS_RESOLVER"` flags from `/usr/local/sbin/hmlab-ci-job`,
  run `ln -sf ../run/systemd/resolve/stub-resolv.conf /etc/resolv.conf`, then `systemctl disable --now unbound`.
- Local copies: `systemctl status hmlab-ci-cache-refresh` and `journalctl -u hmlab-ci-cache-refresh`
  in the VM; `readlink /var/lib/hmlab-ci/trivy/current` names the database in use. Jobs log
  "Vulnerability database from the runner VM, built …" and the runner logs "Found action archive"
  for each cached action. Rollback: `systemctl disable --now hmlab-ci-cache-refresh.timer` and
  `rm -rf /var/lib/hmlab-ci/trivy /var/lib/hmlab-ci/actions`; jobs then download as before.
- Tests: `scripts/check.sh` runs `providers/hmlab/ci-runner/tests` (controller reconcile logic,
  cloud-init rendering and input validation).

## Current state

On 2026-11-18, steps 1–3 were done on `hmlab2` at the owner's request:
- `local` storage now allows `snippets`.
- Template **9000** `ubuntu-2404-cloud` is on `local-lvm`; the image matched Ubuntu's SHA256SUMS.
- VM **210** `hmlab-ci-runner` runs at 10.0.0.80. It was created with 4 vCPU / 8 GiB and 60 GB on `local-lvm`, and resized
  the same day (see [In use](#in-use-since-2026-11-18)).
  It has autostart enabled and the snippet `/var/lib/vz/snippets/hmlab-ci-runner-210.yaml` (0600).

Checks on the VM:
- Docker, the firewall and the guest agent are active.
- `hmlab-ci-runner:current`, `docker:29-dind` and `registry:3` are present, and `hmlab-ci-mirror` runs.
- The daily refresh timer is armed. The disk is 10% used.
- Over SSH with the pinned host key, the controller key gets `status`; any other command returns
  the usage message (exit 64).
- During first boot, pulls from Docker Hub and api.github.com timed out intermittently, even with
  the VM's firewall stopped. They succeeded once the first-boot downloads (~1 GB) finished.
  `hmlab2` itself was unaffected. Watch for this on the first CI runs.
- `cloud-init schema` reported `ssh_genkeytypes: []`; the renderer now emits `['ed25519']` for
  new VMs. VM 210 is unaffected, because its supplied host key is in use.

The controller service is enabled but **not started**: there is no `/etc/hmlab-ci/github-token`
yet, so no runner is registered on GitHub and `CI_RUNS_ON` is unset. CI still runs on
GitHub-hosted runners. Next: steps 4 and 5 (token, then the variable).

## In use since 2026-11-18

The controller started with the owner's token, and `CI_RUNS_ON` was set to
`["self-hosted","hmlab-ci"]`.
- **First full run on the Proxmox runners:**
  [run 44383648169](https://github.com/heshammostafa77/odootec-saas-platform/actions/runs/44383648169)
  on `main` passed all 13 jobs. These include the Store with its PostgreSQL service, all three
  image builds with Trivy through `DOCKER_HOST`, gitleaks over the full history, and the
  installer's `setup-python`. The items previously listed as not verified are covered by this run.
- **Wall time with three runners:** about 18.5 minutes, against about 1.5 minutes on GitHub-hosted
  runners. Jobs queued for runners, and downloads over the HMLAB WAN are slow: the guard job took
  about 6 minutes and image builds 3–5 minutes each. When several sessions had PRs open, runs also
  waited for each other.
- **Network drops:** intermittent DNS and TLS timeouts were seen on `hmlab2` and the laptop at the
  same time. Jobs survived them; the runner retries its connection to GitHub.
- **Logging:** `hmlab2`'s journald stores only warnings and above (`MaxLevelStore=warning`), so the
  controller unit sets `SyslogLevel=warning` to keep its status lines.
- **Resized the same evening (owner approved).** The controller was stopped and the three busy jobs
  were left to finish, so none was cancelled. VM 210 was then shut down and set to 16 vCPU /
  32 GiB with a 120 GB disk. Cloud-init did not grow the partition on that boot, so it was grown
  online with `growpart /dev/sda 1 && resize2fs /dev/sda1`. `MAX_RUNNERS` went from 3 to 8. The
  script defaults now match: `create-vm.sh` 16 / 32768 / 120G, `install-controller.sh` and
  `controller.py` 8.
- **Main runs no longer cancel each other.** With eight runners a run takes about 9–10 minutes,
  and merges from parallel sessions arrived about every 8 minutes. Four `main` runs in a row were
  cancelled by the next push (none had a failing job), leaving `main` without a full result after
  `d24ad86`. `ci.yml` now cancels only superseded pull-request runs. Push and manual runs get one
  concurrency group per commit, so they can queue behind each other on the runners but always
  finish.
- **A PR stuck in the queue:** start CI by hand with `github_hosted` ticked on the PR branch. That
  checks the same commit on GitHub-hosted runners in about 1.5 minutes (done for PR #159).
