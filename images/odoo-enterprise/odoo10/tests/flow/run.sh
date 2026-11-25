#!/bin/sh
# End-to-end test of the Odoo 10 build and import runners in the real image (throwaway namespace
# hmlab-odoo10-test with a copy of hmlab-registry-pull; delete it afterwards).
# usage: run.sh <odoo-platform 10 image>
F=$(dirname "$0"); A=$(cd "$F/../../../../../apps/portal/chart/app" && pwd)
K="sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf"; N=hmlab-odoo10-test; IMAGE=$1
$K -n $N delete pod flow-10 --wait=true >/dev/null 2>&1
$K -n $N create configmap flow10 --from-file=pg.sh=$F/pg.sh --from-file=flow.sh=$F/flow.sh --from-file=runner10.py=$A/build-runner-10.py \
  --from-file=import10.py=$A/import-worker-10.py --from-file=import.py=$A/import-worker.py --dry-run=client -o yaml | $K apply -f - >/dev/null 2>&1
python3 - "$IMAGE" <<'PY' | $K -n $N create -f - >/dev/null
import json, sys
sc = lambda uid: {'runAsNonRoot': True, 'runAsUser': uid, 'allowPrivilegeEscalation': False, 'capabilities': {'drop': ['ALL']}, 'seccompProfile': {'type': 'RuntimeDefault'}}
empty = lambda n: {'name': n, 'emptyDir': {}}
mount = lambda n, p: {'name': n, 'mountPath': p}
print(json.dumps({'apiVersion': 'v1', 'kind': 'Pod', 'metadata': {'name': 'flow-10'}, 'spec': {'restartPolicy': 'Never', 'automountServiceAccountToken': False,
  'imagePullSecrets': [{'name': 'hmlab-registry-pull'}],
  'volumes': [{'name': 's', 'configMap': {'name': 'flow10'}}, empty('pgtmp'), empty('otmp'), empty('shared'), empty('work'), empty('runner'), empty('bundle')],
  'containers': [
    {'name': 'postgres', 'image': 'ghcr.io/cloudnative-pg/postgresql:18.6-system-trixie', 'command': ['sh', '/scripts/pg.sh'], 'securityContext': sc(26),
     'volumeMounts': [mount('s', '/scripts'), mount('pgtmp', '/tmp'), mount('shared', '/shared'), mount('work', '/work')],
     'resources': {'requests': {'cpu': '250m', 'memory': '512Mi'}, 'limits': {'cpu': '1', 'memory': '1Gi'}}},
    {'name': 'odoo', 'image': sys.argv[1], 'command': ['bash', '/scripts/flow.sh'], 'securityContext': sc(105),
     'volumeMounts': [mount('s', '/scripts'), mount('otmp', '/tmp'), mount('shared', '/shared'), mount('work', '/work'), mount('runner', '/runner'), mount('bundle', '/bundle')],
     'resources': {'requests': {'cpu': '500m', 'memory': '1Gi'}, 'limits': {'cpu': '2', 'memory': '3Gi'}}}]}}))
PY
for i in $(seq 80); do e=$($K -n $N get pod flow-10 -o jsonpath='{.status.containerStatuses[?(@.name=="odoo")].state.terminated.exitCode}'); [ -n "$e" ] && break; sleep 15; done
echo "exit=$e"; $K -n $N logs flow-10 -c odoo 2>&1 | grep -v "perl: \|^\s*LANG\|^\s*LC_ALL\|^\s*LANGUAGE\|are supported\|Please check\|Falling back\|locale settings\|ofxparse" | cut -c1-230 | tail -70
