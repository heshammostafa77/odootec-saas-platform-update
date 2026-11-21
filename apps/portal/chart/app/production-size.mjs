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
