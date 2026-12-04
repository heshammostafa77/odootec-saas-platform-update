import { isDeepStrictEqual } from 'node:util';

export const jobDatabaseLabel = 'hmlab.io/job-database';
export const jobDatabasePolicyName = environment => environment + '-job-db';

// `cluster`: the CloudNativePG cluster the job uses; a demo on the shared demo database names that cluster.
export async function ensureJobDatabasePolicy(kubernetes, namespace, environment, cluster = environment + '-db') {
  const path = '/apis/networking.k8s.io/v1/namespaces/' + namespace + '/networkpolicies';
  const name = jobDatabasePolicyName(environment);
  const labels = { 'hmlab.io/project': environment };
  const spec = {
    podSelector: { matchLabels: { [jobDatabaseLabel]: environment } },
    policyTypes: ['Egress'],
    egress: [{
      to: [{ podSelector: { matchLabels: { 'cnpg.io/cluster': cluster } } }],
      ports: [{ port: 5432, protocol: 'TCP' }]
    }]
  };
  const result = await kubernetes(path, {
    apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name, labels }, spec
  }, 'POST');
  if (result.status === 201) return;
  if (result.status === 409) {
    const existing = await kubernetes(path + '/' + name);
    if (existing.status === 200 && existing.data.metadata.labels?.['hmlab.io/project'] === environment &&
        isDeepStrictEqual(existing.data.spec, spec)) return;
  }
  throw Error('Could not ensure scoped job database access for ' + environment + '.');
}
