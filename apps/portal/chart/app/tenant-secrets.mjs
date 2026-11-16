import { randomBytes } from 'node:crypto';

// Each project keeps its own Connect signing key, Odoo admin password and managed
// customer password in `<project>-connect`. New projects get independent random values;
// projects created before this were derived from PROJECT_CONNECT_KEY and keep the stored
// values. The portal always reads the Secret, so rotating PROJECT_CONNECT_KEY changes no
// tenant credential.
export const tenantSecretName = project => project + '-connect';

// 43 base64url characters, the format the Store accepts for managed access.
export const newTenantCredential = () => randomBytes(32).toString('base64url');

export async function readTenantSecret(kubernetes, namespace, project, key) {
  const result = await kubernetes('/api/v1/namespaces/' + namespace + '/secrets/' + tenantSecretName(project));
  if (result.status !== 200 || result.data?.metadata?.labels?.['hmlab.io/project'] !== project) return null;
  const value = result.data.data?.[key];
  return value ? Buffer.from(value, 'base64').toString('utf8') : null;
}
