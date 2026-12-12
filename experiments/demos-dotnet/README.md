# Demos .NET pilot

This experiment starts the ASP.NET Core migration on the isolated HMLAB VM 100
(`demos-dotnet-pilot` on the `hmlab2` SSH alias, Proxmox node `hmpve`). The VM
has eight vCPUs, 16 GiB fixed RAM and a 100 GiB `nvme-fast` disk. It has no
Proxmox NIC. Backups and replication are disabled for its disk. All source in
this directory is outside the live image-publishing paths.

## First slice

The app serves `/healthz` at `127.0.0.1:5080`. The typed client implements the
existing demo engine's create, status, suspend and remove wire protocol. Its
contract test uses the repository's fake engine over loopback, injects a lost
create response, retries with the original idempotency key, and verifies
suspend, removal and the final 404. No Odoo instance is created by this test.

From the repository root with the .NET 10 SDK and Node installed:

```sh
dotnet build experiments/demos-dotnet/Demos.Pilot.csproj -warnaserror
node experiments/demos-dotnet/verify-contract.mjs
```

## Offline VM bootstrap

The VM uses the Canonical Ubuntu 24.04 amd64 cloud image. Verify the signed
checksum manifest before importing the disk. Publish the [supported .NET 10 runtime
patch](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core)
(`10.0.16` for the first build) for Linux amd64 as a self-contained executable:

```sh
dotnet publish experiments/demos-dotnet/Demos.Pilot.csproj -c Release \
  -r linux-x64 --self-contained -p:RuntimeFrameworkVersion=10.0.16 \
  -p:PublishSingleFile=true -p:DebugType=None -o /tmp/demos-pilot-linux
```

The NoCloud seed ISO uses the files in `vm/`, the published application and
endpoint manifest, and an `application.sha256` manifest produced with
`shasum -a 256`. The K3s stage also takes the matching `k3s` binary and
`k3s-airgap-images-amd64.tar.zst` from the official v1.37.3+k3s1 release, plus
`k3s.sha256` with the two entries from the release's checksum manifest. Use
volume label `cidata`. The scripts emit the API health and K3s readiness
markers on serial console 0. On 2026-12-12 a reboot verified HTTP 200
and readiness of the K3s node and CoreDNS with no Proxmox NIC. The K3s
default route terminates at a dummy
interface inside the guest. The API bootstrap service is loopback-only and
runs under systemd.

## Kubernetes provisioning slice

The `demos-pilot` namespace contains the ASP.NET API, separate .NET worker,
PostgreSQL with a local persistent volume, and the existing Node fake engine
wrapped for fault injection. Pilot workloads use internal services and default-deny
network policies. Their base image digests are recorded in
[`kubernetes/images.lock`](kubernetes/images.lock). There is no ingress or
external image pull. The deployment script checks the guest hostname and the
K3s API endpoint before creating resources.

Build Linux amd64 image archives using the .NET 10 SDK and Crane 0.22.1:

```sh
sh experiments/demos-dotnet/kubernetes/build-images.sh /tmp/demos-pilot-images
```

For an offline install, put the archives, `deploy-offline`, `verify-pilot.py`,
the four Kubernetes manifests, and the workload `user-data` and `meta-data`
from `kubernetes/` on a new NoCloud ISO labeled `cidata`. Include
`vm/network-config` and a SHA-256 manifest named `workload.sha256` covering
those files and archives. Attach the ISO to VM 100 alone. Record a fresh
instance ID for a later deployment to rerun cloud-init. See the serial console
for stage markers and `/var/log/demos-k8s-pilot.log` inside VM 100 for the
deployment log. PostgreSQL credentials are generated inside the guest.

The smoke test submits the same immutable order twice, checks that a changed
request with the same ID returns HTTP 409, and stops the original worker after
the fake engine accepts the request and holds the response. It checks for a new
worker pod, the original order reaching `ready`, two engine create requests,
one synthetic instance, and a terminal HTTP 422 that does not retry. This
slice exercises in-cluster DNS, PostgreSQL, and restart recovery. The fake
engine does not create an actual Odoo workload.

