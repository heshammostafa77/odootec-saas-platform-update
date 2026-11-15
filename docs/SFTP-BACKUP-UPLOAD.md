# Large backup uploads over SFTP

The live HMLAB upload endpoint is `sftp.dev.odootec.com:2222`. Its DNS-only A
record points to `41.32.30.30`. Use the connection details and verified SSH
fingerprint shown in the portal. The `sftp.cloud.odootec.com` references in
the pilot and troubleshooting history below refer to the previous hostname.

The branch **Backups → Upload via SSH** workflow is available when the portal is
configured with a private gateway. The first profile allows Staging only.
Register each laptop's Ed25519 public key once. The portal stores public keys
under the signed GitHub user ID and grants a two-hour lease for one upload and
branch. The same user can renew access to the partial file within 24 hours.

In the upload dialog, supply the local ZIP size and SHA-256. On Windows,
`(Get-Item -LiteralPath 'backup.zip').Length` and
`(Get-FileHash -LiteralPath 'backup.zip' -Algorithm SHA256).Hash` show those values.
Connect to the displayed SFTP endpoint using the matching private key. Compare
the server fingerprint shown by OpenSSH with the fingerprint in the portal
before accepting it. Upload with `put "backup.zip" /backup.zip`. After a
disconnect, renew the lease if needed and use `reput "backup.zip" /backup.zip`
with the identical local file. The lease can access one file. SSH shell,
command execution, forwarding, downloads and directory changes are denied.

Use **Verify and validate** after the upload completes. The gateway seals the
file and closes SSH access. The portal streams bounded multipart requests into
private S3 storage and checks size and SHA-256 before completing the object.
The existing isolated restore validates the ZIP. Follow the operation in
`import-database.log` and Import history. Replacing the target database still
requires the exact environment name, a safety backup, and the normal readiness
and rollback process. Cancellation revokes the lease. Expired partial files and
completed transfers are removed from staging.

## Operator setup and pilot

The separate `sftp-gateway` image and Helm chart are deployment inputs. Keep the
gateway Deployment at one replica with its own writable RWO staging volume.
The chart uses a ClusterIP Service with no service account token. Expose only
port 2222 to the approved VPN clients through a private TCP route that preserves
the allowed source addresses. Check reachability and the actual NetworkPolicy
behavior with the target CNI. The private HTTPS API on port 9443 is for the
portal Pod. A DNS name on the API certificate must match the configured URL.

Build and review the gateway image, pin its digest, and set the Helm inputs for
the storage class, reviewed VPN CIDRs and existing Secret names. The gateway
Secrets supply `ssh_host_ed25519_key`, `tls.key`/`tls.crt`, and a random `token`
with at least 256 bits of entropy. The portal namespace needs the matching
token Secret and the gateway CA Secret with key `ca.crt`. Store credentials
through the normal private Secret workflow. The gateway never receives object
storage credentials or a Kubernetes token.

For example, configure the portal values under `github.provisioning.backups`.
The example limits are design inputs and need capacity validation on the target.
Use exact environment IDs from Kubernetes in `allowedEnvironments` to restrict
the first rollout. The nested workspace sizes apply only to SFTP imports.

```yaml
sftp:
  enabled: true
  allowProduction: false
  allowedEnvironments:
    - example-project-stg-0123456789ab
  importScratchSize: 48Gi
  importMaxExpandedBytes: 10737418240
  importDatabaseSize: 24Gi
  host: sftp.vpn.example.com
  port: 2222
  hostFingerprint: REPLACE_WITH_VERIFIED_ED25519_FINGERPRINT
  apiUrl: https://hmlab-sftp.hmlab-transfer.svc:9443
  caSecret: sftp-gateway-ca
  tokenSecret: sftp-gateway-token
  maxUploadBytes: 8589934592
```

The gateway caps reserved ZIP bytes against configured capacity and available
disk space. The portal requires scratch capacity for the ZIP plus four times the
configured expanded archive limit and schedules the validation workspace as
ephemeral storage. Confirm the real node capacity, isolated PostgreSQL size,
destination database growth and safety backup budget with representative data.
Configure the private S3 prefix to expire incomplete multipart uploads after
an appropriate interval, including attempts interrupted by process loss. Verify
multipart permissions and compatibility with the actual backup endpoint.

