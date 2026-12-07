// Oracle OCI cost model for Infrastructure → Oracle OCI Cost. Everything is an editable input; the defaults
// are list prices and the worker sizing measured on HMLAB (odoo19ee-test load tests, 2026-12-02).
// 1 OCPU = 2 vCPU, and a Kubernetes CPU is one vCPU, so a pod CPU costs half an OCPU.

export type Prices = {
 ocpuHour:number; memoryGbHour:number; blockGbMonth:number; blockVpuGbMonth:number; blockVpus:number;
 objectGbMonth:number; archiveGbMonth:number; archivedPercent:number; okeClusterHour:number; loadBalancerHour:number; loadBalancerMbpsHour:number; loadBalancerMbps:number;
 sarPerUsd:number;
};
export type Sizing = {workerCpu:number; workerMemoryMiB:number; baseCpu:number; baseMemoryMiB:number;
 concurrentLowPerWorker:number; concurrentHighPerWorker:number; namedPerWorker:number};
export type Cluster = {
 nodeOcpus:number; nodeMemoryGb:number; autoNodeSize:boolean; bootVolumeGb:number; minVolumeGb:number; usablePercent:number; spareNode:boolean; wholeNodes:boolean;
 platformCpu:number; platformMemoryGb:number; platformBlockGb:number; platformObjectGb:number;
};
export type Kind = 'projects'|'saas'|'demos';
// One shared PostgreSQL server (saas-db-N for SaaS clients, demos-shared-db for demos): a primary and a standby, each
// with a data volume and a WAL volume, serving up to perServer clients (HMLAB, 2026-12-05).
export type SharedDb = {instances:number; cpu:number; memoryGb:number; dataGb:number; walGb:number};
export type Unit = {
 shared:boolean; perServer:number; count:number; workers:number; hosting:'shared'|'dedicated'; sharedReservePercent:number; hours:number;
 postgresCpu:number; postgresMemoryGb:number; extraEnvironments:number; extraCpu:number; extraMemoryGb:number;
 blockGb:number; volumes:number; objectGb:number;
};
// Odoo.sh shared-hosting list prices in USD (odoo.sh/pricing, read 2026-12-03). Everything is editable.
export type OdooSh = {
 billing:'annual'|'monthly';
 workerAnnual:number; gbAnnual:number; stagingAnnual:number; dedicatedAnnual:number;
 workerMonthly:number; gbMonthly:number; stagingMonthly:number; dedicatedMonthly:number;
};
export type Inputs = {prices:Prices; sizing:Sizing; sharedDb:SharedDb; cluster:Cluster; units:Record<Kind,Unit>; odoosh:OdooSh};

export const HOURS_PER_MONTH = 730;
export const kinds:Kind[] = ['projects','saas','demos'];
export const kindLabels:Record<Kind,string> = {projects:'OdooTec Projects', saas:'SaaS clients', demos:'Demo clients'};

// OCI list prices in USD (pay as you go). OCI charges the same price in every commercial region, Jeddah and
// Riyadh included.
export const defaultPrices:Prices = {
 ocpuHour:0.03, memoryGbHour:0.002, blockGbMonth:0.0255, blockVpuGbMonth:0.0017, blockVpus:10,
 // Backups older than about 30 days of a 90-day retention (two thirds) move to the Archive tier.
 objectGbMonth:0.0255, archiveGbMonth:0.0026, archivedPercent:67,
 // OKE Basic cluster (free; Enhanced is $0.10/h and can be switched on in place) and the Network Load Balancer (no hourly charge).
 okeClusterHour:0, loadBalancerHour:0, loadBalancerMbpsHour:0, loadBalancerMbps:10,
 sarPerUsd:3.7504
};

export const defaultOdooSh:OdooSh = {
 billing:'annual',
 workerAnnual:57.6, gbAnnual:0.2, stagingAnnual:14.4, dedicatedAnnual:480,
 workerMonthly:72, gbMonthly:0.25, stagingMonthly:18, dedicatedMonthly:600
};

