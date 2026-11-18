// Links from a SaaS subscription to its Odoo instance.
export type SaasLinkItem = {status: string; instance_url: string | null; managed_project?: string};

const projectName = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;

export function instanceLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function managedProject(item: SaasLinkItem) {
  return item.managed_project && projectName.test(item.managed_project) ? item.managed_project : null;
}

// The portal sends managed_project to the portal owner only. For the owner, open Odoo through the
// portal's signed Connect ticket, which signs in as the tenant administrator. Everyone else gets
// the instance address and Odoo's own login page.
export function odooHref(item: SaasLinkItem) {
  if (item.status !== 'ready') return null;
  const project = managedProject(item);
  return project ? '/github/connect?' + new URLSearchParams({project}) : instanceLink(item.instance_url);
}

// Hostname to display for a ready instance. odooHref may be a relative portal path, so never parse it.
export function instanceHost(item: SaasLinkItem) {
  const link = item.status === 'ready' ? instanceLink(item.instance_url) : null;
  return link ? new URL(link).hostname : null;
}