Local gateway tests use an ephemeral TLS certificate from OpenSSL and a real
loopback SSH/SFTP connection. Run `npm ci --omit=optional --ignore-scripts` and
`npm test` in `sftp-gateway`. Windows can set `SFTP_TEST_OPENSSL` to the full path
to Git for Windows' `openssl.exe`. Run the root repository checks and React
package checks. The gateway chart requires image, storage, Secret reference and
VPN CIDR inputs for lint and template.

## HMLAB public endpoint

The live portal serves backend 121 and UI 32 with `projectAccess: true`.
`allowProduction: true` and `allowedProductionEnvironments: [hmlab-ee20-verify]`
make that Production environment eligible. **Projects → Settings → Production SFTP** lets the platform administrator
set each project's eligibility and register Ed25519 public keys for their
GitHub account. A saved choice overrides the Production allowlist default.
The global `allowProduction` setting controls whether PRD can be eligible.
A project administrator selects PRD and sets source IPv4 addresses separately.
Existing account keys are available on both screens. Turning eligibility off
requires completing or cancelling active Production uploads and clears the PRD
selection, so re-enabling requires a fresh project opt-in.

The general `allowedEnvironments`
setting, when configured, still applies to all environments. In **Project
Settings → SSH Access**, an administrator can select eligible branches and
list up to 16 exact source IPv4 addresses. Production requires the same
explicit project opt-in and existing isolated validation and confirmation. A lease requires a registered Ed25519 key and a TCP
peer on its approved IP list. Complete or cancel active uploads before editing
the project policy. Settings use a version check to prevent stale edits.

The `hmlab-sftp` release in `hmlab-transfer` pins the SFTP-only MetalLB
Service `hmlab-sftp-sftp` to `10.0.0.61:2222`. Its LoadBalancer uses
`externalTrafficPolicy: Local` to preserve source IP, and `sourceCIDRs` feeds
both the Service source ranges and the Kubernetes NetworkPolicy. The HTTPS API
uses the separate in-cluster Service on TCP 9443. Gateway revision 4 runs
`sha256:dd4069affe6cd668825a813495f752cddad68c381ce2ca0631d09a83a4e22c81`
from the k8s-w02 image cache. The node-local spool is 4 GiB and the upload
limit is 3 GiB. Publish the image to a private registry before moving or
rebuilding that worker.

### FortiGate and DNS cutover

1. Identify the FortiGate WAN interface and public IPv4. Ask the uploader for
   the public IPv4 their laptop uses off VPN and create a `/32` source object.
2. In **Policy & Objects → Virtual IPs**, create an IPv4 port-forwarding VIP
   on the WAN interface, mapping public TCP 2222 to `10.0.0.61` TCP 2222.
3. In **Firewall Policy**, create a WAN-to-lab policy with the approved source
   object, the VIP as destination and a TCP 2222 service. Enable session logs
   and preserve the source IP by leaving source NAT off. For central NAT,
   verify the matching central SNAT rules also preserve it. Leave the policy
   disabled until the gateway source ranges are set.
4. Upgrade the gateway Helm release with `sourceCIDRs` containing the
   approved public `/32` entries. Revision 4 replaced the internal test
   address with the approved uploader address and verified it on the live
   Service and NetworkPolicy.
   Keep `requireClientIPs: true`, the pinned VIP and the dedicated SFTP
   Service. Set the project's SSH Access IP list to the same approved address
   and enable only the chosen Staging branch.
5. Create a DNS-only A record for `sftp.cloud.odootec.com` pointing at the
   FortiGate WAN IPv4. If the public name changes, update the portal's SFTP
   `host` setting. Enable the FortiGate policy and test from the approved
   address off VPN. Confirm the host fingerprint, resume a partial upload,
   and verify rejection from an unapproved source. The Production switch
   requires a separate platform configuration change.