export const defaultInputs:Inputs = {
 prices:defaultPrices,
 odoosh:defaultOdooSh,
 // Odoo limits per HTTP worker plus a base for the main, live-chat and cron processes (sizing proposal 2026-12-02;
 // base 512 -> 384 MiB on 2026-12-07 so one worker is the 768 MiB HMLAB now gives SaaS clients and projects).
 // Users per worker from the same tests: 6 to 8 heavy users active at once; Odoo's own rule of 25 named users.
 // 2 instances at 250m CPU and 1.5 GiB each, 15 GB data and 5 GB WAL volumes (providers/hmlab/manifests/saas/shared-databases.yaml).
 sharedDb:{instances:2, cpu:0.25, memoryGb:1.5, dataGb:15, walGb:5},
 sizing:{workerCpu:0.5, workerMemoryMiB:384, baseCpu:0.5, baseMemoryMiB:384, concurrentLowPerWorker:6, concurrentHighPerWorker:8, namedPerWorker:25},
 cluster:{nodeOcpus:4, nodeMemoryGb:32, autoNodeSize:true, bootVolumeGb:50, minVolumeGb:50, usablePercent:85, spareNode:true, wholeNodes:true,
  // Portal, Store, billing, Demos engine, gateway, monitoring and cluster services.
  platformCpu:6, platformMemoryGb:16, platformBlockGb:200, platformObjectGb:200},
 units:{
  projects:{shared:false, perServer:1, count:5, workers:2, hosting:'shared', sharedReservePercent:50, hours:HOURS_PER_MONTH, postgresCpu:1, postgresMemoryGb:0.75,
   extraEnvironments:1, extraCpu:1, extraMemoryGb:1.25, blockGb:30, volumes:1, objectGb:90},
  // SaaS clients on a shared server have no volume of their own (database on the server, files in the database,
  // rollback snapshots in object storage), so 0 volumes: its data size (10 GB) is billed through the server and only
  // used for the Odoo.sh comparison. The cap is 25 clients per server. Demos keep a 2 GiB volume each.
  saas:{shared:true, perServer:25, count:5, workers:1, hosting:'shared', sharedReservePercent:50, hours:HOURS_PER_MONTH, postgresCpu:1, postgresMemoryGb:1,
   extraEnvironments:0, extraCpu:0, extraMemoryGb:0, blockGb:10, volumes:0, objectGb:30},
  demos:{shared:true, perServer:50, count:5, workers:1, hosting:'shared', sharedReservePercent:50, hours:HOURS_PER_MONTH, postgresCpu:0.5, postgresMemoryGb:1,
   extraEnvironments:0, extraCpu:0, extraMemoryGb:0, blockGb:5, volumes:1, objectGb:0}
 }
};

// Users one client supports with this many workers (a threaded single worker counts as one).
export function usersFor(sizing:Sizing, workers:number){
 const n = Math.max(1, workers);
 return {concurrentLow:Math.floor(n * sizing.concurrentLowPerWorker), concurrentHigh:Math.floor(n * sizing.concurrentHighPerWorker),
  named:Math.floor(n * sizing.namedPerWorker)};
}

// Odoo container limits for a worker count. 1 worker runs threaded (one process), still sized as one worker.
export function odooSize(sizing:Sizing, workers:number){
 const n = Math.max(1, workers);
 return {cpu:sizing.baseCpu + n * sizing.workerCpu, memoryGb:(sizing.baseMemoryMiB + n * sizing.workerMemoryMiB) / 1024};
}

// A client's share of its shared PostgreSQL server. Servers are whole: ceil(count / perServer) of them, so the share is
// the server cost over the clients actually on it; a type with none yet shows the share of a full server. Block volumes
// are billed at the smallest OCI size each (2 instances x data and WAL volumes).
export function sharedShare(i:Inputs, u:Unit){
 const d = i.sharedDb, per = Math.max(1, u.perServer);
 const divisor = u.count > 0 ? u.count / Math.ceil(u.count / per) : per;
 const volumeGb = d.instances * (Math.max(d.dataGb, i.cluster.minVolumeGb) + Math.max(d.walGb, i.cluster.minVolumeGb));
 return {servers:u.count > 0 ? Math.ceil(u.count / per) : 0, cpu:d.instances * d.cpu / divisor, memoryGb:d.instances * d.memoryGb / divisor, blockGb:volumeGb / divisor, serverVolumeGb:volumeGb};
}

