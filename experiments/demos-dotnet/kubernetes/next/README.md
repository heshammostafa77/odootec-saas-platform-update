# Next.js and ASP.NET pilot on hmlab-dotnet-dev

The renderer stages a single create-only installation in `demos-next`.
It reuses the [two-node browser guard](../browser/guard-dev.sh), pins all
eight workloads to `hmlab-dotnet-w01`, and creates fresh credentials,
two PostgreSQL instances and an Odoo filestore. The queue uses `demos_next`
and the Odoo database is `odoo_next`. The existing browser pilot keeps
its own namespace, volumes and image tags.

## Stage from the repository root

Run the offline tests and generate the bundle in a new directory.

```sh
pilot=experiments/demos-dotnet
next="$pilot/kubernetes/next"
stage=$(mktemp -d)
python3 -B "$pilot/kubernetes/browser/test_render.py"
python3 -B "$next/test_render.py"
python3 -B "$next/render.py" "$stage/install"
```

Build Linux AMD64 images on a build host with .NET 10, crane and Docker.
The .NET helper publishes with the NuGet lock and appends the application
to the ASP.NET base pinned in [images.lock](../images.lock). Build the
frontend from its own directory so the Docker context is limited to Next.js.

```sh
sh "$next/build-dotnet-image.sh" "$stage"
docker build --platform linux/amd64 -t localhost/demos-pilot-next:next-v1 "$pilot/next-frontend"
docker save -o "$stage/next-frontend.tar" localhost/demos-pilot-next:next-v1
(cd "$stage" && shasum -a 256 next-dotnet.tar next-frontend.tar > SHA256SUMS)
```

## Install on the isolated cluster

Copy both archives and SHA256SUMS to the worker only. Verify the worker
hostname and archive checksums before importing as root.

```sh
set -eu
test "$(hostname -s)" = hmlab-dotnet-w01
sha256sum -c SHA256SUMS
k3s ctr -n k8s.io images import next-dotnet.tar
k3s ctr -n k8s.io images import next-frontend.tar
```

The worker must already have `localhost/demos-pilot-odoo:19-v1` and
`localhost/demos-pilot-postgres:17.12-v1`. Wait for kubelet to report
all four images. Copy only the rendered install directory to
`hmlab-dotnet-cp01`. From that directory run `sh ./deploy-offline` as
root. It checks both nodes, the local API, its backend and the worker
images before creating the namespace. An existing namespace stops the
install. Investigate partial deployments before taking further action.

## Verify through loopback

Use separate laptop terminals for the tunnel and each forward.

```sh
~/.local/bin/hmlab-dotnet-dev tunnel
```

```sh
kubectl --kubeconfig "$HOME/.kube/hmlab-dotnet-dev.yaml" --context hmlab-dotnet-dev \
  -n demos-next port-forward --address=127.0.0.1 svc/demos-next 18480:3000
```

Open [the portal](http://127.0.0.1:18480/) in a fresh browser profile.
Next.js proxies same-origin API calls to `http://demos-api:8080`.
Only this frontend can reach the API via the namespace network policies.
Sign in as `pilot@example.test` with the `next-password` key of the
`next-runtime` Secret in `demos-next`. Check that `odoo-test` starts at
zero replicas and request one demo. When the instance is ready, run
`sh ./restrict-role` in the control plane install directory to revoke
database creation privileges. Start the Odoo forward on the laptop.

```sh
kubectl --kubeconfig "$HOME/.kube/hmlab-dotnet-dev.yaml" --context hmlab-dotnet-dev \
  -n demos-next port-forward --address=127.0.0.1 svc/odoo-test 18469:8069
```

Follow the launch link to `http://localhost:18469` and sign in as
`pilot-admin` with the `login-password` key from `odoo-test-runtime`
in `demos-next`. Keep credentials out of terminal logs and screenshots.
Confirm the database is `odoo_next`, then sign out of both applications.
Stop both forwards and the API tunnel with Ctrl+C.

## Implementation and verification

Next.js App Router renders the signed-in status from ASP.NET Core on each
request. The browser uses same-origin JSON routes. The ASP.NET Core endpoints
own the pilot session and submit a durable, idempotent request through the
existing PostgreSQL queue. A separate .NET worker provisions the demo through
the typed Odoo engine adapter. This slice uses one pilot account, one template
and one persistent order.

On 2026-12-12 Chrome submitted the first order from the laptop, starting
from a zero-replica Odoo slot. It verified the ready status in server-rendered
HTML, followed the launch link, signed in to `odoo_next` and signed out of
the portal. PostgreSQL showed exactly one ready order. Both database PVCs
and the Odoo filestore PVC were bound on `hmlab-dotnet-w01`.

The older development-cluster demo kept the same StatefulSet UID and was
ready. VM 100's configuration, original Odoo login, test record and attachment
SHA-256 matched the baseline. Live HMLAB release revisions matched.
