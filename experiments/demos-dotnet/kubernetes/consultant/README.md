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

The earlier private preview verified the lab certificate and both accounts
through a laptop-local port forward.

## Direct FortiGate publication

The public Next.js portal runs on `hmlab-dotnet-dev` in `demos-consultant`.
Cloudflare DNS-only A records in `erpunity.com` point to the dedicated
FortiGate address. The consultant cookie is scoped to the portal hostname
subtree. The two Odoo gateways check ownership on every request.

| Hostname | DNS-only A record |
| --- | --- |
| `portal.demos.dev.erpunity.com` | `41.32.30.27` |
| `a.portal.demos.dev.erpunity.com` | `41.32.30.27` |
| `b.portal.demos.dev.erpunity.com` | `41.32.30.27` |
| `c.portal.demos.dev.erpunity.com` | `41.32.30.27` |
| `d.portal.demos.dev.erpunity.com` | `41.32.30.27` |

Render the deployed HTTPS profile and the additive pool resources with these commands.

```sh
python3 -B experiments/demos-dotnet/kubernetes/consultant/render_https.py \
  --public-pool > /tmp/consultant-portal.json
python3 -B experiments/demos-dotnet/kubernetes/consultant/render.py \
  --public-pool /tmp/erpunity-public-pool
```

FortiGate policy 19 (`WAN-to-ERPUNITY-Demos`) permits HTTPS from the
internet through the `ERPUNITY-Demos-HTTPS` VIP. It forwards TCP 443 on
`41.32.30.27` to `10.0.0.70:10443`. Source NAT uses the FortiGate LAN
address `10.0.0.1`. The [relay unit](erpunity-demos-relay.service) on
hmlab2 accepts only that source and passes TLS through to the worker
at `172.31.250.3:31443`. The K3s network policy accepts relay traffic
from the hmlab2 private bridge address `172.31.250.1`.

Let's Encrypt issued the current DNS-01 certificate for all five names.
Renewal is manual. Use a Cloudflare token scoped to `erpunity.com` with DNS Edit
and Zone Read. Load the renewed chain and key into
`demos-consultant/consultant-portal-pool-tls`, restart `demos-edge-https` and
verify all five names with normal certificate validation.

To withdraw public access, disable only FortiGate policy 19. Keep the live
Kubernetes HTTPS VIP on `41.32.30.29` and the PBX VIPs on `41.32.30.28`
outside this operation.

On December 12, 2026, Chrome on the laptop reached the public hostname
directly using normal certificate validation. Both consultant profiles
signed in, saw and opened their own Odoo demo, received HTTP 404 on the
other consultant's detail, launch and gateway, and received HTTP 401
after signing out. VM 100's configuration and original Odoo record and
attachment matched the baseline. Live HMLAB release revisions matched
their baselines.

## First ERPUnity administrator

The initial administrator release used `consultant-admin-v1`. The
`erpunity-administrator-schema-v1` Job added persistent administrator
session records and authenticator replay protection. Users sign in again
after an API rollout because cookie encryption keys are held in memory.

Run enrollment once from a trusted laptop terminal. Supply the authorized
administrator email, choose a new password, and use the displayed setup
key to add an ERPUnity Demos account to your authenticator. Enter its
six-digit code when prompted. The command creates the Kubernetes Secret
and restarts the ERPUnity API. A new Secret is required for initial
enrollment. The command preserves an existing administrator account.

```sh
python3 experiments/demos-dotnet/kubernetes/consultant/enroll_administrator.py --email "$ERPUNITY_ADMIN_EMAIL"
```