const vcpuHour = (p:Prices) => p.ocpuHour / 2;
// Block volumes a client owns: with a shared server and no volume of its own, none.
const ownBlockGb = (u:Unit, minVolumeGb:number) => u.shared && u.volumes === 0 ? 0 : Math.max(u.blockGb, u.volumes * minVolumeGb);
const blockRate = (p:Prices) => p.blockGbMonth + p.blockVpus * p.blockVpuGbMonth;
// Object storage rate: the archived share of backups is billed at the Archive price.
const objectRate = (p:Prices) => p.objectGbMonth * (1 - p.archivedPercent / 100) + p.archiveGbMonth * p.archivedPercent / 100;

export type UnitCost = {
 kind:Kind; count:number; blockGb:number; cpu:number; memoryGb:number; reservedCpu:number; reservedMemoryGb:number;
 compute:number; block:number; object:number; direct:number; platformShare:number; perUnit:number; total:number;
};
export type Estimate = {
 units:UnitCost[]; nodes:number; nodeOcpus:number; nodeMemoryGb:number; bootVolumes:number; fixedTotal:number; nodeCost:number; computeTotal:number; platformFixed:number; platformCompute:number;
 storageTotal:number; total:number; reservedCpu:number; reservedMemoryGb:number; capacityCpu:number; capacityMemoryGb:number;
};

// Node sizes tried when the node size is chosen automatically: E5 Flex allows 1 to 94 OCPUs and up to 64 GB per OCPU.
export const nodeShapes = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32].flatMap(ocpus => [8, 16].map(perOcpu => ({ocpus, memoryGb:ocpus * perOcpu})));

const finite = (value:number) => Number.isFinite(value) && value >= 0;

export function validInputs(i:Inputs){
 const numbers = [...Object.values(i.prices), ...Object.values(i.sizing), ...Object.values(i.sharedDb), ...Object.values(i.odoosh).filter(v => typeof v === 'number'),
  i.cluster.nodeOcpus, i.cluster.nodeMemoryGb, i.cluster.bootVolumeGb, i.cluster.minVolumeGb, i.cluster.platformCpu, i.cluster.platformMemoryGb, i.cluster.platformBlockGb, i.cluster.platformObjectGb,
  ...kinds.flatMap(k => {const u = i.units[k]; return [u.count, u.workers, u.hours, u.postgresCpu, u.postgresMemoryGb, u.extraEnvironments,
   u.extraCpu, u.extraMemoryGb, u.blockGb, u.volumes, u.objectGb, u.sharedReservePercent, u.perServer];})];
 return numbers.every(finite) && i.cluster.nodeOcpus > 0 && i.cluster.nodeMemoryGb > 0 && i.cluster.usablePercent > 0 &&
  i.cluster.usablePercent <= 100 && Number.isInteger(i.sharedDb.instances) && i.sharedDb.instances >= 1 && kinds.every(k => i.units[k].hours <= HOURS_PER_MONTH && i.units[k].sharedReservePercent <= 100 && i.prices.archivedPercent <= 100 &&
  Number.isInteger(i.units[k].count) && Number.isInteger(i.units[k].perServer) && i.units[k].perServer >= 1 && Number.isInteger(i.units[k].volumes) && Number.isInteger(i.units[k].workers) && i.units[k].workers >= 1);
}

