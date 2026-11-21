# HMLAB and SaaS pre-launch security checks

Use [the current checkpoint](CHECKPOINT.md#public-exposure-and-saas-isolation-review)
for live evidence and the next uncompleted step. The latest read-only cluster and node review is
[HMLAB-SECURITY-REVIEW-2026-11-21.md](security/HMLAB-SECURITY-REVIEW-2026-11-21.md). Record the tested release,
environment, result, date and follow-up owner for each check. Run hands-on
checks with synthetic accounts and disposable subscriptions. Keep Talabat
and عقارى outside the test scope.

| Check | Evidence needed to close it |
| --- | --- |
| Internet exposure | Inventory public DNS, Gateway routes and open services. Verify TLS and HTTP redirects, then corroborate FortiGate policies and NAT from an independent off-LAN connection. Check Proxmox, Kubernetes API, PostgreSQL, RustFS, monitoring and the SFTP allowlist. Review the Construction pilot route and public-page HSTS and CSP. |
| Customer isolation | With two Ready disposable subscriptions, confirm own Store list, details and lifecycle, peer denial in both directions and admin-only backups, logs, usage and actions. Confirm each test account can log in to its own Odoo and is denied by its peer. Verify a synthetic record and backup remain tenant scoped. Repeat Store checks for an account with two companies. |
| Administrative and build controls | Review Store Admin roles, suspension, retirement with verified final backup, restore and rollout approval. Confirm a failed disposable rollout pauses the queue. Review GitHub grants, webhook validation and isolation of build jobs from platform credentials and other tenant data. |
| Kubernetes and software | Review RBAC, network policies, pod privileges, secrets and audit logging. Scan release dependencies and the exact portal, Store, Odoo addon and build images. Use [OWASP ASVS](https://asvs.owasp.org/) and the [Kubernetes Security Checklist](https://kubernetes.io/docs/concepts/security/security-checklist/). |
| Recovery and availability | Verify all private image imports and digest-pinned pulls from an independent registry. On an isolated cluster rehearse backup and restore, rollback and loss of one worker while builds or backups are running. Record login availability, recovery time and alert delivery. |
| Pilot | Resolve critical and high-severity findings and collect evidence for isolation, administrator controls, backup restore and rollback. Run a limited pilot, then review login and HTTP errors, resource pressure and backup health before expanding access. |

## Resume the disposable test

1. Confirm disposable subscriptions `isolation-58a6ec1e-b` and
   `isolation-58a6ec1e-c` are still Ready. Store ownership, Odoo sign-in,
   synthetic contact isolation and distinct local backup claims passed.
   Request C replaced A after the original provisioning timeout.
2. The [B and C RustFS drill](CHECKPOINT.md#disposable-b-and-c-object-store-backup-drill)
   passed project scope, archive integrity and isolated SQL restore. Both
   [portal imports](CHECKPOINT.md#b-and-c-portal-restore-targets) passed
   authenticated Odoo and data checks on separate disposable targets.
3. The [workload review](CHECKPOINT.md#workload-network-isolation) verified
   Odoo-to-database isolation and found broader PostgreSQL allowances for
   jobs. The [isolated Calico rehearsal](CHECKPOINT.md#calico-and-disposable-portal-rehearsal)
   passed. The [combined portal rehearsal](CHECKPOINT.md#portal-workflows-with-calico-enforcement)
   covered the same database boundary on disposable C. The
   [compatibility rollout](CHECKPOINT.md#job-network-compatibility-rollout)
   verified all ten scheduled backup labels and matching policies.
   [Namespace-wide enforcement](CHECKPOINT.md#namespace-wide-job-database-enforcement)
   is live on backend 167. Revision 166 is the compatibility rollback point.
   The [multi-company check](CHECKPOINT.md#store-account-with-multiple-companies)
   passed at Review. With two eligible PV pairs, repeat it after activation.
4. Review the [WAN and backup follow-up](CHECKPOINT.md#scheduled-backup-and-wan-follow-up),
   which records the approved SFTP host-key exchange and the MiFi 4G
   timeout on TCP 2222. Continue the
   [live portal drills](CHECKPOINT.md#hmlab-portal-pipeline-coverage),
   off-LAN exposure checks for other services and remaining checks in the table.
   The [WAN management and API audit review](CHECKPOINT.md#wan-management-and-kubernetes-api-audit)
   records the FortiGate configuration finding and the absence of Kubernetes
   API auditing. Record outcomes and synthetic identifiers. Keep test credentials and session
   material out of the handover.

## Operator involvement

- Repository and Kubernetes configuration reviews, and checks on the
  authorized disposable tenants, can proceed with existing access.
- The WAN review needs a read-only FortiGate policy/NAT view or a redacted
  export if access is unavailable. Testing the SFTP allowlist from both
  sides also needs access to an approved source and an independent off-LAN
  source.
- Registry or vault recovery needs operator sign-in if MFA or account
  recovery is required. The operator should choose the isolated cluster
  and approve any resource spend, failover exercise on shared infrastructure,
  or public pilot cutover.
