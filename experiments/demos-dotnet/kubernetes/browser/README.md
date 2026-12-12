# End-to-end Demos browser pilot

For the two-node cluster, see [hmlab-dotnet-dev](#deploy-on-the-isolated-hmlab-dotnet-dev-cluster).

The original pilot runs in `demos-browser` on VM 100's disconnected K3s cluster. It
has a dedicated .NET order database (`demos_browser`), a queue worker, a
namespace-scoped Odoo engine, and an initially empty Odoo slot. The slot starts
with zero replicas. The first browser request starts a real Odoo 19 Community
instance with database `odoo_browser` and its own filestore. Replaying the
same request keeps one order and one slot.

The portal accepts one lab account, `pilot@example.test`, and offers one
template. The session expires after one hour or an API restart. Order state
is stored in PostgreSQL. Odoo has a separate `pilot-admin` login. The guest
creates both passwords in Kubernetes Secrets.

## Open the pilot on VM 100

Run both loopback forwards in one SSH session from the laptop.

```sh
ssh -NT -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:18380:/run/demos-browser-portal-relay/relay.sock \
  -L 127.0.0.1:18369:/run/demos-browser-odoo-relay/relay.sock hmlab2
```

Open `http://127.0.0.1:18380/` and sign in. The portal launch link opens
Odoo at `http://localhost:18369/odoo`. The distinct hostnames keep the
browser's portal and Odoo cookies separate. On a fresh installation, select
**Odoo 19 Community** and click **Request demo**. The verified installation
already has its one ready order. Keep the SSH session open while using the
pilot.

An authorized VM operator can retrieve the portal password from
`browser-runtime` key `browser-password` and the Odoo password from
`odoo-test-runtime` key `login-password`. Both Secrets are in
`demos-browser`. Use a private channel for credentials.

## Reproduce the VM 100 offline deployment

Build the browser image and render the deployment to a fresh directory.

```sh
sh experiments/demos-dotnet/kubernetes/browser/build-browser-image.sh /tmp/browser-images
python3 experiments/demos-dotnet/kubernetes/browser/render.py /tmp/demos-browser
```

Transfer the output to VM 100 using the existing offline guest channel.
Import `browser-dotnet.tar` with `k3s ctr -n k8s.io images import`. The
deployment reuses the guest's cached Odoo and PostgreSQL images. Run
`sh ./deploy-offline` from the rendered directory on the pilot guest. It
checks the local K3s API and node name and refuses a pre-existing namespace.
See the rendered `guard.sh` for the exact guest checks.

Install the browser relays using `install-relay guest` on VM 100 and
`install-relay host` on hmlab2. Each invocation takes a path to the same
privately generated 32-byte hex key followed by the path to
`kubernetes/odoo/browser/browser-relay.py`. The relays use separate
loopback-only guest forwards and root-only host Unix sockets.

After the first browser request brings up Odoo, run `sh ./restrict-role`
from the rendered guest directory. It revokes database creation from the
new Odoo application's PostgreSQL role and checks the resulting privilege.

## Verification on VM 100 on 2026-12-12

Chrome signed in to the portal, submitted the order, followed its ready
state and launch link, and authenticated to the new `odoo_browser`
database as `pilot-admin`. Portal logout returned to the sign-in page. This
run used a disposable Chrome profile and a temporary laptop tunnel.

The original `demos-odoo` instance passed the login, test record and
attachment SHA-256 comparison after the browser run. VM 100 remained
running without a NIC and live HMLAB release revisions matched the baseline.

## Deploy on the isolated hmlab-dotnet-dev cluster

Use an explicit target for the two-node K3s lab. Omitting the target still
renders the disconnected VM 100 pilot. Run from the repository root.

```sh
browser=experiments/demos-dotnet/kubernetes/browser
python3 -B "$browser/test_render.py"
python3 "$browser/render.py" --target hmlab-dotnet-dev /tmp/demos-browser-dev
```

Import the three offline images on `hmlab-dotnet-w01` with
`k3s ctr -n k8s.io images import <archive>`. The required tags all start
with `localhost/demos-pilot-` and end in `postgres:17.12-v1`, `odoo:19-v1`
and `dotnet:browser-v1`. Wait for the kubelet to report these tags in the
worker's node status. All workloads select this worker. Both databases
and the Odoo filestore use node-local `local-path` volumes.

Transfer the rendered directory to `hmlab-dotnet-cp01` and run
`sh ./deploy-offline` there as root. The guard checks the local K3s API,
both node names and internal addresses, the API Service at
`10.232.0.1:443` and its backend at `172.31.250.2:6443`. Only the Odoo
engine receives API egress to these destinations. Deployment creates a
fresh `demos-browser` namespace and refuses to adopt an existing one.

### Open the two-node pilot from the laptop

Start the dedicated API tunnel in one laptop terminal.

```sh
~/.local/bin/hmlab-dotnet-dev tunnel
```

Start the portal forward in a second laptop terminal while the API tunnel
is open.

```sh
kubectl --kubeconfig "$HOME/.kube/hmlab-dotnet-dev.yaml" --context hmlab-dotnet-dev \
  -n demos-browser port-forward --address=127.0.0.1 svc/demos-api 18380:8080
```

Once the portal shows **Your demo is ready**, start the Odoo forward in
a third terminal. On a fresh deployment, request the demo before starting
this forward so Kubernetes can select a running pod.

```sh
kubectl --kubeconfig "$HOME/.kube/hmlab-dotnet-dev.yaml" --context hmlab-dotnet-dev \
  -n demos-browser port-forward --address=127.0.0.1 --pod-running-timeout=4m \
  svc/odoo-test 18369:8069
```

Open `http://127.0.0.1:18380/`. The portal and Odoo use the same login names
as on VM 100 with fresh passwords from the new cluster's own Secrets. Stop
the forwards and the API tunnel with Ctrl+C when finished. Run
`sh ./restrict-role` on the control plane from the rendered directory
after the first demo reaches Ready.

### Verification on hmlab-dotnet-dev on 2026-12-12

Chrome submitted a new Odoo 19 Community request while the Odoo StatefulSet
had zero replicas. The worker brought up the instance and PostgreSQL showed
one ready order. Chrome then opened the launch link and authenticated to
`odoo_browser` as `pilot-admin`. The browser used laptop-local forwards
through the dedicated cluster API. Both PostgreSQL claims and the filestore
claim were bound on `hmlab-dotnet-w01`.

VM 100's Proxmox configuration matched the baseline, and its original Odoo
demo passed the login, test record and attachment SHA-256 checks. Live HMLAB
release revisions matched the baseline.
