#!/bin/sh
# Proxmox runners only (docs/PROXMOX-CI-RUNNERS.md): use the Trivy binary in the runner image and
# the VM's copy of the vulnerability database instead of downloading both over the HMLAB link.
# The VM refreshes its copy every 6 hours; one older than 24 hours, or a missing one, is ignored
# and Trivy downloads the database itself as before. Run before the first Trivy step.
set -eu
if command -v trivy >/dev/null 2>&1; then
  echo 'HMLAB_TRIVY=true' >> "$GITHUB_ENV"
  echo "Trivy from the runner image: $(trivy --version | head -n 1)"
fi
# Resolve the link once: the refresh may switch "current" during the job, but keeps the
# previous copy until the next refresh, 6 hours later.
dir=$(readlink -f /opt/hmlab-ci/trivy/current 2>/dev/null || true)
if [ -n "$dir" ] && [ -s "$dir/db/trivy.db" ] && updated=$(jq -er .UpdatedAt "$dir/db/metadata.json" 2>/dev/null) &&
   age=$(( $(date +%s) - $(date -d "$updated" +%s) )) && [ "$age" -ge 0 ] && [ "$age" -lt 86400 ]; then
  # The database (1.7 GB unpacked) is read in place from the read-only mount; the scan cache
  # stays in memory, so Trivy writes nothing there.
  {
    echo "HMLAB_TRIVY_CACHE_DIR=$dir"
    echo 'TRIVY_CACHE_BACKEND=memory'
    echo 'TRIVY_SKIP_DB_UPDATE=true'
  } >> "$GITHUB_ENV"
  echo "Vulnerability database from the runner VM, built $updated"
else
  echo '::notice::No vulnerability database under 24 hours old on this runner VM; Trivy downloads it.'
fi