// Monthly estimate. Compute is what the nodes must hold: limits on Dedicated, the reserved share of limits on
// Shared, scaled by the hours each unit runs. With whole nodes, the node bill is shared out in proportion to
// each unit's reserved capacity; the platform's own services and fixed charges are shared by compute cost.
export function estimate(i:Inputs):Estimate{
 const p = i.prices, c = i.cluster;
 const rows = kinds.map(kind => {
  const u = i.units[kind], odoo = odooSize(i.sizing, u.workers);
  const share = u.shared ? sharedShare(i, u) : null;
  const cpu = odoo.cpu + (share ? share.cpu : u.postgresCpu) + u.extraEnvironments * u.extraCpu;
  const memoryGb = odoo.memoryGb + (share ? share.memoryGb : u.postgresMemoryGb) + u.extraEnvironments * u.extraMemoryGb;
  const reserve = u.hosting === 'dedicated' ? 1 : u.sharedReservePercent / 100, time = u.hours / HOURS_PER_MONTH;
  return {kind, u, cpu, memoryGb, reservedCpu:cpu * reserve * time, reservedMemoryGb:memoryGb * reserve * time};
 });
 const usable = c.usablePercent / 100;
 // A node must hold the largest client's whole size and the largest platform service (about 2 vCPU and 4 GB).
 const biggestCpu = Math.max(2, ...rows.filter(r => r.u.count > 0).map(r => r.cpu));
 const biggestMemory = Math.max(4, ...rows.filter(r => r.u.count > 0).map(r => r.memoryGb));
 const reservedCpu = rows.reduce((s, r) => s + r.reservedCpu * r.u.count, 0) + c.platformCpu;
 const reservedMemoryGb = rows.reduce((s, r) => s + r.reservedMemoryGb * r.u.count, 0) + c.platformMemoryGb;
 const plan = (ocpus:number, memoryGb:number) => {
  const nodeVcpu = ocpus * 2 * usable, nodeMemory = memoryGb * usable;
  const needed = Math.max(1, Math.ceil(Math.max(reservedCpu / nodeVcpu, reservedMemoryGb / nodeMemory) - 1e-9));
  const nodes = needed + (c.spareNode ? 1 : 0);
  const fits = nodeVcpu >= biggestCpu && nodeMemory >= biggestMemory;
  return {ocpus, memoryGb, nodes, fits, cost:nodes * ((ocpus * p.ocpuHour + memoryGb * p.memoryGbHour) * HOURS_PER_MONTH + c.bootVolumeGb * blockRate(p))};
 };
 // Automatic: the cheapest node size (compute plus boot volumes) that fits the largest client; fewer nodes on a tie.
 const chosen = c.autoNodeSize
  ? nodeShapes.map(shape => plan(shape.ocpus, shape.memoryGb)).filter(option => option.fits)
   .sort((a, b) => a.cost - b.cost || a.nodes - b.nodes)[0] ?? plan(c.nodeOcpus, c.nodeMemoryGb)
  : plan(c.nodeOcpus, c.nodeMemoryGb);
 const nodes = chosen.nodes;
 const nodeCost = nodes * (chosen.ocpus * p.ocpuHour + chosen.memoryGb * p.memoryGbHour) * HOURS_PER_MONTH;
 // Without whole nodes, pay only for the reserved capacity grossed up by the usable share of a node.
 const rate = (cpu:number, mem:number) => (cpu * vcpuHour(p) + mem * p.memoryGbHour) * HOURS_PER_MONTH / usable;
 const exact = rate(reservedCpu, reservedMemoryGb);
 const computeTotal = c.wholeNodes ? nodeCost : exact;
 // Each unit's share of the compute bill follows its share of the exact cost.
 const scale = exact > 0 ? computeTotal / exact : 0;
 const platformCompute = rate(c.platformCpu, c.platformMemoryGb) * scale;
 const platformFixed = (p.okeClusterHour + p.loadBalancerHour + p.loadBalancerMbps * p.loadBalancerMbpsHour) * HOURS_PER_MONTH +
  c.platformBlockGb * blockRate(p) + c.platformObjectGb * objectRate(p);
 // Each worker node has its own boot volume, part of the platform's fixed cost.
 const bootVolumes = nodes * c.bootVolumeGb * blockRate(p);
 const units = rows.map(r => {
  const compute = rate(r.reservedCpu, r.reservedMemoryGb) * scale;
  // OCI block volumes are at least minVolumeGb each, so small clients pay for the minimum per volume.
  // A client on a shared server also carries its share of the server's volumes.
  const blockGb = ownBlockGb(r.u, c.minVolumeGb) + (r.u.shared ? sharedShare(i, r.u).blockGb : 0);
  const block = blockGb * blockRate(p), object = r.u.objectGb * objectRate(p);
  return {kind:r.kind, count:r.u.count, blockGb, cpu:r.cpu, memoryGb:r.memoryGb, reservedCpu:r.reservedCpu, reservedMemoryGb:r.reservedMemoryGb,
   compute, block, object, direct:compute + block + object, platformShare:0, perUnit:0, total:0};
 });
 const directAll = units.reduce((s, u) => s + u.direct * u.count, 0);
 const platform = platformFixed + bootVolumes + platformCompute;
 for (const u of units) {
  // A client type with none in the mix shows only its own cost: what adding one would cost before the shared part moves.
  u.platformShare = directAll > 0 && u.count > 0 ? platform * u.direct / directAll : 0;
  u.perUnit = u.direct + u.platformShare;
  u.total = u.perUnit * u.count;
 }
 const storageTotal = units.reduce((s, u) => s + (u.block + u.object) * u.count, 0);
 return {units, nodes, nodeOcpus:chosen.ocpus, nodeMemoryGb:chosen.memoryGb, bootVolumes, nodeCost, computeTotal, platformFixed, platformCompute,
  fixedTotal:platform, storageTotal, total:computeTotal + platformFixed + bootVolumes + storageTotal, reservedCpu, reservedMemoryGb,
  capacityCpu:nodes * chosen.ocpus * 2 * usable, capacityMemoryGb:nodes * chosen.memoryGb * usable};
}

