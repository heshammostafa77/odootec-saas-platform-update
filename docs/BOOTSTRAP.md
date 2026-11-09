# Platform bootstrap preview and current portal

The live portal at https://portal.cloud.odootec.com/ stays on HMLAB. This work
has not changed its DNS, GitHub App, workloads or data. The cloud installation is
an independent fresh installation with a configurable hostname and new credentials.
Replacing the current URL later would be an explicit migration/cutover operation.
No existing Odoo databases, attachments or sessions are part of this rebuild.

## Offline rendering

```sh
python scripts/platform.py configure --output deployments/platform.json
python scripts/bootstrap.py render --config deployments/platform.json --output build/bootstrap-v1
python scripts/bootstrap.py diff --config deployments/platform.json --observed state/observed.resources.json
```

The platform config may name a planned future kubeconfig context; the cluster does
not have to exist for offline rendering. No command calls cloud/Kubernetes APIs.
The diff accepts an already captured Kubernetes List and emits intent only. It
never prints observed Secret/state payloads, deletes unmentioned resources or
adopts another owner's objects. Database image/bootstrap/storage changes, replica
reductions and backup destination changes stop for a separate migration review.
Updates to eligible owned objects are reported for review with resourceVersion;
there is no mutating reconcile executor yet.

## Files produced

- bootstrap.resources.json: namespaces, GatewayClass/Gateway, a three-instance
  platform PostgreSQL Cluster, Barman ObjectStore and ScheduledBackup.
- portal.bootstrap.values.json: hostname, gateway/storage references, three-instance
  setup defaults, bootstrap Secret reference and bounded portal resources.
- chart/: self-contained frozen current portal source and compressed terminal
  assets/licenses. Rendering does not depend on the old handover repository or a
  reachable HMLAB server. Current portal HTML byte identity is regression-tested.
- target-images.json: destination registry references with the recorded Odoo
  digests; copyVerified=false until actual preservation/import/pull checks pass.
- render-report.json: checksums, source identity, prerequisites and blockers.

## Explicit limits

This is a BOOTSTRAP PREVIEW, not a fully functioning cloud platform release.
installationReady=false. GitHub/project lifecycle is disabled in preview values
because local PV admission, CSI deletion and HA-safe build/rollback storage have
not been ported. The complete feature source is preserved; it is not yet certified
on DigitalOcean. Do not enable provisioning and claim three-replica project HA by
changing a flag. Keep portal replicas at one until worker coordination is added.

Controllers/CRDs, issuer/wildcard TLS Secret, backup/bootstrap credentials, CSI
reclaim/expansion policy, network policy and provider versions must be validated
on the future target. The preview references an existing wildcard TLS Secret;
certificate/DNS bootstrap is not implemented yet. The Gateway may cause a cloud
LoadBalancer to be allocated if someone later applies it: no such apply ran here.

The platform database uses separate operator-created CSI PVCs, required distinct
worker placement, Production memory/CPU profile, external S3 backup/WAL references
and a six-field CNPG daily schedule. No bucket, database or volume was created.
Physical backups use the Barman plugin with Secret references; no credential
contents are embedded. Logical backups/imports for future Odoo projects remain
part of the preserved application and must be integrated/tested by the cloud port.

Local Helm lint/template passed against the rendered portal chart/values. CNPG,
Barman and Gateway resources have NOT received server-side schema validation or
live acceptance testing. Dependency installation/version selection, full GitHub
bootstrap, cloud lifecycle adapters and deploy/update/resume execution remain
pending. See ACCEPTANCE.md and the current checkpoint.

Reference: https://cloudnative-pg.io/plugin-barman-cloud/docs/object_stores/
