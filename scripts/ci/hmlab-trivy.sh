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
db=/opt/hmlab-ci/trivy/current/db
if [ -s "$db/trivy.db" ] && updated=$(jq -er .UpdatedAt "$db/metadata.json" 2>/dev/null) &&
   age=$(( $(date +%s) - $(date -d "$updated" +%s) )) && [ "$age" -ge 0 ] && [ "$age" -lt 86400 ]; then
  # trivy-action's default cache directory; the copy keeps the shared database read-only.
  mkdir -p "$GITHUB_WORKSPACE/.cache/trivy"
  cp -R "$db" "$GITHUB_WORKSPACE/.cache/trivy/"
  echo 'TRIVY_SKIP_DB_UPDATE=true' >> "$GITHUB_ENV"
  echo "Vulnerability database from the runner VM, built $updated"
else
  echo '::notice::No vulnerability database under 24 hours old on this runner VM; Trivy downloads it.'
fi
