# 2B — prerequisite and ownership preflight (offline)

The sanitized-capture preflight is implemented with no live reader/discovery
client. It never runs kubectl, Helm release adoption or a provider operation.
Every future live reader must select the saved context explicitly, bind the
kube-system UID and return a complete/fresh capture; no default-context fallback
is provided here. An optional expected cluster UID binds repeat reviews to the
installation journal and rejects a replacement cluster.

Version-2 captures contain only tool/API/storage/quota/component/namespace/worker
metadata, not raw Secrets or Helm release payloads. Checks include reviewed
Kubernetes 1.36, Helm 4.3.1, kubectl within one minor, Python/Node minimums, selected
APIs, read permission evidence, three distinct Ready non-pressured Linux amd64
workers, namespace ownership, exact chart artifact/image digest/version, observed
controller identity/readiness and the selected expandable Delete/WFFC DOKS CSI
class. Wrong topology/mount options require review. It never changes reclaim
policy or adopts/downgrades another installation's controllers.

Quota floors scale with configured project/staging counts and 2A's conservative
Barman budgets. CPU/memory/Pod/PVC/storage and explicit build-scratch review are
required separately in each namespace. These are prerequisite floors, not a
scheduler/capacity approval; the actual 1A admission policy still accounts for
existing/reserved workloads and actual attach/telemetry/Pod limits.

Missing components/namespaces produce install-review actions and cannot report
prerequisitesReady. Incomplete/stale captures, UID changes, missing APIs/permissions,
foreign ownership, image/chart drift, tool skew, worker pressure and insufficient
quota produce actionable failures without printing raw captured data. applyReady
and providerAcceptance remain false even for a passing fixture.

Permission strings now use real resource verbs. No fictitious metadata-only
Secret RBAC is requested, no Secret API access is performed, and no Role/Binding
was changed. The installer reader's reviewed get/list requirements are distinct
from the portal's unchanged read-only preview grants. Later secure identity
handling and installer execution require their own scope/permission review.

Regression fixtures exercise owned/missing/foreign components, wrong target,
replacement/stale/incomplete observations, supported/skewed tools, API/permission
absence, CSI policies, worker identity/pressure and namespace-specific quotas.
No fixture success certifies a real provider or authorizes cloud creation.

Next: 2C secure fresh credential input/preservation, then 2D–2F and Task 3 with
cloud creation and live deployment disabled.
