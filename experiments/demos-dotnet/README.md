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