Verified on VM 100 on 2026-12-12. PostgreSQL retained one ready order across
a VM reboot. In the fresh run, the replacement worker reached ready after
three claims, two create requests and one synthetic instance. The terminal
422 failed after one claim. Verification completed with the VM still running
and no Proxmox network adapter.

## Real Odoo 19 test slot

The real engine owns one preconfigured StatefulSet, `demos-odoo/odoo-test`.
The workload starts with zero replicas. A validated .NET Demos order atomically
records its UUID and a request fingerprint as annotations and sets the desired
replica count to one. Replaying that order returns the existing state and a
second order gets HTTP 409. Readiness requires Kubernetes to observe the
current StatefulSet generation and report a ready replica. The engine's
service account can read and patch this one StatefulSet.

The test uses the official Odoo 19 Community image, a separate PostgreSQL
database, and persistent storage for the database and Odoo filestore. The
initialization container creates `odoo_pilot` with a generated test login and
without demo data. The web instance serves only that database. Access is by
ClusterIP or a guest-loopback port-forward, with no ingress. The provisioning
script removes the application's temporary PostgreSQL database-creation
permission after verification.

Build the pinned Linux amd64 image archives for offline import:

```sh
sh experiments/demos-dotnet/kubernetes/odoo/build-real-images.sh /tmp/demos-real-odoo-images
```

Build a NoCloud ISO labeled `cidata` using `odoo.tar`, `odoo-dotnet.tar`, the
files in `kubernetes/odoo/` except the image build script, and the existing
`vm/network-config`. Include a `workload.sha256` manifest covering those
files. Attach it to VM 100 alone. The script uses the existing isolated
Demos API, its PostgreSQL queue, and the already imported PostgreSQL image.
It deploys the second engine, switches the pilot worker to it, and submits the
fixed synthetic order through the .NET API. It generates credentials inside
the guest and leaves them in Kubernetes Secrets. Results go to serial console
0, and the detailed deployment log is `/var/log/demos-odoo-pilot.log`.

Rerunning the same seed after a new instance ID keeps the Odoo StatefulSet
and the existing order. Use the same pinned template and UUID for this slot.
The verification checks replica count, the login form, authenticated Odoo
session, engine replay, and rejection of a second order.

Verified on VM 100 on 2026-12-12. The .NET order started one Odoo 19 pod
from zero replicas. Odoo returned HTTP 200 for the login form and authenticated
the generated test account against `odoo_pilot`. Replaying the order preserved
the StatefulSet and a new order was rejected. The PostgreSQL app role no
longer has database-creation rights. VM 100 still has no Proxmox NIC.

Run the in-memory engine regression checks without a cluster:

```sh
dotnet restore experiments/demos-dotnet/engine-check/OdooEngine.Check.csproj --locked-mode
dotnet run --project experiments/demos-dotnet/engine-check/OdooEngine.Check.csproj --no-restore
```

## Browser access to the Odoo pilot

From the laptop, open an SSH forward over the private Proxmox Unix socket:

```sh
ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:18069:/run/demos-odoo-browser.sock hmlab2
```

