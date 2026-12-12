# Two-account consultant pilot

The consultant pilot runs in `demos-consultant` on `hmlab-dotnet-dev`.
The ASP.NET Core API owns the two sessions and maps each authenticated
consultant to one durable order. PostgreSQL stores and enforces ownership.
A separate .NET worker provisions one Odoo 19 Community slot per account.
Each slot has its own Odoo database, credentials and filestore.

Next.js renders the consultant's list and details using the ASP.NET Core
API. The launch endpoint checks ownership and readiness. The gateway
checks ownership again on every Odoo HTTP request, including a direct URL.
It forwards each slot's Odoo cookies separately. This lab gateway supports
GET, HEAD and POST. Odoo WebSockets and browser-managed preference cookies
are outside this milestone.

## Open from the laptop

Run the API tunnel, portal forward and gateway forwards in three terminals.

```sh
~/.local/bin/hmlab-dotnet-dev tunnel
```

```sh
kubectl --kubeconfig "$HOME/.kube/hmlab-dotnet-dev.yaml" --context hmlab-dotnet-dev \
  -n demos-consultant port-forward --address=127.0.0.1 svc/demos-consultant 18580:3000
```

```sh
kubectl --kubeconfig "$HOME/.kube/hmlab-dotnet-dev.yaml" --context hmlab-dotnet-dev \
  -n demos-consultant port-forward --address=127.0.0.1 svc/demos-gateway 18569:18569 18570:18570
```

Open `http://127.0.0.1:18580/`. Use a separate browser profile for each
consultant. Log in with `consultant-a@example.test` or
`consultant-b@example.test`, request a demo, wait for **Ready**, open its
details, and select **Open Odoo**. The Odoo login names are `consultant-a`
and `consultant-b`. For manual testing, use the corresponding credentials
in these Secrets within `demos-consultant`.

| Login | Secret | Key |
| --- | --- | --- |
| Portal A | `consultant-runtime` | `consultant-a-password` |
| Portal B | `consultant-runtime` | `consultant-b-password` |
| Odoo A | `odoo-a-runtime` | `login-password` |
| Odoo B | `odoo-b-runtime` | `login-password` |

Both accounts already have their one ready order in the verified installation.
Stop the forwards and API tunnel with Ctrl+C when finished.

## Reproduce the isolated deployment

Run from the repository root.

```sh
pilot=experiments/demos-dotnet
stage=$(mktemp -d)
python3 -B "$pilot/kubernetes/consultant/test_render.py"
python3 -B "$pilot/kubernetes/consultant/render.py" "$stage/install"
sh "$pilot/kubernetes/next/build-dotnet-image.sh" "$stage"
docker load -i "$stage/next-dotnet.tar"
docker tag localhost/demos-pilot-dotnet:next-v1 localhost/demos-pilot-dotnet:consultant-v1
docker save -o "$stage/consultant-dotnet.tar" localhost/demos-pilot-dotnet:consultant-v1
docker build --platform linux/amd64 -t localhost/demos-pilot-next:consultant-v1 "$pilot/consultant-frontend"
docker save -o "$stage/consultant-next.tar" localhost/demos-pilot-next:consultant-v1
(cd "$stage" && shasum -a 256 consultant-dotnet.tar consultant-next.tar > SHA256SUMS)
```

Check both archive hashes on `hmlab-dotnet-w01` and import them with
`k3s ctr -n k8s.io images import`. The worker must already have the
`postgres:17.12-v1` and `odoo:19-v1` pilot images. Wait for kubelet to
report all four images. Run `sh ./deploy-offline` from the rendered directory
on `hmlab-dotnet-cp01`. The guard verifies the two cluster nodes and refuses
to adopt an existing namespace. Run `sh ./restrict-role` there once both
Odoo slots are ready.

## Verification on 2026-12-12

Two independent Chrome profiles signed in and submitted one request each
starting from two zero-replica slots. Each profile showed a single owned
order. Both foreign order detail requests, launch requests and direct
gateway URLs returned HTTP 404. Each account signed into its assigned
`odoo_consultant_a` or `odoo_consultant_b` database. After portal sign-out,
each account's own direct Odoo URL returned HTTP 401. One initial launch
timed out. Both launches passed on a second run with the same orders.

PostgreSQL contained one ready order per account and both Odoo database
volumes and filestores were independently bound. The earlier development
demos stayed ready with their original StatefulSet identities. VM 100's
configuration and original Odoo data matched the baseline. Live HMLAB
release revisions matched.

## ERPUnity HTTPS preview

The ERPUnity theme keeps the current Demos portal navigation, account
controls, tables and sign-in layout, with an indigo palette and bundled
fonts. The HTTPS profile runs alongside the loopback portal in
`demos-consultant` and reuses the two existing consultant orders and demo
volumes. It uses its own API sessions.

