// Images and addon paths are administrator-controlled, never accepted from a project request.
export function releaseCatalog(settings = {}) {
  return [{ id: '20-community', version: '20.0', edition: 'Community', image: settings.odooImage,
    addonsPath: '/mnt/extra-addons', sharedStateConfigMap: 'project-shared-state' },
    ...(settings.odooReleases || [])].filter(item => item.image);
}

export function selectedRelease(settings, id = '20-community') {
  const release = releaseCatalog(settings).find(item => item.id === id);
  if (!release) throw new Error('Choose an available Odoo version and edition.');
  return release;
}
