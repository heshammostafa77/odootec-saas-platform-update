# Current checkpoint

Date: 2026-11-08.

## Windows handover completed

- Clone: `C:\Users\Hesham.mostafa1.EGIC\Downloads\hmlab-odoo-platform`.
- Branch: `codex/windows-laptop-handover`; Windows compatibility commit `1775c91` pushed.
- GitHub SSH authenticated as `heshammostafa77`; clean main pulled successfully.
- Fixed overly broad GitHub private-key ACL; clone uses Windows OpenSSH.
- Git Bash setup/check scripts and commit hook locate installed Windows Python.
- Fixed the shell module's Windows file-URL path conversion.
- Validation: 34 Node tests, 23 Python tests, repository guard and Helm lint pass.
- Local tools: Node 26.3.0, Python 3.11.2, Helm 3.16.3. Node 24 remains the
  original recommended baseline; Node 26 passed the current suite.
- Control-plane SSH works. All three nodes Ready; platform-setup revision 89 and
  hmlab-registry revision 3 deployed in hmlab-platform. No deployment performed.
- Authenticated Chrome portal session verified on this laptop.

## Active issue / next action

User reported failed first deployment for `shada-custom-addons`, branch STG-2.
Portal says Build failed / inspect Kubernetes events. Cluster
`shada-custom-addons-stg-ec12e1cc1a2e-db` exists without status, no database pod was
listed, and its rollout-backup PVC is Bound. Inspect CNPG operator state and build
records before considering a retry or live changes. Production remains available.

## Preserved constraints

- Project databases default to one instance, without HA.
- Static local PV sizes are metadata, not filesystem quotas.
- No staging data promotion into production; preserve backup/rollback gates.
- Keep credentials, kubeconfigs, exports and proprietary sources out of Git.
- Do not reapply historical infra manifests or recreate the GitHub App.

## STG-2 investigation result

Operator CNPG is repeatedly OOMKilled at its 200Mi limit (284 restarts observed).
STG-2 database has no status/pod; staging check Job exceeded its 900-second deadline.
Production Odoo remains 2/2 Ready. See "docs/INCIDENT-2026-11-08-STG-2.md" for
evidence, limits of retained logs and a proposed targeted recovery procedure.
No operator change, staging retry or portal deployment has been applied.
