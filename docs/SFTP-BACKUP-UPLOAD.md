# Large backup uploads over SFTP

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

```yaml
importScratchSize: 48Gi
importMaxExpandedBytes: 10737418240
importDatabaseSize: 24Gi
sftp:
  enabled: true
  allowProduction: false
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

Before enabling the first live feature, run a disposable Staging pilot over VPN
with a representative ZIP larger than 2 GiB. Verify the host fingerprint from
the laptop, interrupt and resume, reject wrong-key and expired access, and check
the actual object hash, restored database, attachments and recovery behavior.
Check that only the selected project admin can finish or renew a lease. Enable
Production only after reviewing those results and the limits.
