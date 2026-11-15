// Images and addon paths are administrator-controlled, never accepted from a project request.
export function releaseCatalog(settings = {}) {
  const configured = settings.odooReleases || [];
  const community = { id: '20-community', version: '20.0', edition: 'Community', image: settings.odooImage,
    addonsPath: '/mnt/extra-addons', sharedStateConfigMap: 'project-shared-state' };
  const releases = configured.some(item => item.id === community.id) ? configured : [community, ...configured];
  return releases.filter(item => item.image).map(item => {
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
