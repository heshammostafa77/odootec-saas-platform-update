// More memory while a database import runs (project-imports.mjs). An import stops the environment and routes it to the
// maintenance page before it touches the database; at that point Odoo's and the environment's own database's memory
// limits rise to github.provisioning.memory.import (or 1 GiB above what they run with, if that is more). Once the
// import is completed, failed or rolled back, the limits it saved are put back. Nothing changes without that setting,
// for a database on a shared SaaS server, or for a limit someone else changed in the meantime.
import { memorySettings, quantity } from './staging-capacity.mjs';

const GiB = 1024 ** 3;
const mi = bytes => Math.ceil(bytes / 1024 ** 2) + 'Mi';

// The limit to run with during an import: the configured one, or 1 GiB more than now, whichever is larger.
export function raisedLimit(current, configured) {
  const now = current ? quantity(current) : 0;
  const target = Math.max(quantity(configured), now + GiB);
  return target > now ? mi(target) : null;
}

export function importMemory({ kubernetes, namespace, settings }) {
  const wanted = memorySettings(settings)?.import;
  const deployment = environment => '/apis/apps/v1/namespaces/' + namespace + '/deployments/' + environment + '-odoo';
  const cluster = environment => '/apis/postgresql.cnpg.io/v1/namespaces/' + namespace + '/clusters/' + environment + '-db';
  const get = async path => { const r = await kubernetes(path); if (r.status === 404) return null; if (r.status !== 200) throw Error('Import memory: read failed (' + r.status + ')'); return r.data; };
  const patch = async (path, body) => { const r = await kubernetes(path, body, 'PATCH'); if (r.status !== 200) throw Error('Import memory: update failed (' + r.status + ')'); };
  const odooIndex = d => d.spec.template.spec.containers.findIndex(c => c.name === 'odoo');
  // Merge patches carry the resourceVersion read, so a concurrent change is refused (409), never overwritten. A list
  // is replaced whole in a merge patch, so the containers go back as read with only Odoo's memory limit changed.
  async function setOdoo(environment, d, limit) {
    const containers = d.spec.template.spec.containers.map(c => c.name !== 'odoo' ? c :
      { ...c, resources: { ...c.resources, limits: { ...c.resources?.limits, memory: limit } } });
    await patch(deployment(environment), { metadata: { resourceVersion: d.metadata.resourceVersion }, spec: { template: { spec: { containers } } } });
  }
  async function setDatabase(environment, c, limit) {
    await patch(cluster(environment), { metadata: { resourceVersion: c.metadata.resourceVersion }, spec: { resources: { limits: { memory: limit } } } });
  }
  async function move(environment, raised, at, next) {
    if (!raised) return;
    if (raised.odoo) {
      const d = await get(deployment(environment));
      const i = d ? odooIndex(d) : -1;
      if (i >= 0 && d.spec.template.spec.containers[i].resources?.limits?.memory === raised.odoo[at]) await setOdoo(environment, d, raised.odoo[next]);
    }
    if (raised.database) {
      const c = await get(cluster(environment));
      if (c?.spec?.resources?.limits?.memory === raised.database[at]) await setDatabase(environment, c, raised.database[next]);
    }
  }
  return {
    enabled: Boolean(wanted),
    // What to raise ({odoo: {from, to}, database: {from, to}}), or null when nothing would change. The caller saves it
    // before apply(), so a retry after a failure moves the same values and never raises twice.
    async plan(environment) {
      if (!wanted) return null;
      const raised = {};
      const d = await get(deployment(environment));
      const app = d && odooIndex(d) >= 0 ? d.spec.template.spec.containers[odooIndex(d)] : null;
      const odooFrom = app?.resources?.limits?.memory;
      const odooTo = wanted.odoo && odooFrom && raisedLimit(odooFrom, wanted.odoo);
      if (odooTo) raised.odoo = { from: odooFrom, to: odooTo };
      const c = wanted.database && await get(cluster(environment));
      const dbFrom = c?.spec?.resources?.limits?.memory;
      const dbTo = dbFrom && raisedLimit(dbFrom, wanted.database);
      if (dbTo) raised.database = { from: dbFrom, to: dbTo };
      return Object.keys(raised).length ? raised : null;
    },
    // Moves each limit still at `from` to `to`. Safe to repeat.
    apply: (environment, raised) => move(environment, raised, 'from', 'to'),
    // The raised database restarts with its new limit: the safety backup waits until it is ready again.
    async databaseReady(environment, raised) {
      if (!raised?.database) return true;
      const c = await get(cluster(environment));
      if (!c) return true;
      const pods = await get('/api/v1/namespaces/' + namespace + '/pods?labelSelector=' + encodeURIComponent('cnpg.io/cluster=' + environment + '-db'));
      const applied = (pods?.items || []).filter(p => !p.metadata.labels?.['cnpg.io/jobRole']);
      return c.status?.readyInstances === c.spec.instances && applied.length >= c.spec.instances &&
        applied.every(p => p.spec.containers.find(x => x.name === 'postgres')?.resources?.limits?.memory === raised.database.to &&
          p.status?.conditions?.some(x => x.type === 'Ready' && x.status === 'True'));
    },
    // Puts back each limit still at the raised value. Safe to repeat.
    restore: (environment, raised) => move(environment, raised, 'to', 'from')
  };
}
