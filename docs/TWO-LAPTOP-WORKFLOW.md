# Repeated work across two laptops

Repository: `heshammostafa77/hmlab-odoo-platform` (private).
Both laptops keep separate clones and separate SSH identities. Git synchronizes
committed source and documentation, not Codex chat history, browser sessions,
uncommitted files, Kubernetes data, secrets or downloaded Enterprise sources.
The original Mac can be off; the new laptop connects directly to HMLAB over LAN/VPN.

## First setup on each laptop

Install Git, Node.js 24, Python 3 and an SSH client. Helm 3 and kubectl are useful
locally; alternatively run them on `k8s-cp01` using its existing configuration.
Set your Git author name/email locally. Author identity is separate from SSH authentication.

Create a dedicated SSH key on the new laptop and add its public key to your own
GitHub account. Do not commit or transfer its private key through this repository.
An example SSH host alias (adjust IdentityFile to that laptop's key):

```sshconfig
Host github-hesham77
    HostName ssh.github.com
    Port 443
    User git
    IdentityFile ~/.ssh/id_ed25519_hesham77
    IdentitiesOnly yes
```

```sh
ssh -T github-hesham77
# GitHub may return exit status 1 even when authentication succeeds.
git clone git@github-hesham77:heshammostafa77/hmlab-odoo-platform.git
cd hmlab-odoo-platform
scripts/setup-laptop.sh
git config --local user.name 'YOUR NAME'
git config --local user.email 'YOUR VERIFIED GITHUB EMAIL'
```

A clone through HTTPS is also supported using GitHub's normal credential manager.
Never put a token in the remote URL.

Ask the HMLAB administrator to authorize the new laptop's public key for the
appropriate server account. GitHub authorization does not grant server access.
Use `docs/ssh-config.example` as an alias template. Keep the laptop on home LAN or
an authorized VPN; verify host fingerprints through a trusted channel instead of
disabling SSH host checks. Server-side `sudo`/Kubernetes rights must also exist.

Open the cloned folder as the Codex project. Start with:

> Read AGENTS.md, HANDOVER.md and docs/CHECKPOINT.md. Inspect git status and the
> current remote state before continuing. Never retrieve or publish secrets.

## Start a session

```sh
scripts/sync.sh start
# Clean working tree required; pull is fast-forward only.
git switch main
git pull --ff-only origin main
git switch -c codex/my-next-task
```

If continuing an existing branch on the other laptop, fetch and switch to that
branch instead of creating another branch with the same task. Coordinate one
active writer per branch. Different tasks can use separate branches, but avoid
concurrent production deployments from the two laptops.

## Finish before switching laptops

After editing a static portal asset with a tracked gzip copy under `apps/portal/chart/app/`,
regenerate its Helm asset before staging both files. For example:

```sh
gzip -n -9 -c apps/portal/chart/app/projects.html > apps/portal/chart/app/projects.html.gz
```

```sh
scripts/check.sh
git diff
# Stage only reviewed files, not the whole workspace blindly.
git add path/to/reviewed-file HANDOVER.md docs/CHECKPOINT.md
# The hook scans the indexed content, including staged deletions/changes.
git commit -m 'Describe the completed change'
scripts/sync.sh finish
```

Then on the second laptop use `scripts/sync.sh start` on the same branch. A push
here preserves code; it does not synchronize open terminal processes or your chat.
Git ignores `.local/`, which is available for laptop-specific notes/configuration.
Do not rely on ignored files being available on the second laptop.

## Integrate a completed branch

Use a reviewed pull request into `main`, or for a single-operator change:

```sh
git switch main
git pull --ff-only origin main
git merge --ff-only codex/my-next-task
git push origin main
```

If fast-forward fails, stop and inspect `git log --oneline --graph --all`.
Resolve divergent work on a branch or through a PR. Never use `git push --force`,
`git reset --hard`, or automated stashing to make a laptop appear synchronized.

## What is deliberately not synchronized

- SSH keys, kubeconfigs, passwords, app private keys, Cloudflare tokens and registry credentials.
- Full database backups, SQL dumps, raw test evidence, cookies and recordings.
- Enterprise/theme ZIP archives and extracted proprietary source.
- Codex application configuration and the full transcript of the previous chat.

Existing platform secrets and databases stay on the cluster; RustFS retains
backups independently of the laptops. This Git repository is a source handover,
not a disaster-recovery backup of the lab or its credentials.

## Windows Git Bash

Run the `.sh` scripts in Git Bash, for example from PowerShell:

```powershell
& 'C:\Program Files\Git\bin\bash.exe' scripts/setup-laptop.sh
& 'C:\Program Files\Git\bin\bash.exe' scripts/check.sh
```

The scripts and commit hook use `scripts/python.sh`, which finds Python 3 through
`python3`, `python`, the Windows `py` launcher, or a standard per-user Python
installation. No machine-specific Python shim is required.

If Git Bash SSH behaves differently from Windows OpenSSH, select the existing
Windows client for this clone only:

```sh
git config --local core.sshCommand C:/Windows/System32/OpenSSH/ssh.exe
```

Windows OpenSSH rejects private keys readable by unrelated accounts. Restrict the
key file ACL to its owner, SYSTEM and Administrators; do not disable this check.
