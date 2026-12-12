test "$(hostname -s)" = demos-dotnet-pilot || { echo 'Unexpected host' >&2; exit 1; }
kube() {
  /usr/local/bin/k3s kubectl --kubeconfig /etc/rancher/k3s/k3s.yaml "$@"
}
lab() { kube -n demos-browser "$@"; }
server=$(kube config view --minify -o jsonpath='{.clusters[0].cluster.server}')
test "$server" = https://127.0.0.1:6443 || { echo 'Expected loopback K3s' >&2; exit 1; }
kube get --raw=/readyz >/dev/null
nodes=$(kube get nodes -o name)
test "$nodes" = node/demos-dotnet-pilot || { echo 'Unexpected node inventory' >&2; exit 1; }
kube wait --for=condition=Ready node/demos-dotnet-pilot --timeout=120s
offline_images() {
  /usr/local/bin/k3s ctr -n k8s.io images list -q
}
