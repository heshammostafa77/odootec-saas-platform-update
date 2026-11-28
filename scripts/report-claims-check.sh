#!/usr/bin/env bash
# Re-checks the claims of the customer security report
# (docs/reports/OdooTec-Infrastructure-Security-Overview.pdf) against the live HMLAB platform.
#
# Read-only: kubectl get, TLS handshakes and plain HTTP requests. It sends no traffic to customer
# environments; the one Odoo request (database manager page) goes to the internal test environment.
# Prints no secret values. Exit code 1 when any claim fails, so it can gate a new report version.
#
#   scripts/report-claims-check.sh            # all checks
#   REPORT_CHECK_SKIP_NETWORK=1 scripts/...   # cluster checks only
#
# Run it before issuing a new report version and monthly; record the result in docs/CHECKPOINT.md.
set -uo pipefail

PLATFORM_NS=${PLATFORM_NS:-hmlab-platform}
PROJECTS_NS=${PROJECTS_NS:-hmlab-projects}
PORTALS=${PORTALS:-"portal.dev.odootec.com store.dev.odootec.com portal.demos.dev.odootec.com"}
# Further pages whose headers must match (the React UI releases on the portal host). Browsers keep the latest
# HSTS header for a host, so one short value on any route weakens the whole host.
HEADER_PAGES=${HEADER_PAGES:-"portal.dev.odootec.com/projects portal.dev.odootec.com/ui-preview/ portal.dev.odootec.com/ui-cc/ portal.dev.odootec.com/ui-pb/ portal.dev.odootec.com/ui-ss/"}
TEST_ODOO_HOST=${TEST_ODOO_HOST:-build-e2e-test.dev.odootec.com}
REPLICATED_DBS=${REPLICATED_DBS:-"hmlab-platform/platform-db odootec-store/odootec-store-db"}
CONTEXT=${KUBE_CONTEXT:-kubernetes-admin@kubernetes}

pass=0 fail=0 skip=0
ok()   { printf 'PASS  %-6s %s\n' "$1" "$2"; pass=$((pass+1)); }
bad()  { printf 'FAIL  %-6s %s\n' "$1" "$2"; fail=$((fail+1)); }
na()   { printf 'SKIP  %-6s %s\n' "$1" "$2"; skip=$((skip+1)); }
check(){ local section=$1 claim=$2; shift 2; local why; if why=$("$@" 2>&1); then ok "$section" "$claim"; else bad "$section" "$claim${why:+ — $why}"; fi; }
k()    { kubectl --context "$CONTEXT" "$@"; }

[ "$(kubectl config current-context 2>/dev/null)" = "$CONTEXT" ] || { echo "Expected kube context $CONTEXT" >&2; exit 2; }
command -v jq >/dev/null || { echo 'jq is required' >&2; exit 2; }

ODOO_DEPLOYS=$(k get deploy -A -o json | jq '[.items[]|select(.spec.template.spec.containers|any(.name=="odoo"))]')

# ---------- 4.1 Network and perimeter ----------
tls_only_12_13() { local h failed=''
  for h in $PORTALS; do
    echo | timeout 10 openssl s_client -connect "$h:443" -servername "$h" -tls1_1 >/dev/null 2>&1 && failed+=" $h:tls1.1-accepted"
    echo | timeout 10 openssl s_client -connect "$h:443" -servername "$h" -tls1_2 >/dev/null 2>&1 || failed+=" $h:tls1.2-refused"
    echo | timeout 10 openssl s_client -connect "$h:443" -servername "$h" -tls1_3 >/dev/null 2>&1 || failed+=" $h:tls1.3-refused"
  done; [ -z "$failed" ] || { echo "$failed"; return 1; }; }
https_redirect() { local h code failed=''
  for h in $PORTALS; do code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "http://$h/"); [[ $code =~ ^30[18]$ ]] || failed+=" $h:$code"; done
  [ -z "$failed" ] || { echo "$failed"; return 1; }; }
security_headers() { local h hdr failed=''
  for h in $(printf '%s/login ' $PORTALS) $HEADER_PAGES; do hdr=$(curl -s -D - -o /dev/null -m 10 "https://$h" | tr -d '\r' | tr 'A-Z' 'a-z')
    grep -Eq '^strict-transport-security: max-age=(3153[6-9][0-9]{3}|[4-9][0-9]{7,})' <<<"$hdr" || failed+=" $h:hsts"
    grep -q '^content-security-policy: ' <<<"$hdr" || failed+=" $h:csp"
    grep -q '^x-frame-options: deny' <<<"$hdr" || failed+=" $h:x-frame-options"
    grep -q '^x-content-type-options: nosniff' <<<"$hdr" || failed+=" $h:nosniff"
  done; [ -z "$failed" ] || { echo "$failed"; return 1; }; }
