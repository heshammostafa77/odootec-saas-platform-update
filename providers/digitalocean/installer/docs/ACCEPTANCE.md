# Isolated acceptance test plan

Read-only health is insufficient to certify a provider deployment. Run the future
acceptance suite only against the explicitly configured DOKS cluster and an
installation-owned disposable namespace/project, with unique names/labels. Do not
use the lab or an existing business project as a disposable test target.

1. Preflight: supported versions/APIs, permissions, 3 worker placement, CSI volume
   provisioning/attachment/expansion, network policy, DNS, TLS, registry and S3.
2. Dependency readiness: controllers, CRDs/webhooks, Gateway/LB, DNS certificate,
   metrics/logging and backup plugin. Verify ownership and idempotent second run.
3. Create a disposable 3-instance CNPG database and Odoo environment. Verify
   distinct workers/PVCs, login, static assets, cookies, forwarded headers,
   WebSockets, bounded uploads and parameter/resource profiles.
4. Write canary records, attachment bytes/checksums and sessions. Restart Odoo and
   verify state. Perform a controlled primary failover in the disposable database,
   verify promotion and application recovery and measure RTO/RPO for the chosen
   sync policy. No zero-loss claim without an applicable tested policy.
5. Take backup/WAL evidence and restore into a new isolated database. Verify row,
   attachment and session canaries. Do not replace the original database for a
   restore test. Test rollback after simulated failed checks/upgrade/readiness.
6. Verify portal parity: GitHub sign-in/App/webhook routing, project creation,
   development checks, staging fork/neutralization/deduplication, code-only merges,
   branch indicators/spinners/history/logs, monitoring/status, Connect and shell,
   manual/scheduled backup/import, subscription/deletion cleanup and CSI ownership.
7. Repeat supported installer update, verify no duplicate services/credentials or
   data reset. Test interruption/resume, ownership conflicts and unsupported major
   changes. Retain evidence needed for recovery; remove only test-owned resources.

Current implementation: structural Deployment/CNPG readiness checks only. No
live DOKS installation, CSI probe, failover/restore smoke test or UI parity test
has run. The health output always distinguishes acceptanceCertified=false.
