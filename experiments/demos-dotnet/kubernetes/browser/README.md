# End-to-end Demos browser pilot on VM 100

This slice runs in `demos-browser` on VM 100's disconnected K3s cluster. It
has a dedicated .NET order database (`demos_browser`), a queue worker, a
namespace-scoped Odoo engine, and an initially empty Odoo slot. The slot starts
with zero replicas. The first browser request starts a real Odoo 19 Community
instance with database `odoo_browser` and its own filestore. Replaying the
same request keeps one order and one slot.

The portal accepts one lab account, `pilot@example.test`, and offers one
template. The session expires after one hour or an API restart. Order state
is stored in PostgreSQL. Odoo has a separate `pilot-admin` login. The guest
creates both passwords in Kubernetes Secrets.

## Open the pilot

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

## Reproduce the offline deployment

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

## Verification on 2026-12-12

Chrome signed in to the portal, submitted the order, followed its ready
state and launch link, and authenticated to the new `odoo_browser`
database as `pilot-admin`. Portal logout returned to the sign-in page. This
run used a disposable Chrome profile and a temporary laptop tunnel.

The original `demos-odoo` instance passed the login, test record and
attachment SHA-256 comparison after the browser run. VM 100 remained
running without a NIC and live HMLAB release revisions matched the baseline.