On the internal lab path, the pinned host key responded on the new Service.
The portal returned 403 for anonymous settings requests, disabled Staging and
Production, 200 for the temporarily enabled test Staging branch, and 409 for a
stale settings edit. The temporary test policy was revoked. Odoo Deployment and
PostgreSQL cluster identities and specs matched the pre-rollout baseline.
### WAN troubleshooting checkpoint

The later check from odootecsrv1 on 2026-11-11 resolved the SFTP hostname to
41.32.30.30 and matched the gateway's Ed25519 host key on port 2222. The
real PRD upload passed SHA-256 verification and isolated validation after
the import worker was updated to accept empty filestore cleanup markers and
migrate files through Odoo's raw attachment field. A public Staging upload
resume test is pending. The earlier diagnosis follows.


On 2026-11-11, the gateway Pod and the TCP 2222 service endpoint were healthy.
The Service and NetworkPolicy both allowed `46.101.81.178/32`. FortiGate
showed the `Allow HMLAB SFTP` VIP on physical `wan`, mapping TCP 2222 to
`10.0.0.61:2222`. The policy draft selected `SD-WAN` to `lan`, the VIP,
the `Kubernetes SFTP` service and source NAT off. The draft still showed
`Source: all`. Verify the saved policy uses the exact uploader `/32`,
TCP 2222 and session logging before testing. If the incoming policy uses
`SD-WAN`, confirm the VIP's physical `wan` belongs to that zone.

Cloudflare's exact A record for `sftp.cloud.odootec.com` was **Proxied**
with configured target `41.32.30.30`. Public DNS returned Cloudflare addresses.
The uploader ran `ssh-keyscan` against the hostname from `odootecsrv1`
and received no key. The direct WAN test is pending.

1. Confirm `41.32.30.30` is the public address on the FortiGate WAN that
   receives SFTP. From the SSH session on `odootecsrv1` (uploader
   `46.101.81.178`), test the confirmed WAN address directly.

   ```bash
   ssh-keyscan -4 -T 5 -p 2222 -t ed25519 41.32.30.30
   ```

   A returned key should match the gateway's Ed25519 fingerprint
   `SHA256:t6wYDs2icE+1cIAbzjaVZet5wcn2cjGL7aFmiyQ5urk`. Pipe a returned key
   through `ssh-keygen -lf -` to compare. If the direct scan returns nothing,
   inspect FortiGate traffic logs for source `46.101.81.178` and TCP destination
   port `2222`. Use the policy match and action to check WAN arrival, DNAT,
   or forwarding to the MetalLB address.
2. Switch only the SFTP A record to **DNS only** (gray cloud) after confirming
   its target. Verify that the hostname resolves to the WAN IPv4 from the
   uploader and repeat the keyscan with `sftp.cloud.odootec.com`.
3. Under **Project Settings → SSH Access**, enter `46.101.81.178` and enable
   the intended Staging branch. Register the uploader server's Ed25519 public
   key under **Backups → Upload via SSH**. Test a synthetic ZIP upload,
   interruption and resume, SHA-256 verification, and isolated validation.
   Confirm an unapproved source is denied.

