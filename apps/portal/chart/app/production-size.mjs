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
  if (!Number.isFinite(freeBytes)) return 'Free space on the worker is unknown; try again shortly.';
  if (extra > freeBytes) return 'The worker has ' + Math.floor(freeBytes / GiB) + ' GiB free; growing the ' + label + ' to ' +
    targetGiB + ' GiB needs ' + Math.ceil(extra / GiB) + ' GiB.';
  return null;
}

export const gib = bytes => Math.round(bytes / GiB * 10) / 10;
