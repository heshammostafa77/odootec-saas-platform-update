# 07 Security and access

[Index](00-index.md) · [API reference](06-api-reference.md) · [Infrastructure](03-infrastructure-inventory.md)

## Authentication, authorization and isolation

| Boundary | Controls and evidence |
| --- | --- |
| Portal sign-in | **[code]** GitHub OAuth resolves the account and signs a time-limited portal session. A separate GitHub App provides installation-scoped repository operations and verifies signed webhook deliveries. The setup endpoint falls back to Basic auth when GitHub sign-in is unconfigured. Evidence — `c59af69:chart/app/github.mjs`, `chart/app/server.mjs`, `docs/PROJECT-COLLABORATORS.md`. |
| Portal roles | **[code]** Platform owner has administrative access. Project grants bind immutable GitHub user IDs to project Admin or Developer. Developer access is constrained to assigned Staging and redacts privileged operations/data. Store-report viewers are separately allowlisted. Branch-sensitive requests recheck access server-side. Evidence — `c59af69:chart/app/project-access.mjs`, `chart/app/github.mjs`, `chart/app/saas-subscriptions.mjs`, `docs/PROJECT-COLLABORATORS.md`. |
| Portal owner identity | **[code, cluster]** With `github.ownerId` set (HMLAB: `86922782`), the platform owner is matched by immutable GitHub account id for owner checks, project roles, collaborator protection and the administrator flag, so a renamed and re-registered login gains nothing. Without it the login is used and the portal logs a warning. Evidence — `apps/portal/chart/app/github.mjs` (`ownerSession`), `project-access.mjs` (`projectRole`), `apps/portal/tests/project-access.test.mjs`. |
| Store sessions | **[code]** Store account passwords use scrypt with salt; stored session/reset tokens are hashes. Session cookies are HttpOnly and SameSite Lax, with Secure and the `__Host-` prefix for HTTPS. Customer requests are scoped via account ownership, administrative actions require role admin, and internal reporting uses separate service authorization. Mutations are checked for the request header and origin. Evidence — `3579f14:store/server/security.mjs`, `store/server/app.mjs`, `store/db/schema.psql`. |
| Odoo Connect | **[code]** The portal sends short-lived signed assertions with environment binding. The Odoo module handles replay via the database and establishes an Odoo session separately from human password authentication. Evidence — `c59af69:chart/app/github.mjs`, `chart/modules/hmlab_shared_state/connect.py`, `ticket.py`, `docs/PASSWORD-INDEPENDENT-CONNECT.md`. |
| Shell and SFTP | **[code]** Shell checks same-origin WebSocket access, authenticated owner permissions and configured workload scope; it writes audit metadata. SFTP gateway leases use registered Ed25519 public keys, source restrictions, expiry and bounded upload size. The HTTPS control interface has a separate Bearer token and internal Service. Evidence — `c59af69:chart/app/project-shell.mjs`, `chart/app/project-sftp-imports.mjs`, `sftp-gateway/server.mjs`, `sftp-gateway/chart/templates/gateway.yaml`. |
| Internal APIs | **[code, cluster]** Store ↔ portal bearer-token APIs (managed SaaS, package source, subscription report) are served on cluster-internal ports and Services with NetworkPolicies when `internalApi.port` is set; the pilot provisioner has no public route. Deployed in HMLAB on 2026-11-15 (portal 182, Store 43) and the tokens were rotated; see `docs/INTERNAL-API-ISOLATION.md`. Evidence — `apps/portal/chart/app/server.mjs`, `apps/store/server/app.mjs`, `apps/store/server/index.mjs`, `apps/store/provisioner/pilot.yaml`. |
| Store admin second factor | **[code, cluster]** Store admin pages and APIs require a session verified with TOTP (RFC 6238, any authenticator app) or a one-time recovery code. Secrets are AES-256-GCM sealed with `STORE_MFA_KEY`; codes are single-use, with a 15-minute lock after five failures. Further administrators join only by an emailed 72-hour invitation (`server/admin-team.mjs`); inviting or removing one needs a current code, and the other administrators are emailed. Customers may turn the same codes on from their Profile (optional; then required at their sign-in) and off with a current code; admins cannot turn them off. Reset with `server/reset-admin-mfa.mjs`. Evidence — `apps/store/server/mfa.mjs`, `apps/store/server/account-mfa.mjs`, `apps/store/server/app.mjs`, `apps/store/tests/account-mfa.test.mjs`, `apps/store/tests/profile-mfa.test.mjs`. |
| Store sign-in limits | **[code, cluster]** Per-client limit of 12 auth attempts a minute keyed on the real visitor address (`trustProxy: 1` trusts only the Envoy hop; `true` is refused). Ten failed passwords lock that account for 15 minutes, and a password reset clears it. Evidence — `apps/store/server/app.mjs` (`trustProxySetting`, `/api/session`), `apps/store/tests/rate-limits.test.mjs`. |
| Tenant data | **[code]** Environments receive separate CNPG clusters and credentials; persistent claim ownership and destructive cleanup use UID checks. Portal-controlled routes enforce the environment identity. Jobs run without automounted ServiceAccount tokens when the template requests it. Evidence — `c59af69:chart/app/project-workload.mjs`, `builds.mjs`, `project-backups.mjs`, `project-imports.mjs`, `project-delete.mjs`, `project-envoy.mjs`. |
| Network policy | **[cluster]** The project namespace lists shared build isolation, backup and import validation policies plus per-environment workload, build-health and job database policies. Calico is installed. Evidence — [live infrastructure network metadata](03-infrastructure-inventory.md#i1-nodes-and-network). **[code]** Portal templates and job policy code generate the scoped job database permissions; the rollout record describes removal of broad shared PostgreSQL allowances and separate DNS/RustFS paths. Evidence — `c59af69:chart/templates/project-backups.yaml`, `chart/app/job-database-policy.mjs`, `f12bd22:docs/CHECKPOINT.md` under “Namespace-wide job database enforcement”. |
| Token mounts and privilege | **[code]** Store web/worker and schema jobs, the React UI, and SFTP gateway specify `automountServiceAccountToken: false`; the portal and supporting controllers use runtime RBAC. Evidence — `3579f14:store/chart/templates/store.yaml`, `schema.yaml`, `c59af69:ui-preview/chart/templates/preview.yaml`, `sftp-gateway/chart/templates/gateway.yaml`, `chart/templates/setup.yaml`. |
| Tenant keys and sessions | **[code, cluster]** Each project's Connect signing key, Odoo admin password and managed customer password live only in `<project>-connect`; new projects get random values and the portal reads the Secret. `PROJECT_CONNECT_KEY` only signs the repository creation marker and was replaced on 2026-11-16. Portal cookies are signed with `PORTAL_SESSION_KEY` (`platform-setup-session`); replacing it signs everyone out. Deployed in HMLAB on 2026-11-16 (portal 185). Evidence — `apps/portal/chart/app/tenant-secrets.mjs`, `github.mjs`, `server.mjs`, `docs/PORTAL-KEYS.md`. |
| Database ingress | **[code, cluster]** Every CloudNativePG cluster has an ingress-only policy: own instances, own project pods and scoped jobs on 5432, the CNPG operator on 8000, Prometheus on 9187. `hmlab-platform` and `odootec-store` deny ingress by default. Deployed in HMLAB on 2026-11-16 (portal 184, Store 47, 12 tenants, kit). Evidence — `apps/portal/chart/app/database-policy.mjs`, `scripts/database-policies.mjs`, `docs/DATABASE-NETWORK-POLICIES.md`. |
| Content-Security-Policy | **[code, cluster]** Portal HTML pages enforce a CSP whose inline scripts are allowed only by SHA-256 (the Connect page keeps its nonce policy); the React UI enforces `script-src 'self'`; the Store enforces its gateway CSP. Violations are counted at `/__csp-report`. Deployed in HMLAB on 2026-11-16 (portal 186, Store 48). Evidence — `apps/portal/chart/app/csp.mjs`, `apps/store/chart/templates/store.yaml`, `docs/CONTENT-SECURITY-POLICY.md`. |
| Tenant pod hardening | **[code, cluster]** Tenant Odoo containers declare `runAsNonRoot` as 100:101 with no privilege escalation, `drop: [ALL]` and seccomp RuntimeDefault; maintenance and subscription pages run `nginx-unprivileged` as 101 with the same settings. New Deployments, build rollouts and build Jobs get it from `pod-hardening.mjs`; all 12 existing Deployments were patched on 2026-11-16 (portal 187). Evidence — `apps/portal/chart/app/pod-hardening.mjs`, `templates/project-provisioning.yaml`, `docs/TENANT-POD-HARDENING.md`. |
| Shell input audit | **[code, cluster]** Each Shell session's audit ConfigMap also holds the typed command lines (`input`, rebuilt from keystrokes, approximate lines marked `~`, bounded at 500 lines / 64 KB); the banner says commands are recorded. Deployed in HMLAB on 2026-11-16 (portal 188). Evidence — `apps/portal/chart/app/shell-input.mjs`, `project-shell.mjs`, `docs/SHELL-AUDIT.md`. |
| Legacy surface | **[code, cluster]** The construction pilot provisioner, the Store's `/v1/instances` path and the portal's bearer-token package reader were removed; the Store provisions only through the managed API. Namespace `odootec-construction-pilot`, the `saas-f0c747…` orphans and stale gateway listener namespaces were removed; build Jobs expire after 7 days. Deployed in HMLAB on 2026-11-16 (Store 49, portal 189). Evidence — `apps/store/server/hmlab.mjs`, `docs/LEGACY-PILOT-RETIREMENT.md`. |
| Store sign-up | **[code, cluster]** Sign-up always answers `202` "check your email" without a session; the account is created only from the emailed link with that submission's details (`pending_signups`), so sign-up reveals nothing and an address cannot be pre-claimed. Existing owners get an hourly-limited notice. Deployed in HMLAB on 2026-11-16 (Store 50). Evidence — `apps/store/server/app.mjs`, `jobs.mjs`, `mail.mjs`, `docs/STORE-SIGNUP-VERIFICATION.md`. |
| Registry credentials | **[cluster]** The registry proxy uses `hmlab-registry-auth`: `htpasswd` for reads (`hmlab-pull`, `hmlab-build`) and `push-htpasswd` for writes (`hmlab-build` only). `hmlab-registry-pull` (pulls) and `hmlab-registry-build` (manual image pushes) are keyed to `registry.dev.odootec.com`. The `hmlab-build` password was rotated on 2026-11-16; changes apply within about a minute without a restart. Evidence — `providers/hmlab/registry/chart/files/nginx.conf`, `docs/CHECKPOINT.md`. |
| Audit and headers | **[cluster]** API server audit flags enable compressed local audit logs, and the wildcard certificate was Ready. Evidence — [audit flags](03-infrastructure-inventory.md#i4-host-integration-and-dns) and [certificate metadata](03-infrastructure-inventory.md#i1-nodes-and-network). **[code]** Store implements a configurable CSP reporting endpoint and request headers; Envoy policy strips untrusted forwarding headers and applies Odoo HTTP/WebSocket routing controls. Evidence — `3579f14:store/server/app.mjs`, `store/server/csp-reports.mjs`, `c59af69:chart/app/project-envoy.mjs`, `docs/ENVOY-LIFECYCLE.md`. |

## Live RBAC by ServiceAccount

**[cluster]** November 15, 2026 snapshot: 109 ServiceAccounts. Every row also inherits `cluster:calico-tiered-policy-passthrough`, `cluster:system:basic-user`, `cluster:system:cluster-trust-bundle-discovery`, `cluster:system:discovery`, `cluster:system:public-info-viewer`, `cluster:system:service-account-issuer-discovery`. Remaining columns list bindings that apply via the ServiceAccount subject, canonical ServiceAccount user, or the normal authenticated/ServiceAccount groups. A namespaced RoleBinding grants within its namespace even if it refers to a ClusterRole; a ClusterRoleBinding applies cluster-wide. Evidence — [RBAC commands](#metadata-commands), binding subject and roleRef resolution.

| ServiceAccount | Additional bindings |
| --- | --- |
| **[cluster]** `calico-system/calico-cni-plugin` | `cluster:calico-cni-plugin` |
| **[cluster]** `calico-system/calico-kube-controllers` | `cluster:calico-kube-controllers` |
| **[cluster]** `calico-system/calico-node` | `cluster:calico-node` |
| **[cluster]** `calico-system/calico-typha` | `cluster:calico-typha` |
| **[cluster]** `calico-system/calico-webhooks` | `cluster:calico-webhooks` |
| **[cluster]** `calico-system/csi-node-driver` | Common bindings only |
| **[cluster]** `calico-system/default` | Common bindings only |
| **[cluster]** `calico-system/goldmane` | `calico-system:goldmane` |
| **[cluster]** `calico-system/whisker` | Common bindings only |
| **[cluster]** `cert-manager/cert-manager` | `cert-manager:cert-manager-tokenrequest`, `kube-system:cert-manager:leaderelection`, `cluster:cert-manager-controller-approve:cert-manager-io`, `cluster:cert-manager-controller-certificates`, `cluster:cert-manager-controller-certificatesigningrequests`, `cluster:cert-manager-controller-challenges`, `cluster:cert-manager-controller-clusterissuers`, `cluster:cert-manager-controller-ingress-shim`, `cluster:cert-manager-controller-issuers`, `cluster:cert-manager-controller-orders` |
| **[cluster]** `cert-manager/cert-manager-cainjector` | `kube-system:cert-manager-cainjector:leaderelection`, `cluster:cert-manager-cainjector` |
| **[cluster]** `cert-manager/cert-manager-webhook` | `cert-manager:cert-manager-webhook:dynamic-serving`, `cluster:cert-manager-webhook:subjectaccessreviews` |
| **[cluster]** `cert-manager/default` | Common bindings only |
| **[cluster]** `cnpg-system/cnpg-manager` | `cluster:cnpg-manager-rolebinding` |
| **[cluster]** `cnpg-system/default` | Common bindings only |
| **[cluster]** `cnpg-system/plugin-barman-cloud` | `cnpg-system:barman-plugin-leader-election-rolebinding`, `cluster:barman-plugin-metrics-auth-rolebinding`, `cluster:plugin-barman-cloud-binding` |
| **[cluster]** `default/default` | Common bindings only |
| **[cluster]** `envoy-gateway-system/default` | Common bindings only |
| **[cluster]** `envoy-gateway-system/eg-gateway-helm-certgen` | `envoy-gateway-system:eg-gateway-helm-certgen`, `cluster:eg-gateway-helm-certgen:envoy-gateway-system` |
| **[cluster]** `envoy-gateway-system/envoy-gateway` | `envoy-gateway-system:eg-gateway-helm-infra-manager`, `envoy-gateway-system:eg-gateway-helm-leader-election-rolebinding`, `cluster:eg-gateway-helm-envoy-gateway-rolebinding` |
| **[cluster]** `envoy-gateway-system/envoy-metallb-test-hmlab-gateway-080f0e5b` | Common bindings only |
| **[cluster]** `hmlab-c-2gi-rehearsal/default` | Common bindings only |
| **[cluster]** `hmlab-failover-pilot/default` | Common bindings only |
| **[cluster]** `hmlab-failover-pilot/odoo-pilot-db` | `hmlab-failover-pilot:odoo-pilot-db` |
| **[cluster]** `hmlab-monitoring/construction-disk` | `hmlab-projects:construction-disk-pods`, `cluster:construction-disk-stats` |
| **[cluster]** `hmlab-monitoring/default` | Common bindings only |
| **[cluster]** `hmlab-monitoring/hmlab-monitor-grafana` | `hmlab-monitoring:hmlab-monitor-grafana` |
| **[cluster]** `hmlab-monitoring/hmlab-monitor-kube-prometh-operator` | `cluster:hmlab-monitor-kube-prometh-operator` |
| **[cluster]** `hmlab-monitoring/hmlab-monitor-kube-prometh-prometheus` | `cluster:hmlab-monitor-kube-prometh-prometheus` |
| **[cluster]** `hmlab-monitoring/hmlab-monitor-kube-state-metrics` | `cluster:hmlab-monitor-kube-state-metrics` |
| **[cluster]** `hmlab-monitoring/hmlab-monitor-prometheus-node-exporter` | Common bindings only |
| **[cluster]** `hmlab-monitoring/hmlab-odoo-events` | `hmlab-projects:odoo-event-reader` |
| **[cluster]** `hmlab-odoov20-restore/default` | Common bindings only |
| **[cluster]** `hmlab-odoov20-restore/odoov20-first-restore` | `hmlab-odoov20-restore:odoov20-first-restore`, `hmlab-odoov20-restore:odoov20-first-restore-barman-cloud` |
| **[cluster]** `hmlab-platform/default` | Common bindings only |
| **[cluster]** `hmlab-platform/platform-db` | `hmlab-platform:platform-db`, `hmlab-platform:platform-db-barman-cloud` |
| **[cluster]** `hmlab-platform/platform-setup` | `hmlab-platform:platform-setup`, `hmlab-projects:platform-setup-projects`, `odootec-construction-pilot:platform-setup-saas-runtime`, `cluster:hmlab-platform-platform-setup-infrastructure-reader`, `cluster:hmlab-platform-platform-setup-storage-reader` |
| **[cluster]** `hmlab-projects/construction-saas-kit-db` | `hmlab-projects:construction-saas-kit-db` |
| **[cluster]** `hmlab-projects/construction-saas-kit-stg-62c6021d77cd-db` | `hmlab-projects:construction-saas-kit-stg-62c6021d77cd-db` |
| **[cluster]** `hmlab-projects/default` | Common bindings only |
| **[cluster]** `hmlab-projects/hmlab-ee20-verify-db` | `hmlab-projects:hmlab-ee20-verify-db` |
| **[cluster]** `hmlab-projects/hmlab-ee20-verify-stg-ae045e64479e-db` | `hmlab-projects:hmlab-ee20-verify-stg-ae045e64479e-db` |
| **[cluster]** `hmlab-projects/hmlab-ee20-verify-stg-ec12e1cc1a2e-db` | `hmlab-projects:hmlab-ee20-verify-stg-ec12e1cc1a2e-db` |
| **[cluster]** `hmlab-projects/saas-1d76ed31cc8e4879a5a39fc95-db` | `hmlab-projects:saas-1d76ed31cc8e4879a5a39fc95-db` |
| **[cluster]** `hmlab-projects/saas-44c960b73219490ba96d4cd16-db` | `hmlab-projects:saas-44c960b73219490ba96d4cd16-db` |
| **[cluster]** `hmlab-projects/saas-786e8cecf4254b169051a3f96-db` | `hmlab-projects:saas-786e8cecf4254b169051a3f96-db` |
| **[cluster]** `hmlab-projects/saas-86a2c6e431c14d6a97d250d25-db` | `hmlab-projects:saas-86a2c6e431c14d6a97d250d25-db` |
| **[cluster]** `hmlab-projects/saas-b7f4a310fd824e1da9ab1aa94-db` | `hmlab-projects:saas-b7f4a310fd824e1da9ab1aa94-db` |
| **[cluster]** `hmlab-projects/saas-e8856d72b4e440f286f1dbd18-db` | `hmlab-projects:saas-e8856d72b4e440f286f1dbd18-db` |
| **[cluster]** `hmlab-projects/saas-ff65dbe7d73943a3a8c09ae46-db` | `hmlab-projects:saas-ff65dbe7d73943a3a8c09ae46-db` |
| **[cluster]** `hmlab-restore-test/default` | Common bindings only |
| **[cluster]** `hmlab-restore-test/platform-db-restore` | `hmlab-restore-test:platform-db-restore`, `hmlab-restore-test:platform-db-restore-barman-cloud` |
| **[cluster]** `hmlab-transfer/default` | Common bindings only |
| **[cluster]** `kube-node-lease/default` | Common bindings only |
| **[cluster]** `kube-public/default` | Common bindings only |
| **[cluster]** `kube-system/attachdetach-controller` | `cluster:system:controller:attachdetach-controller` |
| **[cluster]** `kube-system/bootstrap-signer` | `kube-public:system:controller:bootstrap-signer`, `kube-system:system:controller:bootstrap-signer` |
| **[cluster]** `kube-system/certificate-controller` | `cluster:system:controller:certificate-controller` |
| **[cluster]** `kube-system/clusterrole-aggregation-controller` | `cluster:system:controller:clusterrole-aggregation-controller` |
| **[cluster]** `kube-system/coredns` | `cluster:system:coredns` |
| **[cluster]** `kube-system/cronjob-controller` | `cluster:system:controller:cronjob-controller` |
| **[cluster]** `kube-system/daemon-set-controller` | `cluster:system:controller:daemon-set-controller` |
| **[cluster]** `kube-system/default` | Common bindings only |
| **[cluster]** `kube-system/deployment-controller` | `cluster:system:controller:deployment-controller` |
| **[cluster]** `kube-system/device-taint-eviction-controller` | `cluster:system:controller:device-taint-eviction-controller` |
| **[cluster]** `kube-system/disruption-controller` | `cluster:system:controller:disruption-controller` |
| **[cluster]** `kube-system/endpoint-controller` | `cluster:system:controller:endpoint-controller` |
| **[cluster]** `kube-system/endpointslice-controller` | `cluster:system:controller:endpointslice-controller` |
| **[cluster]** `kube-system/endpointslicemirroring-controller` | `cluster:system:controller:endpointslicemirroring-controller` |
| **[cluster]** `kube-system/ephemeral-volume-controller` | `cluster:system:controller:ephemeral-volume-controller` |
| **[cluster]** `kube-system/expand-controller` | `cluster:system:controller:expand-controller` |
| **[cluster]** `kube-system/generic-garbage-collector` | `cluster:system:controller:generic-garbage-collector` |
| **[cluster]** `kube-system/horizontal-pod-autoscaler` | `cluster:system:controller:horizontal-pod-autoscaler` |
| **[cluster]** `kube-system/job-controller` | `cluster:system:controller:job-controller` |
| **[cluster]** `kube-system/kube-apiserver-serving-clustertrustbundle-publisher` | `cluster:system:controller:kube-apiserver-serving-clustertrustbundle-publisher` |
| **[cluster]** `kube-system/kube-proxy` | `cluster:kubeadm:node-proxier` |
| **[cluster]** `kube-system/legacy-service-account-token-cleaner` | `cluster:system:controller:legacy-service-account-token-cleaner` |
| **[cluster]** `kube-system/namespace-controller` | `cluster:system:controller:namespace-controller` |
| **[cluster]** `kube-system/node-controller` | `cluster:system:controller:node-controller` |
| **[cluster]** `kube-system/persistent-volume-binder` | `cluster:system:controller:persistent-volume-binder` |
| **[cluster]** `kube-system/pod-garbage-collector` | `cluster:system:controller:pod-garbage-collector` |
| **[cluster]** `kube-system/podcertificaterequestcleaner` | `cluster:system:controller:podcertificaterequestcleaner` |
| **[cluster]** `kube-system/pv-protection-controller` | `cluster:system:controller:pv-protection-controller` |
| **[cluster]** `kube-system/pvc-protection-controller` | `cluster:system:controller:pvc-protection-controller` |
| **[cluster]** `kube-system/replicaset-controller` | `cluster:system:controller:replicaset-controller` |
| **[cluster]** `kube-system/replication-controller` | `cluster:system:controller:replication-controller` |
| **[cluster]** `kube-system/resource-claim-controller` | `cluster:system:controller:resource-claim-controller` |
| **[cluster]** `kube-system/resourcequota-controller` | `cluster:system:controller:resourcequota-controller` |
| **[cluster]** `kube-system/root-ca-cert-publisher` | `cluster:system:controller:root-ca-cert-publisher` |
| **[cluster]** `kube-system/service-account-controller` | `cluster:system:controller:service-account-controller` |
| **[cluster]** `kube-system/service-cidrs-controller` | `cluster:system:controller:service-cidrs-controller` |
| **[cluster]** `kube-system/statefulset-controller` | `cluster:system:controller:statefulset-controller` |
| **[cluster]** `kube-system/storage-version-migrator-controller` | `cluster:system:controller:storage-version-migrator-controller` |
| **[cluster]** `kube-system/token-cleaner` | `kube-system:system:controller:token-cleaner` |
| **[cluster]** `kube-system/ttl-after-finished-controller` | `cluster:system:controller:ttl-after-finished-controller` |
| **[cluster]** `kube-system/ttl-controller` | `cluster:system:controller:ttl-controller` |
| **[cluster]** `kube-system/validatingadmissionpolicy-status-controller` | `cluster:system:controller:validatingadmissionpolicy-status-controller` |
| **[cluster]** `kube-system/volumeattributesclass-protection-controller` | `cluster:system:controller:volumeattributesclass-protection-controller` |
| **[cluster]** `metallb-system/controller` | `metallb-system:controller`, `metallb-system:pod-lister`, `cluster:metallb-system:controller` |
| **[cluster]** `metallb-system/default` | Common bindings only |
| **[cluster]** `metallb-system/speaker` | `metallb-system:pod-lister`, `cluster:metallb-system:speaker` |
| **[cluster]** `metallb-test/default` | Common bindings only |
| **[cluster]** `odootec-construction-pilot/construction-provisioner` | `odootec-construction-pilot:construction-provisioner` |
| **[cluster]** `odootec-construction-pilot/default` | Common bindings only |
| **[cluster]** `odootec-construction-pilot/kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` | `odootec-construction-pilot:kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` |
| **[cluster]** `odootec-store/default` | Common bindings only |
| **[cluster]** `odootec-store/odootec-store-db` | `odootec-store:odootec-store-db` |
| **[cluster]** `tigera-operator/default` | Common bindings only |
| **[cluster]** `tigera-operator/tigera-operator` | `calico-system:tigera-operator-secrets`, `tigera-operator:tigera-operator-secrets`, `cluster:tigera-operator` |

### Binding to role mapping

**[cluster]** Each referenced binding appears once below. Scope prefix `cluster:` indicates a ClusterRoleBinding or ClusterRole; other prefixes are namespaces. Evidence — [RBAC commands](#metadata-commands).

| Binding | Referenced role |
| --- | --- |
| **[cluster]** `calico-system:goldmane` | `calico-system:goldmane` |
| **[cluster]** `calico-system:tigera-operator-secrets` | `cluster:tigera-operator-secrets` |
| **[cluster]** `cert-manager:cert-manager-tokenrequest` | `cert-manager:cert-manager-tokenrequest` |
| **[cluster]** `cert-manager:cert-manager-webhook:dynamic-serving` | `cert-manager:cert-manager-webhook:dynamic-serving` |
| **[cluster]** `cluster:barman-plugin-metrics-auth-rolebinding` | `cluster:barman-plugin-metrics-auth-role` |
| **[cluster]** `cluster:calico-cni-plugin` | `cluster:calico-cni-plugin` |
| **[cluster]** `cluster:calico-kube-controllers` | `cluster:calico-kube-controllers` |
| **[cluster]** `cluster:calico-node` | `cluster:calico-node` |
| **[cluster]** `cluster:calico-tiered-policy-passthrough` | `cluster:calico-tiered-policy-passthrough` |
| **[cluster]** `cluster:calico-typha` | `cluster:calico-typha` |
| **[cluster]** `cluster:calico-webhooks` | `cluster:calico-webhooks` |
| **[cluster]** `cluster:cert-manager-cainjector` | `cluster:cert-manager-cainjector` |
| **[cluster]** `cluster:cert-manager-controller-approve:cert-manager-io` | `cluster:cert-manager-controller-approve:cert-manager-io` |
| **[cluster]** `cluster:cert-manager-controller-certificates` | `cluster:cert-manager-controller-certificates` |
| **[cluster]** `cluster:cert-manager-controller-certificatesigningrequests` | `cluster:cert-manager-controller-certificatesigningrequests` |
| **[cluster]** `cluster:cert-manager-controller-challenges` | `cluster:cert-manager-controller-challenges` |
| **[cluster]** `cluster:cert-manager-controller-clusterissuers` | `cluster:cert-manager-controller-clusterissuers` |
| **[cluster]** `cluster:cert-manager-controller-ingress-shim` | `cluster:cert-manager-controller-ingress-shim` |
| **[cluster]** `cluster:cert-manager-controller-issuers` | `cluster:cert-manager-controller-issuers` |
| **[cluster]** `cluster:cert-manager-controller-orders` | `cluster:cert-manager-controller-orders` |
| **[cluster]** `cluster:cert-manager-webhook:subjectaccessreviews` | `cluster:cert-manager-webhook:subjectaccessreviews` |
| **[cluster]** `cluster:cnpg-manager-rolebinding` | `cluster:cnpg-manager` |
| **[cluster]** `cluster:construction-disk-stats` | `cluster:construction-disk-stats` |
| **[cluster]** `cluster:eg-gateway-helm-certgen:envoy-gateway-system` | `cluster:eg-gateway-helm-certgen:envoy-gateway-system` |
| **[cluster]** `cluster:eg-gateway-helm-envoy-gateway-rolebinding` | `cluster:eg-gateway-helm-envoy-gateway-role` |
| **[cluster]** `cluster:hmlab-monitor-kube-prometh-operator` | `cluster:hmlab-monitor-kube-prometh-operator` |
| **[cluster]** `cluster:hmlab-monitor-kube-prometh-prometheus` | `cluster:hmlab-monitor-kube-prometh-prometheus` |
| **[cluster]** `cluster:hmlab-monitor-kube-state-metrics` | `cluster:hmlab-monitor-kube-state-metrics` |
| **[cluster]** `cluster:hmlab-platform-platform-setup-infrastructure-reader` | `cluster:hmlab-platform-platform-setup-infrastructure-reader` |
| **[cluster]** `cluster:hmlab-platform-platform-setup-storage-reader` | `cluster:hmlab-platform-platform-setup-storage-reader` |
| **[cluster]** `cluster:kubeadm:node-proxier` | `cluster:system:node-proxier` |
| **[cluster]** `cluster:metallb-system:controller` | `cluster:metallb-system:controller` |
| **[cluster]** `cluster:metallb-system:speaker` | `cluster:metallb-system:speaker` |
| **[cluster]** `cluster:plugin-barman-cloud-binding` | `cluster:plugin-barman-cloud` |
| **[cluster]** `cluster:system:basic-user` | `cluster:system:basic-user` |
| **[cluster]** `cluster:system:cluster-trust-bundle-discovery` | `cluster:system:cluster-trust-bundle-discovery` |
| **[cluster]** `cluster:system:controller:attachdetach-controller` | `cluster:system:controller:attachdetach-controller` |
| **[cluster]** `cluster:system:controller:certificate-controller` | `cluster:system:controller:certificate-controller` |
| **[cluster]** `cluster:system:controller:clusterrole-aggregation-controller` | `cluster:system:controller:clusterrole-aggregation-controller` |
| **[cluster]** `cluster:system:controller:cronjob-controller` | `cluster:system:controller:cronjob-controller` |
| **[cluster]** `cluster:system:controller:daemon-set-controller` | `cluster:system:controller:daemon-set-controller` |
| **[cluster]** `cluster:system:controller:deployment-controller` | `cluster:system:controller:deployment-controller` |
| **[cluster]** `cluster:system:controller:device-taint-eviction-controller` | `cluster:system:controller:device-taint-eviction-controller` |
| **[cluster]** `cluster:system:controller:disruption-controller` | `cluster:system:controller:disruption-controller` |
| **[cluster]** `cluster:system:controller:endpoint-controller` | `cluster:system:controller:endpoint-controller` |
| **[cluster]** `cluster:system:controller:endpointslice-controller` | `cluster:system:controller:endpointslice-controller` |
| **[cluster]** `cluster:system:controller:endpointslicemirroring-controller` | `cluster:system:controller:endpointslicemirroring-controller` |
| **[cluster]** `cluster:system:controller:ephemeral-volume-controller` | `cluster:system:controller:ephemeral-volume-controller` |
| **[cluster]** `cluster:system:controller:expand-controller` | `cluster:system:controller:expand-controller` |
| **[cluster]** `cluster:system:controller:generic-garbage-collector` | `cluster:system:controller:generic-garbage-collector` |
| **[cluster]** `cluster:system:controller:horizontal-pod-autoscaler` | `cluster:system:controller:horizontal-pod-autoscaler` |
| **[cluster]** `cluster:system:controller:job-controller` | `cluster:system:controller:job-controller` |
| **[cluster]** `cluster:system:controller:kube-apiserver-serving-clustertrustbundle-publisher` | `cluster:system:controller:kube-apiserver-serving-clustertrustbundle-publisher` |
| **[cluster]** `cluster:system:controller:legacy-service-account-token-cleaner` | `cluster:system:controller:legacy-service-account-token-cleaner` |
| **[cluster]** `cluster:system:controller:namespace-controller` | `cluster:system:controller:namespace-controller` |
| **[cluster]** `cluster:system:controller:node-controller` | `cluster:system:controller:node-controller` |
| **[cluster]** `cluster:system:controller:persistent-volume-binder` | `cluster:system:controller:persistent-volume-binder` |
| **[cluster]** `cluster:system:controller:pod-garbage-collector` | `cluster:system:controller:pod-garbage-collector` |
| **[cluster]** `cluster:system:controller:podcertificaterequestcleaner` | `cluster:system:controller:podcertificaterequestcleaner` |
| **[cluster]** `cluster:system:controller:pv-protection-controller` | `cluster:system:controller:pv-protection-controller` |
| **[cluster]** `cluster:system:controller:pvc-protection-controller` | `cluster:system:controller:pvc-protection-controller` |
| **[cluster]** `cluster:system:controller:replicaset-controller` | `cluster:system:controller:replicaset-controller` |
| **[cluster]** `cluster:system:controller:replication-controller` | `cluster:system:controller:replication-controller` |
| **[cluster]** `cluster:system:controller:resource-claim-controller` | `cluster:system:controller:resource-claim-controller` |
| **[cluster]** `cluster:system:controller:resourcequota-controller` | `cluster:system:controller:resourcequota-controller` |
| **[cluster]** `cluster:system:controller:root-ca-cert-publisher` | `cluster:system:controller:root-ca-cert-publisher` |
| **[cluster]** `cluster:system:controller:service-account-controller` | `cluster:system:controller:service-account-controller` |
| **[cluster]** `cluster:system:controller:service-cidrs-controller` | `cluster:system:controller:service-cidrs-controller` |
| **[cluster]** `cluster:system:controller:statefulset-controller` | `cluster:system:controller:statefulset-controller` |
| **[cluster]** `cluster:system:controller:storage-version-migrator-controller` | `cluster:system:controller:storage-version-migrator-controller` |
| **[cluster]** `cluster:system:controller:ttl-after-finished-controller` | `cluster:system:controller:ttl-after-finished-controller` |
| **[cluster]** `cluster:system:controller:ttl-controller` | `cluster:system:controller:ttl-controller` |
| **[cluster]** `cluster:system:controller:validatingadmissionpolicy-status-controller` | `cluster:system:controller:validatingadmissionpolicy-status-controller` |
| **[cluster]** `cluster:system:controller:volumeattributesclass-protection-controller` | `cluster:system:controller:volumeattributesclass-protection-controller` |
| **[cluster]** `cluster:system:coredns` | `cluster:system:coredns` |
| **[cluster]** `cluster:system:discovery` | `cluster:system:discovery` |
| **[cluster]** `cluster:system:public-info-viewer` | `cluster:system:public-info-viewer` |
| **[cluster]** `cluster:system:service-account-issuer-discovery` | `cluster:system:service-account-issuer-discovery` |
| **[cluster]** `cluster:tigera-operator` | `cluster:tigera-operator` |
| **[cluster]** `cnpg-system:barman-plugin-leader-election-rolebinding` | `cnpg-system:barman-plugin-leader-election-role` |
| **[cluster]** `envoy-gateway-system:eg-gateway-helm-certgen` | `envoy-gateway-system:eg-gateway-helm-certgen` |
| **[cluster]** `envoy-gateway-system:eg-gateway-helm-infra-manager` | `envoy-gateway-system:eg-gateway-helm-infra-manager` |
| **[cluster]** `envoy-gateway-system:eg-gateway-helm-leader-election-rolebinding` | `envoy-gateway-system:eg-gateway-helm-leader-election-role` |
| **[cluster]** `hmlab-failover-pilot:odoo-pilot-db` | `hmlab-failover-pilot:odoo-pilot-db` |
| **[cluster]** `hmlab-monitoring:hmlab-monitor-grafana` | `hmlab-monitoring:hmlab-grafana-configmaps` |
| **[cluster]** `hmlab-odoov20-restore:odoov20-first-restore` | `hmlab-odoov20-restore:odoov20-first-restore` |
| **[cluster]** `hmlab-odoov20-restore:odoov20-first-restore-barman-cloud` | `hmlab-odoov20-restore:odoov20-first-restore-barman-cloud` |
| **[cluster]** `hmlab-platform:platform-db` | `hmlab-platform:platform-db` |
| **[cluster]** `hmlab-platform:platform-db-barman-cloud` | `hmlab-platform:platform-db-barman-cloud` |
| **[cluster]** `hmlab-platform:platform-setup` | `hmlab-platform:platform-setup` |
| **[cluster]** `hmlab-projects:construction-disk-pods` | `hmlab-projects:construction-disk-pods` |
| **[cluster]** `hmlab-projects:construction-saas-kit-db` | `hmlab-projects:construction-saas-kit-db` |
| **[cluster]** `hmlab-projects:construction-saas-kit-stg-62c6021d77cd-db` | `hmlab-projects:construction-saas-kit-stg-62c6021d77cd-db` |
| **[cluster]** `hmlab-projects:hmlab-ee20-verify-db` | `hmlab-projects:hmlab-ee20-verify-db` |
| **[cluster]** `hmlab-projects:hmlab-ee20-verify-stg-ae045e64479e-db` | `hmlab-projects:hmlab-ee20-verify-stg-ae045e64479e-db` |
| **[cluster]** `hmlab-projects:hmlab-ee20-verify-stg-ec12e1cc1a2e-db` | `hmlab-projects:hmlab-ee20-verify-stg-ec12e1cc1a2e-db` |
| **[cluster]** `hmlab-projects:odoo-event-reader` | `hmlab-projects:odoo-event-reader` |
| **[cluster]** `hmlab-projects:platform-setup-projects` | `hmlab-projects:platform-setup-projects` |
| **[cluster]** `hmlab-projects:saas-1d76ed31cc8e4879a5a39fc95-db` | `hmlab-projects:saas-1d76ed31cc8e4879a5a39fc95-db` |
| **[cluster]** `hmlab-projects:saas-44c960b73219490ba96d4cd16-db` | `hmlab-projects:saas-44c960b73219490ba96d4cd16-db` |
| **[cluster]** `hmlab-projects:saas-786e8cecf4254b169051a3f96-db` | `hmlab-projects:saas-786e8cecf4254b169051a3f96-db` |
| **[cluster]** `hmlab-projects:saas-86a2c6e431c14d6a97d250d25-db` | `hmlab-projects:saas-86a2c6e431c14d6a97d250d25-db` |
| **[cluster]** `hmlab-projects:saas-b7f4a310fd824e1da9ab1aa94-db` | `hmlab-projects:saas-b7f4a310fd824e1da9ab1aa94-db` |
| **[cluster]** `hmlab-projects:saas-e8856d72b4e440f286f1dbd18-db` | `hmlab-projects:saas-e8856d72b4e440f286f1dbd18-db` |
| **[cluster]** `hmlab-projects:saas-ff65dbe7d73943a3a8c09ae46-db` | `hmlab-projects:saas-ff65dbe7d73943a3a8c09ae46-db` |
| **[cluster]** `hmlab-restore-test:platform-db-restore` | `hmlab-restore-test:platform-db-restore` |
| **[cluster]** `hmlab-restore-test:platform-db-restore-barman-cloud` | `hmlab-restore-test:platform-db-restore-barman-cloud` |
| **[cluster]** `kube-public:system:controller:bootstrap-signer` | `kube-public:system:controller:bootstrap-signer` |
| **[cluster]** `kube-system:cert-manager-cainjector:leaderelection` | `kube-system:cert-manager-cainjector:leaderelection` |
| **[cluster]** `kube-system:cert-manager:leaderelection` | `kube-system:cert-manager:leaderelection` |
| **[cluster]** `kube-system:system:controller:bootstrap-signer` | `kube-system:system:controller:bootstrap-signer` |
| **[cluster]** `kube-system:system:controller:token-cleaner` | `kube-system:system:controller:token-cleaner` |
| **[cluster]** `metallb-system:controller` | `metallb-system:controller` |
| **[cluster]** `metallb-system:pod-lister` | `metallb-system:pod-lister` |
| **[cluster]** `odootec-construction-pilot:construction-provisioner` | `odootec-construction-pilot:construction-provisioner` |
| **[cluster]** `odootec-construction-pilot:kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` | `odootec-construction-pilot:kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` |
| **[cluster]** `odootec-construction-pilot:platform-setup-saas-runtime` | `odootec-construction-pilot:platform-setup-saas-runtime` |
| **[cluster]** `odootec-store:odootec-store-db` | `odootec-store:odootec-store-db` |
| **[cluster]** `tigera-operator:tigera-operator-secrets` | `cluster:tigera-operator-secrets` |

### Effective role rules

**[cluster]** Rules are the returned resolved role rules, including aggregated ClusterRole rules where present. Empty API group is written as `(core)`. Evidence — [RBAC commands](#metadata-commands).

| Role | Verbs | API groups | Resources or non-resource URLs | Resource names |
| --- | --- | --- | --- | --- |
| **[cluster]** `calico-system:goldmane` | `get, list, watch, create, update, patch` | `(core)` | `configmaps` |  |
| **[cluster]** `cert-manager:cert-manager-tokenrequest` | `create` | `(core)` | `serviceaccounts/token` | `cert-manager` |
| **[cluster]** `cert-manager:cert-manager-webhook:dynamic-serving` | `get, list, watch, update` | `(core)` | `secrets` | `cert-manager-webhook-ca` |
|  | `create` | `(core)` | `secrets` |  |
| **[cluster]** `cluster:barman-plugin-metrics-auth-role` | `create` | `authentication.k8s.io` | `tokenreviews` |  |
|  | `create` | `authorization.k8s.io` | `subjectaccessreviews` |  |
| **[cluster]** `cluster:calico-cni-plugin` | `get` | `(core)` | `pods, nodes, namespaces` |  |
|  | `patch` | `(core)` | `pods/status` |  |
|  | `get, list, create, update, delete` | `projectcalico.org, crd.projectcalico.org` | `blockaffinities, ipamblocks, ipamhandles, ipamconfigurations, ipamconfigs, clusterinformations, ippools, ipreservations` |  |
|  | `get` | `kubevirt.io` | `virtualmachineinstances, virtualmachines` |  |
| **[cluster]** `cluster:calico-kube-controllers` | `watch, list, get` | `(core)` | `nodes, endpoints, services` |  |
|  | `get, list, watch` | `(core)` | `pods` |  |
|  | `get, list, update, watch` | `(core)` | `services, services/status` |  |
|  | `list, watch` | `projectcalico.org, crd.projectcalico.org` | `ipreservations` |  |
|  | `get, list, create, update, delete, watch` | `projectcalico.org, crd.projectcalico.org` | `blockaffinities, ipamblocks, ipamhandles, networksets, ipamconfigurations, ipamconfigs` |  |
|  | `list, watch, update` | `projectcalico.org, crd.projectcalico.org` | `ippools, ippools/status` |  |
|  | `get, create, update, list, watch` | `projectcalico.org, crd.projectcalico.org` | `clusterinformations` |  |
|  | `get, list, create, update, delete, watch` | `projectcalico.org, crd.projectcalico.org` | `hostendpoints` |  |
|  | `get, create, list, update, watch` | `projectcalico.org, crd.projectcalico.org` | `kubecontrollersconfigurations, kubecontrollersconfigurations/status` |  |
|  | `create, update, patch, get, list, watch` | `projectcalico.org, crd.projectcalico.org` | `tiers` |  |
|  | `get, list, watch` | `(core)` | `namespaces` |  |
|  | `get` | `apps` | `daemonsets` | `calico-node` |
|  | `get, list, watch, create, update, delete` | `projectcalico.org, crd.projectcalico.org` | `networkpolicies, globalnetworkpolicies, stagednetworkpolicies, stagedglobalnetworkpolicies` |  |
|  | `get, list, watch` | `kubevirt.io` | `virtualmachineinstances, virtualmachines` |  |
|  | `get, list, watch, create, update, patch` | `migration.projectcalico.org` | `datastoremigrations, datastoremigrations/status` |  |
|  | `get, list, watch` | `apiextensions.k8s.io` | `customresourcedefinitions` |  |
| **[cluster]** `cluster:calico-node` | `list, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `get` | `(core)` | `pods, nodes, namespaces` |  |
|  | `watch, list, get` | `(core)` | `endpoints, services` |  |
|  | `patch, update` | `(core)` | `nodes/status` |  |
|  | `watch, list` | `networking.k8s.io` | `networkpolicies` |  |
|  | `watch, list` | `policy.networking.k8s.io` | `clusternetworkpolicies, adminnetworkpolicies, baselineadminnetworkpolicies` |  |
|  | `watch, list` | `(core)` | `pods, namespaces, serviceaccounts` |  |
|  | `patch` | `(core)` | `pods/status` |  |
|  | `create` | `(core)` | `serviceaccounts/token` | `calico-cni-plugin` |
|  | `get` | `(core)` | `configmaps` |  |
|  | `get, list, watch` | `projectcalico.org, crd.projectcalico.org` | `bgpconfigurations, bgpfilters, bgpfilters, bgppeers, blockaffinities, clusterinformations, felixconfigurations, globalnetworkpolicies, globalnetworksets, hostendpoints, hostqospolicies, ipamblocks, ippools, ipreservations, networkpolicies, networksets, stagedglobalnetworkpolicies, stagedkubernetesnetworkpolicies, stagednetworkpolicies, tiers` |  |
|  | `get, list, watch, update` | `projectcalico.org, crd.projectcalico.org` | `caliconodestatuses` |  |
|  | `update` | `projectcalico.org, crd.projectcalico.org` | `caliconodestatuses/status` |  |
|  | `get, list, watch` | `projectcalico.org, crd.projectcalico.org` | `globalbgpconfigs, globalfelixconfigs` |  |
|  | `create, update` | `projectcalico.org, crd.projectcalico.org` | `clusterinformations, felixconfigurations, bgpconfigurations, ippools` |  |
|  | `create` | `projectcalico.org, crd.projectcalico.org` | `tiers` |  |
|  | `get, list, watch` | `(core)` | `nodes` |  |
|  | `get, list, create, update, delete` | `projectcalico.org, crd.projectcalico.org` | `blockaffinities, ipamblocks, ipamhandles, ipamconfigurations, ipamconfigs` |  |
|  | `watch` | `projectcalico.org, crd.projectcalico.org` | `blockaffinities` |  |
|  | `get, list, watch` | `kubevirt.io` | `virtualmachineinstancemigrations` |  |
| **[cluster]** `cluster:calico-tiered-policy-passthrough` | `create, update, patch, delete, deletecollection` | `projectcalico.org` | `networkpolicies, globalnetworkpolicies, stagednetworkpolicies, stagedglobalnetworkpolicies` |  |
| **[cluster]** `cluster:calico-typha` | `list, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `get` | `(core)` | `pods, nodes, namespaces` |  |
|  | `watch, list, get` | `(core)` | `endpoints, services` |  |
|  | `patch, update` | `(core)` | `nodes/status` |  |
|  | `watch, list` | `networking.k8s.io` | `networkpolicies` |  |
|  | `watch, list` | `policy.networking.k8s.io` | `clusternetworkpolicies, adminnetworkpolicies, baselineadminnetworkpolicies` |  |
|  | `watch, list` | `(core)` | `pods, namespaces, serviceaccounts` |  |
|  | `patch` | `(core)` | `pods/status` |  |
|  | `get, list, watch` | `projectcalico.org, crd.projectcalico.org` | `bgpconfigurations, bgppeers, bgpfilters, blockaffinities, caliconodestatuses, clusterinformations, felixconfigurations, globalnetworkpolicies, stagedglobalnetworkpolicies, networkpolicies, stagedkubernetesnetworkpolicies, stagednetworkpolicies, globalnetworksets, hostendpoints, hostqospolicies, ipamblocks, ippools, ipreservations, networksets, tiers` |  |
|  | `get, list, watch` | `projectcalico.org, crd.projectcalico.org` | `globalbgpconfigs, globalfelixconfigs` |  |
|  | `create, update` | `projectcalico.org, crd.projectcalico.org` | `clusterinformations, felixconfigurations, ippools` |  |
|  | `create` | `projectcalico.org, crd.projectcalico.org` | `tiers` |  |
|  | `get, list, watch` | `(core)` | `nodes` |  |
|  | `get, list, create, update, delete` | `projectcalico.org, crd.projectcalico.org` | `blockaffinities, ipamblocks, ipamhandles` |  |
|  | `get` | `projectcalico.org, crd.projectcalico.org` | `ipamconfigurations` |  |
|  | `watch` | `projectcalico.org, crd.projectcalico.org` | `blockaffinities` |  |
|  | `get, list, watch` | `kubevirt.io` | `virtualmachineinstancemigrations` |  |
| **[cluster]** `cluster:calico-webhooks` | `create` | `authorization.k8s.io` | `subjectaccessreviews` |  |
|  | `get` | `projectcalico.org` | `tiers` |  |
| **[cluster]** `cluster:cert-manager-cainjector` | `get, list, watch` | `cert-manager.io` | `certificates` |  |
|  | `get, list, watch` | `(core)` | `secrets` |  |
|  | `get, create, update, patch` | `(core)` | `events` |  |
|  | `get, list, watch, update, patch` | `admissionregistration.k8s.io` | `validatingwebhookconfigurations, mutatingwebhookconfigurations` |  |
|  | `get, list, watch, update, patch` | `apiregistration.k8s.io` | `apiservices` |  |
|  | `get, list, watch, update, patch` | `apiextensions.k8s.io` | `customresourcedefinitions` |  |
| **[cluster]** `cluster:cert-manager-controller-approve:cert-manager-io` | `approve` | `cert-manager.io` | `signers` | `issuers.cert-manager.io/*, clusterissuers.cert-manager.io/*` |
| **[cluster]** `cluster:cert-manager-controller-certificates` | `update, patch` | `cert-manager.io` | `certificates, certificates/status, certificaterequests, certificaterequests/status` |  |
|  | `get, list, watch` | `cert-manager.io` | `certificates, certificaterequests, clusterissuers, issuers` |  |
|  | `update` | `cert-manager.io` | `certificates/finalizers, certificaterequests/finalizers` |  |
|  | `create, delete, get, list, watch` | `acme.cert-manager.io` | `orders` |  |
|  | `get, list, watch, create, update, delete, patch` | `(core)` | `secrets` |  |
|  | `create, patch` | `(core)` | `events` |  |
| **[cluster]** `cluster:cert-manager-controller-certificatesigningrequests` | `get, list, watch, update` | `certificates.k8s.io` | `certificatesigningrequests` |  |
|  | `update, patch` | `certificates.k8s.io` | `certificatesigningrequests/status` |  |
|  | `sign` | `certificates.k8s.io` | `signers` | `issuers.cert-manager.io/*, clusterissuers.cert-manager.io/*` |
|  | `create` | `authorization.k8s.io` | `subjectaccessreviews` |  |
| **[cluster]** `cluster:cert-manager-controller-challenges` | `update, patch` | `acme.cert-manager.io` | `challenges, challenges/status` |  |
|  | `get, list, watch` | `acme.cert-manager.io` | `challenges` |  |
|  | `get, list, watch` | `cert-manager.io` | `issuers, clusterissuers` |  |
|  | `get, list, watch` | `(core)` | `secrets` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, list, watch, create, delete` | `(core)` | `pods, services` |  |
|  | `get, list, watch, create, delete, update` | `networking.k8s.io` | `ingresses` |  |
|  | `get, list, watch, create, delete, update` | `gateway.networking.k8s.io` | `httproutes` |  |
|  | `create` | `route.openshift.io` | `routes/custom-host` |  |
|  | `update` | `acme.cert-manager.io` | `challenges/finalizers` |  |
|  | `get, list, watch` | `(core)` | `secrets` |  |
| **[cluster]** `cluster:cert-manager-controller-clusterissuers` | `update, patch` | `cert-manager.io` | `clusterissuers, clusterissuers/status` |  |
|  | `get, list, watch` | `cert-manager.io` | `clusterissuers` |  |
|  | `get, list, watch, create, update, delete` | `(core)` | `secrets` |  |
|  | `create, patch` | `(core)` | `events` |  |
| **[cluster]** `cluster:cert-manager-controller-ingress-shim` | `create, update, delete` | `cert-manager.io` | `certificates, certificaterequests` |  |
|  | `get, list, watch` | `cert-manager.io` | `certificates, certificaterequests, issuers, clusterissuers` |  |
|  | `get, list, watch` | `networking.k8s.io` | `ingresses` |  |
|  | `update` | `networking.k8s.io` | `ingresses/finalizers` |  |
|  | `get, list, watch` | `gateway.networking.k8s.io` | `gateways, httproutes, listenersets` |  |
|  | `update` | `gateway.networking.k8s.io` | `gateways/finalizers, httproutes/finalizers, listenersets/finalizers` |  |
|  | `create, patch` | `(core)` | `events` |  |
| **[cluster]** `cluster:cert-manager-controller-issuers` | `update, patch` | `cert-manager.io` | `issuers, issuers/status` |  |
|  | `get, list, watch` | `cert-manager.io` | `issuers` |  |
|  | `get, list, watch, create, update, delete` | `(core)` | `secrets` |  |
|  | `create, patch` | `(core)` | `events` |  |
| **[cluster]** `cluster:cert-manager-controller-orders` | `update, patch` | `acme.cert-manager.io` | `orders, orders/status` |  |
|  | `get, list, watch` | `acme.cert-manager.io` | `orders, challenges` |  |
|  | `get, list, watch` | `cert-manager.io` | `clusterissuers, issuers` |  |
|  | `create, delete` | `acme.cert-manager.io` | `challenges` |  |
|  | `update` | `acme.cert-manager.io` | `orders/finalizers` |  |
|  | `update` | `cert-manager.io` | `clusterissuers/finalizers, issuers/finalizers` |  |
|  | `get, list, watch` | `(core)` | `secrets` |  |
|  | `create, patch` | `(core)` | `events` |  |
| **[cluster]** `cluster:cert-manager-webhook:subjectaccessreviews` | `create` | `authorization.k8s.io` | `subjectaccessreviews` |  |
| **[cluster]** `cluster:cnpg-manager` | `create, delete, get, list, patch, update, watch` | `(core)` | `configmaps, secrets, services` |  |
|  | `get, patch, update` | `(core)` | `configmaps/status, secrets/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, list, watch` | `(core)` | `nodes` |  |
|  | `create, delete, get, list, patch, watch` | `(core)` | `persistentvolumeclaims, pods, pods/exec` |  |
|  | `get` | `(core)` | `pods/status` |  |
|  | `create, get, list, patch, update, watch` | `(core)` | `serviceaccounts` |  |
|  | `get, patch` | `admissionregistration.k8s.io` | `mutatingwebhookconfigurations, validatingwebhookconfigurations` |  |
|  | `create, delete, get, list, patch, update, watch` | `apps` | `deployments` |  |
|  | `create, delete, get, list, patch, watch` | `batch` | `jobs` |  |
|  | `create, get, list, update, watch` | `coordination.k8s.io` | `leases` |  |
|  | `get, list, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `create, delete, get, list, patch, watch` | `monitoring.coreos.com` | `podmonitors` |  |
|  | `create, delete, get, list, patch, update, watch` | `policy` | `poddisruptionbudgets` |  |
|  | `create, delete, get, list, patch, update, watch` | `postgresql.cnpg.io` | `backups, clusters, databaseroles, databases, poolers, publications, scheduledbackups, subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status, databases/status, publications/status, scheduledbackups/status, subscriptions/status` |  |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusterimagecatalogs, imagecatalogs` |  |
|  | `update` | `postgresql.cnpg.io` | `clusters/finalizers, databaseroles/finalizers, poolers/finalizers` |  |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status, databaseroles/status, failoverquorums/status, poolers/status` |  |
|  | `create, delete, get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` |  |
|  | `create, get, list, patch, update, watch` | `rbac.authorization.k8s.io` | `rolebindings, roles` |  |
|  | `create, get, list, patch, watch` | `snapshot.storage.k8s.io` | `volumesnapshots` |  |
| **[cluster]** `cluster:construction-disk-stats` | `get` | `(core)` | `nodes/stats` | `k8s-w01, k8s-w02` |
| **[cluster]** `cluster:eg-gateway-helm-certgen:envoy-gateway-system` | `get, list, watch` | `admissionregistration.k8s.io` | `mutatingwebhookconfigurations` |  |
|  | `update, patch` | `admissionregistration.k8s.io` | `mutatingwebhookconfigurations` | `envoy-gateway-topology-injector.envoy-gateway-system` |
| **[cluster]** `cluster:eg-gateway-helm-envoy-gateway-role` | `get, list, watch` | `(core)` | `nodes, namespaces` |  |
|  | `get, list, patch, update, watch` | `gateway.networking.k8s.io` | `gatewayclasses` |  |
|  | `update` | `gateway.networking.k8s.io` | `gatewayclasses/status` |  |
|  | `get, list, watch` | `multicluster.x-k8s.io` | `serviceimports` |  |
|  | `get, list, watch` | `(core)` | `configmaps, secrets, services` |  |
|  | `get, list, watch` | `apps` | `deployments, daemonsets` |  |
|  | `get, list, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `get, list, watch` | `gateway.envoyproxy.io` | `envoyproxies, envoypatchpolicies, clienttrafficpolicies, backendtrafficpolicies, securitypolicies, envoyextensionpolicies, backends, httproutefilters` |  |
|  | `update` | `gateway.envoyproxy.io` | `envoypatchpolicies/status, clienttrafficpolicies/status, backendtrafficpolicies/status, securitypolicies/status, envoyextensionpolicies/status, backends/status` |  |
|  | `get, list, watch` | `gateway.networking.k8s.io` | `gateways, listenersets, grpcroutes, httproutes, referencegrants, tcproutes, tlsroutes, udproutes, backendtlspolicies` |  |
|  | `update` | `gateway.networking.k8s.io` | `gateways/status, listenersets/status, grpcroutes/status, httproutes/status, tcproutes/status, tlsroutes/status, udproutes/status, backendtlspolicies/status` |  |
|  | `get, list, patch, update, watch` | `(core)` | `pods, pods/binding` |  |
| **[cluster]** `cluster:hmlab-monitor-kube-prometh-operator` | `patch` | `monitoring.coreos.com` | `alertmanagers, alertmanagers/finalizers, prometheusagents, prometheusagents/finalizers, prometheuses, prometheuses/finalizers, thanosrulers, thanosrulers/finalizers` |  |
|  | `create, update, patch, delete` | `monitoring.coreos.com` | `alertmanagers/status, podmonitors/status, probes/status, prometheuses/status, prometheusagents/status, prometheusrules/status, scrapeconfigs/status, servicemonitors/status, thanosrulers/status` |  |
|  | `update` | `monitoring.coreos.com` | `alertmanagers/finalizers, prometheusagents/finalizers, prometheuses/finalizers, thanosrulers/finalizers` |  |
|  | `get, list, watch` | `monitoring.coreos.com` | `alertmanagers, alertmanagerconfigs, podmonitors, probes, prometheusagents, prometheuses, prometheusrules, servicemonitors, scrapeconfigs, thanosrulers` |  |
|  | `get, list, watch, create, update, patch, delete` | `apps` | `statefulsets` |  |
|  | `get, list, watch, create, update, delete` | `(core)` | `configmaps, secrets` |  |
|  | `list, delete` | `(core)` | `pods` |  |
|  | `get, create, update, delete` | `(core)` | `services, services/finalizers, endpoints` |  |
|  | `list, watch` | `(core)` | `nodes` |  |
|  | `get, list, watch` | `(core)` | `namespaces` |  |
|  | `patch, create` | `(core), events.k8s.io` | `events` |  |
|  | `get, list, watch` | `networking.k8s.io` | `ingresses` |  |
|  | `get` | `storage.k8s.io` | `storageclasses` |  |
|  | `get, create, list, watch, update, delete` | `discovery.k8s.io` | `endpointslices` |  |
| **[cluster]** `cluster:hmlab-monitor-kube-prometh-prometheus` | `get, list, watch` | `(core)` | `nodes, nodes/metrics, services, endpoints, pods` |  |
|  | `get, list, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `get, list, watch` | `networking.k8s.io` | `ingresses` |  |
|  | `get` | `` | `/metrics, /metrics/cadvisor` |  |
| **[cluster]** `cluster:hmlab-monitor-kube-state-metrics` | `list, watch` | `certificates.k8s.io` | `certificatesigningrequests` |  |
|  | `list, watch` | `(core)` | `configmaps` |  |
|  | `list, watch` | `batch` | `cronjobs` |  |
|  | `list, watch` | `apps` | `daemonsets` |  |
|  | `list, watch` | `apps` | `deployments` |  |
|  | `list, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `list, watch` | `autoscaling` | `horizontalpodautoscalers` |  |
|  | `list, watch` | `networking.k8s.io` | `ingresses` |  |
|  | `list, watch` | `batch` | `jobs` |  |
|  | `list, watch` | `coordination.k8s.io` | `leases` |  |
|  | `list, watch` | `(core)` | `limitranges` |  |
|  | `list, watch` | `admissionregistration.k8s.io` | `mutatingwebhookconfigurations` |  |
|  | `list, watch` | `(core)` | `namespaces` |  |
|  | `list, watch` | `networking.k8s.io` | `networkpolicies` |  |
|  | `list, watch` | `(core)` | `nodes` |  |
|  | `list, watch` | `(core)` | `persistentvolumeclaims` |  |
|  | `list, watch` | `(core)` | `persistentvolumes` |  |
|  | `list, watch` | `policy` | `poddisruptionbudgets` |  |
|  | `list, watch` | `(core)` | `pods` |  |
|  | `list, watch` | `apps` | `replicasets` |  |
|  | `list, watch` | `(core)` | `replicationcontrollers` |  |
|  | `list, watch` | `(core)` | `resourcequotas` |  |
|  | `list, watch` | `(core)` | `services` |  |
|  | `list, watch` | `apps` | `statefulsets` |  |
|  | `list, watch` | `storage.k8s.io` | `storageclasses` |  |
|  | `list, watch` | `admissionregistration.k8s.io` | `validatingwebhookconfigurations` |  |
|  | `list, watch` | `storage.k8s.io` | `volumeattachments` |  |
| **[cluster]** `cluster:hmlab-platform-platform-setup-infrastructure-reader` | `get, list` | `(core)` | `nodes, namespaces, pods, persistentvolumes, persistentvolumeclaims, events, services` |  |
|  | `get, list` | `apps` | `deployments, statefulsets, daemonsets` |  |
|  | `get, list` | `postgresql.cnpg.io` | `clusters, backups, scheduledbackups` |  |
|  | `get, list` | `barmancloud.cnpg.io` | `objectstores` |  |
|  | `get, list` | `gateway.networking.k8s.io` | `gateways, httproutes` |  |
|  | `get, list` | `cert-manager.io` | `certificates` |  |
|  | `get` | `` | `/version, /readyz` |  |
| **[cluster]** `cluster:hmlab-platform-platform-setup-storage-reader` | `list` | `storage.k8s.io` | `storageclasses` |  |
|  | `get, list` | `(core)` | `persistentvolumes` |  |
|  | `delete` | `(core)` | `persistentvolumes` |  |
|  | `create` | `(core)` | `persistentvolumes` |  |
| **[cluster]** `cluster:metallb-system:controller` | `get, list, watch` | `(core)` | `services, namespaces` |  |
|  | `list` | `(core)` | `nodes` |  |
|  | `update` | `(core)` | `services/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `use` | `policy` | `podsecuritypolicies` | `controller` |
|  | `create, delete, get, list, patch, update, watch` | `admissionregistration.k8s.io` | `validatingwebhookconfigurations` | `metallb-webhook-configuration` |
|  | `list, watch` | `admissionregistration.k8s.io` | `validatingwebhookconfigurations` |  |
|  | `create, delete, get, list, patch, update, watch` | `apiextensions.k8s.io` | `customresourcedefinitions` | `bfdprofiles.metallb.io, bgpadvertisements.metallb.io, bgppeers.metallb.io, ipaddresspools.metallb.io, l2advertisements.metallb.io, communities.metallb.io, configurationstates.metallb.io` |
|  | `list, watch` | `apiextensions.k8s.io` | `customresourcedefinitions` |  |
|  | `create, delete, get, list, patch, update, watch` | `metallb.io` | `configurationstates` |  |
|  | `get, patch, update` | `metallb.io` | `configurationstates/status` |  |
| **[cluster]** `cluster:metallb-system:speaker` | `*` | `metallb.io` | `servicel2statuses, servicel2statuses/status, configurationstates, configurationstates/status` |  |
|  | `get, list, watch` | `(core)` | `services, endpoints, nodes, namespaces` |  |
|  | `get, list, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `use` | `policy` | `podsecuritypolicies` | `speaker` |
| **[cluster]** `cluster:plugin-barman-cloud` | `create, delete, get, list, watch` | `(core)` | `secrets` |  |
|  | `create, delete, get, list, patch, update, watch` | `barmancloud.cnpg.io` | `objectstores` |  |
|  | `update` | `barmancloud.cnpg.io` | `objectstores/finalizers` |  |
|  | `get, patch, update` | `barmancloud.cnpg.io` | `objectstores/status` |  |
|  | `get, list, watch` | `postgresql.cnpg.io` | `backups` |  |
|  | `update` | `postgresql.cnpg.io` | `clusters/finalizers` |  |
|  | `create, get, list, patch, update, watch` | `rbac.authorization.k8s.io` | `rolebindings, roles` |  |
| **[cluster]** `cluster:system:basic-user` | `create` | `authorization.k8s.io` | `selfsubjectaccessreviews, selfsubjectrulesreviews` |  |
|  | `create` | `authentication.k8s.io` | `selfsubjectreviews` |  |
| **[cluster]** `cluster:system:cluster-trust-bundle-discovery` | `get, list, watch` | `certificates.k8s.io` | `clustertrustbundles` |  |
| **[cluster]** `cluster:system:controller:attachdetach-controller` | `list, watch` | `(core)` | `persistentvolumeclaims, persistentvolumes` |  |
|  | `get, list, watch` | `(core)` | `nodes` |  |
|  | `patch, update` | `(core)` | `nodes/status` |  |
|  | `list, watch` | `(core)` | `pods` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
|  | `create, delete, get, list, watch` | `storage.k8s.io` | `volumeattachments` |  |
|  | `get, list, watch` | `storage.k8s.io` | `csidrivers` |  |
|  | `get, list, watch` | `storage.k8s.io` | `csinodes` |  |
| **[cluster]** `cluster:system:controller:certificate-controller` | `delete, get, list, watch` | `certificates.k8s.io` | `certificatesigningrequests` |  |
|  | `update` | `certificates.k8s.io` | `certificatesigningrequests/approval, certificatesigningrequests/status` |  |
|  | `approve` | `certificates.k8s.io` | `signers` | `kubernetes.io/kube-apiserver-client-kubelet` |
|  | `sign` | `certificates.k8s.io` | `signers` | `kubernetes.io/kube-apiserver-client, kubernetes.io/kube-apiserver-client-kubelet, kubernetes.io/kubelet-serving, kubernetes.io/legacy-unknown` |
|  | `create` | `authorization.k8s.io` | `subjectaccessreviews` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:clusterrole-aggregation-controller` | `escalate, get, list, patch, update, watch` | `rbac.authorization.k8s.io` | `clusterroles` |  |
| **[cluster]** `cluster:system:controller:cronjob-controller` | `get, list, update, watch` | `batch` | `cronjobs` |  |
|  | `create, delete, get, list, patch, update, watch` | `batch` | `jobs` |  |
|  | `update` | `batch` | `cronjobs/status` |  |
|  | `update` | `batch` | `cronjobs/finalizers` |  |
|  | `delete, list, watch` | `(core)` | `pods` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:daemon-set-controller` | `get, list, watch` | `apps, extensions` | `daemonsets` |  |
|  | `update` | `apps, extensions` | `daemonsets/status` |  |
|  | `update` | `apps, extensions` | `daemonsets/finalizers` |  |
|  | `list, watch` | `(core)` | `nodes` |  |
|  | `create, delete, list, patch, watch` | `(core)` | `pods` |  |
|  | `create` | `(core)` | `pods/binding` |  |
|  | `create, delete, get, list, patch, update, watch` | `apps` | `controllerrevisions` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:deployment-controller` | `get, list, update, watch` | `apps, extensions` | `deployments` |  |
|  | `update` | `apps, extensions` | `deployments/status` |  |
|  | `update` | `apps, extensions` | `deployments/finalizers` |  |
|  | `create, delete, get, list, patch, update, watch` | `apps, extensions` | `replicasets` |  |
|  | `get, list, update, watch` | `(core)` | `pods` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:device-taint-eviction-controller` | `delete, get, list, watch` | `(core)` | `pods` |  |
|  | `patch, update` | `(core)` | `pods/status` |  |
|  | `get, list, watch` | `resource.k8s.io` | `resourceclaims` |  |
|  | `get, list, watch` | `resource.k8s.io` | `resourceslices` |  |
|  | `get, list, watch` | `resource.k8s.io` | `deviceclasses` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
|  | `patch, update` | `resource.k8s.io` | `devicetaintrules/status` |  |
|  | `get, list, watch` | `resource.k8s.io` | `devicetaintrules` |  |
| **[cluster]** `cluster:system:controller:disruption-controller` | `get, list, watch` | `apps, extensions` | `deployments` |  |
|  | `get, list, watch` | `apps, extensions` | `replicasets` |  |
|  | `get, list, watch` | `(core)` | `replicationcontrollers` |  |
|  | `get, list, watch` | `policy` | `poddisruptionbudgets` |  |
|  | `get, list, watch` | `apps` | `statefulsets` |  |
|  | `update` | `policy` | `poddisruptionbudgets/status` |  |
|  | `patch, update` | `(core)` | `pods/status` |  |
|  | `get` | `*` | `*/scale` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:endpoint-controller` | `get, list, watch` | `(core)` | `pods, services` |  |
|  | `create, delete, get, list, update, watch` | `(core)` | `endpoints` |  |
|  | `create` | `(core)` | `endpoints/restricted` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:endpointslice-controller` | `get, list, watch` | `(core)` | `nodes, pods, services` |  |
|  | `update` | `(core)` | `services/finalizers` |  |
|  | `create, delete, get, list, update, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:endpointslicemirroring-controller` | `get, list, watch` | `(core)` | `endpoints, services` |  |
|  | `update` | `(core)` | `services/finalizers` |  |
|  | `update` | `(core)` | `endpoints/finalizers` |  |
|  | `create, delete, get, list, update, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:ephemeral-volume-controller` | `get, list, watch` | `(core)` | `pods` |  |
|  | `update` | `(core)` | `pods/finalizers` |  |
|  | `create, get, list, watch` | `(core)` | `persistentvolumeclaims` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:expand-controller` | `get, list, patch, update, watch` | `(core)` | `persistentvolumes` |  |
|  | `patch, update` | `(core)` | `persistentvolumeclaims/status` |  |
|  | `get, list, watch` | `(core)` | `persistentvolumeclaims` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:generic-garbage-collector` | `delete, get, list, patch, update, watch` | `*` | `*` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:horizontal-pod-autoscaler` | `get, list, watch` | `autoscaling` | `horizontalpodautoscalers` |  |
|  | `update` | `autoscaling` | `horizontalpodautoscalers/status` |  |
|  | `get, update` | `*` | `*/scale` |  |
|  | `list, watch` | `(core)` | `pods` |  |
|  | `list, watch` | `metrics.k8s.io` | `pods` |  |
|  | `get, list, watch` | `custom.metrics.k8s.io` | `*` |  |
|  | `get, list, watch` | `external.metrics.k8s.io` | `*` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:job-controller` | `get, list, patch, update, watch` | `batch` | `jobs` |  |
|  | `update` | `batch` | `jobs/status` |  |
|  | `update` | `batch` | `jobs/finalizers` |  |
|  | `create, delete, list, patch, watch` | `(core)` | `pods` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:kube-apiserver-serving-clustertrustbundle-publisher` | `attest` | `certificates.k8s.io` | `signers` | `kubernetes.io/kube-apiserver-serving` |
|  | `create, delete, list, update, watch` | `certificates.k8s.io` | `clustertrustbundles` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:legacy-service-account-token-cleaner` | `get` | `(core)` | `configmaps` | `kube-apiserver-legacy-service-account-token-tracking` |
|  | `delete, patch` | `(core)` | `secrets` |  |
| **[cluster]** `cluster:system:controller:namespace-controller` | `delete, get, list, watch` | `(core)` | `namespaces` |  |
|  | `update` | `(core)` | `namespaces/finalize, namespaces/status` |  |
|  | `delete, deletecollection, get, list, watch` | `*` | `*` |  |
| **[cluster]** `cluster:system:controller:node-controller` | `delete, get, list, patch, update, watch` | `(core)` | `nodes` |  |
|  | `patch, update` | `(core)` | `nodes/status` |  |
|  | `patch, update` | `(core)` | `pods/status` |  |
|  | `delete, get, list, watch` | `(core)` | `pods` |  |
|  | `get, list, watch` | `coordination.k8s.io` | `leases` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:persistent-volume-binder` | `create, delete, get, list, update, watch` | `(core)` | `persistentvolumes` |  |
|  | `update` | `(core)` | `persistentvolumes/status` |  |
|  | `get, list, update, watch` | `(core)` | `persistentvolumeclaims` |  |
|  | `update` | `(core)` | `persistentvolumeclaims/status` |  |
|  | `create, delete, get, list, watch` | `(core)` | `pods` |  |
|  | `get, list, watch` | `storage.k8s.io` | `storageclasses` |  |
|  | `list, watch` | `(core)` | `nodes` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
|  | `watch` | `(core)` | `events` |  |
| **[cluster]** `cluster:system:controller:pod-garbage-collector` | `delete, list, watch` | `(core)` | `pods` |  |
|  | `get, list, watch` | `(core)` | `nodes` |  |
|  | `patch` | `(core)` | `pods/status` |  |
| **[cluster]** `cluster:system:controller:podcertificaterequestcleaner` | `delete, get, list, watch` | `certificates.k8s.io` | `podcertificaterequests` |  |
| **[cluster]** `cluster:system:controller:pv-protection-controller` | `get, list, update, watch` | `(core)` | `persistentvolumes` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:pvc-protection-controller` | `get, list, update, watch` | `(core)` | `persistentvolumeclaims` |  |
|  | `update` | `(core)` | `persistentvolumeclaims/status` |  |
|  | `get, list, watch` | `(core)` | `pods` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:replicaset-controller` | `get, list, update, watch` | `apps, extensions` | `replicasets` |  |
|  | `update` | `apps, extensions` | `replicasets/status` |  |
|  | `update` | `apps, extensions` | `replicasets/finalizers` |  |
|  | `create, delete, list, patch, watch` | `(core)` | `pods` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:replication-controller` | `get, list, update, watch` | `(core)` | `replicationcontrollers` |  |
|  | `update` | `(core)` | `replicationcontrollers/status` |  |
|  | `update` | `(core)` | `replicationcontrollers/finalizers` |  |
|  | `create, delete, list, patch, watch` | `(core)` | `pods` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:resource-claim-controller` | `get, list, watch` | `(core)` | `pods` |  |
|  | `update` | `(core)` | `pods/finalizers` |  |
|  | `create, delete, get, list, watch` | `resource.k8s.io` | `resourceclaims` |  |
|  | `patch, update` | `resource.k8s.io` | `resourceclaims, resourceclaims/status` |  |
|  | `patch, update` | `(core)` | `pods/status` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
|  | `patch, update` | `resource.k8s.io` | `resourceclaims/binding` |  |
| **[cluster]** `cluster:system:controller:resourcequota-controller` | `list, watch` | `*` | `*` |  |
|  | `update` | `(core)` | `resourcequotas/status` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:root-ca-cert-publisher` | `create, update` | `(core)` | `configmaps` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:service-account-controller` | `create` | `(core)` | `serviceaccounts` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:service-cidrs-controller` | `get, list, patch, update, watch` | `networking.k8s.io` | `servicecidrs` |  |
|  | `patch, update` | `networking.k8s.io` | `servicecidrs/finalizers` |  |
|  | `patch, update` | `networking.k8s.io` | `servicecidrs/status` |  |
|  | `get, list, watch` | `networking.k8s.io` | `ipaddresses` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:statefulset-controller` | `list, watch` | `(core)` | `pods` |  |
|  | `get, list, watch` | `apps` | `statefulsets` |  |
|  | `update` | `apps` | `statefulsets/status` |  |
|  | `update` | `apps` | `statefulsets/finalizers` |  |
|  | `create, delete, get, patch, update` | `(core)` | `pods` |  |
|  | `create, delete, get, list, patch, update, watch` | `apps` | `controllerrevisions` |  |
|  | `create, get, list, watch` | `(core)` | `persistentvolumeclaims` |  |
|  | `delete, update` | `(core)` | `persistentvolumeclaims` |  |
|  | `update` | `(core)` | `pods/finalizers` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:storage-version-migrator-controller` | `list, patch` | `*` | `*` |  |
|  | `get` | `apiextensions.k8s.io` | `customresourcedefinitions` |  |
|  | `patch` | `apiextensions.k8s.io` | `customresourcedefinitions/status` |  |
|  | `update` | `storagemigration.k8s.io` | `storageversionmigrations/status` |  |
| **[cluster]** `cluster:system:controller:ttl-after-finished-controller` | `delete, get, list, watch` | `batch` | `jobs` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:ttl-controller` | `list, patch, update, watch` | `(core)` | `nodes` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:validatingadmissionpolicy-status-controller` | `get, list, watch` | `admissionregistration.k8s.io` | `validatingadmissionpolicies` |  |
|  | `get, patch, update` | `admissionregistration.k8s.io` | `validatingadmissionpolicies/status` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:controller:volumeattributesclass-protection-controller` | `get, list, watch` | `(core)` | `persistentvolumeclaims` |  |
|  | `get, list, watch` | `(core)` | `persistentvolumes` |  |
|  | `get, list, update, watch` | `storage.k8s.io` | `volumeattributesclasses` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `cluster:system:coredns` | `list, watch` | `(core)` | `endpoints, services, pods, namespaces` |  |
|  | `list, watch` | `discovery.k8s.io` | `endpointslices` |  |
| **[cluster]** `cluster:system:discovery` | `get` | `` | `/api, /api/*, /apis, /apis/*, /healthz, /livez, /openapi, /openapi/*, /readyz, /version, /version/` |  |
| **[cluster]** `cluster:system:node-proxier` | `list, watch` | `(core)` | `endpoints, services` |  |
|  | `get, list, watch` | `(core)` | `nodes` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
|  | `list, watch` | `networking.k8s.io` | `servicecidrs` |  |
|  | `list, watch` | `discovery.k8s.io` | `endpointslices` |  |
| **[cluster]** `cluster:system:public-info-viewer` | `get` | `` | `/healthz, /livez, /readyz, /version, /version/` |  |
| **[cluster]** `cluster:system:service-account-issuer-discovery` | `get` | `` | `/.well-known/openid-configuration, /.well-known/openid-configuration/, /openid/v1/jwks, /openid/v1/jwks/` |  |
| **[cluster]** `cluster:tigera-operator` | `get, list, watch, create` | `apiextensions.k8s.io` | `customresourcedefinitions` |  |
|  | `update` | `apiextensions.k8s.io` | `customresourcedefinitions` | `bgpconfigurations.crd.projectcalico.org, bgpfilters.crd.projectcalico.org, bgppeers.crd.projectcalico.org, blockaffinities.crd.projectcalico.org, caliconodestatuses.crd.projectcalico.org, clusterinformations.crd.projectcalico.org, felixconfigurations.crd.projectcalico.org, globalnetworkpolicies.crd.projectcalico.org, stagedglobalnetworkpolicies.crd.projectcalico.org, globalnetworksets.crd.projectcalico.org, hostendpoints.crd.projectcalico.org, ipamblocks.crd.projectcalico.org, ipamconfigs.crd.projectcalico.org, ipamhandles.crd.projectcalico.org, ippools.crd.projectcalico.org, ipreservations.crd.projectcalico.org, kubecontrollersconfigurations.crd.projectcalico.org, networkpolicies.crd.projectcalico.org, stagednetworkpolicies.crd.projectcalico.org, stagedkubernetesnetworkpolicies.crd.projectcalico.org, networksets.crd.projectcalico.org, tiers.crd.projectcalico.org` |
|  | `update` | `apiextensions.k8s.io` | `customresourcedefinitions` | `bgpconfigurations.projectcalico.org, bgpfilters.projectcalico.org, bgppeers.projectcalico.org, blockaffinities.projectcalico.org, caliconodestatuses.projectcalico.org, clusterinformations.projectcalico.org, felixconfigurations.projectcalico.org, globalnetworkpolicies.projectcalico.org, stagedglobalnetworkpolicies.projectcalico.org, globalnetworksets.projectcalico.org, hostendpoints.projectcalico.org, ipamblocks.projectcalico.org, ipamconfigurations.projectcalico.org, ipamhandles.projectcalico.org, ippools.projectcalico.org, ipreservations.projectcalico.org, kubecontrollersconfigurations.projectcalico.org, networkpolicies.projectcalico.org, stagednetworkpolicies.projectcalico.org, stagedkubernetesnetworkpolicies.projectcalico.org, networksets.projectcalico.org, tiers.projectcalico.org` |
|  | `update` | `apiextensions.k8s.io` | `customresourcedefinitions` | `apiservers.operator.tigera.io, gatewayapis.operator.tigera.io, imagesets.operator.tigera.io, installations.operator.tigera.io, tigerastatuses.operator.tigera.io, whiskers.operator.tigera.io, goldmanes.operator.tigera.io, managementclusterconnections.operator.tigera.io, istios.operator.tigera.io` |
|  | `update, delete` | `apiextensions.k8s.io` | `customresourcedefinitions` | `clusternetworkpolicies.policy.networking.k8s.io` |
|  | `create, get, list, update, delete, watch` | `(core)` | `namespaces, pods, podtemplates, services, endpoints, events, configmaps, serviceaccounts` |  |
|  | `list, get, watch` | `(core)` | `resourcequotas, secrets` |  |
|  | `create, get, list, update, delete, watch` | `(core)` | `resourcequotas` | `calico-critical-pods, tigera-critical-pods` |
|  | `get, patch, list, watch` | `(core)` | `nodes` |  |
|  | `create` | `authentication.k8s.io` | `tokenreviews` |  |
|  | `create, get, list, update, delete, watch, bind, escalate` | `rbac.authorization.k8s.io` | `clusterroles, clusterrolebindings, rolebindings, roles` |  |
|  | `create, get, list, patch, update, delete, watch` | `apps` | `deployments, daemonsets, statefulsets` |  |
|  | `get, list, watch` | `apps` | `replicasets, controllerrevisions` |  |
|  | `update` | `apps` | `deployments/finalizers` | `tigera-operator` |
|  | `get, list, update, patch, watch` | `operator.tigera.io` | `apiservers, apiservers/finalizers, apiservers/status, gatewayapis, gatewayapis/finalizers, goldmanes, goldmanes/finalizers, goldmanes/status, imagesets, installations, installations/finalizers, installations/status, managementclusterconnections, managementclusterconnections/finalizers, managementclusterconnections/status, tigerastatuses, tigerastatuses/status, tigerastatuses/finalizers, whiskers, whiskers/finalizers, whiskers/status, istios, istios/finalizers, istios/status` |  |
|  | `create, delete` | `operator.tigera.io` | `tigerastatuses` |  |
|  | `delete` | `operator.tigera.io` | `installations, apiservers, whiskers, goldmanes` |  |
|  | `create, update, delete, get, list, watch` | `networking.k8s.io` | `networkpolicies` |  |
|  | `create, patch, list, get, watch` | `crd.projectcalico.org, projectcalico.org` | `felixconfigurations, bgpconfigurations, ippools` |  |
|  | `get, list, watch` | `crd.projectcalico.org, projectcalico.org` | `kubecontrollersconfigurations, bgpconfigurations, clusterinformations` |  |
|  | `create, update, delete, patch, get, list, watch` | `projectcalico.org` | `ippools` |  |
|  | `get, list, watch` | `projectcalico.org` | `ipamconfigurations, clusterinformations` |  |
|  | `create, get, list, update, delete, watch` | `scheduling.k8s.io` | `priorityclasses` |  |
|  | `create, get, list, update, delete, watch` | `policy` | `poddisruptionbudgets` |  |
|  | `get, list, watch, create, update, delete` | `apiregistration.k8s.io` | `apiservices` |  |
|  | `get, list, watch` | `discovery.k8s.io` | `endpointslices` |  |
|  | `create, delete, get, list, watch` | `admissionregistration.k8s.io` | `validatingwebhookconfigurations, mutatingwebhookconfigurations` |  |
|  | `update, delete` | `admissionregistration.k8s.io` | `mutatingwebhookconfigurations` | `envoy-gateway-topology-injector.calico-system, envoy-gateway-topology-injector.tigera-gateway` |
|  | `update` | `admissionregistration.k8s.io` | `validatingwebhookconfigurations` | `istiod-default-validator, istio-validator-calico-system` |
|  | `create, get, list, update, delete, watch` | `coordination.k8s.io` | `leases` |  |
|  | `list, watch, update, get, create, delete` | `storage.k8s.io` | `csidrivers` |  |
|  | `list, watch` | `certificates.k8s.io` | `certificatesigningrequests` |  |
|  | `create, update, delete, get, list, watch` | `admissionregistration.k8s.io` | `validatingwebhookconfigurations` |  |
|  | `create, update, delete, get, list, watch` | `admissionregistration.k8s.io` | `mutatingadmissionpolicies, mutatingadmissionpolicybindings` |  |
|  | `create, update, delete, get, list, watch` | `admissionregistration.k8s.io` | `validatingadmissionpolicies, validatingadmissionpolicybindings` |  |
|  | `use` | `policy` | `podsecuritypolicies` | `tigera-operator` |
|  | `get, list, watch, create, update, delete` | `policy` | `podsecuritypolicies` |  |
|  | `get, list, watch, create, update, patch, delete` | `projectcalico.org` | `networkpolicies, globalnetworkpolicies, networksets` |  |
|  | `list, watch, get, create, update, delete` | `projectcalico.org` | `tier.networkpolicies, tier.globalnetworkpolicies` | `calico-system.*` |
|  | `list, watch, get` | `projectcalico.org` | `tier.networkpolicies, tier.globalnetworkpolicies` |  |
|  | `get, delete, update` | `projectcalico.org` | `tiers` | `calico-system` |
|  | `get, create, list, watch` | `projectcalico.org` | `tiers` |  |
|  | `update` | `apiextensions.k8s.io` | `customresourcedefinitions` | `backendlbpolicies.gateway.networking.k8s.io, backendtlspolicies.gateway.networking.k8s.io, gatewayclasses.gateway.networking.k8s.io, gateways.gateway.networking.k8s.io, grpcroutes.gateway.networking.k8s.io, httproutes.gateway.networking.k8s.io, referencegrants.gateway.networking.k8s.io, tcproutes.gateway.networking.k8s.io, tlsroutes.gateway.networking.k8s.io, udproutes.gateway.networking.k8s.io, xbackendtrafficpolicies.gateway.networking.x-k8s.io, listenersets.gateway.networking.k8s.io, xmeshes.gateway.networking.x-k8s.io, xbackends.gateway.networking.x-k8s.io, backends.gateway.envoyproxy.io, backendtrafficpolicies.gateway.envoyproxy.io, clienttrafficpolicies.gateway.envoyproxy.io, envoyextensionpolicies.gateway.envoyproxy.io, envoypatchpolicies.gateway.envoyproxy.io, envoyproxies.gateway.envoyproxy.io, httproutefilters.gateway.envoyproxy.io, securitypolicies.gateway.envoyproxy.io` |
|  | `create, update, delete, list, get, watch` | `gateway.networking.k8s.io` | `gatewayclasses` |  |
|  | `create, update, delete, list, get, watch` | `gateway.envoyproxy.io` | `envoyproxies` |  |
|  | `create, get, list, watch` | `batch` | `jobs` |  |
|  | `update` | `batch` | `jobs` | `tigera-gateway-api-gateway-helm-certgen` |
|  | `list, get, watch` | `gateway.networking.k8s.io` | `gateways` |  |
|  | `get, list, watch` | `kubevirt.io` | `virtualmachineinstancemigrations` |  |
|  | `create, get, list, watch` | `autoscaling` | `horizontalpodautoscalers` |  |
|  | `update` | `autoscaling` | `horizontalpodautoscalers` | `istiod` |
|  | `get, list, watch` | `migration.projectcalico.org` | `datastoremigrations` |  |
| **[cluster]** `cluster:tigera-operator-secrets` | `create, update, delete` | `(core)` | `secrets` |  |
| **[cluster]** `cnpg-system:barman-plugin-leader-election-role` | `get, list, watch, create, update, patch, delete` | `(core)` | `configmaps` |  |
|  | `get, list, watch, create, update, patch, delete` | `coordination.k8s.io` | `leases` |  |
|  | `create, patch` | `(core)` | `events` |  |
| **[cluster]** `envoy-gateway-system:eg-gateway-helm-certgen` | `get, create, update` | `(core)` | `secrets` |  |
| **[cluster]** `envoy-gateway-system:eg-gateway-helm-infra-manager` | `create, get, list, delete, deletecollection, patch, watch` | `(core)` | `serviceaccounts, services, configmaps` |  |
|  | `create, get, list, delete, deletecollection, patch, watch` | `apps` | `deployments, daemonsets` |  |
|  | `create, get, list, delete, deletecollection, patch, watch` | `autoscaling, policy` | `horizontalpodautoscalers, poddisruptionbudgets` |  |
|  | `list, get, watch` | `certificates.k8s.io` | `clustertrustbundles` |  |
| **[cluster]** `envoy-gateway-system:eg-gateway-helm-leader-election-role` | `get, list, watch, create, update, patch, delete` | `(core)` | `configmaps` |  |
|  | `get, list, watch, create, update, patch, delete` | `coordination.k8s.io` | `leases` |  |
|  | `create, patch` | `(core)` | `events` |  |
| **[cluster]** `hmlab-failover-pilot:odoo-pilot-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, odoo-pilot-db` |
|  | `get, watch` | `(core)` | `secrets` | `odoo-pilot-db-app, odoo-pilot-db-ca, odoo-pilot-db-replication, odoo-pilot-db-server, odoo-pilot-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `odoo-pilot-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `odoo-pilot-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `odoo-pilot-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `odoo-pilot-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `odoo-pilot-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-monitoring:hmlab-grafana-configmaps` | `get, list, watch` | `(core)` | `configmaps` |  |
| **[cluster]** `hmlab-odoov20-restore:odoov20-first-restore` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, odoov20-first-restore` |
|  | `get, watch` | `(core)` | `secrets` | `odoov20-first-restore-ca, odoov20-first-restore-replication, odoov20-first-restore-server, odoov20-first-restore-superuser, restore-odoo-auth` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `odoov20-first-restore` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `odoov20-first-restore` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `odoov20-first-restore` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `odoov20-first-restore` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `odoov20-first-restore` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-odoov20-restore:odoov20-first-restore-barman-cloud` | `get, watch, list` | `barmancloud.cnpg.io` | `objectstores` | `hmlab-rustfs` |
|  | `update` | `barmancloud.cnpg.io` | `objectstores/status` | `hmlab-rustfs` |
|  | `get, watch, list` | `(core)` | `secrets` | `hmlab-rustfs` |
| **[cluster]** `hmlab-platform:platform-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, platform-db` |
|  | `get, watch` | `(core)` | `secrets` | `platform-catalog-app, platform-db-app, platform-db-ca, platform-db-replication, platform-db-server, platform-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `platform-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `platform-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `platform-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `platform-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `platform-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-platform:platform-db-barman-cloud` | `get, watch, list` | `barmancloud.cnpg.io` | `objectstores` | `hmlab-rustfs` |
|  | `update` | `barmancloud.cnpg.io` | `objectstores/status` | `hmlab-rustfs` |
|  | `get, watch, list` | `(core)` | `secrets` | `hmlab-rustfs` |
| **[cluster]** `hmlab-platform:platform-setup` | `create` | `postgresql.cnpg.io` | `clusters` |  |
|  | `get` | `postgresql.cnpg.io` | `clusters` | `platform-db` |
|  | `create` | `(core)` | `configmaps` |  |
|  | `get, update` | `(core)` | `configmaps` | `platform-setup-project` |
| **[cluster]** `hmlab-projects:construction-disk-pods` | `list` | `(core)` | `pods` |  |
| **[cluster]** `hmlab-projects:construction-saas-kit-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, construction-saas-kit-db, project-odoo-storage-metrics` |
|  | `get, watch` | `(core)` | `secrets` | `construction-saas-kit-db-app, construction-saas-kit-db-ca, construction-saas-kit-db-replication, construction-saas-kit-db-server, construction-saas-kit-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `construction-saas-kit-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `construction-saas-kit-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `construction-saas-kit-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `construction-saas-kit-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `construction-saas-kit-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:construction-saas-kit-stg-62c6021d77cd-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, construction-saas-kit-stg-62c6021d77cd-db, project-odoo-storage-metrics` |
|  | `get, watch` | `(core)` | `secrets` | `construction-saas-kit-stg-62c6021d77cd-db-app, construction-saas-kit-stg-62c6021d77cd-db-ca, construction-saas-kit-stg-62c6021d77cd-db-replication, construction-saas-kit-stg-62c6021d77cd-db-server, construction-saas-kit-stg-62c6021d77cd-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `construction-saas-kit-stg-62c6021d77cd-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `construction-saas-kit-stg-62c6021d77cd-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `construction-saas-kit-stg-62c6021d77cd-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `construction-saas-kit-stg-62c6021d77cd-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `construction-saas-kit-stg-62c6021d77cd-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:hmlab-ee20-verify-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, hmlab-ee20-verify-db, project-odoo-storage-metrics` |
|  | `get, watch` | `(core)` | `secrets` | `hmlab-ee20-verify-db-app, hmlab-ee20-verify-db-ca, hmlab-ee20-verify-db-replication, hmlab-ee20-verify-db-server, hmlab-ee20-verify-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `hmlab-ee20-verify-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `hmlab-ee20-verify-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `hmlab-ee20-verify-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `hmlab-ee20-verify-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `hmlab-ee20-verify-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:hmlab-ee20-verify-stg-ae045e64479e-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, hmlab-ee20-verify-stg-ae045e64479e-db, project-odoo-storage-metrics` |
|  | `get, watch` | `(core)` | `secrets` | `hmlab-ee20-verify-stg-ae045e64479e-db-app, hmlab-ee20-verify-stg-ae045e64479e-db-ca, hmlab-ee20-verify-stg-ae045e64479e-db-replication, hmlab-ee20-verify-stg-ae045e64479e-db-server, hmlab-ee20-verify-stg-ae045e64479e-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `hmlab-ee20-verify-stg-ae045e64479e-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `hmlab-ee20-verify-stg-ae045e64479e-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `hmlab-ee20-verify-stg-ae045e64479e-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `hmlab-ee20-verify-stg-ae045e64479e-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `hmlab-ee20-verify-stg-ae045e64479e-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:hmlab-ee20-verify-stg-ec12e1cc1a2e-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, hmlab-ee20-verify-stg-ec12e1cc1a2e-db, project-odoo-storage-metrics` |
|  | `get, watch` | `(core)` | `secrets` | `hmlab-ee20-verify-stg-ec12e1cc1a2e-db-app, hmlab-ee20-verify-stg-ec12e1cc1a2e-db-ca, hmlab-ee20-verify-stg-ec12e1cc1a2e-db-replication, hmlab-ee20-verify-stg-ec12e1cc1a2e-db-server, hmlab-ee20-verify-stg-ec12e1cc1a2e-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `hmlab-ee20-verify-stg-ec12e1cc1a2e-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `hmlab-ee20-verify-stg-ec12e1cc1a2e-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `hmlab-ee20-verify-stg-ec12e1cc1a2e-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `hmlab-ee20-verify-stg-ec12e1cc1a2e-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `hmlab-ee20-verify-stg-ec12e1cc1a2e-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:odoo-event-reader` | `get, list, watch` | `(core)` | `pods` |  |
|  | `get` | `(core)` | `pods/log` |  |
| **[cluster]** `hmlab-projects:platform-setup-projects` | `get, list, create, patch, delete` | `(core)` | `configmaps` |  |
|  | `get, create, delete` | `(core)` | `secrets, services` |  |
|  | `get, create, patch, delete` | `apps` | `deployments` |  |
|  | `get, list, create, patch, delete` | `postgresql.cnpg.io` | `clusters` |  |
|  | `get, list, create, patch, delete` | `gateway.networking.k8s.io` | `httproutes` |  |
|  | `get, list, create, patch, delete` | `gateway.envoyproxy.io` | `backendtrafficpolicies, envoyextensionpolicies` |  |
|  | `get, create, delete` | `networking.k8s.io` | `networkpolicies` |  |
|  | `list, delete` | `(core)` | `pods` |  |
|  | `get` | `(core)` | `pods/log` |  |
|  | `get, list, create, delete` | `(core)` | `persistentvolumeclaims` |  |
|  | `get, create` | `(core)` | `pods/exec` |  |
|  | `get, list, create, delete` | `batch` | `jobs` |  |
|  | `get, list, create, patch, delete` | `batch` | `cronjobs` |  |
| **[cluster]** `hmlab-projects:saas-1d76ed31cc8e4879a5a39fc95-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, project-odoo-storage-metrics, saas-1d76ed31cc8e4879a5a39fc95-db` |
|  | `get, watch` | `(core)` | `secrets` | `saas-1d76ed31cc8e4879a5a39fc95-db-app, saas-1d76ed31cc8e4879a5a39fc95-db-ca, saas-1d76ed31cc8e4879a5a39fc95-db-replication, saas-1d76ed31cc8e4879a5a39fc95-db-server, saas-1d76ed31cc8e4879a5a39fc95-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `saas-1d76ed31cc8e4879a5a39fc95-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `saas-1d76ed31cc8e4879a5a39fc95-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `saas-1d76ed31cc8e4879a5a39fc95-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `saas-1d76ed31cc8e4879a5a39fc95-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `saas-1d76ed31cc8e4879a5a39fc95-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:saas-44c960b73219490ba96d4cd16-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, project-odoo-storage-metrics, saas-44c960b73219490ba96d4cd16-db` |
|  | `get, watch` | `(core)` | `secrets` | `saas-44c960b73219490ba96d4cd16-db-app, saas-44c960b73219490ba96d4cd16-db-ca, saas-44c960b73219490ba96d4cd16-db-replication, saas-44c960b73219490ba96d4cd16-db-server, saas-44c960b73219490ba96d4cd16-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `saas-44c960b73219490ba96d4cd16-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `saas-44c960b73219490ba96d4cd16-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `saas-44c960b73219490ba96d4cd16-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `saas-44c960b73219490ba96d4cd16-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `saas-44c960b73219490ba96d4cd16-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:saas-786e8cecf4254b169051a3f96-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, project-odoo-storage-metrics, saas-786e8cecf4254b169051a3f96-db` |
|  | `get, watch` | `(core)` | `secrets` | `saas-786e8cecf4254b169051a3f96-db-app, saas-786e8cecf4254b169051a3f96-db-ca, saas-786e8cecf4254b169051a3f96-db-replication, saas-786e8cecf4254b169051a3f96-db-server, saas-786e8cecf4254b169051a3f96-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `saas-786e8cecf4254b169051a3f96-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `saas-786e8cecf4254b169051a3f96-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `saas-786e8cecf4254b169051a3f96-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `saas-786e8cecf4254b169051a3f96-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `saas-786e8cecf4254b169051a3f96-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:saas-86a2c6e431c14d6a97d250d25-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, project-odoo-storage-metrics, saas-86a2c6e431c14d6a97d250d25-db` |
|  | `get, watch` | `(core)` | `secrets` | `saas-86a2c6e431c14d6a97d250d25-db-app, saas-86a2c6e431c14d6a97d250d25-db-ca, saas-86a2c6e431c14d6a97d250d25-db-replication, saas-86a2c6e431c14d6a97d250d25-db-server, saas-86a2c6e431c14d6a97d250d25-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `saas-86a2c6e431c14d6a97d250d25-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `saas-86a2c6e431c14d6a97d250d25-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `saas-86a2c6e431c14d6a97d250d25-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `saas-86a2c6e431c14d6a97d250d25-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `saas-86a2c6e431c14d6a97d250d25-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:saas-b7f4a310fd824e1da9ab1aa94-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, project-odoo-storage-metrics, saas-b7f4a310fd824e1da9ab1aa94-db` |
|  | `get, watch` | `(core)` | `secrets` | `saas-b7f4a310fd824e1da9ab1aa94-db-app, saas-b7f4a310fd824e1da9ab1aa94-db-ca, saas-b7f4a310fd824e1da9ab1aa94-db-replication, saas-b7f4a310fd824e1da9ab1aa94-db-server, saas-b7f4a310fd824e1da9ab1aa94-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `saas-b7f4a310fd824e1da9ab1aa94-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `saas-b7f4a310fd824e1da9ab1aa94-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `saas-b7f4a310fd824e1da9ab1aa94-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `saas-b7f4a310fd824e1da9ab1aa94-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `saas-b7f4a310fd824e1da9ab1aa94-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:saas-e8856d72b4e440f286f1dbd18-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, project-odoo-storage-metrics, saas-e8856d72b4e440f286f1dbd18-db` |
|  | `get, watch` | `(core)` | `secrets` | `saas-e8856d72b4e440f286f1dbd18-db-app, saas-e8856d72b4e440f286f1dbd18-db-ca, saas-e8856d72b4e440f286f1dbd18-db-replication, saas-e8856d72b4e440f286f1dbd18-db-server, saas-e8856d72b4e440f286f1dbd18-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `saas-e8856d72b4e440f286f1dbd18-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `saas-e8856d72b4e440f286f1dbd18-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `saas-e8856d72b4e440f286f1dbd18-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `saas-e8856d72b4e440f286f1dbd18-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `saas-e8856d72b4e440f286f1dbd18-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-projects:saas-ff65dbe7d73943a3a8c09ae46-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, project-odoo-storage-metrics, saas-ff65dbe7d73943a3a8c09ae46-db` |
|  | `get, watch` | `(core)` | `secrets` | `saas-ff65dbe7d73943a3a8c09ae46-db-app, saas-ff65dbe7d73943a3a8c09ae46-db-ca, saas-ff65dbe7d73943a3a8c09ae46-db-replication, saas-ff65dbe7d73943a3a8c09ae46-db-server, saas-ff65dbe7d73943a3a8c09ae46-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `saas-ff65dbe7d73943a3a8c09ae46-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `saas-ff65dbe7d73943a3a8c09ae46-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `saas-ff65dbe7d73943a3a8c09ae46-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `saas-ff65dbe7d73943a3a8c09ae46-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `saas-ff65dbe7d73943a3a8c09ae46-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-restore-test:platform-db-restore` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, platform-db-restore` |
|  | `get, watch` | `(core)` | `secrets` | `platform-db-restore-app, platform-db-restore-ca, platform-db-restore-replication, platform-db-restore-server, platform-db-restore-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `platform-db-restore` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `platform-db-restore` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `platform-db-restore` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `platform-db-restore` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `platform-db-restore` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `hmlab-restore-test:platform-db-restore-barman-cloud` | `get, watch, list` | `barmancloud.cnpg.io` | `objectstores` | `hmlab-rustfs` |
|  | `update` | `barmancloud.cnpg.io` | `objectstores/status` | `hmlab-rustfs` |
|  | `get, watch, list` | `(core)` | `secrets` | `hmlab-rustfs` |
| **[cluster]** `kube-public:system:controller:bootstrap-signer` | `get, list, watch` | `(core)` | `configmaps` |  |
|  | `update` | `(core)` | `configmaps` | `cluster-info` |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `kube-system:cert-manager-cainjector:leaderelection` | `get, update, patch` | `coordination.k8s.io` | `leases` | `cert-manager-cainjector-leader-election, cert-manager-cainjector-leader-election-core` |
|  | `create` | `coordination.k8s.io` | `leases` |  |
| **[cluster]** `kube-system:cert-manager:leaderelection` | `get, update, patch` | `coordination.k8s.io` | `leases` | `cert-manager-controller` |
|  | `create` | `coordination.k8s.io` | `leases` |  |
| **[cluster]** `kube-system:system:controller:bootstrap-signer` | `get, list, watch` | `(core)` | `secrets` |  |
| **[cluster]** `kube-system:system:controller:token-cleaner` | `delete, get, list, watch` | `(core)` | `secrets` |  |
|  | `create, patch, update` | `(core), events.k8s.io` | `events` |  |
| **[cluster]** `metallb-system:controller` | `create, delete, get, list, patch, update, watch` | `(core)` | `secrets` |  |
|  | `list` | `(core)` | `secrets` | `memberlist` |
|  | `get` | `apps` | `deployments` | `controller` |
|  | `get, list` | `metallb.io` | `bgppeers` |  |
|  | `get, list, watch` | `metallb.io` | `bfdprofiles` |  |
|  | `get, list, watch` | `metallb.io` | `ipaddresspools` |  |
|  | `update` | `metallb.io` | `ipaddresspools/status` |  |
|  | `get, list, watch` | `metallb.io` | `bgpadvertisements` |  |
|  | `get, list, watch` | `metallb.io` | `l2advertisements` |  |
|  | `get, list, watch` | `metallb.io` | `communities` |  |
| **[cluster]** `metallb-system:pod-lister` | `list, get` | `(core)` | `pods` |  |
|  | `get, list, watch` | `(core)` | `secrets` |  |
|  | `get, list, watch` | `(core)` | `configmaps` |  |
|  | `get, list, watch` | `metallb.io` | `bfdprofiles` |  |
|  | `get, list, watch` | `metallb.io` | `bgppeers` |  |
|  | `get, list, watch` | `metallb.io` | `l2advertisements` |  |
|  | `get, list, watch` | `metallb.io` | `bgpadvertisements` |  |
|  | `get, list, watch` | `metallb.io` | `ipaddresspools` |  |
|  | `get, list, watch` | `metallb.io` | `communities` |  |
|  | `*` | `metallb.io` | `servicebgpstatuses, servicebgpstatuses/status` |  |
| **[cluster]** `odootec-construction-pilot:construction-provisioner` | `get, create` | `(core)` | `configmaps, secrets, services` |  |
|  | `get, create` | `apps` | `deployments` |  |
|  | `get, create` | `batch` | `jobs` |  |
|  | `get, create` | `networking.k8s.io` | `networkpolicies` |  |
|  | `get, create` | `gateway.networking.k8s.io` | `httproutes` |  |
|  | `get, create` | `postgresql.cnpg.io` | `clusters` |  |
| **[cluster]** `odootec-construction-pilot:kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` |
|  | `get, watch` | `(core)` | `secrets` | `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-app, kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-ca, kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-replication, kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-server, kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |
| **[cluster]** `odootec-construction-pilot:platform-setup-saas-runtime` | `get` | `apps` | `deployments` |  |
|  | `list` | `(core)` | `pods` |  |
|  | `get` | `(core)` | `pods/log` |  |
|  | `get, create` | `(core)` | `pods/exec` |  |
| **[cluster]** `odootec-store:odootec-store-db` | `get, watch` | `(core)` | `configmaps` | `cnpg-default-monitoring, odootec-store-db` |
|  | `get, watch` | `(core)` | `secrets` | `odootec-store-db-app, odootec-store-db-ca, odootec-store-db-replication, odootec-store-db-server, odootec-store-db-superuser` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `clusters` | `odootec-store-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `clusters/status` | `odootec-store-db` |
|  | `list, get, delete` | `postgresql.cnpg.io` | `backups` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `backups/status` |  |
|  | `create, patch` | `(core)` | `events` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databases` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databases/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `publications` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `publications/status` |  |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `subscriptions` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `subscriptions/status` |  |
|  | `get, update` | `coordination.k8s.io` | `leases` | `odootec-store-db` |
|  | `get, list, watch` | `postgresql.cnpg.io` | `failoverquorums` | `odootec-store-db` |
|  | `get, patch, update, watch` | `postgresql.cnpg.io` | `failoverquorums/status` | `odootec-store-db` |
|  | `get, update, list, watch` | `postgresql.cnpg.io` | `databaseroles` |  |
|  | `get, patch, update` | `postgresql.cnpg.io` | `databaseroles/status` |  |

## Secret inventory

**[cluster]** Secret object names and namespaces only, observed November 15, 2026. Helm release Secret names are included because they are objects in the cluster inventory. Evidence — the [names-only output command](#metadata-commands).

| Namespace | Secret names |
| --- | --- |
| **[cluster]** `calico-system` | `calico-apiserver-certs`, `calico-webhooks-tls`, `goldmane-key-pair`, `node-certs`, `typha-certs`, `typha-certs-noncluster-host`, `whisker-backend-key-pair`, `whisker-key-pair` |
| **[cluster]** `cert-manager` | `cert-manager-webhook-ca`, `cloudflare-api-token-secret`, `letsencrypt-prod-account-key`, `sh.helm.release.v1.cert-manager.v1` |
| **[cluster]** `cnpg-system` | `barman-cloud-client-tls`, `barman-cloud-server-tls`, `cnpg-ca-secret`, `cnpg-webhook-cert`, `plugin-barman-cloud-5fm982t42b` |
| **[cluster]** `envoy-gateway-system` | `envoy`, `envoy-gateway`, `envoy-oidc-hmac`, `envoy-rate-limit`, `sh.helm.release.v1.eg.v1` |
| **[cluster]** `hmlab-failover-pilot` | `odoo-pilot-db-app`, `odoo-pilot-db-ca`, `odoo-pilot-db-replication`, `odoo-pilot-db-server`, `odoo-pilot-login` |
| **[cluster]** `hmlab-monitoring` | `hmlab-monitor-grafana`, `hmlab-monitor-kube-prometh-admission`, `hmlab-monitor-kube-prometh-prometheus-token`, `prometheus-hmlab-monitor-kube-prometh-prometheus`, `prometheus-hmlab-monitor-kube-prometh-prometheus-thanos-prometheus-http-client-file`, `prometheus-hmlab-monitor-kube-prometh-prometheus-tls-assets-0`, `prometheus-hmlab-monitor-kube-prometh-prometheus-web-config`, `sh.helm.release.v1.hmlab-monitor.v1`, `sh.helm.release.v1.hmlab-monitor.v2`, `sh.helm.release.v1.hmlab-odoo-events.v1`, `sh.helm.release.v1.hmlab-odoo-events.v2` |
| **[cluster]** `hmlab-odoov20-restore` | `hmlab-rustfs`, `odoov20-first-restore-ca`, `odoov20-first-restore-replication`, `odoov20-first-restore-server`, `restore-odoo-auth`, `restore-test-login` |
| **[cluster]** `hmlab-platform` | `addon-connect`, `hmlab-managed-saas-provider`, `hmlab-registry-auth`, `hmlab-registry-build`, `hmlab-registry-pull`, `hmlab-rustfs`, `hmlab-sftp-ca`, `hmlab-sftp-token`, `pilot-connect`, `platform-catalog-app`, `platform-db-app`, `platform-db-ca`, `platform-db-replication`, `platform-db-server`, `platform-github-app`, `platform-setup-auth`, `portal-github-login`, `project-cloudflare-dns`, `project-connect`, `saas-store-report`, `sh.helm.release.v1.hmlab-registry.v1`, `sh.helm.release.v1.hmlab-registry.v2`, `sh.helm.release.v1.hmlab-registry.v3`, `sh.helm.release.v1.hmlab-registry.v4`, `sh.helm.release.v1.hmlab-registry.v5`, `sh.helm.release.v1.platform-setup.v170`, `sh.helm.release.v1.platform-setup.v171`, `sh.helm.release.v1.platform-setup.v172`, `sh.helm.release.v1.platform-setup.v173`, `sh.helm.release.v1.platform-setup.v174`, `sh.helm.release.v1.platform-setup.v175`, `sh.helm.release.v1.platform-setup.v176`, `sh.helm.release.v1.platform-setup.v177`, `sh.helm.release.v1.platform-setup.v178`, `sh.helm.release.v1.platform-setup.v179`, `sh.helm.release.v1.platform-ui-preview.v55`, `sh.helm.release.v1.platform-ui-preview.v56`, `sh.helm.release.v1.platform-ui-preview.v57`, `sh.helm.release.v1.platform-ui-preview.v58`, `sh.helm.release.v1.platform-ui-preview.v59`, `sh.helm.release.v1.platform-ui-preview.v60`, `sh.helm.release.v1.platform-ui-preview.v61`, `sh.helm.release.v1.platform-ui-preview.v62`, `sh.helm.release.v1.platform-ui-preview.v63`, `sh.helm.release.v1.platform-ui-preview.v64` |
| **[cluster]** `hmlab-projects` | `construction-saas-kit-connect`, `construction-saas-kit-db-app`, `construction-saas-kit-db-ca`, `construction-saas-kit-db-replication`, `construction-saas-kit-db-server`, `construction-saas-kit-stg-62c6021d77cd-connect`, `construction-saas-kit-stg-62c6021d77cd-db-app`, `construction-saas-kit-stg-62c6021d77cd-db-ca`, `construction-saas-kit-stg-62c6021d77cd-db-replication`, `construction-saas-kit-stg-62c6021d77cd-db-server`, `hmlab-ee20-verify-connect`, `hmlab-ee20-verify-db-app`, `hmlab-ee20-verify-db-ca`, `hmlab-ee20-verify-db-replication`, `hmlab-ee20-verify-db-server`, `hmlab-ee20-verify-stg-ae045e64479e-connect`, `hmlab-ee20-verify-stg-ae045e64479e-db-app`, `hmlab-ee20-verify-stg-ae045e64479e-db-ca`, `hmlab-ee20-verify-stg-ae045e64479e-db-replication`, `hmlab-ee20-verify-stg-ae045e64479e-db-server`, `hmlab-ee20-verify-stg-ec12e1cc1a2e-connect`, `hmlab-ee20-verify-stg-ec12e1cc1a2e-db-app`, `hmlab-ee20-verify-stg-ec12e1cc1a2e-db-ca`, `hmlab-ee20-verify-stg-ec12e1cc1a2e-db-replication`, `hmlab-ee20-verify-stg-ec12e1cc1a2e-db-server`, `hmlab-registry-pull`, `hmlab-rustfs`, `saas-1d76ed31cc8e4879a5a39fc95-connect`, `saas-1d76ed31cc8e4879a5a39fc95-db-app`, `saas-1d76ed31cc8e4879a5a39fc95-db-ca`, `saas-1d76ed31cc8e4879a5a39fc95-db-replication`, `saas-1d76ed31cc8e4879a5a39fc95-db-server`, `saas-44c960b73219490ba96d4cd16-connect`, `saas-44c960b73219490ba96d4cd16-db-app`, `saas-44c960b73219490ba96d4cd16-db-ca`, `saas-44c960b73219490ba96d4cd16-db-replication`, `saas-44c960b73219490ba96d4cd16-db-server`, `saas-786e8cecf4254b169051a3f96-connect`, `saas-786e8cecf4254b169051a3f96-db-app`, `saas-786e8cecf4254b169051a3f96-db-ca`, `saas-786e8cecf4254b169051a3f96-db-replication`, `saas-786e8cecf4254b169051a3f96-db-server`, `saas-86a2c6e431c14d6a97d250d25-connect`, `saas-86a2c6e431c14d6a97d250d25-db-app`, `saas-86a2c6e431c14d6a97d250d25-db-ca`, `saas-86a2c6e431c14d6a97d250d25-db-replication`, `saas-86a2c6e431c14d6a97d250d25-db-server`, `saas-b7f4a310fd824e1da9ab1aa94-connect`, `saas-b7f4a310fd824e1da9ab1aa94-db-app`, `saas-b7f4a310fd824e1da9ab1aa94-db-ca`, `saas-b7f4a310fd824e1da9ab1aa94-db-replication`, `saas-b7f4a310fd824e1da9ab1aa94-db-server`, `saas-e8856d72b4e440f286f1dbd18-connect`, `saas-e8856d72b4e440f286f1dbd18-db-app`, `saas-e8856d72b4e440f286f1dbd18-db-ca`, `saas-e8856d72b4e440f286f1dbd18-db-replication`, `saas-e8856d72b4e440f286f1dbd18-db-server`, `saas-f0c747aceabc4922864a02608-connect`, `saas-ff65dbe7d73943a3a8c09ae46-connect`, `saas-ff65dbe7d73943a3a8c09ae46-db-app`, `saas-ff65dbe7d73943a3a8c09ae46-db-ca`, `saas-ff65dbe7d73943a3a8c09ae46-db-replication`, `saas-ff65dbe7d73943a3a8c09ae46-db-server`, `saas-seed-construction-f48c5db2-part-000`, `saas-seed-construction-f48c5db2-part-001`, `saas-seed-construction-f48c5db2-part-002`, `saas-seed-construction-f48c5db2-part-003`, `saas-seed-construction-f48c5db2-part-004`, `saas-seed-construction-f48c5db2-part-005`, `saas-seed-construction-f48c5db2-part-006`, `saas-seed-construction-f48c5db2-part-007`, `saas-seed-construction-f48c5db2-part-008`, `saas-seed-construction-f48c5db2-part-009`, `saas-seed-construction-f48c5db2-part-010`, `saas-seed-construction-f48c5db2-part-011`, `saas-seed-construction-f48c5db2-part-012`, `saas-seed-construction-f48c5db2-part-013`, `saas-seed-construction-f48c5db2-part-014`, `saas-seed-construction-f48c5db2-part-015` |
| **[cluster]** `hmlab-restore-test` | `hmlab-rustfs`, `platform-db-restore-app`, `platform-db-restore-ca`, `platform-db-restore-replication`, `platform-db-restore-server` |
| **[cluster]** `hmlab-transfer` | `hmlab-sftp-host`, `hmlab-sftp-tls`, `hmlab-sftp-token`, `sh.helm.release.v1.hmlab-sftp.v1`, `sh.helm.release.v1.hmlab-sftp.v2`, `sh.helm.release.v1.hmlab-sftp.v3`, `sh.helm.release.v1.hmlab-sftp.v4` |
| **[cluster]** `metallb-system` | `memberlist`, `metallb-webhook-cert` |
| **[cluster]** `metallb-test` | `hmlab-dev-wildcard-tls` |
| **[cluster]** `odootec-construction-pilot` | `construction-provisioner-auth`, `construction-seed-part-000`, `construction-seed-part-001`, `construction-seed-part-002`, `construction-seed-part-003`, `construction-seed-part-004`, `construction-seed-part-005`, `construction-seed-part-006`, `construction-seed-part-007`, `construction-seed-part-008`, `construction-seed-part-009`, `construction-seed-part-010`, `construction-seed-part-011`, `construction-seed-part-012`, `construction-seed-part-013`, `construction-seed-part-014`, `construction-seed-part-015`, `hmlab-registry-pull`, `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-app`, `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-ca`, `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-replication`, `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-db-server`, `kit-54a52f46-8dd7-43e1-928f-fbfa1ecdc7b5-login` |
| **[cluster]** `odootec-store` | `hmlab-managed-saas-provider`, `hmlab-registry-pull`, `odootec-store-db-app`, `odootec-store-db-ca`, `odootec-store-db-replication`, `odootec-store-db-server`, `odootec-store-live-pilot`, `odootec-store-smtp`, `saas-store-report`, `sh.helm.release.v1.odootec-store.v32`, `sh.helm.release.v1.odootec-store.v33`, `sh.helm.release.v1.odootec-store.v34`, `sh.helm.release.v1.odootec-store.v35`, `sh.helm.release.v1.odootec-store.v36`, `sh.helm.release.v1.odootec-store.v37`, `sh.helm.release.v1.odootec-store.v38`, `sh.helm.release.v1.odootec-store.v39`, `sh.helm.release.v1.odootec-store.v40`, `sh.helm.release.v1.odootec-store.v41` |
| **[cluster]** `tigera-operator` | `calico-apiserver-certs`, `calico-webhooks-tls`, `goldmane-key-pair`, `node-certs`, `tigera-ca-private`, `typha-certs`, `typha-certs-noncluster-host`, `whisker-backend-key-pair`, `whisker-key-pair` |

## Metadata commands

**[cluster]** Commands ran on `k8s-cp01`. Below, `k` stands for `sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf`. The ClusterRole read was issued in batches for names referenced by matched bindings. `jq` projected metadata and authorization rules only; the Secret inventory used default tabular output reduced to the namespace and name columns.

```sh
k get serviceaccounts -A -o json | jq -c '.items[] | {kind,namespace:.metadata.namespace,name:.metadata.name}'
k get rolebindings,clusterrolebindings -A -o json | jq -c '.items[] | {kind,namespace:.metadata.namespace,name:.metadata.name,subjects,roleRef}'
k get roles -A -o json | jq -c '.items[] | {kind,namespace:.metadata.namespace,name:.metadata.name,rules}'
k get clusterroles <referenced-role-names> -o json | jq -c '.items[] | {kind,name:.metadata.name,rules}'
k get secrets -A --no-headers | awk '{print $1, $2}'
```

## Unverified

- **[assumed]** Effective authorization outside the RBAC bindings, including other authorizers, token mounts on individual Pods, admission rules, workload identity delegation and policy behavior under current traffic, was not probed. Evidence — [metadata commands](#metadata-commands), `f12bd22:docs/SECURITY-READINESS.md`.
- **[assumed]** This inventory shows Secret names at collection time. Expiry, rotation, contents, every consumer and all off-cluster credential locations require separate operator evidence. Evidence — [Secret metadata command](#metadata-commands), `c59af69:chart/templates/setup.yaml`, `3579f14:store/chart/templates/store.yaml`.
- **[assumed]** Current network enforcement, tenant isolation across each pair of environments and external firewall policy were not actively tested. Evidence — [infrastructure inventory](03-infrastructure-inventory.md#drift), `f12bd22:docs/CHECKPOINT.md`, `docs/SECURITY-READINESS.md`.
