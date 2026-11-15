# 3A — maintained portal packaging (2026-11-10)

`scripts/portal_package.py` builds a self-contained maintained chart plus frozen
reference tests, exact file inventory, overlay input hashes and test classification.
Frozen source verification now rejects extra files and symlinks as well as changed
bytes. It never silently overlays an unknown source revision or reuses an existing
output directory. UI HTML, compressed terminal dependencies/licenses and shared
Odoo addons remain byte-identical to the verified upstream snapshot. Cloud safety
gates and the single portal worker remain unchanged.

Two independently generated packages and normalized tar/gzip archives have matching
bytes/checksums. Archive ordering, timestamps, owner names/IDs, permissions and gzip
headers are deterministic; generated maintained text uses LF on both OS families.
The repository's Git attributes preserve frozen vendor bytes and normalize maintained
source to LF. Packages are source only: no credentials, database data, proprietary
source downloads or image binaries. Keep archives under ignored build/ or outside Git.
The artifact manifest is an integrity inventory, not a cryptographic signature or a
claim that arbitrary untrusted source input is safe.

The actual maintained chart now runs 54 compatible upstream Node tests, including
UI branch/history indicators, module dependency packaging, code-only promotion,
proxy routes, shell admission, logs/backups/import low-level helpers and status.
Five lab-only Node test files are explicitly classified in the package manifest;
local placement/recycling/deletion and disabled legacy GitHub lifecycle are covered
by the cloud integration tests. The complete frozen baseline (88 Node/35 Python)
continues running separately. Preserved low-level backup/import tests do not certify
those features for cloud execution: Task 3B must wire the cloud entry points.

`scripts/check.py` tests the packaged code as well as the frozen baseline, overlay
build factory and local cloud modules. All 381 tests passed (114 local Python,
77 local Node, 88 frozen Node, 35 frozen Python, 13 overlay build and 54 package Node),
plus publication guard/Helm/render audits. Package tests detect changed/missing/extra
files and unknown frozen input. `.github/workflows/offline-checks.yml` runs this same
suite with read-only repository permission, no cloud credentials or deploy command;
Helm Linux archive bytes are checked against the tools lock. Local execution passed;
no claim is made about a remote Actions run until it is observed separately.

Commands, from the installer repository on either laptop:

```sh
python scripts/portal_package.py --output build/portal-3a --archive build/portal-3a.tgz
python scripts/check.py
```

Next: 3B new-install portal feature configuration/integration. Production lifecycle
and transport remain disabled. No existing HMLAB UI, DNS, App or data changed.
