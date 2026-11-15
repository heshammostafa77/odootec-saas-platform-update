# 1F: rendered cloud RBAC and lifecycle audit

Completed for offline development on 2026-11-09. No DigitalOcean resources,
Kubernetes changes, DNS/portal changes, database exports or image transfers ran.
Cloud lifecycle packages 1A-1F are complete as offline source candidates (6/16
overall). This does not complete the installer or certify a deployable release.

## Findings and changes

The copied lab chart conditionally granted PV create/delete permissions when
local capacity/recycling settings were enabled. Its legacy deletion adapter
included host-directory scrubbing, and its admission function selected static
local slots. Bootstrap defaults disabled those paths, but retained settings could
re-enable them. The cloud package now removes this possibility rather than
relying only on bootstrap values.

`overlays/cloud_rbac.py` runs after all 91 frozen upstream hashes are verified.
It removes inherited RBAC templates and replaces them with explicit preview-only
read permissions. It removes the recycler implementation, replaces legacy
deletion/local admission entry points with errors, and removes node selectors and
volume prebinding from the maintained base compiler. The filename
project-workload.lab.mjs is historical; its packaged copy now has reviewed
placement edits, while vendor/hmlab remains unchanged. Staging neutralization,
attachment/session handling and the actual 1C-1E lifecycle protocol remain intact.

The GitHub startup adapter rejects enabled or nonempty lifecycle configuration
before its old worker starts. Helm also rejects GitHub enablement, old pilot
rollout settings, local capacity/recycling/static placement settings (even false
legacy values) and enabled legacy manual backups/imports. Old manual worker/
egress templates are excluded from the cloud chart. Their frozen source is still
available for reviewed portal integration in 3B; no cloud feature parity is
claimed yet. Public provisioning and live transport remain disabled independently.

## Rendered permission inventory

| Scope | Resources | Verbs |
|---|---|---|
| Portal namespace Role | Configured platform CNPG Cluster, by resourceName | get |
| ClusterRole | Nodes, Pods, PVCs, PVs | get, list |
| ClusterRole | kube-system Namespace, by resourceName | get |
| ClusterRole | StorageClasses, CSINodes, VolumeAttachments | get, list |

Both roles bind only the portal ServiceAccount. There are no wildcard or
aggregated roles, external role references, namespace mutation grants, Secret API
grants, pods/exec, privilege-escalation verbs or PV/attachment mutations. The
portal remains one replica with Recreate strategy. Kubernetes controllers retain
their own independently managed permissions; this audit covers the generated
portal chart, not every installed account/controller or inherited cluster grant.

These read permissions expose cross-namespace Pod specs and storage inventory;
they are intended for a trusted platform administrator, not tenant credentials.
Mounting referenced credentials is separate from Secret API authorization. The
preview role intentionally cannot execute even the fake-tested provision/build/
deletion workflow against a real cluster. Project namespace writes, metadata-only
Secret discovery, operator reads, shell, monitoring, backups/imports and the real
probe/transport require an explicit 2B/3B permission review. RBAC cannot enforce
the application's label/UID ownership logic or filter lists to safe metadata.
Workload creation itself can expose mounted credentials, so merely removing PV
writes would not establish a tenant security boundary.

Official references reviewed 2026-11-09:
[Kubernetes RBAC](https://kubernetes.io/docs/reference/access-authn-authz/rbac/) and
[RBAC good practices](https://kubernetes.io/docs/concepts/security/rbac-good-practices/).

## Regression evidence

`scripts/cloud_audit.py --rendered <local-helm-output>` audits actual rendered
permissions structurally. RBAC uses one JSON document per template (valid YAML),
so no optional YAML parser is needed. Unsupported/unparsed additional RBAC fails
closed. It rejects mutating/escalating/wildcard rules, extra resources, aggregated
permissions, mismatched bindings, static PV/attachment/workers, local scrub/slot
code, fixed lab addresses, missing lifecycle gates and an overlapping portal.
`scripts/check.py` now runs this audit on the actual bootstrap render.

All **265 tests** passed: 54 local Python, 75 local Node, 88 frozen Node, 35 frozen
Python and 13 upstream build tests against the actual maintained factory.
Publication guard, both Helm lints, portal render, snapshot-worker render and
rendered RBAC audit passed. Added nine Python audit/negative-render tests and
three Node tests proving packaged legacy entry points stop before API calls.
The existing 1C-1E tests still cover reservations, versioned snapshots, failed
checks/upgrade/readiness/restore, primary changes, interrupted responses, recovery
quarantine, ownership replacements and receipt-driven cleanup without PV writes.
Portal HTML and compressed terminal assets remain byte-identical to the baseline.

No live authorization review, server-side CRD validation, actual CSI quota/
attachment/deletion, SQL probe, network partition/CNPG fencing, S3/restore or
provider acceptance ran. Application primary guards do not establish physical
fencing or zero RPO. Worker image/SDK locks and telemetry remain unvalidated.

## Next laptop: 2A

Pull clean main, read AGENTS.md/current checkpoint and run
`python scripts/handover.py`. Next is **2A: dependency artifact locks and local
Terraform validation**. Use official support matrices to select compatible DOKS,
CNPG/Barman, Gateway/Envoy, cert-manager and monitoring artifacts; validate chart/
CRD schemas locally and lock Linux snapshot-worker dependencies. Install/validate
Terraform locally with backend disabled and no provider credentials/API calls.
Example versions are not account catalog or cost validation. Avoid large image
downloads over the VPN; record anything deferred to the home LAN. No cloud
resource creation, current portal cutover or old Odoo data migration is authorized.
