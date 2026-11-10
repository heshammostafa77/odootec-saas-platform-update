# 2D — ordered offline bootstrap (2026-11-10)

`scripts/install_plan.py` renders a 16-step dependency graph from the locked
upstream charts/CRDs and maintained portal overlay. It orders namespaces, durable
initial-only state, CRDs, network policies, controllers, Secret references, TLS,
Gateway/DNS, three-instance platform database, backup schedule and portal probes.
Each step has an explicit readiness contract and bounded deadline. No apply path,
DNS write, Helm install or provider client is included.

Domain/zone, manual or Cloudflare DNS-01 TLS, existing TLS Secret, HTTPS backup
origin and custom CA Secret/hash references are explicit policy inputs. Example
CIDRs are documentation ranges and remain unreviewed for live use. Network
policies scope installation Pods and platform database peers; they never grant
namespace-wide cross-project PostgreSQL ingress. Actual generated Pod labels,
CNI, webhook/API routing and selected network rules require real acceptance.

Upstream Gateway API CRDs have one pinned authority; Envoy extension CRDs are
locked separately, and conflicting duplicate specs stop the render. Monitoring
uses existing credential/config Secrets and projected rotating service-account
tokens, not rendered long-lived token Secrets. Prometheus selectors are limited
to installation-labeled monitors in the platform namespace. Only trusted operators
may manage these monitors; arbitrary bearer-token file references are unsafe.
Managed control-plane scrapes unavailable on DOKS are disabled. Monitoring network,
TLS/auth and webhook behavior have not been validated on a real cluster.

Evidence: a full local locked-artifact/chart render, Kubernetes/CRD JSON schema
validation and scripts/check.py passed. Negative tests cover zone/trust/CIDR
scope, inline credential rejection, conflicting CRDs, dependency Secret bodies
and cross-project database ingress. No credentials or live resources changed.
State initialization must never overwrite existing reservations on repeat runs.

Next: 2E resumable fake-client execution, then 2F disposable smoke-test plans.
Cloud creation/live deployment and real-provider acceptance remain disabled.