Then visit [Odoo](http://127.0.0.1:18069/web/login?db=odoo_pilot). Close the SSH
session to close that laptop's path. The remote SSH connection can succeed
before the Unix socket exists. If it reports `channel open failed`, confirm
the host relay's socket and service before retrying.

The relay on `hmlab2` uses a root-only Unix socket and connects to VM 100 over
VSOCK CID 180100, port 18069. The guest relay accepts only the host CID and a
shared random key. It forwards only to guest loopback, where kubectl forwards
to `demos-odoo/odoo-test:8069`. VM 100 has no virtual network adapter.

To reproduce on the pilot only, use [the browser relay seed files](kubernetes/odoo/browser),
the VM's `network-config`, a random 32-byte hex `key`, and a `relay.sha256`
manifest on a root-only NoCloud ISO labeled `cidata`. Set VM 100's
QEMU device to `-device vhost-vsock-pci,guest-cid=180100` and boot the pilot
with that seed. After verification, detach the seed. Keep the key out of Git.
The host's transient `demos-pilot-browser-100` unit runs `browser-relay.py host`
with the host copy of the key. A host reboot requires restoring that runtime
unit and its private inputs. No Proxmox IP listener or live gateway rule is used.

## Suspend and resume the real Odoo fixture

The pilot API accepts `POST /api/pilot/demos/{id}/lifecycle` with JSON fields
`action` (`suspend` or `resume`) and `requestId` (a new UUID). Poll
`GET /api/pilot/demos/{id}/lifecycle/{requestId}` for the operation result.
A replay with the same request ID and payload returns the original result.
The queue admits one active transition per demo and saves the operation in
PostgreSQL. The worker uses expiring claims and fences updates by the attempt
number. A separate migration job creates the lifecycle ledger without changing
the existing orders.

The authenticated engine verifies the order owner and uses a resource-version
guard when changing the desired replica count. Suspend means zero Odoo pods
with the database and filestore volumes retained. Resume brings the same
StatefulSet back to one ready pod. This real lifecycle has no removal action.

To reproduce the offline upgrade, publish the Linux amd64 application output
as a layer over the pinned .NET base in `kubernetes/images.lock`. Export it to
`lifecycle-dotnet.tar` with local tag `localhost/demos-pilot-dotnet:lifecycle-v1`.
Prepare a NoCloud ISO labeled `cidata` with the files from
`kubernetes/odoo/lifecycle/`, `vm/network-config`, the image archive, and a
`lifecycle.sha256` manifest covering those inputs. Attach it to VM 100 alone
using a new cloud-init instance ID for reruns. This seed imports the image,
runs the migration, updates the three .NET deployments and runs the proof.
The detailed log stays at `/var/log/demos-lifecycle.log` inside VM 100.

The proof creates a labeled test contact and binary attachment in the pilot
Odoo database, interrupts the worker after the engine accepts the suspend
request, and verifies that the replacement worker completes it. It then
resumes the demo, checks the StatefulSet and both volume identities, signs in
again and compares the original record, attachment and the physical filestore
hash. It also replays the old suspend request and checks that the restored
workload does not change.

Verified on VM 100 on 2026-12-12. The original worker stopped after suspend
was recorded, its replacement observed zero Odoo pods, and resume restored
access on the same StatefulSet and volume claims. The Odoo test record and
attachment survived with the same data and the same filestore SHA-256.
Replaying the previous suspend request kept the demo ready.

An offline Node.js comparison fixture ran the existing Demos flow suite
against a disposable PostgreSQL instance and fake engine. All ten tests
passed. A scratch-only variant also passed all ten and verified repeated
grace-period sweeps and exactly one removal after grace. The baseline uses
synthetic timestamps, so the results establish behavior rather than runtime
performance. Automatic expiry and real cleanup remain outside this .NET slice.

## Automatic expiry for disposable fixtures

The expiry worker is enabled only in fixture mode with a dedicated
`demos_expiry` database and an allow-listed fake engine. Eligible fixtures
get an immutable expiry and grace schedule. The worker suspends at expiry,
waits for confirmed suspension, then starts grace. It retries removal when the
same suspended fixture reappears and requires two separated 404 responses
before recording deletion.

The [disposable expiry runbook](kubernetes/expiry/README.md) covers the local
PostgreSQL test and the live proof in the VM 100 namespace `demos-expiry`.
Both passed. The VM proof verified a replacement worker during grace, a
false 404, a lost deletion response, one actual removal, and an unscheduled
control fixture that stayed ready. The original Odoo instance passed login
and data checks after the VM restart and expiry test. The offline guest
agent now provides Proxmox administration while VM 100 stays without a NIC.

## End-to-end browser pilot

The [browser runbook](kubernetes/browser/README.md) covers the separate
`demos-browser` namespace and browser tunnel. Chrome verified sign-in,
submission of a new Odoo 19 Community request, the ready status, launch,
and login to that demo on VM 100 without a reboot. The pilot has one account,
one template and one durable order. The original Odoo demo kept its own
storage and passed its login and attachment checks.

The same browser pilot also passed on the separate two-node
`hmlab-dotnet-dev` cluster. Its workloads run on VM 131 and its dedicated
Kubernetes API is on VM 130. Chrome used laptop-local port forwards to
provision and sign in to a fresh Odoo database. See the
[two-node lab runbook](kubernetes/browser/README.md#deploy-on-the-isolated-hmlab-dotnet-dev-cluster).

## Next.js Demos milestone

The [Next.js runbook](kubernetes/next/README.md) covers the separate
`demos-next` installation on `hmlab-dotnet-dev`. Chrome verified server
rendering, a fresh request through the ASP.NET Core API, and sign-in to
the provisioned `odoo_next` database from the laptop. The API and worker
share durable order state through PostgreSQL.

## Next.js consultant ownership

The [consultant runbook](kubernetes/consultant/README.md) covers the
`demos-consultant` deployment on `hmlab-dotnet-dev`. Two separate Chrome
profiles each requested and signed in to an Odoo demo. The portal and
gateway rejected access to the other consultant's details and Odoo URL.

## ERPUnity parity with the current Demos portal

Use [the existing Demos application](../../apps/demos) as the behavior and
design reference. The port runs on ASP.NET Core, Next.js and the dedicated
ERPUnity K3s cluster. Keep customer accounts, templates and data in the
existing environment during parity testing. Use dedicated lab fixtures for
the port.

| Workflow | ERPUnity progress |
| --- | --- |
| Consultant demo request, status and Odoo launch | Two fixed lab accounts and one slot per account are deployed and verified. Dynamic demo requests, template choice, address availability and consultant quotas still need to be ported. |
| Accounts | Administrator password and authenticator sign-in are deployed. Consultant registration, email verification, approval, decline and approved sign-in passed an isolated integration test with a test mailbox. Public registration needs a dedicated TLS SMTP sender. Account recovery, profiles, invitations and administrator team management remain. |
| Administration | The preview shows existing lab demos and their owners in a read-only overview. The current portal's consultant management, demo actions, logs, templates, settings and activity remain. |
| Lifecycle | Suspend, resume and expiry exist in separate pilot flows. The consultant and admin flows still need extension, stop, retry, credential handling, grace-period cleanup and deletion. |

Newly approved consultants currently see an empty demo list. The next
provisioning step needs capacity reserved for newly approved accounts,
owner-bound orders and a separate Odoo gateway path. The two existing test
slots remain assigned to their original owners.

The administrator preview requires the exact ERPUnity HTTPS profile.
Enrollment takes place in a trusted laptop terminal. The API reads the
administrator email, password hash and authenticator seed from a Kubernetes
Secret in the isolated cluster. PostgreSQL persists each accepted authenticator
step and active session. The API revokes server-side sessions at sign-out and
uses process-local cookie encryption, so a restart requires a new sign-in.

Check the preview with the engine contract project and a production
Next.js build. Acceptance for public parity includes newly provisioned
lab demos, consultant and administrator role checks, account management,
and lifecycle checks with disposable data. See the
[consultant runbook](kubernetes/consultant/README.md) for the deployed profile.

## Demos migration sequence

1. Establish the Node.js baseline in the same disconnected lab with a synthetic
   template and a test Odoo image. Stage all dependencies offline.
2. Add an ASP.NET Core API and separate .NET Worker Service. Keep the existing
   engine API as the integration boundary. Use PostgreSQL for immutable order
   data, job leases and transitions, and write related state and events in one
   transaction. Make clocks injectable for expiry tests.
3. Persist idempotency keys before engine calls. Fence updates by the current
   lease token and renew leases where engine calls can exceed one lease period.
   Cover restart after accepted create, concurrent workers, and delete racing
   an in-flight create. Retain the two-confirmation removal behavior.
4. Port the engine portion for create, ready, expire, and delete. Compare both
   implementations under the same VM budget and one synthetic template before
   expanding to Store or Projects.