// Saved edits merge over the defaults so new fields keep their default values.
export function mergeInputs(saved:unknown):Inputs{
 const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Inputs>;
 const pick = <T extends object>(base:T, value:unknown):T => {
  const out = {...base} as Record<string,unknown>, v = (value && typeof value === 'object' ? value : {}) as Record<string,unknown>;
  for (const key of Object.keys(base)) if (typeof v[key] === typeof out[key]) out[key] = v[key];
  return out as T;
 };
 const units = {} as Record<Kind,Unit>;
 for (const k of kinds) units[k] = pick(defaultInputs.units[k], (s.units as Record<string,unknown>|undefined)?.[k]);
 for (const k of kinds) if (!['shared','dedicated'].includes(units[k].hosting)) units[k].hosting = 'shared';
 const odoosh = pick(defaultInputs.odoosh, s.odoosh);
 if (!['annual','monthly'].includes(odoosh.billing)) odoosh.billing = 'annual';
 return {odoosh, prices:pick(defaultInputs.prices, s.prices), sizing:pick(defaultInputs.sizing, s.sizing), sharedDb:pick(defaultInputs.sharedDb, s.sharedDb), cluster:pick(defaultInputs.cluster, s.cluster), units};
}

// What the same client would cost on Odoo.sh (USD per month): workers, storage (the client's disk size) and staging
// environments at the chosen billing period, plus the flat Dedicated price when the client is Dedicated. Odoo.sh
// includes backups, monitoring and CI in these prices; the Enterprise licence is extra on both sides.
export function odooShCost(i:Inputs, kind:Kind){
 const u = i.units[kind], o = i.odoosh, monthly = o.billing === 'monthly';
 const worker = monthly ? o.workerMonthly : o.workerAnnual, gb = monthly ? o.gbMonthly : o.gbAnnual;
 const staging = monthly ? o.stagingMonthly : o.stagingAnnual, dedicated = monthly ? o.dedicatedMonthly : o.dedicatedAnnual;
 return u.workers * worker + u.blockGb * gb + u.extraEnvironments * staging + (u.hosting === 'dedicated' ? dedicated : 0);
}

