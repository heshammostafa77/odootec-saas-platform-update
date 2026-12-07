import {useEffect,useState} from 'react';
import {Figure} from './DigitalOceanEstimate';
import {billOfMaterials,estimate,kindLabels,kinds,mergeInputs,odooShCost,odooSize,sharedShare,usersFor,validInputs,type Cluster,type Inputs,type Kind,type OdooSh,type Prices,type SharedDb,type Sizing,type Unit} from './oci-cost';

const storageKey = 'oci-cost-estimate-v4';
const readSaved = ():Inputs => { try { const raw = localStorage.getItem(storageKey); return mergeInputs(raw ? JSON.parse(raw) : null); } catch { return mergeInputs(null); } };
const usdFormat = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});
const sarFormat = new Intl.NumberFormat('en-US',{style:'currency',currency:'SAR',maximumFractionDigits:2});
const fixed = (value:number, digits = 2) => Number.isFinite(value) ? value.toLocaleString('en-US',{maximumFractionDigits:digits}) : '—';

function Field({label,value,onChange,step = 'any',min = 0,max}:{label:string;value:number;onChange:(value:number)=>void;step?:string;min?:number;max?:number}){
 const [draft,setDraft] = useState(String(value));
 useEffect(() => { if (Number(draft) !== value) setDraft(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
 return <label>{label}<input type="number" inputMode="decimal" min={min} max={max} step={step} value={draft}
  onChange={event => { setDraft(event.target.value); const n = Number(event.target.value); if (event.target.value !== '' && Number.isFinite(n)) onChange(n); }}/></label>;
}

export function OciCostEstimate(){
 const [inputs,setInputs] = useState<Inputs>(readSaved);
 useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(inputs)); } catch { /* storage unavailable: edits last until reload */ } }, [inputs]);
 const valid = validInputs(inputs), result = valid ? estimate(inputs) : null, rate = inputs.prices.sarPerUsd;
 const money = (usd:number) => <span style={{overflowWrap:'normal',whiteSpace:'nowrap'}}>{sarFormat.format(usd * rate)}<small className="infra-resource-detail">{usdFormat.format(usd)}</small></span>;
 const both = (usd:number) => sarFormat.format(usd * rate) + ' · ' + usdFormat.format(usd);
 const setPrice = (key:keyof Prices) => (value:number) => setInputs(i => ({...i, prices:{...i.prices, [key]:value}}));
 const setOdooSh = <K extends keyof OdooSh>(key:K) => (value:OdooSh[K]) => setInputs(i => ({...i, odoosh:{...i.odoosh, [key]:value}}));
 const setSharedDb = (key:keyof SharedDb) => (value:number) => setInputs(i => ({...i, sharedDb:{...i.sharedDb, [key]:value}}));
 const setSizing = (key:keyof Sizing) => (value:number) => setInputs(i => ({...i, sizing:{...i.sizing, [key]:value}}));
 const setCluster = <K extends keyof Cluster>(key:K) => (value:Cluster[K]) => setInputs(i => ({...i, cluster:{...i.cluster, [key]:value}}));
 const setUnit = <K extends keyof Unit>(kind:Kind, key:K) => (value:Unit[K]) => setInputs(i => ({...i, units:{...i.units, [kind]:{...i.units[kind], [key]:value}}}));
 const row = (kind:Kind) => result?.units.find(u => u.kind === kind);
 const userCount = (kind:Kind) => usersFor(inputs.sizing, inputs.units[kind].workers);
 const users = (kind:Kind) => { const u = userCount(kind); return u.concurrentLow === u.concurrentHigh ? String(u.concurrentLow) : u.concurrentLow + '–' + u.concurrentHigh; };
 const named = (kind:Kind) => 'up to ' + userCount(kind).named;
 const totalConcurrent = (() => { const t = kinds.reduce((s, k) => { const u = userCount(k), n = inputs.units[k].count; return [s[0] + u.concurrentLow * n, s[1] + u.concurrentHigh * n]; }, [0, 0]); return t[0] === t[1] ? String(t[0]) : t[0] + '–' + t[1]; })();
 const totalNamed = 'up to ' + kinds.reduce((s, k) => s + userCount(k).named * inputs.units[k].count, 0);
 const bom = result ? billOfMaterials(inputs, result) : [];
 const bomTotal = bom.reduce((t, r) => t + r.monthly, 0);
 const sh = (kind:Kind) => odooShCost(inputs, kind);
 const shTotal = valid ? kinds.reduce((t, k) => t + sh(k) * inputs.units[k].count, 0) : 0;
 const saving = result ? shTotal - result.total : 0;
 const pct = (value:number, of:number) => of > 0 ? Math.round(value / of * 100) + '%' : '—';
 const one = (kind:Kind) => kind === 'projects' ? 'One project' : kind === 'saas' ? 'One SaaS client' : 'One demo client';
 return <section className="infra-section infra-estimate" aria-labelledby="oci-estimate-title">
  <h2 id="oci-estimate-title">Oracle OCI cost estimate (Saudi Arabia)</h2>
  <p className="infra-note">Monthly cost in SAR and USD. Every number below can be changed, and the totals update as you type. Your edits are kept in this browser.</p>
  <div className="infra-figure-grid">
   <Figure label="Total per month" value={result ? sarFormat.format(result.total * rate) : '—'} detail={result ? usdFormat.format(result.total) + ' · ' + result.nodes + ' worker node' + (result.nodes === 1 ? '' : 's') : 'Check the inputs'} tone="blue"/>
   <Figure label="Fixed platform cost" value={result ? sarFormat.format(result.fixedTotal * rate) : '—'} detail={result ? usdFormat.format(result.fixedTotal) + ' · paid whatever the number of clients, shared by them' : '—'} tone="blue"/>
   <Figure label="Same clients on Odoo.sh" value={result ? sarFormat.format(shTotal * rate) : '—'} detail={result ? usdFormat.format(shTotal) + ' · OCI ' + (saving >= 0 ? 'saves ' : 'costs more by ') + both(Math.abs(saving)) : '—'} tone="blue"/>
   {kinds.map(kind => { const u = row(kind); const none = u?.count === 0; return <Figure key={kind} label={none ? one(kind) + ': adding one' : one(kind)}
    value={u ? sarFormat.format((none ? u.direct : u.perUnit) * rate) : '—'}
    detail={u ? usdFormat.format(none ? u.direct : u.perUnit) + (none ? ' · its own compute and storage, none in this mix yet' : ' · all ' + u.count + ': ' + both(u.total)) : '—'}
    tone={kind === 'projects' ? 'teal' : kind === 'saas' ? 'purple' : 'amber'}/>; })}
  </div>
  {!valid && <p role="status" className="infra-warning">Use zero or positive numbers, whole numbers for counts and workers (at least 1 worker), hours up to 730 and percentages up to 100.</p>}

  <div className="infra-table-wrap"><table style={{minWidth:1100}}><thead><tr>
   <th scope="col" style={{overflowWrap:'normal'}}>Client type</th><th scope="col" style={{overflowWrap:'normal'}}>Count</th><th scope="col" style={{overflowWrap:'normal'}}>Workers</th><th scope="col" style={{overflowWrap:'normal'}}>Concurrent users</th><th scope="col" style={{overflowWrap:'normal'}}>Named users</th><th scope="col" style={{overflowWrap:'normal'}}>Hosting</th><th scope="col" style={{overflowWrap:'normal'}}>Size per client</th>
   <th scope="col" style={{overflowWrap:'normal'}}>Compute</th><th scope="col" style={{overflowWrap:'normal'}}>Storage</th><th scope="col" style={{overflowWrap:'normal'}}>Platform share</th><th scope="col" style={{overflowWrap:'normal'}}>Per client</th><th scope="col" style={{overflowWrap:'normal'}}>Monthly total</th>
  </tr></thead><tbody>{kinds.map(kind => { const u = row(kind), unit = inputs.units[kind]; return <tr key={kind}>
   <th scope="row">{kindLabels[kind]}</th><td>{unit.count}</td><td>{unit.workers}</td><td>{users(kind)}</td><td>{named(kind)}</td><td>{unit.hosting === 'shared' ? 'Shared' : 'Dedicated'}</td>
   <td>{u ? fixed(u.cpu, 1) + ' CPU · ' + fixed(u.memoryGb, 1) + ' GB' : '—'}</td>
   <td>{u ? money(u.compute) : '—'}</td><td>{u ? money(u.block + u.object) : '—'}</td><td>{u ? money(u.platformShare) : '—'}</td>
   <td><strong>{u ? money(u.perUnit) : '—'}</strong></td><td><strong>{u ? money(u.total) : '—'}</strong></td>
  </tr>; })}</tbody>{result && <tfoot><tr><th scope="row" colSpan={3}>Total</th><td>{totalConcurrent}</td><td>{totalNamed}</td><td colSpan={2}></td><td>{money(result.computeTotal)}</td><td>{money(result.storageTotal)}</td>
   <td>{money(result.platformFixed + result.bootVolumes + result.platformCompute)}</td><td></td><td><strong>{money(result.total)}</strong></td></tr></tfoot>}</table></div>
  {result && <p className="infra-note">Worker nodes: {result.nodes} × {result.nodeOcpus} OCPU ({result.nodeOcpus * 2} vCPU) and {result.nodeMemoryGb} GB{inputs.cluster.autoNodeSize ? ', the cheapest size for this mix' : ''}{inputs.cluster.spareNode ? ', including one spare node so a node can fail' : ''}. Reserved {fixed(result.reservedCpu, 1)} of {fixed(result.capacityCpu, 1)} usable vCPU and {fixed(result.reservedMemoryGb, 1)} of {fixed(result.capacityMemoryGb, 1)} usable GB. Platform share is the Kubernetes cluster, load balancer, node boot volumes and OdooTec's own services (portal, Store, billing, Demos engine, monitoring), split by each client's direct cost.</p>}

  {result && <>
   <h3>Compared with Odoo.sh</h3>
   <div className="infra-table-wrap"><table style={{minWidth:760}}><thead><tr>
    <th scope="col" style={{overflowWrap:'normal'}}>Client type</th><th scope="col" style={{overflowWrap:'normal'}}>Count</th><th scope="col" style={{overflowWrap:'normal'}}>OCI per client</th><th scope="col" style={{overflowWrap:'normal'}}>Odoo.sh per client</th><th scope="col" style={{overflowWrap:'normal'}}>Saving per client</th><th scope="col" style={{overflowWrap:'normal'}}>OCI total</th><th scope="col" style={{overflowWrap:'normal'}}>Odoo.sh total</th><th scope="col" style={{overflowWrap:'normal'}}>Saving</th>
   </tr></thead><tbody>{kinds.map(kind => { const u = row(kind); const other = sh(kind); return <tr key={kind}>
    <th scope="row">{kindLabels[kind]}</th><td>{inputs.units[kind].count}</td><td>{u ? money(u.perUnit) : '—'}</td><td>{money(other)}</td>
    <td>{u ? money(other - u.perUnit) : '—'}<small className="infra-resource-detail">{u ? pct(other - u.perUnit, other) : ''}</small></td>
    <td><strong>{u ? money(u.total) : '—'}</strong></td><td><strong>{money(other * inputs.units[kind].count)}</strong></td>
    <td>{u ? money(other * u.count - u.total) : '—'}</td>
   </tr>; })}</tbody><tfoot><tr><th scope="row" colSpan={5}>Total</th><td><strong>{money(result.total)}</strong></td><td><strong>{money(shTotal)}</strong></td><td><strong>{money(saving)}</strong><small className="infra-resource-detail">{pct(saving, shTotal)}</small></td></tr></tfoot></table></div>
   <p className="infra-note">Odoo.sh price for the same client: its workers, its disk size as Odoo.sh storage, and its staging environments, at the {inputs.odoosh.billing} billing prices below. A positive saving means OCI is cheaper. A negative one means Odoo.sh is cheaper, which happens with few clients because the OCI platform cost is paid whatever the number of clients. Odoo.sh includes backups in three locations, monitoring, CI, shell and the online editor in its price. Our OCI cost leaves out our own support and operations time, VAT and profit, and the Odoo Enterprise licence is extra on both sides. Odoo.sh worker sizes are not published, so the comparison assumes one worker covers about the same load as ours.</p>
  </>}

  {result && <>
   <h3>Oracle OCI components</h3>
   <div className="infra-table-wrap"><table style={{minWidth:900}}><thead><tr>
    <th scope="col" style={{overflowWrap:'normal'}}>Group</th><th scope="col" style={{overflowWrap:'normal'}}>Component</th><th scope="col">Size or shape</th><th scope="col" style={{overflowWrap:'normal'}}>Quantity</th><th scope="col" style={{overflowWrap:'normal'}}>Unit price per month</th><th scope="col" style={{overflowWrap:'normal'}}>Monthly cost</th>
   </tr></thead><tbody>{bom.map((r, n) => <tr key={n}>
    <td>{r.group}</td><th scope="row">{r.name}</th><td>{r.detail}</td><td>{fixed(r.quantity, 1)} {r.unit}</td><td>{money(r.unitPrice)}</td><td><strong>{money(r.monthly)}</strong></td>
   </tr>)}</tbody><tfoot><tr><th scope="row" colSpan={5}>Total</th><td><strong>{money(bomTotal)}</strong><small className="infra-resource-detail">{Math.abs(bomTotal - result.total) < 1e-6 ? 'matches the estimate' : 'differs from the estimate'}</small></td></tr></tfoot></table></div>
   <p className="infra-note">Each line is an Oracle product at its list price, so the list can be used to price the setup in Oracle's own cost estimator. PostgreSQL, the Odoo pods, the portal, Store, billing, Demos engine and monitoring run inside the worker nodes, so they add no separate Oracle charge. Outbound data up to 10 TB a month is free and not counted.</p>
  </>}

  <details className="infra-estimate-inputs" open>
   <summary>Client types</summary>
   {kinds.map(kind => { const unit = inputs.units[kind], odoo = odooSize(inputs.sizing, unit.workers); return <div key={kind}>
    <h3>{kindLabels[kind]}</h3>
    <div className="infra-estimate-fields infra-controls">
     <Field label="How many" step="1" value={unit.count} onChange={setUnit(kind,'count')}/>
     <Field label="Odoo workers each" step="1" min={1} value={unit.workers} onChange={setUnit(kind,'workers')}/>
     <label>Hosting<select value={unit.hosting} onChange={event => setUnit(kind,'hosting')(event.target.value as Unit['hosting'])}>
      <option value="shared">Shared</option><option value="dedicated">Dedicated</option></select></label>
     {unit.hosting === 'shared' && <Field label="Shared: % of size reserved" max={100} value={unit.sharedReservePercent} onChange={setUnit(kind,'sharedReservePercent')}/>}
     <Field label="Hours running per month (730 = always)" max={730} value={unit.hours} onChange={setUnit(kind,'hours')}/>
     {kind !== 'projects' && <label className="infra-estimate-check"><input type="checkbox" checked={unit.shared} onChange={event => setUnit(kind,'shared')(event.target.checked)}/> Database on a shared server</label>}
     {unit.shared ? <Field label="Clients per shared server" step="1" min={1} value={unit.perServer} onChange={setUnit(kind,'perServer')}/> : <>
      <Field label="PostgreSQL CPU" value={unit.postgresCpu} onChange={setUnit(kind,'postgresCpu')}/>
      <Field label="PostgreSQL memory (GB)" value={unit.postgresMemoryGb} onChange={setUnit(kind,'postgresMemoryGb')}/></>}
     {kind === 'projects' && <>
      <Field label="Staging environments each" step="1" value={unit.extraEnvironments} onChange={setUnit(kind,'extraEnvironments')}/>
      <Field label="Staging CPU each" value={unit.extraCpu} onChange={setUnit(kind,'extraCpu')}/>
      <Field label="Staging memory each (GB)" value={unit.extraMemoryGb} onChange={setUnit(kind,'extraMemoryGb')}/>
     </>}
     <Field label="Disk (block volume GB)" value={unit.blockGb} onChange={setUnit(kind,'blockGb')}/>
     <Field label="Block volumes each" step="1" value={unit.volumes} onChange={setUnit(kind,'volumes')}/>
     <Field label="Backups (object storage GB)" value={unit.objectGb} onChange={setUnit(kind,'objectGb')}/>
    </div>
    <p className="infra-note">Odoo with {unit.workers} worker{unit.workers === 1 ? '' : 's'}: {fixed(odoo.cpu, 2)} CPU and {fixed(odoo.memoryGb, 2)} GB. About {users(kind)} concurrent users, {named(kind)} named users. {unit.shared && (() => { const share = sharedShare(inputs, unit); return 'Database share: ' + fixed(share.cpu, 2) + ' CPU, ' + fixed(share.memoryGb, 2) + ' GB and ' + fixed(share.blockGb, 1) + ' GB of volumes (' + (share.servers || 1) + ' shared server' + (share.servers > 1 ? 's' : '') + ' at ' + unit.perServer + ' clients each). '; })()}Disk billed: {fixed(row(kind)?.blockGb ?? NaN, 0)} GB ({unit.volumes} volume{unit.volumes === 1 ? '' : 's'}, at least {inputs.cluster.minVolumeGb} GB each on OCI).</p>
   </div>; })}
  </details>

  <details className="infra-estimate-inputs">
   <summary>Shared database server</summary>
   <div className="infra-estimate-fields infra-controls">
    <Field label="Instances (primary + standbys)" step="1" min={1} value={inputs.sharedDb.instances} onChange={setSharedDb('instances')}/>
    <Field label="CPU per instance" value={inputs.sharedDb.cpu} onChange={setSharedDb('cpu')}/>
    <Field label="Memory per instance (GB)" value={inputs.sharedDb.memoryGb} onChange={setSharedDb('memoryGb')}/>
    <Field label="Data volume per instance (GB)" value={inputs.sharedDb.dataGb} onChange={setSharedDb('dataGb')}/>
    <Field label="WAL volume per instance (GB)" value={inputs.sharedDb.walGb} onChange={setSharedDb('walGb')}/>
   </div>
   <p className="infra-note">What HMLAB runs today for SaaS clients (saas-db-N, up to 25 clients each) and for demos (demos-shared-db): two PostgreSQL instances on different workers, 250m CPU, 1 GiB reserved and a 1.5 GiB limit each (demos grow up to 3 GiB per instance), 15 GB data and 5 GB WAL volumes. Their cost is shared by the clients on the server, so a SaaS client no longer pays for a database of its own and has no volume of its own. Projects keep their own database. Staging databases (saas-staging-db-N) are not included.</p>
  </details>

  <details className="infra-estimate-inputs">
   <summary>Worker sizing</summary>
   <div className="infra-estimate-fields infra-controls">
    <Field label="CPU per worker" value={inputs.sizing.workerCpu} onChange={setSizing('workerCpu')}/>
    <Field label="Memory per worker (MiB)" value={inputs.sizing.workerMemoryMiB} onChange={setSizing('workerMemoryMiB')}/>
    <Field label="Base CPU (main, live chat, cron)" value={inputs.sizing.baseCpu} onChange={setSizing('baseCpu')}/>
    <Field label="Base memory (MiB)" value={inputs.sizing.baseMemoryMiB} onChange={setSizing('baseMemoryMiB')}/>
   </div>
   <div className="infra-estimate-fields infra-controls">
    <Field label="Concurrent users per worker (low)" value={inputs.sizing.concurrentLowPerWorker} onChange={setSizing('concurrentLowPerWorker')}/>
    <Field label="Concurrent users per worker (high)" value={inputs.sizing.concurrentHighPerWorker} onChange={setSizing('concurrentHighPerWorker')}/>
    <Field label="Named users per worker" value={inputs.sizing.namedPerWorker} onChange={setSizing('namedPerWorker')}/>
   </div>
   <p className="infra-note">Defaults come from the HMLAB load tests (odoo19ee-test with Sales, Accounting, Inventory and Website, 2 and 4 workers): about 6 to 8 heavy users active at the same moment per worker. Named users use Odoo's rule of about 25 per worker; a team in Odoo all day needs more workers, occasional users fewer. Only 2 and 4 workers were measured; other counts are scaled.</p>
  </details>

  <details className="infra-estimate-inputs">
   <summary>Cluster and platform</summary>
   <div className="infra-estimate-fields infra-controls">
    {!inputs.cluster.autoNodeSize && <>
     <Field label="Node OCPUs (1 OCPU = 2 vCPU)" value={inputs.cluster.nodeOcpus} onChange={setCluster('nodeOcpus')}/>
     <Field label="Node memory (GB)" value={inputs.cluster.nodeMemoryGb} onChange={setCluster('nodeMemoryGb')}/>
    </>}
    <Field label="Boot volume per node (GB)" value={inputs.cluster.bootVolumeGb} onChange={setCluster('bootVolumeGb')}/>
    <Field label="Smallest block volume (GB)" value={inputs.cluster.minVolumeGb} onChange={setCluster('minVolumeGb')}/>
    <Field label="Usable % of each node" max={100} value={inputs.cluster.usablePercent} onChange={setCluster('usablePercent')}/>
    <Field label="Platform services CPU" value={inputs.cluster.platformCpu} onChange={setCluster('platformCpu')}/>
    <Field label="Platform services memory (GB)" value={inputs.cluster.platformMemoryGb} onChange={setCluster('platformMemoryGb')}/>
    <Field label="Platform disk (GB)" value={inputs.cluster.platformBlockGb} onChange={setCluster('platformBlockGb')}/>
    <Field label="Platform backups (object GB)" value={inputs.cluster.platformObjectGb} onChange={setCluster('platformObjectGb')}/>
   </div>
   <label className="infra-estimate-check"><input type="checkbox" checked={inputs.cluster.autoNodeSize} onChange={event => setCluster('autoNodeSize')(event.target.checked)}/> Choose the cheapest node size automatically</label>
   <label className="infra-estimate-check"><input type="checkbox" checked={inputs.cluster.wholeNodes} onChange={event => setCluster('wholeNodes')(event.target.checked)}/> Pay for whole worker nodes</label>
   <label className="infra-estimate-check"><input type="checkbox" checked={inputs.cluster.spareNode} onChange={event => setCluster('spareNode')(event.target.checked)}/> Keep one spare node for failures</label>
  </details>

  <details className="infra-estimate-inputs">
   <summary>Odoo.sh prices (USD)</summary>
   <div className="infra-estimate-fields infra-controls">
    <label>Billing<select value={inputs.odoosh.billing} onChange={event => setOdooSh('billing')(event.target.value as OdooSh['billing'])}>
     <option value="annual">Annual</option><option value="monthly">Monthly</option></select></label>
    <Field label="Worker per month (annual billing)" value={inputs.odoosh.workerAnnual} onChange={setOdooSh('workerAnnual')}/>
    <Field label="Storage GB per month (annual)" value={inputs.odoosh.gbAnnual} onChange={setOdooSh('gbAnnual')}/>
    <Field label="Staging environment per month (annual)" value={inputs.odoosh.stagingAnnual} onChange={setOdooSh('stagingAnnual')}/>
    <Field label="Dedicated per month (annual)" value={inputs.odoosh.dedicatedAnnual} onChange={setOdooSh('dedicatedAnnual')}/>
    <Field label="Worker per month (monthly billing)" value={inputs.odoosh.workerMonthly} onChange={setOdooSh('workerMonthly')}/>
    <Field label="Storage GB per month (monthly)" value={inputs.odoosh.gbMonthly} onChange={setOdooSh('gbMonthly')}/>
    <Field label="Staging environment per month (monthly)" value={inputs.odoosh.stagingMonthly} onChange={setOdooSh('stagingMonthly')}/>
    <Field label="Dedicated per month (monthly)" value={inputs.odoosh.dedicatedMonthly} onChange={setOdooSh('dedicatedMonthly')}/>
   </div>
   <p className="infra-note">Shared hosting list prices from odoo.sh/pricing on 3 December 2026. Dedicated clients add the flat Dedicated price on top of their workers, storage and staging (Odoo.sh does not say how the two combine). Shared allows up to 16 workers and 512 GB. The Odoo Enterprise licence is not included.</p>
  </details>

  <details className="infra-estimate-inputs">
   <summary>Oracle prices (USD) and exchange rate</summary>
   <div className="infra-estimate-fields infra-controls">
    <Field label="SAR per USD" value={inputs.prices.sarPerUsd} onChange={setPrice('sarPerUsd')}/>
    <Field label="Compute OCPU per hour" value={inputs.prices.ocpuHour} onChange={setPrice('ocpuHour')}/>
    <Field label="Memory GB per hour" value={inputs.prices.memoryGbHour} onChange={setPrice('memoryGbHour')}/>
    <Field label="Block volume GB per month" value={inputs.prices.blockGbMonth} onChange={setPrice('blockGbMonth')}/>
    <Field label="Block performance per VPU per GB-month" value={inputs.prices.blockVpuGbMonth} onChange={setPrice('blockVpuGbMonth')}/>
    <Field label="Block VPUs (10 = Balanced)" value={inputs.prices.blockVpus} onChange={setPrice('blockVpus')}/>
    <Field label="Object storage GB per month" value={inputs.prices.objectGbMonth} onChange={setPrice('objectGbMonth')}/>
    <Field label="Archive storage GB per month" value={inputs.prices.archiveGbMonth} onChange={setPrice('archiveGbMonth')}/>
    <Field label="Backups moved to Archive (%)" max={100} value={inputs.prices.archivedPercent} onChange={setPrice('archivedPercent')}/>
    <Field label="Kubernetes cluster per hour (0 = Basic)" value={inputs.prices.okeClusterHour} onChange={setPrice('okeClusterHour')}/>
    <Field label="Load balancer per hour (0 = Network LB)" value={inputs.prices.loadBalancerHour} onChange={setPrice('loadBalancerHour')}/>
    <Field label="Load balancer per Mbps per hour" value={inputs.prices.loadBalancerMbpsHour} onChange={setPrice('loadBalancerMbpsHour')}/>
    <Field label="Load balancer bandwidth (Mbps)" value={inputs.prices.loadBalancerMbps} onChange={setPrice('loadBalancerMbps')}/>
   </div>
   <p className="infra-note">OCI charges the same list price in every commercial region, including Jeddah and Riyadh. The first 10 TB of outbound data each month is free, so it is not counted. Defaults are Oracle's list prices updated 2 November 2026; Oracle prices SAR at 3.7504 per USD. Free tiers (one 10 Mbps load balancer, 200 GB of block storage) are not deducted. Prices exclude VAT, support and any Oracle discounts.</p>
   <p className="infra-note">Cost savings built into the defaults, with no loss of service quality: OKE Basic cluster (free) instead of Enhanced, which can be upgraded to Enhanced in place later if the SLA or extra features are needed; one block volume per client, because OCI bills at least 50 GB for each volume; backups older than about 30 days moved to the Archive tier (restores from Archive take hours); and the Network Load Balancer, which has no hourly charge and passes TLS through to our ingress.</p>
  </details>
  <div className="infra-controls"><button type="button" onClick={() => setInputs(mergeInputs(null))}>Reset to defaults</button></div>
  <p className="infra-price-links">Prices: <a href="https://www.oracle.com/sa/cloud/price-list/">OCI price list</a> · <a href="https://www.oracle.com/sa/cloud/costestimator.html">OCI cost estimator</a></p>
 </section>;
}