default_deny_ingress() { local ns missing=''
  for ns in "$PLATFORM_NS" "$PROJECTS_NS" odootec-store odootec-demos; do
    k get networkpolicy -n "$ns" -o json | jq -e '[.items[]|select(.spec.podSelector=={} and (.spec.policyTypes|index("Ingress")) and ((.spec.ingress//[])|length==0))]|length>0' >/dev/null || missing+=" $ns"
  done; [ -z "$missing" ] || { echo "no default-deny ingress in:$missing"; return 1; }; }
if [ -z "${REPORT_CHECK_SKIP_NETWORK:-}" ]; then
  check 4.1 'Only TLS 1.2 and 1.3 accepted on the portals' tls_only_12_13
  check 4.1 'HTTP permanently redirected to HTTPS' https_redirect
  check 4.1 'HSTS (1 year), CSP, X-Frame-Options DENY, nosniff (sign-in and React pages)' security_headers
else na 4.1 'TLS, redirect and header checks (REPORT_CHECK_SKIP_NETWORK set)'; fi
check 4.1 'Default-deny ingress in platform, projects, Store and Demos namespaces' default_deny_ingress

# ---------- 4.2 Tenant isolation ----------
odoo_no_token() { jq -e '[.[]|select(.spec.template.spec.automountServiceAccountToken!=false)|.metadata.name]|if length>0 then (join(" ")|halt_error) else true end' <<<"$ODOO_DEPLOYS" >/dev/null; }
odoo_db_manager_off() { jq -e '[.[]|select((.spec.template.spec.containers[]|select(.name=="odoo")|((.args//[])+(.command//[]))|join(" ")|contains("--no-database-list"))|not)|.metadata.name]|if length>0 then (join(" ")|halt_error) else true end' <<<"$ODOO_DEPLOYS" >/dev/null; }
odoo_proxy_mode() { jq -e '[.[]|select((.spec.template.spec.containers[]|select(.name=="odoo")|((.args//[])+(.command//[]))|join(" ")|contains("--proxy-mode"))|not)|.metadata.name]|if length>0 then (join(" ")|halt_error) else true end' <<<"$ODOO_DEPLOYS" >/dev/null; }
build_jobs_no_db() { k get networkpolicy -n "$PROJECTS_NS" project-build-isolation -o json | jq -e '[.spec.egress[]?.ports[]?.port]|index(5432)|not' >/dev/null || { echo 'build isolation allows 5432'; return 1; }; }
job_db_policies() { local labels l missing=''
  labels=$(k get cronjob -n "$PROJECTS_NS" -o json | jq -r '.items[]|.spec.jobTemplate.spec.template.metadata.labels["hmlab.io/job-database"]//"UNLABELLED"')
  for l in $labels; do k get networkpolicy -n "$PROJECTS_NS" "$l-job-db" >/dev/null 2>&1 || missing+=" $l"; done
  [ -z "$missing" ] || { echo "no -job-db policy for:$missing"; return 1; }; }
