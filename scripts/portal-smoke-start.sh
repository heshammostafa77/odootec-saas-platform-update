#!/bin/sh
# Start the portal from the rendered platform-setup-app ConfigMap, as the pod does, before a deploy.
# Catches packaging mistakes that tests miss (outages 2026-11-25 and 2026-11-26): a module or asset the
# ConfigMap lacks, or a static import of the gzip-only github.mjs. Secrets are dummies; nothing outside
# this machine is contacted except failed DNS lookups. Pass = the HTTP server answers /healthz (503 is
# expected: there is no database).
#   scripts/portal-smoke-start.sh <helm values file> [extra helm template args]
set -eu
root=$(cd "$(dirname "$0")/.." && pwd); values=$1; shift
work=$(mktemp -d); trap 'kill $pid 2>/dev/null || true; rm -rf "$work"' EXIT; pid=
helm template platform-setup "$root/apps/portal/chart" -n hmlab-platform -f "$values" "$@" > "$work/manifest.yaml"
# The static pages and large modules ship in the terminal-assets release; the Deployment merges the ConfigMaps into /app.
helm template hmlab-terminal-assets "$root/apps/portal/terminal-chart" -n hmlab-platform >> "$work/manifest.yaml"
mkdir -p "$work/app" "$work/pg"; cp -r "$root/apps/portal/chart/terminal" "$work/terminal"
python3 -I - "$work/manifest.yaml" "$work/app" <<'PY'
import base64, pathlib, sys, yaml
out = pathlib.Path(sys.argv[2])
for d in yaml.safe_load_all(open(sys.argv[1])):
    name = (d or {}).get('metadata', {}).get('name', '')
    if d and d.get('kind') == 'ConfigMap' and (name in ('platform-setup-app', 'hmlab-terminal-assets-pages') or
                                               name.startswith('hmlab-terminal-assets-modules-')):
        for k, v in (d.get('data') or {}).items(): (out / k).write_text(v)
        for k, v in (d.get('binaryData') or {}).items(): (out / k).write_bytes(base64.b64decode(v))
PY
(cd "$work/pg" && npm init -y >/dev/null && npm install --ignore-scripts --no-audit --no-fund pg@8.23.1 >/dev/null)
openssl genrsa 2048 2>/dev/null > "$work/key.pem"; tok=$(printf 'x%.0s' $(seq 64))
# exec: the background job becomes node itself, so $pid (and the EXIT trap) stop the server, not only a subshell.
(cd "$work/app" && exec env -i PATH="$PATH" SMOKE_PG_DIR="$work/pg" PORT=18090 INTERNAL_PORT=18091 PORTAL_CSP=enforce \
  PORTAL_DEPLOYMENT=platform-setup PORTAL_CATALOG_HOST=catalog.invalid SAAS_STORE_REPORT_URL=https://store.invalid/report \
  MANAGED_SAAS_RELEASES='[]' SAAS_STORE_REPORT_TOKEN=$tok MANAGED_SAAS_TOKEN=$tok PORTAL_CATALOG_USER=smoke \
  PORTAL_CATALOG_PASSWORD=$tok SETUP_PASSWORD=$tok PORTAL_SESSION_KEY=$tok NAMESPACE=smoke GITHUB_APP_ID=1 \
  GITHUB_CLIENT_ID=smoke GITHUB_CLIENT_SECRET=$tok GITHUB_PRIVATE_KEY="$(cat "$work/key.pem")" GITHUB_WEBHOOK_SECRET=$tok \
  GITHUB_LOGIN_CLIENT_ID=smoke GITHUB_LOGIN_CLIENT_SECRET=$tok PROJECT_CONNECT_KEY=$tok BACKUP_ACCESS_KEY_ID=smoke \
  BACKUP_ACCESS_SECRET_KEY=$tok PROJECT_CLOUDFLARE_DNS_TOKEN=$tok SFTP_GATEWAY_TOKEN=$tok \
  node --import "$root/scripts/portal-smoke/mounts.mjs" server.mjs > "$work/log" 2>&1) & pid=$!
for i in $(seq 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 2 http://127.0.0.1:18090/healthz || true)
  [ "$code" != 000 ] && { echo "portal smoke start passed (/healthz $code)"; exit 0; }
  kill -0 $pid 2>/dev/null || break; sleep 1
done
echo 'portal smoke start FAILED:'; grep -v '^\s*at ' "$work/log" | grep -m5 -iE 'error|cannot|enoent' || tail -5 "$work/log"; exit 1
