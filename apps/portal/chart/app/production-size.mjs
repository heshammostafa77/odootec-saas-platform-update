// Project Settings → Production size: CPU and memory presets for the Production Odoo container and
// growing its database and rollback disks. Internal (Git) projects only; a SaaS subscription's size
// belongs to its plan in the Store, so the portal shows it read-only.
import { memoryLimitMiB, readWorkerLimits, workerLimitProblem, cronThreadsOf } from './worker-limits.mjs';
import { quantity } from './staging-capacity.mjs';

const MiB = 1024 * 1024, GiB = 1024 * MiB;

export const sizePresets = [
  { id: 'small', label: 'Small', cpu: '1', memoryMiB: 1024, requests: { cpu: '250m', memory: '512Mi' } },
  { id: 'medium', label: 'Medium', cpu: '2', memoryMiB: 2048, requests: { cpu: '500m', memory: '1Gi' } },
  { id: 'large', label: 'Large', cpu: '4', memoryMiB: 4096, requests: { cpu: '1', memory: '2Gi' } }
];
export const maxDiskGiB = 200;

const millis = value => { try { return Math.round(quantity(value ?? '0') * 1000); } catch { return 0; } };

// The size the Odoo container runs with now, and which preset it matches ('custom' otherwise).
export function currentSize(container) {
  const cpuMillis = millis(container?.resources?.limits?.cpu);
  const memoryMiB = memoryLimitMiB(container);
  const preset = sizePresets.find(p => millis(p.cpu) === cpuMillis && p.memoryMiB === memoryMiB);
  return { preset: preset?.id || 'custom', cpuMillis, memoryMiB,
    requests: { cpu: container?.resources?.requests?.cpu || null, memory: container?.resources?.requests?.memory || null } };
}

// The first reason this preset cannot be applied, or null. freeMemoryBytes: the worker's allocatable
// memory minus every other pod's request (this pod's own request is not counted against it).
export function sizeProblem(preset, { args, freeMemoryBytes, node }) {
  if (!preset) return 'Choose Small, Medium or Large.';
  const workers = Number(args?.find(arg => arg.startsWith('--workers='))?.split('=')[1]) || 0;
  const limits = readWorkerLimits(args);
  if (workers && limits) {
    const problem = workerLimitProblem(limits, { workers, cronThreads: cronThreadsOf(args), podMemoryMiB: preset.memoryMiB });
    if (problem) return 'The current Odoo Workers settings do not fit ' + preset.label + ': ' + problem + ' Change Odoo Workers first.';
  }
  const need = quantity(preset.requests.memory);
  if (Number.isFinite(freeMemoryBytes) && freeMemoryBytes < need) {
    return (node || 'The worker') + ' has ' + Math.max(0, Math.floor(freeMemoryBytes / MiB)) + ' MiB of memory free to reserve; ' +
      preset.label + ' reserves ' + Math.round(need / MiB) + ' MiB. Choose a smaller size or free capacity first.';
  }
  return null;
}

// Container resources for a preset, keeping anything else the container sets.
export function withSize(container, preset) {
  return { ...container, resources: { ...container.resources,
    limits: { ...container.resources?.limits, cpu: preset.cpu, memory: preset.memoryMiB + 'Mi' },
    requests: { ...container.resources?.requests, ...preset.requests } } };
}

// The first reason a disk cannot grow to targetGiB, or null. Disks only grow, on growable storage,
// within the free space of the worker that holds them.
export function diskProblem({ growable, currentBytes, targetGiB, freeBytes, label }) {
  if (!growable) return 'The ' + label + ' is on fixed storage and cannot grow. Move it to growable storage first.';
  if (!Number.isInteger(targetGiB) || targetGiB < 1 || targetGiB > maxDiskGiB) return 'Choose a whole number of GiB, up to ' + maxDiskGiB + '.';
  if (targetGiB * GiB <= currentBytes) return 'Disks can only grow. Choose more than ' + Math.round(currentBytes / GiB) + ' GiB.';
  const extra = targetGiB * GiB - currentBytes;
  if (freeBytes === null || freeBytes === undefined || Number.isNaN(freeBytes)) return 'Free space on the worker is unknown; try again shortly.';
  if (extra > freeBytes) return 'The worker has ' + Math.floor(freeBytes / GiB) + ' GiB free; growing the ' + label + ' to ' +
    targetGiB + ' GiB needs ' + Math.ceil(extra / GiB) + ' GiB.';
  return null;
}

export const gib = bytes => Math.round(bytes / GiB * 10) / 10;

