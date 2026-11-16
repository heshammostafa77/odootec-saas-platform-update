// Declared hardening for tenant pods (security finding L2). Every Odoo release image runs
// as odoo (uid 100, gid 101) and the unprivileged nginx image as uid 101, so pinning these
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
const odooContainers = new Set(['odoo', 'source', 'build-addon']);

// Capabilities become exactly drop: [ALL]; any added capability is removed.
const merged = (current, wanted) => ({ ...current, ...wanted, capabilities: { drop: ['ALL'] } });

// Hardens a pod spec in place and returns it. Unknown containers are left unchanged.
export function hardenOdooPod(spec) {
  spec.securityContext = { ...spec.securityContext, seccompProfile: { type: 'RuntimeDefault' } };
  for (const container of [...(spec.initContainers || []), ...(spec.containers || [])]) {
    if (odooContainers.has(container.name)) container.securityContext = merged(container.securityContext, odooContainerSecurity);
    else if (container.name === 'gateway') container.securityContext = merged(container.securityContext, nginxContainerSecurity);
  }
  return spec;
}
