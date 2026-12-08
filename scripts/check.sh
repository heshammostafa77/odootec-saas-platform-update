#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/python.sh scripts/check-repository.py
node --test apps/portal/tests/*.test.mjs
# Demos portal checks that need no database or installed packages (CI runs the full suite with PostgreSQL).
if [ -d apps/demos/node_modules ]; then (cd apps/demos && node --test tests/unit.test.mjs tests/demos-flow.test.mjs tests/security.test.mjs tests/password-reset.test.mjs tests/admin-lists.test.mjs); fi
sh scripts/python.sh -m unittest discover -s apps/portal/tests -p 'test_*.py'
# Proxmox CI runner controller and cloud-init renderer (docs/PROXMOX-CI-RUNNERS.md).
sh scripts/python.sh -m unittest discover -s providers/hmlab/ci-runner/tests -p 'test_*.py'
# Proxmox NVMe SMART / ZFS health textfile writer (docs/handover/17-nvme-card-maintenance.md).
sh scripts/python.sh -m unittest discover -s providers/hmlab/manifests/monitoring/proxmox/tests -p 'test_*.py'
# Scoped RustFS keys per namespace (security review N2).
sh scripts/python.sh -m unittest discover -s providers/hmlab/rustfs/tests -p 'test_*.py'
# Odoo 18 entrypoint without --db_password when PGPASSWORD is set (security review N3).
sh scripts/python.sh -m unittest discover -s images/odoo-entrypoint/tests -p 'test_*.py'
sh scripts/python.sh -m unittest discover -s images/odoo-enterprise/tests -p 'test_*.py'
if command -v helm >/dev/null 2>&1; then
  helm lint ./apps/portal/chart -f environments/hmlab/values-hmlab.yaml -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-capacity.yaml
  # Helm stores each revision in a 1 MiB Secret; keep the portal and its Shell assets under budget.
  sh scripts/python.sh scripts/helm-release-size.py ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-capacity.yaml -f environments/hmlab/values-hmlab-catalog.yaml \
    -f environments/hmlab/values-hmlab-smoke.yaml
  # Post-deploy smoke test (docs/PORTAL-SMOKE-TESTS.md): a post-upgrade hook Job that the portal's ingress policy admits.
  smoke=$(helm template platform-setup ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-catalog.yaml -f environments/hmlab/values-hmlab-smoke.yaml)
  printf '%s\n' "$smoke" | grep -q 'helm.sh/hook: post-upgrade' && printf '%s\n' "$smoke" | grep -q 'app.kubernetes.io/instance: platform-setup-smoke' &&
    printf '%s\n' "$smoke" | grep -q 'value: "build-e2e-test"' || { echo 'HMLAB must render the platform-setup smoke test hook'; exit 1; }
  # The DigitalOcean profile installs the same chart (docs/PORTAL-PROVIDERS.md); keep it renderable.
  helm lint ./apps/portal/chart -f environments/digitalocean/values-digitalocean.yaml
  sh scripts/python.sh scripts/helm-release-size.py ./apps/portal/chart -n odoo-platform -f environments/digitalocean/values-digitalocean.yaml
  helm template platform-setup ./apps/portal/chart -n odoo-platform -f environments/digitalocean/values-digitalocean.yaml |
    grep -q '"storageClass":"do-block-storage"' || { echo 'DigitalOcean profile must render CSI storage settings'; exit 1; }
  # OdooTec Billing (docs/BILLING.md): internal API only; a network policy with no clients admits nothing.
  billing="--set image=registry.example/odootec-billing:test --set cnpgCluster=odootec-billing-db --set storeTokenSecret=billing-store-token"
  helm lint ./apps/billing/chart $billing >/dev/null
  helm template odootec-billing ./apps/billing/chart -n odootec-billing $billing --set networkPolicy.enabled=true | grep -q '^  ingress: \[\]$' ||
    { echo 'The billing network policy must admit nothing when no clients are listed'; exit 1; }
  ! helm template odootec-billing ./apps/billing/chart -n odootec-billing $billing | grep -q 'kind: HTTPRoute' ||
    { echo 'The billing API must not be routed through the Gateway'; exit 1; }
  helm lint ./apps/billing/chart -f apps/billing/values-hmlab.yaml >/dev/null
  bh=$(helm template odootec-billing ./apps/billing/chart -n odootec-billing -f apps/billing/values-hmlab.yaml)
  for policy in api-ingress database database-egress default-deny-ingress; do
    printf '%s\n' "$bh" | grep -q "name: odootec-billing-$policy\$" || { echo "HMLAB billing is missing the $policy network policy"; exit 1; }
  done
  # HMLAB registry (security review N8/N11): both containers declare runAsNonRoot; images are digest-pinned.
  helm lint ./providers/hmlab/registry/chart -f providers/hmlab/registry/values-hmlab.yaml >/dev/null
  reg=$(helm template hmlab-registry ./providers/hmlab/registry/chart -n hmlab-platform -f providers/hmlab/registry/values-hmlab.yaml)
  [ "$(printf '%s\n' "$reg" | grep -c 'runAsNonRoot: true')" = 2 ] || { echo 'Registry containers must set runAsNonRoot'; exit 1; }
  [ "$(printf '%s\n' "$reg" | grep -cE 'image: .+@sha256:[0-9a-f]{64}')" = 2 ] || { echo 'Registry images must be digest-pinned'; exit 1; }
  # Python package images (docs/PYTHON-REQUIREMENTS.md) must pass the workload admission policy, digest-pinned only.
  helm template platform-setup ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml | sh scripts/python.sh -c "
import re, sys
pattern = re.search(r\"c\.image\.matches\(r'([^']*)'\)\", sys.stdin.read()).group(1)
image = 'registry.dev.odootec.com/project-deps/build-e2e-test'
ok = re.match(pattern, image + '@sha256:' + 'a' * 64) and not re.match(pattern, image + ':latest') and \
    not re.match(pattern, 'registry.dev.odootec.com/project-deps/a/b@sha256:' + 'a' * 64)
sys.exit(0 if ok else 'The workload policy must admit digest-pinned project-deps/<project> images only')"
  # HMLAB portal must not create or delete PersistentVolumes (security review N1).
  pvrules=$(helm template platform-setup ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-capacity.yaml |
    awk '/^---/{doc=0} /^kind: ClusterRole$/{cr=1} /^kind: /&&!/ClusterRole$/{cr=0} cr&&/name: .*storage-reader$/{doc=1}
      doc&&/resources: \["persistentvolumes"\]/{pv=1;next} doc&&pv&&/verbs:/{print;pv=0}' | tr -d '[]",' | sed 's/verbs://' | tr -s ' \n' ' ')
  case " $pvrules " in *" get "*) ;; *) echo "Could not read the portal PersistentVolume rules ($pvrules)"; exit 1;; esac
  case " $pvrules " in *" create "*|*" delete "*) echo "HMLAB portal must not create or delete PersistentVolumes ($pvrules)"; exit 1;; esac
  pvrules=$(helm template demos-engine ./apps/portal/chart -n demos-engine -f environments/hmlab-demos/engine.yaml --set-string github.installationId=1 |
    awk '/^---/{doc=0} /^kind: ClusterRole$/{cr=1} /^kind: /&&!/ClusterRole$/{cr=0} cr&&/name: .*storage-reader$/{doc=1}
      doc&&/resources: \["persistentvolumes"\]/{pv=1;next} doc&&pv&&/verbs:/{print;pv=0}' | tr -d '[]",' | sed 's/verbs://' | tr -s ' \n' ' ')
  case " $pvrules " in *" get "*) ;; *) echo "Could not read the demo engine PersistentVolume rules ($pvrules)"; exit 1;; esac
  case " $pvrules " in *" create "*|*" delete "*) echo "The demo engine must not create or delete PersistentVolumes ($pvrules)"; exit 1;; esac
  # PV patch is limited to switching a growable volume to Delete (security review N1, pv-patch-policy.yaml).
  helm template platform-setup ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-capacity.yaml --show-only templates/pv-patch-policy.yaml |
    grep -q 'request.userInfo.username == "system:serviceaccount:hmlab-platform:platform-setup"' ||
    { echo 'HMLAB must render the PV patch admission policy for the portal'; exit 1; }
  helm template demos-engine ./apps/portal/chart -n demos-engine -f environments/hmlab-demos/engine.yaml --set-string github.installationId=1 \
    --show-only templates/pv-patch-policy.yaml | grep -q 'request.userInfo.username == "system:serviceaccount:demos-engine:demos-engine"' ||
    { echo 'The demo engine must render the PV patch admission policy'; exit 1; }
  # Project database pods have restricted egress (security review N9): DNS, API server, other DB pods.
  for target in "platform-setup hmlab-platform -f environments/hmlab/values-hmlab.yaml -f environments/hmlab/values-hmlab-github.yaml" \
                "demos-engine demos-engine -f environments/hmlab-demos/engine.yaml --set-string github.installationId=1"; do
    set -- $target; release=$1 namespace=$2; shift 2
    egress=$(helm template "$release" ./apps/portal/chart -n "$namespace" "$@" --show-only templates/project-provisioning.yaml |
      awk '/^---/{p=0} /name: project-database-egress/{p=1} p')
    printf '%s\n' "$egress" | grep -q 'policyTypes: \[Egress\]' || { echo "$release must render project-database-egress"; exit 1; }
    ! printf '%s\n' "$egress" | grep -q '0\.0\.0\.0/0' || { echo "project-database-egress must not allow 0.0.0.0/0"; exit 1; }
  done
  # Platform databases have restricted egress (security review N9): DNS, API server, replicas, RustFS.
  for target in "platform-setup platform-db ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-catalog.yaml" \
                "demos-engine demos-engine-catalog ./apps/portal/chart -n demos-engine -f environments/hmlab-demos/engine.yaml --set-string github.installationId=1" \
                "odootec-store odootec-store-db ./apps/store/chart -n odootec-store -f apps/store/values-hmlab.yaml" \
                "odootec-demos odootec-demos-db ./apps/demos/chart -n odootec-demos -f environments/hmlab-demos/portal.yaml"; do
    set -- $target; release=$1 cluster=$2; shift 2
    egress=$(helm template "$release" "$@" | awk '/^---/{p=0} /name: '"$release"'-database-egress/{p=1} p')
    printf '%s\n' "$egress" | grep -q "cnpg.io/cluster: \"\?$cluster\"\?" && printf '%s\n' "$egress" | grep -q '10\.0\.0\.54/32' ||
      { echo "$release must render $release-database-egress for $cluster with the RustFS address"; exit 1; }
    ! printf '%s\n' "$egress" | grep -q '0\.0\.0\.0/0' || { echo "$release-database-egress must not allow 0.0.0.0/0"; exit 1; }
  done
  # Every placeholder Deployment in the projects namespace declares a memory limit (security review N12).
  placeholders=$(helm template platform-setup ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml --show-only templates/project-provisioning.yaml)
  [ "$(printf '%s\n' "$placeholders" | grep -c '^kind: Deployment$')" = "$(printf '%s\n' "$placeholders" | grep -c 'limits: {memory: ')" ] ||
    { echo 'Every placeholder Deployment in project-provisioning.yaml must set a memory limit'; exit 1; }
  # Tenant Odoo hardening (Odoo deployment checklist): the web server runs with the database manager off,
  # the tenant gateway blocks /web/database and /xmlrpc/db and throttles sign-in POSTs per client address,
  # and the Odoo 10 module refuses master-password calls while the manager is off (Odoo 10 never checks list_db).
  grep -q "args: \['odoo', '-d', target.name, '--no-database-list', '--proxy-mode'," apps/portal/chart/app/project-workload.mjs &&
    [ "$(grep -c 'location ^~ /web/database { return 404; }' apps/portal/chart/templates/project-provisioning.yaml)" = 1 ] &&
    [ "$(grep -cF 'location ~ ^/xmlrpc/(2/)?db(/|$) { return 404; }' apps/portal/chart/templates/project-provisioning.yaml)" = 1 ] &&
    grep -q "route=='/xmlrpc/db' or route=='/xmlrpc/2/db'" apps/portal/chart/app/project-envoy.mjs &&
    grep -q '^from \. import .*database_manager' images/odoo-enterprise/odoo10/hmlab_shared_state/__init__.py &&
    grep -q 'limit_req zone=odoo_login ' apps/portal/chart/templates/project-provisioning.yaml &&
    grep -q "'--no-database-list' in c.args" apps/portal/chart/templates/workload-policy.yaml ||
    { echo 'Tenant Odoo must keep --no-database-list, the /web/database and /xmlrpc/db blocks, the Odoo 10 database_manager patch and the sign-in rate limit'; exit 1; }
  # HMLAB infrastructure namespaces deny ingress by default (security review N9), and the namespaces
  # without workloads enforce restricted Pod Security (N8).
  infra=providers/hmlab/manifests/infrastructure-network-policies.yaml
  [ "$(grep -A3 '^metadata: {name: default-deny-ingress, namespace: ' "$infra" | grep -c '^  podSelector: {}$')" = 4 ] &&
    [ "$(grep -cE '^metadata: \{name: default-deny-ingress, namespace: (cnpg-system|cert-manager|envoy-gateway-system|openebs)\}$' "$infra")" = 4 ] &&
    ! grep -q '0\.0\.0\.0/0' "$infra" ||
    { echo "$infra must deny ingress by default in the four infrastructure namespaces, without 0.0.0.0/0"; exit 1; }
  [ "$(awk '/^  name: (default|kube-public|kube-node-lease)$/{n=1} n && /pod-security.kubernetes.io\/enforce: restricted/{c++; n=0} END{print c+0}' \
      providers/hmlab/manifests/namespace-pod-security.yaml)" = 3 ] ||
    { echo 'default, kube-public and kube-node-lease must enforce restricted Pod Security'; exit 1; }
  # Barman-plugin databases bound their shutdown (docs/security/CNPG-OLD-PRIMARY-SHUTDOWN-HANG.md):
  # stopDelay is the Pod grace period, and the CNPG 1.30 old-primary hang lasts until it expires.
  [ "$(cat apps/store/infra/hmlab-database.yaml providers/hmlab/manifests/demos/databases.yaml | grep -c '^  stopDelay: 300$')" = 3 ] &&
    grep -q '^  stopDelay: 300$' apps/portal/chart/values.yaml &&
    grep -q "SHUTDOWN_BOUNDS={'stopDelay':300" providers/digitalocean/installer/scripts/bootstrap.py ||
    { echo 'The platform, Store and demos database Clusters must set stopDelay: 300 (CNPG shutdown hang)'; exit 1; }
  # Platform-owned images are pinned by digest (security review N11): chart defaults and the live
  # HMLAB manifests that name a container image. CNPG imageName/postgresImage are a documented exception.
  unpinned=$(git grep -nE '^\s*-?\s*image:\s*['"'"'"]?[a-z0-9]' -- 'apps/*/chart/values.yaml' \
    providers/hmlab/manifests/etcd-offhost-snapshot.yaml providers/hmlab/manifests/monitoring/construction-disk.yaml |
    grep -v '@sha256:[0-9a-f]\{64\}' || true)
  [ -z "$unpinned" ] || { echo "Pin these images by digest (security review N11):"; printf '%s\n' "$unpinned"; exit 1; }
  # Every Barman ObjectStore in the HMLAB manifests limits its sidecar's memory (security review N12).
  stores=$(awk 'FNR==1 || /^---/ { if (kind) print ns, ok; kind=0; ok=0; side=0; ns=FILENAME }
               /^kind: ObjectStore$/ {kind=1} /^  namespace: / {ns=$2}
               /^  instanceSidecarConfiguration:/ {side=1} /^[^ #]|^  [^ ]/ && !/^  instanceSidecarConfiguration:/ {side=0}
               side && /^      limits: \{memory: / {ok=1}
               END { if (kind) print ns, ok }' \
    providers/hmlab/manifests/postgres-backup-store.yaml providers/hmlab/manifests/demos/backups.yaml apps/store/infra/hmlab-backup.yaml \
    providers/hmlab/manifests/demos/shared-database.yaml providers/hmlab/manifests/saas/shared-databases.yaml)
  [ "$(printf '%s\n' "$stores" | grep -c ' 1$')" = 6 ] && ! printf '%s\n' "$stores" | grep -q ' 0$' ||
    { echo "Every HMLAB Barman ObjectStore (6 expected) must set a sidecar memory limit:"; printf '%s\n' "$stores"; exit 1; }
  # Portal workload admission policy (security review N7, workload-policy.yaml): it must render for
  # both HMLAB portals, and every image their values name must be on its allow list.
  for target in "platform-setup hmlab-platform environments/hmlab/values-hmlab.yaml environments/hmlab/values-hmlab-github.yaml environments/hmlab/values-hmlab-platform-modules.yaml" \
                "demos-engine demos-engine environments/hmlab-demos/engine.yaml"; do
    set -- $target; release=$1 namespace=$2; shift 2
    policy=$(helm template "$release" ./apps/portal/chart -n "$namespace" $(printf -- '-f %s ' "$@") --set-string github.installationId=1 \
      --show-only templates/workload-policy.yaml)
    [ "$(printf '%s\n' "$policy" | grep -c '^kind: ValidatingAdmissionPolicy$')" = 4 ] ||
      { echo "$release must render the four workload admission policies"; exit 1; }
    printf '%s\n' "$policy" | grep -q "request.userInfo.username == \"system:serviceaccount:$namespace:$release\"" ||
      { echo "The $release workload policy must match only its own ServiceAccount"; exit 1; }
    pattern=$(printf '%s\n' "$policy" | grep -o "matches(r'[^']*')" | sort -u)
    [ "$(printf '%s\n' "$pattern" | wc -l)" = 1 ] || { echo "The $release workload policy must use one image pattern"; exit 1; }
    # Workload images sit under github.provisioning (indented 4+); the top-level image is the portal's own.
    images=$(grep -hoE '^ {4,}(- )?(image|postgresImage|nginxImage|odooImage): \S+' "$@" | awk '{print $NF}' | tr -d '"' | sort -u)
    [ -n "$images" ] || { echo "Could not read the $release images"; exit 1; }
    python3 -c 'import re, sys
pattern = sys.argv[1][len("matches(r\x27"):-2]
bad = [i for i in sys.argv[2].split() if not re.fullmatch(pattern, i)]
sys.exit("Images missing from github.provisioning.workloadPolicy: " + " ".join(bad) if bad else 0)' "$pattern" "$images" || exit 1
  done
  # Projects namespace Pod Security (security review N8): restricted by default, baseline only as rollback.
  hm='-f environments/hmlab/values-hmlab.yaml -f environments/hmlab/values-hmlab-github.yaml'
  helm template platform-setup ./apps/portal/chart -n hmlab-platform $hm | grep -q 'pod-security.kubernetes.io/enforce: restricted' ||
    { echo 'The projects namespace must enforce restricted by default'; exit 1; }
  helm template platform-setup ./apps/portal/chart -n hmlab-platform $hm --set github.provisioning.podSecurity=baseline |
    grep -q 'pod-security.kubernetes.io/enforce: baseline' || { echo 'podSecurity=baseline must render baseline'; exit 1; }
  if helm template platform-setup ./apps/portal/chart -n hmlab-platform $hm --set github.provisioning.podSecurity=privileged >/dev/null 2>&1; then
    echo 'podSecurity must refuse privileged'; exit 1; fi
  # Projects default-deny ingress (security review N9): on in the DigitalOcean profile, on HMLAB and the demo engine.
  denies=$(helm template platform-setup ./apps/portal/chart -n odoo-platform -f environments/digitalocean/values-digitalocean.yaml |
    grep -c -E 'name: project-(default-deny-ingress|placeholder-pages)$')
  [ "$denies" = 2 ] || { echo 'DigitalOcean profile must render the projects default-deny and placeholder policies'; exit 1; }
  # Backup, build-snapshot and import Job egress (security audit 2026-11-28): with no fixed storage address,
  # private, CGNAT and link-local ranges are excluded in all three policies.
  excepts=$(helm template platform-setup ./apps/portal/chart -n odoo-platform -f environments/digitalocean/values-digitalocean.yaml |
    grep -c 'cidr: 0.0.0.0/0, except: \["10.0.0.0/8","172.16.0.0/12","192.168.0.0/16","100.64.0.0/10","169.254.0.0/16"\]')
  [ "$excepts" = 3 ] || { echo 'DigitalOcean backup, snapshot and import egress must exclude private ranges'; exit 1; }
  denies=$(helm template platform-setup ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml | grep -c -E 'name: project-(default-deny-ingress|placeholder-pages)$')
  [ "$denies" = 2 ] || { echo 'HMLAB must render the projects default-deny and placeholder policies'; exit 1; }
  denies=$(helm template demos-engine ./apps/portal/chart -n demos-engine -f environments/hmlab-demos/engine.yaml \
    --set-string github.installationId=1 | grep -c -E 'name: project-(default-deny-ingress|placeholder-pages)$')
  [ "$denies" = 2 ] || { echo 'The demo engine must render the projects default-deny and placeholder policies'; exit 1; }
  # storage.mode csi must refuse node-local settings (phase 2).
  for local in provisioning.checkLocalCapacity=true provisioning.localVolumeRecycling.enabled=true \
    provisioning.legacyProjectStorageClass=hmlab-project-local workloadNamespace=legacy addonPilot.workloadNamespace=legacy; do
    if helm template platform-setup ./apps/portal/chart -n odoo-platform -f environments/digitalocean/values-digitalocean.yaml \
      --set "github.$local" >/dev/null 2>&1; then echo "storage.mode csi accepted github.$local"; exit 1; fi
  done
  # Demo engine (docs/demos-portal/PLAN.md): a second install that publishes no portal address and has no Shell.
  helm lint ./apps/portal/chart -n demos-engine -f environments/hmlab-demos/engine.yaml --set-string github.installationId=1
  sh scripts/python.sh scripts/helm-release-size.py ./apps/portal/chart -n demos-engine -f environments/hmlab-demos/engine.yaml \
    --set-string github.installationId=1
  engine=$(helm template demos-engine ./apps/portal/chart -n demos-engine -f environments/hmlab-demos/engine.yaml --set-string github.installationId=1)
  if printf '%s\n' "$engine" | grep -q 'hostnames: \["engine.demos.dev.odootec.com"\]'; then echo 'The demo engine must not publish a portal HTTPRoute'; exit 1; fi
  if printf '%s\n' "$engine" | grep -q 'name: project-https-redirect'; then echo 'The demo engine must not reuse the dev portal redirect route name'; exit 1; fi
  printf '%s\n' "$engine" | grep -Eq '"demos":\{("accounts":\[[^]]*\],)?"enabled":true' || { echo 'The demo engine values must enable demo mode'; exit 1; }
  overlap=$(mktemp -d)
  printf '%s\n' "$engine" > "$overlap/engine.yaml"
  helm template platform-setup ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-capacity.yaml \
    -f environments/hmlab/values-hmlab-catalog.yaml > "$overlap/platform.yaml"
  sh scripts/python.sh scripts/helm-overlap.py "$overlap/platform.yaml" hmlab-platform "$overlap/engine.yaml" demos-engine \
    || { rm -rf "$overlap"; echo 'The demo engine and platform-setup must not share Kubernetes objects'; exit 1; }
  rm -rf "$overlap"
  helm lint ./apps/portal/terminal-chart
  sh scripts/python.sh scripts/helm-release-size.py ./apps/portal/terminal-chart
  # M3: HMLAB values keep PostgreSQL ingress closed; the Store schema hook stays a database client.
  portal=$(helm template platform-setup ./apps/portal/chart -n hmlab-platform -f environments/hmlab/values-hmlab.yaml \
    -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-capacity.yaml -f environments/hmlab/values-hmlab-catalog.yaml)
  store=$(helm template odootec-store ./apps/store/chart -n odootec-store -f apps/store/values-hmlab.yaml)
  for expected in 'name: platform-setup-database' 'name: platform-setup-default-deny-ingress'; do
    printf '%s\n' "$portal" | grep -qx "  $expected" || { echo "Portal chart is missing $expected"; exit 1; }
  done
  for expected in 'name: odootec-store-database' 'name: odootec-store-default-deny-ingress'; do
    printf '%s\n' "$store" | grep -qx "  $expected" || { echo "Store chart is missing $expected"; exit 1; }
  done
  printf '%s\n' "$store" | grep -q 'labels: {app.kubernetes.io/name: odootec-store, app.kubernetes.io/component: schema}' ||
    { echo 'Store schema hook must carry the database client label'; exit 1; }
  # Demos portal (apps/demos): one public host on listener https-demos, database and egress policies,
  # Secret references only, and the schema hook as a database client.
  helm lint ./apps/demos/chart
  demos=$(helm template odootec-demos ./apps/demos/chart -n odootec-demos --set image=registry.invalid/odootec-demos@sha256:0000000000000000000000000000000000000000000000000000000000000000)
  for expected in 'name: odootec-demos-database' 'name: odootec-demos-egress' 'name: odootec-demos-default-deny-ingress'; do
    printf '%s\n' "$demos" | grep -qx "  $expected" || { echo "Demos chart is missing $expected"; exit 1; }
  done
  [ "$(printf '%s\n' "$demos" | grep -c '^kind: HTTPRoute')" = 1 ] && printf '%s\n' "$demos" | grep -q 'sectionName: "https-demos"' &&
    printf '%s\n' "$demos" | grep -q 'hostnames: \["portal.demos.dev.odootec.com"\]' || { echo 'Demos chart must publish only portal.demos.dev.odootec.com on https-demos'; exit 1; }
  printf '%s\n' "$demos" | grep -q 'labels: {app.kubernetes.io/name: odootec-demos, app.kubernetes.io/component: schema}' ||
    { echo 'Demos schema hook must carry the database client label'; exit 1; }
  if printf '%s\n' "$demos" | grep -qE '^kind: Secret'; then echo 'Demos chart must not create Secrets'; exit 1; fi
else
  echo 'Helm not installed locally; run Helm lint on the control-plane host before deploying.'
fi