// A disk can grow when it is a CSI volume whose StorageClass allows expansion: OpenEBS LVM (hmlab-lvm)
// on HMLAB, DigitalOcean Block Storage, and so on. The provider is not hard-coded.
export function expandableVolume(pv, storageClasses) {
  if (!pv?.spec?.csi) return false;
  return storageClasses.some(c => c.metadata?.name === pv.spec.storageClassName && c.allowVolumeExpansion === true);
}
// The worker a node-local volume lives on; null for network block storage, which can attach anywhere.
export function volumeNode(pv) {
  return pv?.spec?.nodeAffinity?.required?.nodeSelectorTerms?.[0]?.matchExpressions
    ?.find(e => ['kubernetes.io/hostname', 'openebs.io/nodename'].includes(e.key))?.values?.[0] || null;
}
// Bytes a disk may grow by: the class's CSIStorageCapacity on that worker for node-local volumes (null when
// unknown), and Infinity for network block storage, whose capacity the cloud provisions.
export function growthRoom(pv, capacities) {
  const node = volumeNode(pv);
  if (!node) return Infinity;
  const free = capacities.filter(c => c.storageClassName === pv.spec.storageClassName &&
    c.nodeTopology?.matchLabels?.['kubernetes.io/hostname'] === node && c.capacity).map(c => quantity(c.capacity));
  return free.length ? Math.max(...free) : null;
}

// A database import grows the environment's disks to fit the checked database (its real size in PostgreSQL,
// attachments included). Database disk: twice the database plus 2 GiB for PostgreSQL's log and growth. Rollback disk:
// 3.5 times the database, because a build needs room for twice the database next to the snapshot it keeps.
export const importDiskGiB = bytes => ({ database: Math.min(maxDiskGiB, Math.ceil(2 * bytes / GiB + 2)),
  rollback: Math.min(maxDiskGiB, Math.ceil(3.5 * bytes / GiB)) });

// Returns { problem } when the database cannot fit, { waiting } while the database disk grows, or {} when ready.
// grow: false only looks. A disk that cannot grow is fine as long as the database fits it (headroom is best effort).
// Trials and SaaS subscriptions keep the disks of their plan.
export async function importDisks({ k, ns, environment, data, bytes, grow }) {
  if (!bytes) return {};
  const list = async path => { const r = await k(path); return r.status === 200 ? r.data.items : []; };
  const claims = '/api/v1/namespaces/' + ns + '/persistentvolumeclaims', cluster = '/apis/postgresql.cnpg.io/v1/namespaces/' + ns + '/clusters/' + environment + '-db';
  const [database, databaseClaims, rollback, classes, capacities] = await Promise.all([k(cluster),
    list(claims + '?' + new URLSearchParams({ labelSelector: 'cnpg.io/cluster=' + environment + '-db' })), k(claims + '/' + environment + '-build-backups'),
    list('/apis/storage.k8s.io/v1/storageclasses'), list('/apis/storage.k8s.io/v1/csistoragecapacities')]);
  const bound = databaseClaims.filter(c => c.status?.phase === 'Bound' && c.metadata?.labels?.['cnpg.io/pvcRole'] !== 'PG_WAL');
  if (database.status !== 200 || !bound.length) return { problem: 'Could not read the database disk. Try again shortly.' };
  const target = importDiskGiB(bytes), planned = data?.trial === 'true' || data?.saasOrderId || data?.saasWorkspaceOrderId;
  const capacity = claim => quantity(claim.status?.capacity?.storage || claim.spec.resources.requests.storage);
  const problemFor = async (claim, currentBytes, targetGiB, label) => {
    if (planned) return 'The ' + label + ' belongs to the plan of this environment.';
    const pv = claim.spec.volumeName && (await k('/api/v1/persistentvolumes/' + claim.spec.volumeName)).data;
    return diskProblem({ growable: expandableVolume(pv, classes), currentBytes, targetGiB, freeBytes: pv ? growthRoom(pv, capacities) : null, label });
  };
  const patch = async (path, body) => (await k(path, body, 'PATCH')).status === 200;

  const current = Math.min(...bound.map(capacity)), fits = bytes + 512 * MiB <= current;
  const requested = quantity(database.data.spec?.storage?.size || '0');
  let waiting = false;
  if (current < target.database * GiB) {
    let problem = null;
    if (requested >= target.database * GiB) waiting = true; // Already asked to grow.
    else {
      for (const claim of bound) problem ||= await problemFor(claim, capacity(claim), target.database, 'database disk');
      if (!problem && grow) {
        if (await patch(cluster, { metadata: { resourceVersion: database.data.metadata?.resourceVersion }, spec: { storage: { size: target.database + 'Gi' } } })) waiting = true;
        else problem = 'Kubernetes refused to grow the database disk (the storage quota may be full).';
      }
    }
    if (problem && !fits) return { problem: 'The imported database needs ' + gib(bytes) + ' GiB, but the database disk has ' + gib(current) + ' GiB. ' + problem };
  }
  // The rollback disk only matters to later builds; its file system grows when a build next mounts it.
  if (grow && rollback.status === 200) {
    const size = quantity(rollback.data.spec.resources.requests.storage);
    if (size < target.rollback * GiB && !await problemFor(rollback.data, size, target.rollback, 'rollback disk') &&
        !await patch(claims + '/' + environment + '-build-backups', { spec: { resources: { requests: { storage: target.rollback + 'Gi' } } } }))
      console.error('Import disks: could not grow the rollback disk of', environment);
  }
  return waiting ? { waiting: 'Growing the database disk to ' + target.database + ' GiB for the imported database', fits } : {};
}