// Bill of materials: the OCI components the inputs need, with quantity, unit price and monthly cost. The rows add
// up to the estimate's total.
export type BomRow = {group:string; name:string; detail:string; quantity:number; unit:string; unitPrice:number; monthly:number};
export function billOfMaterials(i:Inputs, e:Estimate):BomRow[]{
 const p = i.prices, c = i.cluster, usable = c.usablePercent / 100, rows:BomRow[] = [];
 const add = (group:string, name:string, detail:string, quantity:number, unit:string, unitPrice:number) => {
  if (quantity > 0) rows.push({group, name, detail, quantity, unit, unitPrice, monthly:quantity * unitPrice});
 };
 const tier = p.blockVpus === 10 ? 'Balanced' : p.blockVpus === 0 ? 'Lower Cost' : p.blockVpus + ' VPU';
 const gb = (value:number) => value.toLocaleString('en-US', {maximumFractionDigits:1});
 // Compute: whole worker nodes (E5 Flex OCPU and memory are billed separately), or the exact reserved capacity.
 if (c.wholeNodes) {
  const shape = e.nodes + ' × ' + e.nodeOcpus + ' OCPU / ' + e.nodeMemoryGb + ' GB' + (c.spareNode ? ', one is spare' : '');
  add('Kubernetes', 'Worker nodes: OCPU', 'E5 Flex, ' + shape, e.nodes * e.nodeOcpus, 'OCPU', p.ocpuHour * HOURS_PER_MONTH);
  add('Kubernetes', 'Worker nodes: memory', 'E5 Flex, ' + shape, e.nodes * e.nodeMemoryGb, 'GB', p.memoryGbHour * HOURS_PER_MONTH);
 } else {
  add('Kubernetes', 'Compute: OCPU', 'reserved capacity, no whole-node rounding', e.reservedCpu / 2 / usable, 'OCPU', p.ocpuHour * HOURS_PER_MONTH);
  add('Kubernetes', 'Compute: memory', 'reserved capacity, no whole-node rounding', e.reservedMemoryGb / usable, 'GB', p.memoryGbHour * HOURS_PER_MONTH);
 }
 rows.push({group:'Kubernetes', name:p.okeClusterHour > 0 ? 'OKE cluster (Enhanced)' : 'OKE cluster (Basic)', detail:'control plane' + (p.okeClusterHour > 0 ? '' : ', free; can be upgraded to Enhanced in place'),
  quantity:1, unit:'cluster', unitPrice:p.okeClusterHour * HOURS_PER_MONTH, monthly:p.okeClusterHour * HOURS_PER_MONTH});
 const lbHour = p.loadBalancerHour + p.loadBalancerMbps * p.loadBalancerMbpsHour;
 rows.push({group:'Network', name:lbHour > 0 ? 'Flexible Load Balancer' : 'Network Load Balancer', detail:lbHour > 0 ? p.loadBalancerMbps + ' Mbps' : 'no hourly charge; egress is free up to 10 TB',
  quantity:1, unit:'load balancer', unitPrice:lbHour * HOURS_PER_MONTH, monthly:lbHour * HOURS_PER_MONTH});
 const block = blockRate(p), object = objectRate(p);
 add('Storage', 'Boot volumes', e.nodes + ' nodes × ' + c.bootVolumeGb + ' GB, ' + tier, e.nodes * c.bootVolumeGb, 'GB', block);
 add('Storage', 'Platform block volumes', tier, c.platformBlockGb, 'GB', block);
 const archived = p.archivedPercent / 100;
 const objectRows = (group:string, name:string, totalGb:number) => {
  add(group, name + ': Object Storage Standard', 'recent backups', totalGb * (1 - archived), 'GB', p.objectGbMonth);
  add(group, name + ': Object Storage Archive', 'older backups', totalGb * archived, 'GB', p.archiveGbMonth);
 };
 objectRows('Storage', 'Platform backups', c.platformObjectGb);
 for (const u of e.units) {
  const unit = i.units[u.kind];
  if (unit.shared) {
   const share = sharedShare(i, unit), own = ownBlockGb(unit, c.minVolumeGb);
   add('Storage', kindLabels[u.kind] + ': shared database volumes', share.servers + ' server' + (share.servers === 1 ? '' : 's') + ' × ' + gb(share.serverVolumeGb) + ' GB (' + i.sharedDb.instances + ' instances, data and WAL), ' + tier, share.serverVolumeGb * share.servers, 'GB', block);
   add('Storage', kindLabels[u.kind] + ': block volumes', unit.count + ' clients × ' + unit.volumes + ' volume' + (unit.volumes === 1 ? '' : 's') + ', ' + gb(own) + ' GB billed each, ' + tier, own * u.count, 'GB', block);
  } else add('Storage', kindLabels[u.kind] + ': block volumes', unit.count + ' clients × ' + unit.volumes + ' volume' + (unit.volumes === 1 ? '' : 's') + ', ' + gb(u.blockGb) + ' GB billed each, ' + tier, u.blockGb * u.count, 'GB', block);
  objectRows('Storage', kindLabels[u.kind] + ' backups', unit.objectGb * u.count);
 }
 return rows;
}
