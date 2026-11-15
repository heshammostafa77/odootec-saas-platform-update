#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
ns=odootec-construction-pilot
source_ns=hmlab-projects
source_deployment=construction-saas-ket-odoo
build=build-7bbeb838c23ab7951ca8a4d50bf10dc0
sha=f48c5db2a310b3bfae3ccddaf244d2377a6110d321bde2f747b63eb6f172ef33
seed=${1:?Pass the verified template dump path}
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

test "$(kubectl config current-context)" = kubernetes-admin@kubernetes
printf '%s  %s\n' "$sha" "$seed" | sha256sum -c -
kubectl -n "$source_ns" get deployment "$source_deployment" -o json > "$scratch/source.json"
kubectl -n "$source_ns" get cluster construction-saas-ket-db -o jsonpath='{.spec.imageName}' > "$scratch/postgres-image"
kubectl -n "$source_ns" get cm "$build" -o jsonpath='{.data.state}' > "$scratch/build.json"
primary=$(kubectl -n hmlab-platform get cluster platform-db -o jsonpath='{.status.currentPrimary}')
project=$(kubectl -n hmlab-platform exec "$primary" -c postgres -- psql -U postgres -d platform -Atc \
  "SELECT p.uid FROM portal_catalog.saas_package_projects m JOIN portal_catalog.records p ON p.uid=m.project_uid WHERE m.package='construction' AND p.data->>'name'='construction-saas-ket'")
test "$project" = 9a9ef4fc-8c76-4473-8fe6-350bd2d7275c
split -b 512k -d -a 3 "$seed" "$scratch/part-"
python3 - "$scratch" "$build" "$sha" "$project" <<'PY'
import json, pathlib, sys

path = pathlib.Path(sys.argv[1])
build, sha, project = sys.argv[2:]
deployment = json.loads((path / 'source.json').read_text())
state = json.loads((path / 'build.json').read_text())
template = deployment['spec']['template']
assert template['metadata']['annotations']['hmlab.io/build-id'] == build
assert state['id'] == build and state['sha'] == '1aa733180ded1a21e6402de98dac66526ce157a0'
assert state['phase'] == 'succeeded' and 'base_account_budget' in state['modules']
spec = template['spec']
odoo = next(container for container in spec['containers'] if container['name'] == 'odoo')
assert '@sha256:' in odoo['image']
volumes = {volume['name']: volume for volume in spec['volumes']}
runner = volumes['runner']['configMap']['name']
addons = [source['configMap']['name'] for source in volumes['bundle']['projected']['sources']]
assert all(name.startswith(build + '-') for name in [runner, *addons])
(path / 'release.json').write_text(json.dumps({
    'template': 'project:' + project,
    'pilotEmail': 'construction-cycle@example.test',
    'domain': 'dev.odootec.com',
    'storageClass': 'hmlab-project-local',
    'postgresImage': (path / 'postgres-image').read_text(),
    'odooImage': odoo['image'],
    'addonsPath': next(arg.split('=',1)[1] for arg in odoo['args'] if arg.startswith('--addons-path=')),
    'runner': runner,
    'addons': addons,
    'seed': ['construction-seed-' + item.name for item in sorted(path.glob('part-*'))],
    'seedSha256': sha
}, indent=2))
(path / 'bundles').write_text('\n'.join([runner, *addons]) + '\n')
PY

kubectl create namespace "$ns"
copy_resource() {
  kubectl -n "$source_ns" get "$1" "$2" -o json |
    python3 -c 'import json,sys; d=json.load(sys.stdin); d["metadata"]={"name":d["metadata"]["name"]}; print(json.dumps(d))' |
    kubectl -n "$ns" create -f -
}
copy_resource secret hmlab-registry-pull
while IFS= read -r bundle; do copy_resource configmap "$bundle"; done < "$scratch/bundles"
for part in "$scratch"/part-*; do
  name=$(basename "$part")
  kubectl -n "$ns" create secret generic "construction-seed-$name" --from-file="$name=$part"
done
openssl rand -hex 32 | tr -d '\n' > "$scratch/token"
kubectl -n "$ns" create secret generic construction-provisioner-auth --from-file=token="$scratch/token"
kubectl -n "$ns" create configmap construction-pilot-release --from-file=release.json="$scratch/release.json"
kubectl -n "$ns" create configmap construction-provisioner-code --from-file=provider.mjs --from-file=restore.sh
kubectl apply -f pilot.yaml
# Preserve every existing listener and namespace admission. Patch only the exact selector observed.
kubectl -n metallb-test get gateway hmlab-gateway -o json | python3 -c '
import json,sys
obj=json.load(sys.stdin)
listeners=obj["spec"]["listeners"]
i=next(i for i,l in enumerate(listeners) if l["name"]=="https-dev")
rules=listeners[i]["allowedRoutes"]["namespaces"]["selector"]["matchExpressions"]
j=next(j for j,r in enumerate(rules) if r["key"]=="kubernetes.io/metadata.name" and r["operator"]=="In")
path=f"/spec/listeners/{i}/allowedRoutes/namespaces/selector/matchExpressions/{j}/values"
print(json.dumps([
  {"op":"test","path":"/metadata/resourceVersion","value":obj["metadata"]["resourceVersion"]},
  {"op":"add","path":path+"/-","value":sys.argv[1]}
]))' "$ns" > "$scratch/gateway-patch.json"
kubectl -n metallb-test patch gateway hmlab-gateway --type=json --patch-file="$scratch/gateway-patch.json"
kubectl -n "$ns" rollout status deploy/construction-provisioner --timeout=90s
