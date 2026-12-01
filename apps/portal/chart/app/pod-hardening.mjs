import { odooRuntime } from './odoo-runtime.mjs';

// Declared hardening for tenant pods (security finding L2). Odoo 18-20 release images run
// as odoo (uid 100, gid 101; Odoo 10: 105:109, see odoo-runtime.mjs) and the unprivileged nginx image as uid 101, so pinning these
// changes nothing at runtime; it makes a future image that runs as root fail to start
// instead of running silently as root. The user is set per container because Odoo images
// name their user ("odoo") and runAsNonRoot needs a numeric one.
export const odooContainerSecurity = Object.freeze({
  runAsNonRoot: true, runAsUser: 100, runAsGroup: 101,
  allowPrivilegeEscalation: false, capabilities: Object.freeze({ drop: Object.freeze(['ALL']) })
});
export const nginxContainerSecurity = Object.freeze({
  runAsNonRoot: true, runAsUser: 101, runAsGroup: 101,
  allowPrivilegeEscalation: false, capabilities: Object.freeze({ drop: Object.freeze(['ALL']) })
});

// Containers built from the Odoo release image in tenant Deployments and build Jobs.
// 'install': the install step of a live Development instance (development-instances.mjs).
const odooContainers = new Set(['odoo', 'source', 'build-addon', 'install']);

// Capabilities become exactly drop: [ALL]; any added capability is removed.
const merged = (current, wanted) => ({ ...current, ...wanted, capabilities: { drop: ['ALL'] } });

// The Odoo image's /entrypoint.sh turns PASSWORD into `odoo --db_password <value>`, which any
// process listing (`ps`, /proc/<pid>/cmdline, the node) shows. It skips that argument when
// PGPASSWORD is set, and Odoo (libpq) then reads the password from the environment, which only
// the same user and root can read (security review 2026-11-21, N3). PASSWORD stays for the
// platform's own scripts (report.url sync, Shell psql, HMLAB_SESSION_DSN).
export function passwordFromEnvironment(container) {
  const env = container.env || [];
  const password = env.findIndex(entry => entry.name === 'PASSWORD' && entry.valueFrom?.secretKeyRef);
  if (password < 0 || env.some(entry => entry.name === 'PGPASSWORD')) return container;
  container.env = [...env.slice(0, password + 1),
    { name: 'PGPASSWORD', valueFrom: structuredClone(env[password].valueFrom) }, ...env.slice(password + 1)];
  return container;
}

// Hardens a pod spec in place and returns it. Unknown containers are left unchanged.
// `version` is the project's Odoo version (record odooVersion); it selects the image's odoo user.
export function hardenOdooPod(spec, version = '20.0') {
  const runtime = odooRuntime(version);
  const odooSecurity = runtime.legacy ? { ...odooContainerSecurity, runAsUser: runtime.uid, runAsGroup: runtime.gid } : odooContainerSecurity;
  spec.securityContext = { ...spec.securityContext, seccompProfile: { type: 'RuntimeDefault' } };
  for (const container of [...(spec.initContainers || []), ...(spec.containers || [])]) {
    if (odooContainers.has(container.name)) {
      container.securityContext = merged(container.securityContext, odooSecurity);
      passwordFromEnvironment(container);
    } else if (container.name === 'gateway') container.securityContext = merged(container.securityContext, nginxContainerSecurity);
  }
  return spec;
}
