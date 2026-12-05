// Ingress rules for a project's CloudNativePG pods. Only the project's own pods and
// scoped jobs reach PostgreSQL; the operator reaches the instance manager and
// Prometheus reaches the metrics exporter. Replication stays inside the cluster.
export const databasePolicyName = environment => environment + '-db';
export const databaseImportPolicyName = environment => environment + '-db-import';

const named = namespace => ({ 'kubernetes.io/metadata.name': namespace });

export function databasePolicySpec(environment, settings = {}) {
  const cluster = { 'cnpg.io/cluster': environment + '-db' };
  const ingress = [
    { from: [{ podSelector: { matchLabels: cluster } }] },
    { from: [{ podSelector: { matchLabels: { 'hmlab.io/project': environment } } },
      { podSelector: { matchLabels: { 'hmlab.io/job-database': environment } } }],
      ports: [{ port: 5432, protocol: 'TCP' }] },
    { from: [{ namespaceSelector: { matchLabels: named(settings.cnpgNamespace || 'cnpg-system') } }],
      ports: [{ port: 8000, protocol: 'TCP' }] }
  ];
  const monitoring = settings.databaseMetrics === undefined ? { namespace: 'hmlab-monitoring' } : settings.databaseMetrics;
  if (monitoring) ingress.push({
    from: [{ namespaceSelector: { matchLabels: named(monitoring.namespace) },
      podSelector: { matchLabels: monitoring.podLabels || { 'app.kubernetes.io/name': 'prometheus' } } }],
    ports: [{ port: 9187, protocol: 'TCP' }]
  });
  return { podSelector: { matchLabels: cluster }, policyTypes: ['Ingress'], ingress };
}

// A Staging fork's initdb import job runs in the new cluster and reads Production once.
// sourceCluster: the cluster Production's database is on (a shared SaaS server for a client placed there).
export function databaseImportPolicySpec(environment, sourceProject, sourceCluster = sourceProject + '-db') {
  return {
    podSelector: { matchLabels: { 'cnpg.io/cluster': sourceCluster } },
    policyTypes: ['Ingress'],
    ingress: [{ from: [{ podSelector: { matchLabels: { 'cnpg.io/cluster': environment + '-db' } } }],
      ports: [{ port: 5432, protocol: 'TCP' }] }]
  };
}
