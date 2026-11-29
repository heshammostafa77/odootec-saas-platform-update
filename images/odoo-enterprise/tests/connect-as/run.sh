#!/bin/sh
# Isolated Connect as and worker counter test of odoo-platform images (Odoo 10 and 17+). Creates one Pod per image in the
# throwaway namespace hmlab-connect-as-test (restricted Pod Security, a copy of hmlab-registry-pull);
# delete the namespace afterwards.   usage: run.sh <name>=<image> ...
T=$(dirname "$0"); K="sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf"; N=hmlab-connect-as-test
$K -n $N delete pod --all --wait=true >/dev/null 2>&1
$K -n $N create configmap connect-as --from-file=pg.sh=$T/../../odoo10/tests/pg.sh --from-file=odoo.sh=$T/odoo.sh --from-file=client.py=$T/client.py --from-file=metrics.py=$T/metrics.py --dry-run=client -o yaml | $K apply -f - >/dev/null
python3 - "$@" <<'PY' | $K -n $N create -f - >/dev/null
import json, sys
sc = lambda uid: {'runAsNonRoot': True, 'runAsUser': uid, 'allowPrivilegeEscalation': False, 'capabilities': {'drop': ['ALL']}, 'seccompProfile': {'type': 'RuntimeDefault'}}
items = []
for arg in sys.argv[1:]:
    name, image = arg.split('=', 1)
    items.append({'apiVersion': 'v1', 'kind': 'Pod', 'metadata': {'name': name}, 'spec': {'restartPolicy': 'Never', 'automountServiceAccountToken': False,
      'imagePullSecrets': [{'name': 'hmlab-registry-pull'}],
      'volumes': [{'name': 's', 'configMap': {'name': 'connect-as'}}, {'name': 'pgtmp', 'emptyDir': {}}, {'name': 'otmp', 'emptyDir': {}}, {'name': 'data', 'emptyDir': {}}],
      'containers': [
        {'name': 'postgres', 'image': 'ghcr.io/cloudnative-pg/postgresql:18.6-system-trixie', 'command': ['sh', '/scripts/pg.sh'], 'securityContext': sc(26),
         'volumeMounts': [{'name': 's', 'mountPath': '/scripts'}, {'name': 'pgtmp', 'mountPath': '/tmp'}],
         'resources': {'requests': {'cpu': '250m', 'memory': '512Mi'}, 'limits': {'cpu': '1', 'memory': '1Gi'}}},
        {'name': 'odoo', 'image': image, 'command': ['bash', '/scripts/odoo.sh'], 'securityContext': sc(105 if name.endswith('-10') else 100),
         'volumeMounts': [{'name': 's', 'mountPath': '/scripts'}, {'name': 'otmp', 'mountPath': '/tmp'}, {'name': 'data', 'mountPath': '/var/lib/odoo'}],
         'resources': {'requests': {'cpu': '500m', 'memory': '1Gi'}, 'limits': {'cpu': '2', 'memory': '3Gi'}}}]}})
print(json.dumps({'apiVersion': 'v1', 'kind': 'List', 'items': items}))
PY
total=$#
for i in $(seq 80); do out=$($K -n $N get pods -o jsonpath='{range .items[*]}{.metadata.name}={.status.containerStatuses[?(@.name=="odoo")].state.terminated.exitCode}{" "}{end}'); [ "$(echo "$out" | grep -o '=[0-9]' | wc -l)" -ge $total ] && break; sleep 15; done
echo "$out"
for arg in "$@"; do p=${arg%%=*}; echo "===== $p"; $K -n $N logs $p -c odoo 2>&1 | grep -v "perl: \|^\s*LANG\|^\s*LC_ALL\|^\s*LANGUAGE\|are supported\|Please check\|Falling back\|locale settings\|ofxparse" | cut -c1-250 | tail -25; done