[Cloudflare guidance for SSH DNS records](https://developers.cloudflare.com/dns/proxy-status/use-cases/#non-http-services)

[FortiGate port-forwarding VIP documentation](https://docs.fortinet.com/document/fortigate/7.6.0/administration-guide/155333/virtual-ips-with-port-forwarding)

## Production import results

On 2026-11-11, the confirmed first SFTP import into hmlab-ee20-verify PRD
completed at 22:18 Cairo time after creating its safety backup. The report
counted 5 contacts, 23 installed modules and 13 PostgreSQL-backed attachments.

The second ZIP (30,182,610 bytes) passed SHA-256 verification. Operation
`import-hmlab-ee20-verify-mwckl42i-c40ddb` failed isolated validation at 22:28
Cairo time. The worker reported these installed addons missing from the
Odoo 20 target revision `26be516`:

```text
odootec_sso
odt_property_unit_dashboard
property_commission_ee
property_contract_management
property_dashboard
property_landlord_management_ee
property_maintenance
property_management_ee
property_penalty_ee
property_rent_report_ee
property_sale_purchase_ee
zatca_partner_edi
```

PRD remained Ready and served the earlier import. For this backup, obtain
the matching addon code, deploy it to Staging and validate the backup there.
A Production replacement requires its own validation, confirmation and
safety backup.

## HMLAB VPN pilot, 2026-11-11

- Built `localhost/hmlab-sftp-import:ab22885` for Linux AMD64 as UID/GID
  `1000:1000`. The image config ID was
  `sha256:7cce7465c9ecdaced3d0f6f3dff69ac70c0c263c744eac11c25b8aeca3aff1de`.
  The Kubernetes node ran manifest
  `sha256:b2937466b2abd62dfbd866b3b95d609c668f4019877a74dd3c84afc6eb0c41bd`.
  The first rollout needed the exact digest reference registered in the node's
  containerd image store. Rebuild from the repository with
  `docker build --platform linux/amd64 -t hmlab-sftp-import:local ./sftp-gateway`.
- The portal created `STG-sftp-vpn-pilot` in `hmlab-project-test`. The allowlist
  targeted that environment alone, and both its Production and existing Staging
  branches returned HTTP 403 for SFTP. OpenSSH pinned the gateway's Ed25519 host
  key over a loopback-only SSH and Kubernetes port-forward tunnel over VPN.
  The gateway used a dedicated 4 GiB PVC and a 3 GiB upload cap. The SFTP-only
  validation workspace used 16 GiB scratch and a 10 GiB isolated database limit.
- The synthetic Odoo 20 Community ZIP was 2,156,457,420 bytes (2.01 GiB), with
  SHA-256 `7aa47ad8e100fcc4f3cb00c300d7436ad5bb5329dc7a5b411912f3b961af7db1`.
  It contained a freshly initialized SQL dump with test attachments and
  incompressible ZIP padding to exercise the transfer size.
  The original client key needed its Windows passphrase quoting corrected.
  After interrupting OpenSSH and closing its remaining SSH subprocess, the
  renewed lease retained exactly 22,806,528 bytes. The same client key and
  `reput` resumed from that offset.

- The large transfer delivered every byte. Its OpenSSH client waited for the
  SFTP subsystem to close after EOF, so the portal sealed the file after
  checking the byte count. The portal completed the private multipart copy
  with the expected SHA-256. The isolated Odoo restore reached `ready` and
  matched all 14 PostgreSQL attachments (95,569 bytes, fingerprint
  `32a9aa2ad0d37504d3bc392388771f62`). The report showed 17 installed modules and
  outbound mail disabled. The pilot stopped at isolated validation.
- The rebuilt gateway responds to OpenSSH EOF by closing the subsystem. The
  updated image config ID was
  `sha256:c45e160e000c16f631d21f55c4fb14383bca7027fedfe63e4f666006ee24426f`,
  and the retest ran manifest
  `sha256:336fa694a5c184d37f871c542a2c9426f8e394c67736e993a4ea1205bc1acb08`.
  A second VPN test uploaded 196,608 bytes and resumed to 1,048,576 bytes.
  Both OpenSSH commands exited 0. The rebuilt image is available on the work
  laptop as `localhost/hmlab-sftp-import:openssh-eof-pilot`.

- The portal removed the disposable GitHub branch and its Staging environment.
  The three synthetic import objects, registered test key, gateway namespace,
  PVC/PV, temporary Secrets and port-forward processes were removed. The live
  portal rolled back to the previous values at backend revision 116 and UI
  revision 29. All nonpilot Odoo Deployment and PostgreSQL cluster specs and
  identities matched their pre-pilot baseline. The portal returned HTTP 200.
- Verification passed for 116 backend tests, 39 Python tests, 71 React tests
  in Linux, TypeScript, Vite, Helm lint and the gateway SSH/TLS regression.

Before making SFTP generally available, verify a persistent private VPN route
and its source-address restrictions with the target CNI. Exercise a
representative large Odoo database and filestore on disposable Staging to size
restore resources and verify replacement and recovery.
