// Images and addon paths are administrator-controlled, never accepted from a project request.
export function releaseCatalog(settings = {}) {
  const configured = settings.odooReleases || [];
  const community = { id: '20-community', version: '20.0', edition: 'Community', image: settings.odooImage,
    addonsPath: '/mnt/extra-addons', sharedStateConfigMap: 'project-shared-state' };
  const releases = configured.some(item => item.id === community.id) ? configured : [community, ...configured];
  return releases.filter(item => item.image).map(item => {
    if (item.accounts !== undefined && (!Array.isArray(item.accounts) || !item.accounts.length ||
        !item.accounts.every(account => typeof account === 'string' && /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(account)))) {
      throw new Error('odooReleases accounts must be a non-empty list of GitHub account names.');
    }
    if (item.version === '10.0' && !item.accounts) {
      throw new Error('The Odoo 10 release must be restricted to accounts (its base image gets no security updates).');
    }
    if (item.version === '10.0' && !item.platformModulesInImage) {
      throw new Error('The Odoo 10 release needs its platform module in the image (images/odoo-enterprise/odoo10).');
    }
    if (item.platformModulesInImage) {
      if (!/@sha256:[a-f0-9]{64}$/.test(item.image)) {
        throw new Error('Odoo images with bundled platform modules must be pinned by digest.');
      }
      if (settings.connectTicketVersion === 1) {
        throw new Error('Bundled platform modules require Connect ticket version 2.');
      }
      const paths = (item.addonsPath || '/mnt/extra-addons').split(',');
      return { ...item, addonsPath: ['/opt/hmlab/addons', ...paths.filter(path => path !== '/opt/hmlab/addons')].join(',') };
    }
    return { ...item, sharedStateConfigMap: settings.connectTicketVersion === 1 ? item.sharedStateConfigMap :
        ['project-shared-state','project-shared-state-18','project-shared-state-19'].includes(item.sharedStateConfigMap)
          ? item.sharedStateConfigMap+'-v2' : item.sharedStateConfigMap };
  });
}

export function selectedRelease(settings, id = '20-community') {
  const release = releaseCatalog(settings).find(item => item.id === id);
  if (!release) throw new Error('Choose an available Odoo version and edition.');
  return release;
}

// A SaaS package pin follows its Odoo release's current image (owner decision, 2026-11-30). The pin stores the
// image of the day it was saved; a later platform-setup image update would otherwise refuse every order (422)
// until someone re-pinned. Unknown or restricted releases keep the stored image, so checks still refuse them.
export function withCurrentImage(settings, source) {
  if (!source?.odooRelease) return source;
  const current = releaseCatalog(settings).find(item => item.id === source.odooRelease && !restrictedRelease(item));
  return current?.image && current.image !== source.image ? { ...source, image: current.image } : source;
}

// A release with `accounts` (for example Odoo 10, OdooTec projects only) is offered only to the platform
// owner for repositories on those GitHub accounts: never to project creators, trials, SaaS packages,
// the Store or Demos.
export const restrictedRelease = release => Array.isArray(release?.accounts);

export function releaseAllowed(release, { account = null, creator = false } = {}) {
  if (!restrictedRelease(release)) return true;
  return !creator && typeof account === 'string' &&
    release.accounts.some(allowed => allowed.toLowerCase() === account.toLowerCase());
}