After enrollment, open [Administrator sign-in](https://portal.demos.dev.erpunity.com/admin)
with the enrolled email, password and authenticator code. The administrator
can see the lab demo overview. Consultant access continues through the
main portal.

The two existing Odoo worker metrics tests that require Linux passed
unchanged on isolated worker VM 131 under Ubuntu and Python 3.12. The
administrator PostgreSQL regression check also passed on a disposable pod
on the same worker, including concurrency, replay, logout and expiry.

## Consultant registration and approval candidate

The production Next.js build and ASP.NET Core API passed registration,
one-use email verification, pending sign-in denial, administrator review,
approved sign-in and account isolation with a test mailbox and a disposable
PostgreSQL pod on the isolated worker. The same API integration also
exercised decline, concurrent decision handling and sign-out.

The second browser pass used the deployed ERPUnity mail server from a
private namespace with a disposable database and temporary administrator.
Chrome submitted signup through Next.js and the .NET API sent the
verification message over authenticated STARTTLS. The test received it
in the ERPUnity inbox, verified the address, confirmed link replay and
pending sign-in were denied, approved the application after administrator
MFA, and verified the consultant could sign in. The public registration
route returned HTTP 404 before and after the test.

Registration is opt-in. The registration schema Job completed on the
isolated cluster and the candidate images are staged on VM 131. The public
API and frontend still use the administrator release. The registration
profile changes only those two deployments.
The Odoo slots, edge and gateway keep their existing configuration.

```sh
renderer=experiments/demos-dotnet/kubernetes/consultant/render_https.py
python3 -B "$renderer" --hostname portal.demos.dev.erpunity.com --registration-migration
python3 -B "$renderer" --hostname portal.demos.dev.erpunity.com --registration --node-port
```

The opt-in Secret `erpunity-consultant-registration` supplies
`enabled`, `email-domain`, `smtp-host`, `smtp-port`, `smtp-from`, and,
when required by the sender, `smtp-username` and `smtp-password`.
Configure a dedicated SMTP sender that supports STARTTLS and scope
the API pod's egress to that endpoint. Leave registration disabled until
the sender and signup domain have been confirmed and delivery tested.

The [private capacity preview](#private-capacity-preview) adds two slots
for newly approved consultants and verifies both launch and isolation.

The [ERPUnity lab mail server](mailserver/README.md) hosts the notification
mailbox and provides private STARTTLS submission. The inbound SMTP path
and MX are ready. Brevo TLS and SMTP authentication passed from the mail
pod. External delivery and portal integration require separate verification.
The [relay-only candidate](mail-relay/README.md) documents the earlier
submission-only deployment.


## Public expiry pool

The public ERPUnity administrator overview runs the Slate design. Its filters
and search distinguish the expiry pool from the fixed demos. The public
profile enables expiry in `demos-consultant` only for the new C and D slots.
The original A and B workloads, database roles, volumes and routing have
no expiry policy. The new pool uses a seven-day lifetime, a warning one day
before expiry and a two-day grace period after confirmed suspension. Public
signup stays disabled. A pool consultant account must already be approved
before it can request a demo.

Stage both `consultant-admin-controls-v2` Linux images on VM 131. In the public
namespace, add the C and D Secrets, runtime and database-init ConfigMaps,
workloads and per-slot network policies. Use the shell script and slot runtime
files from the pool render. The differently named TLS Secret must cover
the portal and A through D. Run the isolated schema migration Job before
rolling the engine and worker. The migration Job for this release is
`consultant-admin-controls-schema-v1`. The API and engine share the
`erpunity-admin-odoo-engine` Secret's `token` value for the credential endpoint.
Use the rendered network policies to allow only the HTTPS API to reach that
endpoint on the isolated engine. The migration validates the pool-aware owner
constraint before dropping the original fixed-owner-only check, preserving
the existing A and B ownership constraints. The existing worker also serves fixed orders.
Keep its authenticated SMTP configuration in `expiry-warning-smtp` and
allow STARTTLS to the lab mail service on 587 in both directions of the
network policy. Apply the HTTPS service additions and API, frontend, gateway
updates in that order. Keep the existing edge deployment, NodePort,
certificate and FortiGate relay for the admin controls rollout. Roll back those deployments to their prior revisions if
the portal or fixed demo checks fail.

## Settings and consultant administration

The public pool has two physical slots. Admins can choose a capacity and
per-consultant limit from zero to two. An active default or override of
two allows one consultant to use both slots. Requests carry a replay key
and allocation serializes capacity checks. Lowering a cap blocks new
allocations while existing orders retain their assignments.

New orders snapshot their lifetime, warning, grace and extension policies
when allocated. Saving settings does not change a previously allocated
order's policy or deadline. The signup domain controls new applications
whenever signup is enabled. Existing approved accounts can sign in
regardless of the current applicant domain. Public signup remains disabled.

Disabling an approved consultant invalidates their current session and
starts expiry for their C/D demos. The applicable grace period still
applies. Re-enabling requires a new sign-in and preserves deadlines for
demos already in cleanup. The fixed A/B demos are outside these policies
and the consultant roster. CSV export requires the administrator session
and treats spreadsheet formula prefixes as text.

Run the additive `consultant-pool-settings-schema-v1` migration before
updating the API, worker and Next.js frontend to `consultant-pool-settings-v3`.
The engine, gateway, edge and fixed workloads can continue with their
existing revisions.

## Private capacity preview

The capacity profile reserves slots C and D for approved registrations. The
database serializes allocation, preserves the legacy owner/order constraints,
and returns the same order on a repeat request. The engine role in the
preview can read or patch only the two preview StatefulSets. Each runs its own
Odoo database and filestore. The two fixture URLs are served through a
laptop-local port forward with a certificate for the fixture and a fresh browser
profile. This profile has no public ingress.

Generate the private infrastructure and HTTPS app manifests with the existing
renderers. Run these from the repository root.

```sh
python3 -B experiments/demos-dotnet/kubernetes/consultant/render.py \
  --capacity-preview /tmp/erpunity-capacity-manifests
python3 -B experiments/demos-dotnet/kubernetes/consultant/render_https.py \
  --hostname portal.demos.dev.erpunity.com --capacity-preview > /tmp/erpunity-capacity-https.json
```

Use only `erpunity-consultant-capacity` on `hmlab-dotnet-dev`. Stage the
capacity image tags rendered in the manifests on VM 131. Create the isolated
namespace and policies, the fixture credentials using the Secret keys referenced
in the manifests, and the fixed-template ConfigMap from the rendered template.
For slots C and D, create the database-init and runtime ConfigMaps using the
rendered `db-init.sh` and slot-specific Python files. Start the queue database,
run the migration, then start the engine, worker, browser services and the two
slot databases. Keep both Odoo StatefulSets at zero replicas until a request.
The private edge uses a certificate covering the portal and its C and D hosts.

On VM 131, two accounts were approved through the private administrator UI
after MFA and requested demos concurrently from separate Chrome sessions.
Both Odoo instances started from zero replicas. Each consultant opened and
signed in to their assigned database. Requests for the other consultant's
detail, launch link, and direct Odoo host all returned HTTP 404. A repeat
request reused the first consultant's order, and a third approved account
received the full-capacity message and no order. The existing fixed-slot
workloads stayed ready. The preview does not publish routes or enable public
registration.


## Demos admin parity checklist

1. **Activity, Overview and All demos.** Includes a paginated activity log,
   expiry and engine summaries, a searchable inventory with consultant and
   status filters, and extensions. The expiry pool also has authenticated
   Odoo login, diagnostics, retry for failed provisioning or eligible
   lifecycle operations, and manual deletion for ready or suspended demos. The worker reports engine reachability. Activity is
   recorded in the same transaction as each tracked change. The migration
   imports only preexisting events with recorded timestamps.
2. **Settings and consultant management.** Includes editable pool capacity,
   default and per-consultant demo limits, signup domain, demo lifetime,
   grace, warning timing and extension allowance. Admins can enable and
   disable approved consultants and download the roster as CSV.
3. **Template management and test provisioning.** Add GitHub source selection,
   pinned revisions, Odoo release selection, initialization and disposable
   test demos. Verify the real Enterprise HR template in the isolated lab.

The admin parity changes require the consultant schema migration before
starting the new API and worker. The login handoff uses a single-use grant
bound to the administrator's MFA session, the slot, and the exact order.
The gateway authenticates to Odoo server-side. Expiry, retirement, and
administrator logout revoke gateway access. Manual deletion uses the same
fenced cleanup as expiry and releases a slot only after storage removal
has been verified. The fixed A/B demos are excluded from these controls.

## Comparison with the current Demos portal

The current features are defined in
[`apps/demos/server/app.mjs`](../../../../apps/demos/server/app.mjs)
and its [job handlers](../../../../apps/demos/server/jobs.mjs).
The isolated .NET and Next.js work uses the following order.

| Workflow | Current Demos portal | ERPUnity pilot |
| --- | --- | --- |
| Accounts | Verified signup, review, profile editing, password reset and MFA | Verified signup and review passed privately; administrator MFA is in place. Profile editing, reset and consultant MFA are pending. |
| Request and access | Templates, company, language, address and per-account and global limits. Consultants can open, copy or reset Odoo credentials. | One pinned Odoo template, one demo per owner, a two-slot preview pool and owner-only browser launch. The request form, settings and credential workflows are pending. |
| Demo lifecycle | An expiry warning, automatic suspension, a grace period before removal, and extensions that can restart a stopped demo | The private preview provides MFA-protected suspend and resume, automatic expiry and grace cleanup, one owner extension before expiry, SMTP warnings, administrator extensions that restart suspended demos, and reuse of cleaned slots. |
| Administration | Consultant management, CSV export, admin invitations, demo logs and retry, template sources and testing, settings and activity | Private approval and demo overview. Remaining tools stay with the current portal. |

A suspended preview demo keeps its database and filestore. The owner sees
the lifecycle status and the gateway only allows launch while the demo is
ready. Only an authenticated administrator can request the preview
transition. The existing queue orders requests, preserves operation IDs on
replay and verifies the observed state before marking an operation complete.

### Lifecycle verification

On VM 131, Chrome opened the disposable target Odoo instance and wrote a
contact record and attachment. A consultant session received HTTP 401 for
the admin lifecycle API. The administrator signed in with MFA, suspended the
target to zero Odoo replicas, then resumed it to one ready replica. The owner
could not launch while it was suspended. The same StatefulSets and PVCs,
contact record and attachment SHA-256 survived resume. Replaying the old
suspend request left it ready. The other disposable demo stayed available
throughout.

A separate `demos-expiry` namespace on the same cluster ran the synthetic
expiry fixture with the current .NET build. It verified timed suspension,
file retention during grace across a worker replacement, rejection of a
false 404 as deletion proof, one removal after grace and two absent reads.
The unscheduled control retained its files. This fixture did not delete
an Odoo database or filestore. The public ERPUnity deployments did not
receive this preview.


### Real Odoo expiry preview

Add `--expiry-preview` to both capacity render commands to enable the
disposable real Odoo expiry fixture. It starts the countdown when an order
becomes Ready. The fixture uses a 90-second lifetime and 30 seconds of
grace after confirmed suspension. The owner can extend a running demo once
by one to five days. These are preview settings and are independent of
the current portal policy.

Use a fresh disposable namespace for the reusable profile. Start the queue
database and run the schema migration. Start the engine and portal services
with both slot databases and both Odoo StatefulSets at zero replicas. Orders
get a new ID on each allocation. The prior demo stays in administrator history.
For launch verification, a lab operator can retrieve the newly generated
`login-password` privately from the matching slot runtime Secret after Ready.

Configure warnings with the worker-only `expiry-warning-smtp` Secret. Its keys
are `lead-seconds`, `host`, `port`, `sender`, `username`, and `password`.
A lead time of 35 seconds is suitable for the 90-second fixture. Resolve the
SMTP hostname to the private mail Service while retaining the certificate's
hostname. Allow TCP 587 only between the preview worker and the isolated mail
server. A missing lead time disables warnings. Each delivery claim follows the
current expiry deadline and uses a stable SMTP Message-ID. The worker retries
failed submissions within the warning window. An ambiguous SMTP response may
cause duplicate delivery. Use lab-controlled recipients for fixture runs.

The administrator can choose **Extend and restart** in the overview while the
automatically suspended demo is still in grace. The operation sets a deadline
one to 30 days from the request and queues resume in the same transaction. A
repeat request with the same ID and duration returns the original operation.
Once the cleanup claim is made, the extension is refused.

The engine fences the expired order, stops both StatefulSets and waits for
their pods to disappear. It deletes the two labeled claims using their UIDs.
The queue releases the slot after two engine reads confirm removal. The next
order receives fresh volumes and new database, master and login credentials.
Both pods verify the generation of their Secret before starting. Gateway access
still requires an authenticated consultant session for the slot's current
order. The standard portal profiles use their existing fixed slots.

On VM 131, two warnings reached the lab's Dovecot inbox before expiry. In
Chrome, the administrator restarted one automatically suspended demo and
verified the same contact, attachment checksum and PVC identities. The other
demo passed through cleanup, and a third consultant took its slot under a new
order. The old PVs had disappeared, both replacement PVCs had new UIDs, all
four passwords differed and the new Odoo session could find neither the old
contact nor its attachment. The old consultant's launch and gateway requests
were rejected, and the replacement Odoo instance refused the old password.
