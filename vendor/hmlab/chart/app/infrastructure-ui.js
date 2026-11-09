const el = id => document.getElementById(id);
function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}
const views = ['Overview', 'Nodes', 'Namespaces', 'Pods', 'Workloads', 'PostgreSQL', 'Backups', 'Storage', 'Networking', 'Events'];
const params = new URLSearchParams(location.search);
let view = views.find(item => item.toLowerCase() === params.get('view')) || 'Overview';
let selectedNamespace = params.get('namespace') || '';
let snapshot;
let loading = false;
let paused = false;
const number = value => value === null || value === undefined ? 'Unavailable' :
  Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
function bytes(value) {
  if (value === null || value === undefined) return 'Unavailable';
  let size = Number(value);
  let unit = 0;
  while (Math.abs(size) >= 1024 && unit < 4) { size /= 1024; unit++; }
  return number(size) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit];
}
const date = value => value ? new Date(value).toLocaleString() : 'Not reported';
function memoryQuantity(value) {
  const parsed = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti)?$/.exec(value || '');
  if (!parsed) return value || 'Not reported';
  return bytes(Number(parsed[1]) * ({ Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4 }[parsed[2]] || 1));
}
function badge(text, style) { return node('span', text, 'badge ' + style); }
function condition(object, type) {
  const item = object.conditions?.find(item => item.type === type);
  return item ? badge(item.type + ' ' + item.status, item.status === 'True' ? 'good' : 'warn') : badge('Not reported', '');
}
function conditionText(object) {
  return object.conditions?.map(item => item.type + '=' + item.status + (item.reason ? ' (' + item.reason + ')' : '')).join('; ') || 'Not reported';
}
function metric(rows, labels) {
  return rows.find(item => Object.entries(labels).every(([key, value]) => item.labels[key] === value))?.value ?? null;
}
function filtered(rows, global = false) {
  const search = el('search').value.trim().toLowerCase();
  return rows.filter(row => (global || !selectedNamespace || row.namespace === selectedNamespace) &&
    (!search || JSON.stringify(row).toLowerCase().includes(search)));
}
function section(title, note) {
  const result = node('section', undefined, 'section');
  result.append(node('h2', title));
  if (note) result.append(node('p', note, 'note'));
  el('content').append(result);
  return result;
}
function table(title, rows, columns, note, global = false) {
  const box = section(title, note);
  const items = filtered(rows, global);
  if (!items.length) {
    box.append(node('p', 'No matching resources. Check collection warnings above if this is unexpected.', 'empty'));
    return;
  }
  const wrap = node('div', undefined, 'table-wrap');
  const result = node('table');
  const head = node('tr');
  for (const [label] of columns) head.append(node('th', label));
  result.append(node('thead'));
  result.firstChild.append(head);
  const body = node('tbody');
  for (const item of items) {
    const row = node('tr');
    for (const [, value] of columns) {
      const cell = node('td');
      const content = value(item);
      cell.append(content instanceof Node ? content : document.createTextNode(String(content ?? '—')));
      row.append(cell);
    }
    body.append(row);
  }
  result.append(body);
  wrap.append(result);
  box.append(wrap);
}
const ns = ['Namespace', item => item.namespace];
const name = ['Name', item => item.name];
function renderDatabases(mainOnly = false) {
  const box = section(mainOnly ? 'Main platform PostgreSQL' : 'PostgreSQL clusters',
    'HA reflects current ready instances and placement across nodes. The main platform database is identified from platform configuration. Backup details come from completed Backup resources and Barman recovery windows.');
  const grid = node('div', undefined, 'db-grid');
  const databases = mainOnly ? snapshot.databases.filter(item => item.main) : filtered(snapshot.databases);
  for (const database of databases) {
    const card = node('article', undefined, 'card');
    card.append(node('h3', database.name + (database.main ? ' · Main platform' : '')),
      badge(database.healthy ? 'Ready' : database.phase || 'Not ready', database.healthy ? 'good' : 'bad'),
      document.createTextNode(' '),
      badge(database.ha, database.ha === 'Ready across nodes' ? 'good' : 'warn'));
    const data = node('dl');
    for (const [label, value] of [
      ['Namespace', database.namespace], ['Primary', database.primary || 'Not elected'],
      ['Instances ready', database.ready + ' / ' + database.desired],
      ['Instance nodes', database.instanceNodes.join(', ') || 'Not reported'],
      ['Volume per instance', database.storage], ['StorageClass', database.storageClass],
      ['Last completed backup', date(database.lastBackup)],
      ['Backup object store', database.objectStore || 'Not configured'],
      ['Archiving', database.conditions.find(item => item.type === 'ContinuousArchiving')?.status || 'Not reported'],
      ['Synchronous policy', database.synchronous ? JSON.stringify(database.synchronous) : 'Not explicitly configured'],
      ['Earliest recovery point', date(database.recoveryPoint)]
    ]) data.append(node('dt', label), node('dd', value || '—'));
    card.append(data);
    const details = node('details');
    details.append(node('summary', 'Conditions'), node('div', conditionText(database)));
    card.append(details);
    grid.append(card);
  }
  if (!databases.length) grid.append(node('p', 'No matching PostgreSQL clusters.', 'empty'));
  box.append(grid);
}
function renderPods() {
  table('Pods', snapshot.pods, [ns, name, ['State', item => badge(item.deleting ? 'Terminating' : item.phase,
    item.phase === 'Succeeded' || item.ready ? 'good' : 'warn')],
  ['Ready', item => item.containers.filter(c => c.state !== 'terminated').filter(c => c.ready).length +
    ' running containers ready'],
  ['Restarts', item => item.containers.reduce((sum, c) => sum + c.restarts, 0)],
  ['Node', item => item.node], ['Created', item => date(item.createdAt)],
  ['Container details', item => {
    const details = node('details');
    details.append(node('summary', 'Show containers'), node('div', item.containers.map(c =>
      c.name + ' · ' + c.state + ' · ' + (c.reason || (c.ready ? 'Ready' : 'Not ready')) +
      ' · restarts ' + c.restarts + (c.lastExit ? ' · previous exit ' + c.lastExit : '')).join('\n') +
      '\n\nRequests and limits\n' + JSON.stringify(item.resources, null, 2)));
    return details;
  }]], 'Completed Jobs are shown alongside running workloads. Readiness is reported by Kubernetes.');
}
function renderNodes() {
  table('Nodes', snapshot.nodes, [name, ['Ready', item => badge(item.ready ? 'Ready' : 'Not ready', item.ready ? 'good' : 'bad')],
    ['Scheduling', item => item.unschedulable ? 'Cordoned' : 'Enabled'],
    ['Roles', item => item.roles.join(', ') || 'Worker'], ['Kubelet', item => item.version],
    ['Allocatable CPU', item => item.allocatable?.cpu], ['Allocatable memory', item => memoryQuantity(item.allocatable?.memory)],
    ['Workload CPU', item => number(metric(snapshot.metrics.cpu, { node: item.name })) + ' cores'],
    ['Workload memory', item => bytes(metric(snapshot.metrics.memory, { node: item.name }))],
    ['Conditions', conditionText]],
  'Workload utilization is measured by Prometheus over running containers. CPU uses a 5-minute rate. Host services and kernel memory are outside these workload totals.', true);
}
function renderNamespaces() {
  table('Namespaces', snapshot.namespaces.map(item => {
    const pods = snapshot.pods.filter(p => p.namespace === item.name);
    return { ...item, namespace: item.name, pods: pods.length, running: pods.filter(p => p.ready).length,
      issues: pods.filter(p => !p.ready && p.phase !== 'Succeeded' && !p.deleting).length };
  }), [name, ['Phase', item => item.phase], ['Pods', item => item.pods],
    ['Ready pods', item => item.running], ['Pods needing attention', item => item.issues]]);
}
function renderWorkloads() {
  table('Workloads', snapshot.workloads, [ns, name, ['Kind', item => item.kind],
    ['Ready', item => badge(item.ready + ' / ' + item.desired, item.ready >= item.desired ? 'good' : 'warn')],
    ['Updated', item => item.updated], ['Conditions', conditionText]]);
}
function renderBackups() {
  table('Backup schedules', snapshot.schedules, [ns, name, ['Cluster', item => item.cluster],
    ['Schedule', item => item.schedule], ['State', item => badge(item.suspended ? 'Suspended' : 'Enabled', item.suspended ? 'warn' : 'good')],
    ['Last scheduled', item => date(item.lastRun)], ['Next scheduled', item => date(item.nextRun)]],
    'CloudNativePG schedules use six-field cron syntax. Times are displayed in your browser’s time zone. Enabled schedules do not prove that a backup completed.');
  table('PostgreSQL backups', snapshot.backups.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [ns, name, ['Cluster', item => item.cluster],
      ['Status', item => badge(item.phase, item.phase === 'completed' ? 'good' : item.phase === 'failed' ? 'bad' : 'warn')],
      ['Method', item => item.method], ['Started', item => date(item.startedAt)], ['Completed', item => date(item.stoppedAt)]],
    'Lists retained Kubernetes Backup objects. A completed backup is distinct from a verified restore.');
  table('Barman Cloud object stores', snapshot.stores,
    [ns, name, ['Retention', item => item.retention || 'Not reported'],
      ['Recovery windows', item => item.recoveryWindows.map(window =>
        window.server + ' · last backup ' + date(window.lastBackup) +
        ' · earliest recovery ' + date(window.firstRecovery)).join('\n') || 'Not reported'],
      ['Conditions', conditionText]]);
}
function renderStorage() {
  table('Persistent volume claims', snapshot.pvcs, [ns, name,
    ['Status', item => badge(item.phase, item.phase === 'Bound' ? 'good' : 'warn')],
    ['Requested', item => item.requested], ['Reported capacity', item => item.capacity],
    ['StorageClass', item => item.storageClass], ['Volume', item => item.volume],
    ['Filesystem used', item => bytes(metric(snapshot.metrics.volumes,
      { namespace: item.namespace, persistentvolumeclaim: item.name }))]],
    'Local and host-path volumes can report the shared backing filesystem’s usage and capacity. These values can repeat across claims and must not be added together as per-project usage.');
  table('Persistent volumes', snapshot.pvs, [name, ['Status', item => item.phase], ['Capacity', item => item.capacity],
    ['Claim', item => item.claim], ['StorageClass', item => item.storageClass],
    ['Driver', item => item.driver], ['Node affinity', item => item.nodes.join(', ') || 'Not specified'],
    ['Reclaim policy', item => item.reclaim]],
    'Persistent volumes are cluster-scoped. All volumes remain visible when a namespace filter is selected.', true);
}
function renderNetworking() {
  table('Gateways', snapshot.gateways, [ns, name, ['Addresses', item => item.addresses.join(', ')],
    ['Accepted', item => condition(item, 'Accepted')], ['Programmed', item => condition(item, 'Programmed')],
    ['Listeners', item => item.listeners.map(l => l.name + ' · ' + conditionText(l)).join('\n')]]);
  table('Routes', snapshot.routes, [ns, name, ['Hosts', item => item.hostnames.join(', ')],
    ['Gateway status', item => item.parents.map(p => p.name + ' · ' + conditionText(p)).join('\n') || 'Not reported']]);
  table('TLS certificates', snapshot.certificates, [ns, name, ['Domains', item => item.domains.join(', ')],
    ['Ready', item => {
      const expired = item.expiresAt && Date.parse(item.expiresAt) <= Date.now();
      return badge(expired ? 'Expired' : item.ready ? 'Ready' : 'Not ready', expired ? 'bad' : item.ready ? 'good' : 'warn');
    }],
    ['Expires', item => date(item.expiresAt)], ['Renewal', item => date(item.renewAt)]]);
  table('Services', snapshot.services, [ns, name, ['Type', item => item.type], ['Cluster address', item => item.address],
    ['External address', item => item.external], ['Ports', item => item.ports]]);
}
function renderEvents() {
  table('Recent Kubernetes warnings', snapshot.events, [ns, ['Resource', item => item.object],
    ['Reason', item => item.reason], ['Occurrences', item => item.count], ['Last observed', item => date(item.timestamp)]],
    'Up to 200 most recent Warning events retained by Kubernetes. Historical warnings may describe a problem that has already recovered.');
}
function renderOverview() {
  renderDatabases(true);
  const concerns = [
    ...snapshot.nodes.filter(n => !n.ready || n.conditions.some(c =>
      ['MemoryPressure', 'DiskPressure', 'PIDPressure', 'NetworkUnavailable'].includes(c.type) && c.status === 'True'))
      .map(n => ({ name: n.name, namespace: '', reason: conditionText(n) })),
    ...snapshot.pods.filter(p => !p.ready && !p.deleting && p.phase !== 'Succeeded')
      .map(p => ({ ...p, reason: p.phase + ' ' + p.containers.map(c => c.reason).filter(Boolean).join(', ') })),
    ...snapshot.workloads.filter(w => w.ready < w.desired).map(w => ({ ...w, reason: w.kind + ' ready ' + w.ready + '/' + w.desired })),
    ...snapshot.databases.filter(d => !d.healthy || d.ha === 'Degraded or starting')
      .map(d => ({ ...d, reason: d.phase + ' · ' + d.ha })),
    ...snapshot.pvcs.filter(p => p.phase !== 'Bound').map(p => ({ ...p, reason: 'Volume claim ' + p.phase })),
    ...snapshot.backups.filter(b => b.phase === 'failed').map(b => ({ ...b, reason: 'Retained failed backup ' + b.createdAt }))
  ];
  const box = section('Resources needing attention');
  const items = filtered(concerns);
  if (!items.length) box.append(node('p', snapshot.errors.length
    ? 'No issues in the resources collected. Review collection warnings above.'
    : 'No readiness, volume binding, or retained backup failures detected.', 'muted'));
  else for (const item of items) box.append(node('p', (item.namespace ? item.namespace + ' / ' : '') + item.name + ' — ' + item.reason));
  const targets = section('Monitoring collection');
  targets.append(node('p', snapshot.metrics.scrapeTargets.length
    ? 'Prometheus reports unreachable scrape targets. Counts by job are shown below.'
    : 'No failing Prometheus targets were returned. Check collection warnings above for unavailable metrics.', 'note'));
  for (const item of snapshot.metrics.scrapeTargets) targets.append(node('p', item.labels.job + ' — ' + item.value + ' down'));
}
function render() {
  if (!snapshot) return;
  const summary = el('summary');
  summary.replaceChildren();
  const pods = snapshot.pods.filter(p => p.phase !== 'Succeeded' && !p.deleting);
  for (const [title, value, text] of [
    ['API readiness', snapshot.apiReady === null ? 'Unknown' : snapshot.apiReady ? 'Ready' : 'Not ready', snapshot.version || 'Version unavailable'],
    ['Nodes ready', snapshot.nodes.filter(n => n.ready).length + ' / ' + snapshot.nodes.length, 'Kubernetes Ready condition'],
    ['Active pods ready', pods.filter(p => p.ready).length + ' / ' + pods.length, 'Excludes completed and terminating pods'],
    ['Namespaces', snapshot.namespaces.length, 'Cluster-wide inventory'],
    ['PostgreSQL ready', snapshot.databases.filter(d => d.healthy).length + ' / ' + snapshot.databases.length, 'CloudNativePG Ready condition'],
    ['Volume claims bound', snapshot.pvcs.filter(p => p.phase === 'Bound').length + ' / ' + snapshot.pvcs.length, 'Persistent storage bindings']
  ]) {
    const card = node('article', undefined, 'card');
    card.append(node('h3', title), node('strong', value), node('p', text));
    summary.append(card);
  }
  el('errors').hidden = !snapshot.errors.length;
  el('errors').textContent = snapshot.errors.map(item => item.source + ' — ' + item.message).join(' · ');
  const tabs = el('tabs');
  tabs.replaceChildren();
  for (const title of views) {
    const button = node('button', title);
    button.type = 'button';
    button.setAttribute('aria-current', String(view === title));
    button.onclick = () => { view = title; saveLocation(); render(); };
    tabs.append(button);
  }
  el('content').replaceChildren();
  const renderers = {
    Overview: renderOverview, Nodes: renderNodes, Namespaces: renderNamespaces, Pods: renderPods,
    Workloads: renderWorkloads, PostgreSQL: () => renderDatabases(), Backups: renderBackups,
    Storage: renderStorage, Networking: renderNetworking, Events: renderEvents
  };
  renderers[view]();
}
function saveLocation() {
  const query = new URLSearchParams({ view: view.toLowerCase() });
  if (selectedNamespace) query.set('namespace', selectedNamespace);
  history.replaceState(null, '', '/infrastructure?' + query);
}
async function refresh() {
  if (loading) return;
  loading = true;
  el('refresh').disabled = true;
  try {
    const response = await fetch('/api/infrastructure', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load infrastructure.');
    snapshot = result;
    const selector = el('namespace');
    selector.replaceChildren(new Option('All namespaces', ''));
    for (const item of snapshot.namespaces.slice().sort((a, b) => a.name.localeCompare(b.name))) selector.append(new Option(item.name, item.name));
    selector.value = selectedNamespace;
    render();
    el('status').textContent = 'Updated ' + date(snapshot.checkedAt) + ' · ' + (paused ? 'Auto-refresh paused' : 'Refreshes every 30 seconds');
  } catch (error) {
    el('status').textContent = error.message + (snapshot ? ' Showing the previous snapshot.' : '');
  } finally {
    loading = false;
    el('refresh').disabled = false;
  }
}
el('namespace').onchange = event => { selectedNamespace = event.target.value; saveLocation(); render(); };
el('search').oninput = render;
el('refresh').onclick = refresh;
el('pause').onclick = () => {
  paused = !paused;
  el('pause').textContent = paused ? 'Resume auto-refresh' : 'Pause auto-refresh';
  if (snapshot) el('status').textContent = 'Updated ' + date(snapshot.checkedAt) + ' · ' + (paused ? 'Auto-refresh paused' : 'Refreshes every 30 seconds');
};
setInterval(() => {
  if (!paused && !document.hidden && !document.querySelector('#content details[open]')) void refresh();
}, 30000);
void refresh();
