# Rendered as guard.sh only for --target hmlab-dotnet-dev.
require_equal() {
  test "$1" = "$2" || { echo "Unexpected $3 for hmlab-dotnet-dev" >&2; exit 1; }
}
require_equal "$(hostname -s)" hmlab-dotnet-cp01 host
local_config() {
  /usr/local/bin/k3s kubectl --kubeconfig /etc/rancher/k3s/k3s.yaml "$@"
}
kube() {
  local_config --server=https://127.0.0.1:6443 "$@"
}
lab() { kube -n demos-browser "$@"; }
offline_images() {
  names=$(kube get node hmlab-dotnet-w01 -o jsonpath='{.status.images[*].names[*]}') || return
  printf '%s\n' "$names" | tr ' ' '\n'
}
server=$(local_config config view --minify -o jsonpath='{.clusters[0].cluster.server}')
case "$server" in
  https://127.0.0.1:6443|https://0.0.0.0:6443) ;;
  *) echo "Unexpected K3s endpoint for hmlab-dotnet-dev" >&2; exit 1 ;;
esac
kube get --raw=/readyz >/dev/null
nodes=$(kube get nodes --sort-by=.metadata.name -o name)
require_equal "$nodes" 'node/hmlab-dotnet-cp01
node/hmlab-dotnet-w01' 'node inventory'
kube wait --for=condition=Ready node/hmlab-dotnet-cp01 node/hmlab-dotnet-w01 --timeout=120s
internal_ip() {
  kube get node "$1" -o jsonpath='{.status.addresses[?(@.type=="InternalIP")].address}'
}
require_equal "$(internal_ip hmlab-dotnet-cp01)" 172.31.250.2 'control plane IP'
require_equal "$(internal_ip hmlab-dotnet-w01)" 172.31.250.3 'worker IP'
service=$(kube -n default get service kubernetes -o jsonpath='{.spec.clusterIP}:{.spec.ports[*].port}')
require_equal "$service" 10.232.0.1:443 'API service'
api=$(kube -n default get endpointslices -l kubernetes.io/service-name=kubernetes \
  -o jsonpath='{range .items[*]}{.endpoints[*].addresses[*]}:{.ports[*].port}{end}')
require_equal "$api" 172.31.250.2:6443 'API backend'
