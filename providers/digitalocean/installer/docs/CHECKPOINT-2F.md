# 2F — disposable health/smoke-test plans (2026-11-10)

`scripts/smoke_plan.py` renders ten schema-validated Kubernetes/CNPG/Barman/Gateway
resources in a unique installation-owned disposable namespace. It explicitly
excludes the current HMLAB context/domain. It uses the selected CSI class, locked
PostgreSQL and destination Odoo digest, Secret references and backup HTTPS trust.
The isolated database has three instances; restore uses a separate single-instance
database and separate Odoo Deployment. The backup prefix is unique per test. No
existing database is copied, replaced or exported. No object retention deletion
is configured. No cloud API, connection, resource creation or fault injection ran.

Nine sequential bounded probe contracts cover:
- DNS, SNI, trusted TLS chain/expiry and HTTPS response;
- exact destination image pull and Linux/amd64 platform;
- three Ready database instances on distinct workers/PVCs;
- login, record and attachment hashes, WebSocket 101, PostgreSQL sessions/attachments;
- Odoo replacement preserving the same session and attachment bytes;
- committed canaries, completed backup, object version and verified archive readback;
- separate restore identity/source version, Odoo login and matching canaries;
- changed primary, unchanged write endpoint, committed canaries and measured RTO;
- partition recovery, old-primary fencing, single writable primary and fault removal.

The simulator persists plan/target/test-bound outcomes and deadlines in the 2E
atomic metadata journal. Missing observations wait and expire; stale/unbound/late
observations stop. A failed case stops subsequent phases. Synthetic observations
are evaluated semantically, not accepted as a generic success flag. Cookies,
attachment/record bodies and arbitrary logs are excluded from saved evidence.
A simulated pass ALWAYS retains providerAcceptance=false. Observation booleans
are contracts for future trusted probes, not independent proof of real behavior.

Cleanup produces only simulated intents with exact UID/RV preconditions. Roots
must match the rendered resource keys and installation/test labels. Generated
Pods/PVCs/Secrets/services require a controller UID chain to a recorded test root;
claims also require bound PV/claim UID, driver, class and Delete-policy evidence.
Unknown or replaced resources block cleanup. Claims wait until database/application
controllers and Pods disappear. Namespace removal waits for empty namespaced
inventory AND complete storage/attachment disappearance evidence. PV/CSI attachment
writes, force detach, finalizer removal and S3 version deletion do not exist.
Deletion receipts survive interruption; already-missing identities are not recreated.

Evidence: nine offline regression tests (including per-case negative subtests),
CLI plan rendering and all ten manifests validated against the locked Kubernetes
OpenAPI and CNPG/Barman/Gateway CRDs. Full scripts/check.py passed.

Run from either laptop (local files only):

```sh
python scripts/smoke_plan.py --config examples/digitalocean.config.json --policy examples/installer.policy.json --test-id 012345abcdef --cluster-uid offline-cloud-cluster --output build/smoke-plan.json
python scripts/check.py
```

Use a new test ID and fresh output directory for future reviews. The example UID
is synthetic; it never authorizes a real target. There is deliberately no live
smoke execution command. The rendered plan's creationOrder/actions are staged
intents: do not bulk-apply its objects. Backup follows committed canaries; restore
follows verified backup evidence. Future adapters must bind the exact backup ID,
implement secure Odoo initialization, namespace credential replication/network
policy/admission, fresh inventory capture and scoped fault removal. A separate
disposable Gateway may create a chargeable LoadBalancer: review before any later
resource authorization. Real CSI/TLS/pull/S3/restore/fencing/RTO/RPO remain untested.

Task 2A–2F is complete for offline development. Next: Task 3A maintained packaging,
then 3B–3D; cloud resource creation/live deployment remain disabled. Independent
Odoo image preservation/destination pulls are still outstanding external gates.