| HTTPS hostname | Internal destination |
| --- | --- |
| `demos-lab.erpunity.com` | `demos-consultant-https:3000` |
| `a.demos-lab.erpunity.com` | `demos-gateway-https:18569` |
| `b.demos-lab.erpunity.com` | `demos-gateway-https:18570` |

The edge service `demos-edge-https` is a ClusterIP on port 8443. It
requires matching TLS SNI and HTTP Host and routes only these three hosts.
The consultant session cookie is Secure, HttpOnly and scoped to the
dedicated `demos-lab.erpunity.com` subtree. Keep that whole subtree
dedicated to the portal and Odoo gateways. The gateways check the owner's
session for each request and scope Odoo cookies to the assigned hostname.

Render only the HTTPS resources from the repository root.

```sh
python3 -B experiments/demos-dotnet/kubernetes/consultant/render_https.py > /tmp/consultant-https.json
```

Use the named development-cluster guard before creating these resources.
The images are `localhost/demos-pilot-dotnet:consultant-https-v1` and
`localhost/demos-pilot-next:consultant-https-v1`. The edge mounts a
Kubernetes TLS Secret named `consultant-lab-tls`. Its leaf certificate
needs all three DNS names. The preview uses a short-lived lab certificate.

### FortiGate handoff

The existing public wildcard currently resolves these names to an existing
address. The HTTPS preview leaves it in place. From an authenticated
FortiGate session, identify the test VPN source group, then configure a
dedicated private path and split DNS for the three hostnames. The private
edge needs a routable address reachable from the FortiGate; the ClusterIP
alone is internal to K3s. Keep the existing WAN 443 forward and live
Kubernetes ingress outside this change. Install a certificate trusted by
the test browsers, then verify VPN DNS, TCP 443, and each consultant's own
and foreign Odoo URLs from the laptop.

### Verification on 2026-12-12

A laptop-local port forward tested the HTTPS edge with certificate and
hostname validation against the lab CA. Both accounts signed in, saw
only their assigned order, opened their assigned Odoo database, and
received HTTP 404 on the other hostname. Both received HTTP 401 on
their own gateway after portal logout. VM 100 and live HMLAB matched
their baselines. The FortiGate route, split DNS, browser-trusted certificate
and browser test through the VPN remain pending.

## Direct FortiGate publication

The requested public hostname is `portal.demos.dev.erpunity.com`.
Its two Odoo hosts are `a.portal.demos.dev.erpunity.com` and
`b.portal.demos.dev.erpunity.com`. The HTTPS frontend and API keep the
consultant cookie within this dedicated hostname subtree. The two
gateways check ownership on every request.

The FortiGate inspection found no use of the proposed `41.32.30.27` in
interface addresses, Virtual IPs or IP Pools. The existing Kubernetes
HTTPS VIP uses `41.32.30.29`. The PBX VIPs use `41.32.30.28`. Check the
spare address's ISP assignment and exercise it from an external network
when the new rule is authorized.

The isolated lab preview has been rendered and verified for the exact
three names with:

```sh
python3 -B experiments/demos-dotnet/kubernetes/consultant/render_https.py \
  --hostname portal.demos.dev.erpunity.com --node-port > /tmp/consultant-portal.json
```

The HTTPS service listens on the worker's NodePort 31443 and the policy
allows the hmlab2 private bridge address `172.31.250.1`. The proposed
[relay unit](erpunity-demos-relay.service) binds `10.0.0.70:10443`,
accepts the FortiGate LAN address only, and passes TLS through unchanged.
The proposed FortiGate rule maps `41.32.30.27:443` to that relay. Its
source NAT must use `10.0.0.1` to match the relay restriction. Confirm
the tester source policy and decide whether LAN hairpin is needed before
saving any WAN rule.

Add only these DNS-only A records in the Cloudflare `erpunity.com` zone
when ready to publish.

| Cloudflare record name | Address |
| --- | --- |
| `portal.demos.dev` | `41.32.30.27` |
| `a.portal.demos.dev` | `41.32.30.27` |
| `b.portal.demos.dev` | `41.32.30.27` |

Issue one Let's Encrypt certificate for the three names using DNS-01.
For automation, scope the DNS token to the `erpunity.com` zone with
DNS Edit and Zone Read. Manual TXT validation is also supported. Put
the certificate chain and private key in the `consultant-portal-tls`
Secret, then restart `demos-edge-https` so Node loads the new keypair.

The exact-host preview has a short-lived test CA certificate. A laptop
test through hmlab2's private connector verified both consultant logins,
their assigned Odoo databases, HTTP 404 on the other gateway, and HTTP
401 after sign-out. The A records, publicly trusted certificate, LAN
relay service, public FortiGate VIP and external browser tests remain
pending.