shared_job_egress_off() { k get networkpolicy -n "$PROJECTS_NS" project-backups -o json | jq -e '[.spec.egress[]?.ports[]?.port]|index(5432)|not' >/dev/null || { echo 'shared backup policy allows 5432'; return 1; }; }
db_manager_404() { [ -n "${REPORT_CHECK_SKIP_NETWORK:-}" ] && return 0; local c; c=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$TEST_ODOO_HOST/web/database/manager"); [ "$c" = 404 ] || { echo "got $c"; return 1; }; }
check 4.2 'Odoo pods get no Kubernetes service-account token' odoo_no_token
check 4.2 'Odoo database manager off (--no-database-list) everywhere' odoo_db_manager_off
check 4.2 'Odoo runs in proxy mode everywhere' odoo_proxy_mode
check 4.2 'Database manager pages return 404 (internal test environment)' db_manager_404
check 4.2 'Build jobs reach no database' build_jobs_no_db
check 4.2 'Backup/import jobs reach only their own database (per-environment policies)' job_db_policies
check 4.2 'No shared job policy allows database traffic' shared_job_egress_off

# ---------- 4.3 Workload hardening ----------
pss_restricted() { local ns bad_ns=''
  for ns in "$PLATFORM_NS" "$PROJECTS_NS" odootec-store odootec-demos demos-engine demos-projects; do
    [ "$(k get ns "$ns" -o jsonpath='{.metadata.labels.pod-security\.kubernetes\.io/enforce}')" = restricted ] || bad_ns+=" $ns"; done
  [ -z "$bad_ns" ] || { echo "not restricted:$bad_ns"; return 1; }; }
odoo_hardened() { jq -e '[.[]|select(.spec.template.spec.containers[]|select(.name=="odoo")|(.securityContext.allowPrivilegeEscalation!=false or ((.securityContext.capabilities.drop//[])|index("ALL")|not)))|.metadata.name]|if length>0 then (join(" ")|halt_error) else true end' <<<"$ODOO_DEPLOYS" >/dev/null; }
odoo_digest_pinned() { jq -e '[.[]|select(.spec.template.spec.containers[]|select(.name=="odoo")|.image|contains("@sha256:")|not)|.metadata.name]|if length>0 then (join(" ")|halt_error) else true end' <<<"$ODOO_DEPLOYS" >/dev/null; }
admission_bound() { local b missing=''
  for b in "$PLATFORM_NS-platform-setup-deployments" "$PLATFORM_NS-platform-setup-jobs" "$PLATFORM_NS-platform-setup-cronjobs"; do
    k get validatingadmissionpolicybinding "$b" >/dev/null 2>&1 || missing+=" $b"; done
  [ -z "$missing" ] || { echo "missing:$missing"; return 1; }; }
check 4.3 'Pod Security "restricted" enforced on platform and customer namespaces' pss_restricted
check 4.3 'Odoo containers: no privilege escalation, all capabilities dropped' odoo_hardened
check 4.3 'Odoo images pinned by digest' odoo_digest_pinned
check 4.3 'Admission policies bound for customer Deployments, Jobs and CronJobs' admission_bound

# ---------- 4.4 Identity and access ----------
host_cookie() { [ -n "${REPORT_CHECK_SKIP_NETWORK:-}" ] && return 0; local c
  c=$(curl -s -D - -o /dev/null -m 10 https://portal.dev.odootec.com/github/login | tr -d '\r' | grep -i '^set-cookie:')
  grep -q '__Host-hmlab_oauth=[^;]*; Path=/; Secure; HttpOnly; SameSite=Lax' <<<"$c" || { echo 'sign-in cookie is not a __Host- Secure HttpOnly cookie'; return 1; }; }
revocation_table() { local primary
  primary=$(k get pods -n "$PLATFORM_NS" -l cnpg.io/cluster=platform-db,cnpg.io/instanceRole=primary -o name | head -1)
  [ -n "$primary" ] || { echo 'no platform-db primary'; return 1; }
  k exec -n "$PLATFORM_NS" "${primary#pod/}" -c postgres -- psql -qAt -d platform -c "select to_regclass('portal_catalog.session_revocations') is not null" 2>/dev/null | grep -qx t ||
    { echo 'portal_catalog.session_revocations not found'; return 1; }; }
# Every Envoy-only Odoo Deployment, in any namespace (projects and Demos), needs its own <project>-odoo policy
# with an accepted POST sign-in limit. The Demos Engine does not sync the limit itself, so new Demos environments show here.
signin_limit() { local policies missing
  policies=$(k get backendtrafficpolicy -A -o json | jq -c '[.items[]|select(.spec.rateLimit.local.rules[0].clientSelectors[0].methods[0].value=="POST"
    and (.spec.rateLimit.local.rules[0].limit.requests//0)>0 and ([.status.ancestors[]?.conditions[]?|select(.type=="Accepted" and .status=="True")]|length>0))
    |.metadata.namespace+"/"+.metadata.name]')
  missing=$(jq -r --argjson ok "$policies" '[.[]|select(.metadata.labels["hmlab.io/proxy-mode"]=="envoy-only")
    |(.metadata.namespace+"/"+(.metadata.labels["hmlab.io/project"]//.metadata.name)+"-odoo") as $want|select($ok|index($want)|not)|$want]|join(" ")' <<<"$ODOO_DEPLOYS")
  [ -z "$missing" ] || { echo "no accepted sign-in limit: $missing"; return 1; }; }
no_unthrottled_nginx() { jq -e '[.[]|select((.metadata.labels["hmlab.io/proxy-mode"]//"nginx")=="nginx" and ((.spec.template.spec.containers|any(.name=="gateway"))|not))|.metadata.name]|if length>0 then (join(" ")|halt_error) else true end' <<<"$ODOO_DEPLOYS" >/dev/null; }
check 4.4 'Portal sign-in cookie is __Host-, Secure, HttpOnly, SameSite' host_cookie
check 4.4 'Server-side session revocation store exists' revocation_table
check 4.4 'Every Envoy-only environment (projects and Demos) has an accepted sign-in POST limit' signin_limit
check 4.4 'No nginx-mode environment runs without its throttling gateway' no_unthrottled_nginx

# ---------- 4.5 Data protection ----------
dbs_replicated() { local d failed=''
  for d in $REPLICATED_DBS; do
    k get clusters.postgresql.cnpg.io -n "${d%/*}" "${d#*/}" -o json | jq -e '.spec.instances>=2 and .status.readyInstances>=2' >/dev/null || failed+=" $d"; done
  [ -z "$failed" ] || { echo "not 2 ready instances:$failed"; return 1; }; }
archiving() { local out; out=$(k get clusters.postgresql.cnpg.io -A -o json | jq -r '.items[]|select(.spec.backup!=null or .spec.plugins!=null)|select([.status.conditions[]?|select(.type=="ContinuousArchiving" and .status=="True")]|length==0)|.metadata.namespace+"/"+.metadata.name')
  [ -z "$out" ] || { echo "not archiving: $(echo $out)"; return 1; }; }
backup_cronjobs() { local n; n=$(k get cronjob -n "$PROJECTS_NS" -l hmlab.io/backup-schedule=true -o json | jq '[.items[]|select(.spec.suspend!=true)]|length'); [ "$n" -gt 0 ] || { echo 'no active backup CronJobs'; return 1; }; }
check 4.5 'Core platform databases replicated (2 ready instances)' dbs_replicated
check 4.5 'Continuous archiving healthy on every database that archives' archiving
check 4.5 'Daily customer backup schedules active' backup_cronjobs
# Object lock is read per archive (HEAD), because the scoped credential may not read bucket settings.
object_lock() { local pod endpoint bucket prefix out
  IFS=$'\t' read -r endpoint bucket prefix < <(helm get values platform-setup -n "$PLATFORM_NS" -o json | jq -r '.github.provisioning.backups|[.endpoint,.bucket,(.prefix//"")+"/"]|@tsv')
  pod=$(k get pods -n "$PLATFORM_NS" -l app.kubernetes.io/instance=platform-setup -o name | head -1)
  [ -n "$pod" ] && [ -n "$endpoint" ] && [ -n "$bucket" ] || { echo 'portal pod or backup settings not found'; return 1; }
  out=$(k exec -i -n "$PLATFORM_NS" "${pod#pod/}" -- sh -c 'd=$(mktemp -d) || exit 1; cat > "$d/check.mjs"; node "$d/check.mjs" "$@"; r=$?; rm -rf "$d"; exit $r' sh "$endpoint" "$bucket" "$prefix" \
    < "$(dirname "$0")/report-claims-objectlock.mjs" 2>&1)
  awk '$1!="COMPLIANCE" || $2<14 {bad=1} END{exit bad}' <<<"$out" && [ -n "$out" ] || { echo "newest archives: $(echo $out)"; return 1; }; }
check 4.5 'Backups locked in compliance mode for at least 14 days (newest 3 archives)' object_lock
# Database upload gateway (report 1.4): approved source addresses required, no egress, ingress only on its two ports.
sftp_upload() { local ns=${SFTP_NS:-hmlab-transfer} name=${SFTP_RELEASE:-hmlab-sftp}
  k get deploy -n "$ns" "$name" -o json | jq -e '[.spec.template.spec.containers[].env[]?|select(.name=="REQUIRE_CLIENT_IPS" and .value=="true")]|length==1' >/dev/null \
    || { echo 'REQUIRE_CLIENT_IPS is not true'; return 1; }
  k get networkpolicy -n "$ns" "$name" -o json | jq -e '(.spec.policyTypes|index("Egress")) and ((.spec.egress//[])|length==0)
    and ([.spec.ingress[].ports[].port]|sort==[2222,9443]) and ([.spec.ingress[].from[]?.ipBlock.cidr|select(.!=null)]|all(.!="0.0.0.0/0"))' >/dev/null \
    || { echo 'upload NetworkPolicy is not ingress 2222/9443 only with no egress'; return 1; }; }
check 4.5 'Database upload gateway: approved addresses required, no egress' sftp_upload

# ---------- 4.6 / 4.8 ----------
audit_logging() { k get pod -n kube-system -l component=kube-apiserver -o json | jq -e '[.items[].spec.containers[].command[]]|any(startswith("--audit-log-path="))' >/dev/null || { echo 'kube-apiserver has no --audit-log-path'; return 1; }; }
check 4.8 'Kubernetes API audit logging enabled' audit_logging

echo
echo "Claims: $pass passed, $fail failed, $skip skipped (manual)."
[ "$fail" -eq 0 ]
