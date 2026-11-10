// Images and addon paths are administrator-controlled, never accepted from a project request.
export function releaseCatalog(settings = {}) {
  return [{ id: '20-community', version: '20.0', edition: 'Community', image: settings.odooImage,
    addonsPath: '/mnt/extra-addons', sharedStateConfigMap: 'project-shared-state' },
    ...(settings.odooReleases || [])].filter(item => item.image).map(item => ({...item,
      sharedStateConfigMap: settings.connectTicketVersion === 1 ? item.sharedStateConfigMap :
        ['project-shared-state','project-shared-state-18','project-shared-state-19'].includes(item.sharedStateConfigMap)
          ? item.sharedStateConfigMap+'-v2' : item.sharedStateConfigMap}));
}

export function selectedRelease(settings, id = '20-community') {
  const release = releaseCatalog(settings).find(item => item.id === id);
  if (!release) throw new Error('Choose an available Odoo version and edition.');
  return release;
}
