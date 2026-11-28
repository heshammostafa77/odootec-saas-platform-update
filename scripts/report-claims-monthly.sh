#!/usr/bin/env bash
# Monthly run of scripts/report-claims-check.sh from cron on the control-plane host (k8s-cp01).
# Runs the check from a detached checkout of origin/main, keeps the output in $LOG_DIR, and when any claim
# fails posts a warning alert "OdooTecReportClaimFailed" to Alertmanager (its default route e-mails the owner).
# Read-only apart from that alert and the log. Prints no secrets.
#
#   crontab:  0 6 1 * * PATH=/usr/local/bin:/usr/bin:/bin $HOME/work/report-claims-main/scripts/report-claims-monthly.sh
#   ALERT_DRY_RUN=1  prints the alert instead of posting it.
set -uo pipefail

REPO=${REPO:-$HOME/work/odootec-saas-platform}
CHECKOUT=${CHECKOUT:-$HOME/work/report-claims-main}
LOG_DIR=${LOG_DIR:-$HOME/report-claims}
ALERTMANAGER=${ALERTMANAGER:-/api/v1/namespaces/hmlab-monitoring/services/http:hmlab-monitor-kube-prometh-alertmanager:9093/proxy/api/v2/alerts}
mkdir -p "$LOG_DIR"
log="$LOG_DIR/$(date -u +%Y-%m-%d).log"

# A failed fetch is reported as a failed check rather than rerunning a stale checkout (security audit run 8).
: >"$log"
if git -C "$REPO" fetch -q origin main; then
  if [ -d "$CHECKOUT" ]; then git -C "$CHECKOUT" checkout -q --detach origin/main
  else git -C "$REPO" worktree add -q --detach "$CHECKOUT" origin/main; fi
  # Run a private copy of the check, so updating the checkout (which may hold this script) cannot change a
  # script that bash is still reading.
  run=$(mktemp -d)
  cp "$CHECKOUT/scripts/report-claims-check.sh" "$CHECKOUT/scripts/report-claims-objectlock.mjs" "$run/"
  (cd "$CHECKOUT" && "$run/report-claims-check.sh") >>"$log" 2>&1
  status=$?
  rm -rf "${run:?}"
  echo "exit $status at $(date -u +%FT%TZ), main $(git -C "$CHECKOUT" rev-parse --short HEAD)" >>"$log"
else
  status=2
  echo "git fetch failed; the check did not run (exit $status at $(date -u +%FT%TZ))" >>"$log"
fi
[ "$status" -eq 0 ] && exit 0

failed=$(grep -E '^FAIL ' "$log" | head -5 | cut -c1-300)
[ -n "$failed" ] || failed="The check did not finish (exit $status); see $log on $(hostname)."
payload=$(jq -n --arg failed "$failed" --arg log "$log" --arg host "$(hostname)" \
  --arg ends "$(date -u -d '+3 days' +%FT%TZ)" '[{
    labels:{alertname:"OdooTecReportClaimFailed",severity:"warning",namespace:"hmlab-platform"},
    annotations:{summary:"A claim in the customer security report no longer holds on the live platform.",
      description:("Fix the platform or the report before sending it. Failed checks:\n"+$failed+"\nFull log: "+$host+":"+$log)},
    endsAt:$ends}]')
if [ -n "${ALERT_DRY_RUN:-}" ]; then echo "$payload"; exit "$status"; fi
f=$(mktemp); echo "$payload" >"$f"
kubectl create --raw "$ALERTMANAGER" -f "$f" >>"$log" 2>&1 || echo 'alert post failed' >>"$log"
rm -f "$f"
exit "$status"
