# Task 4 — deployment workflow preparation

Date: 2026-11-10. All four packages complete for source preparation only.
User instruction: prepare the installer until they decide to start DigitalOcean.
No real account/provider discovery, Terraform plan/apply, Kubernetes operation,
DNS change, image transfer, HMLAB deployment or existing-data operation ran.

## Prepared workflow

- 4A: exact account and local-execution HCP state workspace checks; pinned tooling;
  non-destructive saved-plan review; separate short-lived apply authorization;
  uncertain apply stops rather than blindly replaying.
- 4B: explicit kubeconfig context, provider endpoint and cluster UID; guarded API
  transport, dry-run, ownership/UID/resourceVersion receipts, interrupted response
  recovery and explicit timeout resume. Fresh no-echo Secret staging and public
  TLS/CA checks. DNS readiness re-reads the Gateway after process restart.
- 4C: branded native Kubernetes/S3/exec probes and a separate pilot entry point.
  Original UI/addon/terminal source is preserved. Reviewed activation creates
  narrowly selected support resources and permissions; default preview stays
  disabled. Pilot creation requires pilot-prefixed project names.
- 4D: immutable local bundle/source hashes, placeholder refusal, runbook, two-laptop
  continuity and regression evidence. Candidate version: 0.4.0-pilot-preparation.1.

Read LIVE-DEPLOYMENT.md before any future use. Its prepare/review commands are
local only; later commands require a new user decision and exact target review.
Secrets, bundles, grants, Terraform state, private journals and binary artifacts
remain outside Git. One operator at a time; private journals are not a distributed
installer lease and cannot be discarded to adopt an existing installation.

## Evidence and limits

Final test counts are recorded in CHECKPOINT.md. Tests use local loopback HTTP,
HTTPS/WebSockets and synthetic S3 bytes, plus mocked provider/tool responses.
The locked cached render/schema check covers bootstrap and activation objects;
client-side schemas are not server admission or provider acceptance.

Remaining external work after the user's decision: actual supported-region/version/
quotas/cost/CIDR review; destination image publication and independent pulls;
real CSI, TLS/DNS, browser/GitHub, telemetry, backup/restore, failover/partition
fencing and measured recovery acceptance. Business-production enablement is
not granted by a successful source test or pilot activation. Three database
replicas do not make the one-replica portal fully HA. Rename/Retry, destructive
retention and major/data migrations retain their existing safety blocks.

Next action: **wait for the user's decision to start DigitalOcean services**.
