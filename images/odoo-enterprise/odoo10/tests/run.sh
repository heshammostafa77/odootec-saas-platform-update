#!/bin/sh
# Isolated Odoo 10 image test (docs: providers/hmlab/registry/README.md). Creates Pods in the
# throwaway namespace hmlab-odoo10-test, which must exist with a copy of hmlab-registry-pull.
# usage: run.sh <odoo-platform image> <odoo-enterprise image>; delete the namespace afterwards.
T=$(dirname "$0"); K="sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf"; N=hmlab-odoo10-test
$K -n $N delete pod --all --wait=true >/dev/null 2>&1
$K -n $N create configmap t10 --from-file=pg.sh=$T/pg.sh --from-file=odoo.sh=$T/odoo.sh --from-file=client.py=$T/client.py --dry-run=client -o yaml | $K apply -f - >/dev/null
python3 - "$1" "$2" <<'PY' | $K -n $N create -f - >/dev/null
import json, sys
images = {'plat-10': sys.argv[1], 'ee-10': sys.argv[2]}
sc = lambda uid: {'runAsNonRoot': True, 'runAsUser': uid, 'allowPrivilegeEscalation': False, 'capabilities': {'drop': ['ALL']}, 'seccompProfile': {'type': 'RuntimeDefault'}}
items = [{'apiVersion': 'v1', 'kind': 'Pod', 'metadata': {'name': n}, 'spec': {'restartPolicy': 'Never', 'automountServiceAccountToken': False,
  'imagePullSecrets': [{'name': 'hmlab-registry-pull'}],
  'volumes': [{'name': 's', 'configMap': {'name': 't10'}}, {'name': 'pgtmp', 'emptyDir': {}}, {'name': 'otmp', 'emptyDir': {}}],
  'containers': [
    {'name': 'postgres', 'image': 'ghcr.io/cloudnative-pg/postgresql:18.6-system-trixie', 'command': ['sh', '/scripts/pg.sh'], 'securityContext': sc(26),
     'volumeMounts': [{'name': 's', 'mountPath': '/scripts'}, {'name': 'pgtmp', 'mountPath': '/tmp'}],
     'resources': {'requests': {'cpu': '250m', 'memory': '512Mi'}, 'limits': {'cpu': '1', 'memory': '1Gi'}}},
    {'name': 'odoo', 'image': img, 'command': ['bash', '/scripts/odoo.sh'], 'securityContext': sc(105),
     'volumeMounts': [{'name': 's', 'mountPath': '/scripts'}, {'name': 'otmp', 'mountPath': '/tmp'}],
     'resources': {'requests': {'cpu': '500m', 'memory': '1Gi'}, 'limits': {'cpu': '2', 'memory': '3Gi'}}}]}} for n, img in images.items()]
print(json.dumps({'apiVersion': 'v1', 'kind': 'List', 'items': items}))
PY
for i in $(seq 60); do out=$($K -n $N get pods -o jsonpath='{range .items[*]}{.metadata.name}={.status.containerStatuses[?(@.name=="odoo")].state.terminated.exitCode}{" "}{end}'); [ "$(echo "$out" | grep -o '=[0-9]' | wc -l)" -ge 2 ] && break; sleep 15; done
echo "$out"
for p in plat-10 ee-10; do echo "===== $p"; $K -n $N logs $p -c odoo 2>&1 | grep -v "perl: \|^\s*LANG\|^\s*LC_ALL\|^\s*LANGUAGE\|are supported\|Please check\|Falling back\|locale settings" | cut -c1-250 | tail -60; done
