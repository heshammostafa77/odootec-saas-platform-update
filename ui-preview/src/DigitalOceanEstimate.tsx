import {useState} from 'react';
import {text,type Row,type Snapshot} from './infrastructure-data';
import {metricValue} from './monitor-data';
import {saasCapacityInputs,workerCapacity} from './saas-capacity';

const workerPlans = [
 {name:'Basic Regular', cpu:4, memory:8, cost:48, allocatable:6},
 {name:'Basic Regular', cpu:8, memory:16, cost:96, allocatable:13},
 {name:'General Purpose', cpu:4, memory:16, cost:126, allocatable:13},
 {name:'Memory-Optimized', cpu:4, memory:32, cost:168, allocatable:28},
 {name:'General Purpose', cpu:8, memory:32, cost:252, allocatable:28}
];
const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const storageRate = 0.10;
const instancePresets = [10, 20, 30, 50, 60];
export const monthlyVolumeCost = (bytes:number) => usd.format(bytes / 1024 ** 3 * storageRate);

export function Figure({label,value,detail,tone}:{label:string;value:string;detail:string;tone:string}){
 return <article className={'infra-figure infra-figure-'+tone}>
  <p>{label}</p><strong>{value}</strong><small>{detail}</small>
 </article>;
}

const planLabel = (plan:typeof workerPlans[number]) => plan.name+' · '+plan.cpu+' vCPU · '+plan.memory+' GiB';
const allocatableMemory = (value:unknown) => {
 const match = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi)?$/.exec(String(value));
 if(!match)return NaN;
 const divisors:Record<string,number>={Ki:1024**2,Mi:1024,Gi:1};
 return Number(match[1])/(divisors[match[2]] ?? 1024**3);
};

export function DigitalOceanEstimate({snapshot}:{snapshot:Snapshot}){
 const workerNames=snapshot.capacity?.workers.map(row=>text(row.name)) ?? [];
 const workers=snapshot.nodes.filter(node=>workerNames.includes(String(node.name)));
 const sizing=saasCapacityInputs(snapshot);
 const [overlap,setOverlap]=useState(true),[sizeForOutage,setSizeForOutage]=useState(true);
 const [plan,setPlan]=useState(1),[nodes,setNodes]=useState('2'),[tenants,setTenants]=useState('10');
 const [storage,setStorage]=useState('20'),[extras,setExtras]=useState('0'),[direct,setDirect]=useState('0');
 const [margin,setMargin]=useState('60'),[ha,setHa]=useState(true);
 const worker=workerPlans[plan];
 const tenantCount=Number(tenants);
 const capacity=sizing?.complete?workerCapacity(worker,sizing,overlap):null;
 const targetValid=Number.isSafeInteger(tenantCount)&&tenantCount>0;
 const requiredWorkers=(slots:number)=>{
  if(!targetValid||slots<=0)return null;
  const workers=Math.ceil(tenantCount/slots)+1;
  return Number.isSafeInteger(workers)?workers:null;
 };
 const workerCount=sizeForOutage?requiredWorkers(capacity?.slots??0):Number(nodes);
 const workerCountValid=workerCount!==null&&Number.isSafeInteger(workerCount)&&workerCount>0;
 const poolSize=capacity&&workerCountValid?capacity.slots*workerCount:null;
 const afterOutage=capacity&&workerCountValid?capacity.slots*(workerCount-1):null;
 const plannedStorage=sizing?.complete?Math.max(...sizing.capacity.map(item=>(item.project??0)+(item.backup??0))):null;
 const sumStorage=(key:'project'|'backup')=>{
  const values=sizing?.capacity.map(item=>item[key]);
  return values?.every(value=>value!==null)?values.reduce<number>((sum,value)=>sum+(value??0),0):null;
 };
 const shared=(ha?40:0)+12+5+Number(extras);
 const volumeCost=Number(storage)*storageRate*tenantCount;
 const costForWorkers=(count:number,rate:number)=>count*rate+shared+volumeCost;
 const monthly=workerCount===null?NaN:costForWorkers(workerCount,worker.cost);
 const perTenant=monthly/tenantCount;
 const price=(perTenant+Number(direct))/(1-Number(margin)/100);
 const infrastructureInputsValid=targetValid&&[storage,extras].every(value=>value!==''&&Number.isFinite(Number(value))&&Number(value)>=0);
 const priceInputsValid=[direct,margin].every(value=>value!==''&&Number.isFinite(Number(value))&&Number(value)>=0)&&Number(margin)<=99;
 const amount=(value:number)=>infrastructureInputsValid&&Number.isFinite(value)?usd.format(value):'—';
 return <section className="infra-section infra-estimate" aria-labelledby="do-estimate-title">
  <h2 id="do-estimate-title">DigitalOcean cost estimate</h2>
  <p className="infra-note">USD per month. Adjust the scenario to compare migration costs and set a SaaS price.</p>
  <div className="infra-controls infra-estimate-fields">
   <label>Target SaaS instances<input type="number" min="1" step="1" value={tenants} onChange={event=>setTenants(event.target.value)}/></label>
   <label>Worker plan<select value={plan} onChange={event=>setPlan(Number(event.target.value))}>
    {workerPlans.map((item,index)=><option key={planLabel(item)} value={index}>{planLabel(item)} · {usd.format(item.cost)}/mo</option>)}
   </select></label>
  </div>
  <div className="infra-controls infra-target-presets" role="group" aria-label="Instance count presets">
   {instancePresets.map(value=><button key={value} type="button" aria-pressed={tenantCount===value}
    onClick={()=>setTenants(String(value))}>{value}</button>)}
  </div>
  <label className="infra-estimate-check infra-capacity-option"><input type="checkbox" checked={sizeForOutage}
   onChange={event=>setSizeForOutage(event.target.checked)}/> Size for one worker unavailable</label>
  {!sizeForOutage&&<div className="infra-controls"><label>Workers<input type="number" min="1" step="1" value={nodes} onChange={event=>setNodes(event.target.value)}/></label></div>}
  <div className="infra-figure-grid">
   <Figure label={sizeForOutage?'Workers required':'Selected workers'} value={workerCountValid?String(workerCount):'—'}
    detail={afterOutage===null?'Capacity data required':`${afterOutage} instances fit with one worker unavailable`} tone="teal"/>
   <Figure label="Cluster infrastructure" value={workerCountValid?amount(monthly):'—'}
    detail={workerCountValid&&infrastructureInputsValid?`${usd.format(workerCount*worker.cost)} workers · ${usd.format(volumeCost)} volumes · ${usd.format(shared)} shared services`:'Workers, volumes and shared services'} tone="blue"/>
   <Figure label="Infrastructure per instance" value={workerCountValid?amount(perTenant):'—'} detail="Shared costs spread across paying instances" tone="teal"/>
   <Figure label="Price per instance" value={workerCountValid&&priceInputsValid?amount(price):'—'} detail={`At ${margin || '0'}% gross margin, including direct costs entered below`} tone="purple"/>
  </div>
  <details className="infra-estimate-inputs">
   <summary>Adjust pricing assumptions</summary>
   <div className="infra-estimate-fields infra-controls">
    <label>Volume GiB per instance<input type="number" min="0" step="any" value={storage} onChange={event=>setStorage(event.target.value)}/></label>
    <label>Other shared costs ($/mo)<input type="number" min="0" step="any" value={extras} onChange={event=>setExtras(event.target.value)}/></label>
    <label>Direct costs per instance ($/mo)<input type="number" min="0" step="any" value={direct} onChange={event=>setDirect(event.target.value)}/></label>
    <label>Gross margin (%)<input type="number" min="0" max="99" step="any" value={margin} onChange={event=>setMargin(event.target.value)}/></label>
   </div>
   <label className="infra-estimate-check"><input type="checkbox" checked={ha} onChange={event=>setHa(event.target.checked)}/> High-availability control plane ($40/month)</label>
   <p className="infra-note">Includes one $12 load balancer, $5 for Spaces and $0.10 per provisioned GiB. Enter licensing, support and additional services in the cost fields as applicable. Taxes and usage overages vary.</p>
  </details>
  {(!infrastructureInputsValid||!priceInputsValid||(!sizeForOutage&&!workerCountValid))&&
   <p role="status" className="infra-warning">Use positive whole numbers for the instance and worker counts, nonnegative costs and a gross margin from 0% to 99%.</p>}
  {sizeForOutage&&capacity?.slots===0&&<p role="status" className="infra-warning">This plan has no instance capacity with the current job reserves. Select a larger worker plan.</p>}
  {sizeForOutage&&!capacity&&<p role="status" className="infra-note">Worker sizing will be available when the linked SaaS project inventory is complete.</p>}
  <p className="infra-note">Each selected worker provides about {worker.allocatable} GiB allocatable to pods. Failover estimates assume the remaining workers can reattach tenant volumes and restart workloads.</p>
  <div className="infra-worker-map">
   <h3>SaaS capacity by worker plan</h3>
   <p className="infra-note">Based on running Production projects linked to SaaS Subscriptions, including test subscriptions with running workloads.</p>
   {sizing?.complete && capacity ? <>
    <div className="infra-figure-grid">
     <Figure label="Linked Production projects" value={String(sizing.capacity.length)} detail="Running projects in the sizing baseline" tone="blue"/>
     <Figure label="Selected worker pool" value={poolSize===null?'—':String(poolSize)} detail={poolSize===null?'Enter the worker count above':`Estimated instances · ${poolSize-capacity.slots} with one worker unavailable`} tone="teal"/>
     <Figure label="Linked project storage" value={metricValue((sumStorage('project')??0)+(sumStorage('backup')??0),'bytes')} detail={metricValue(sumStorage('project'),'bytes')+' project volumes · '+metricValue(sumStorage('backup'),'bytes')+' build backup volumes'} tone="purple"/>
    </div>
    {poolSize!==null&&tenantCount>poolSize&&<p className="infra-warning" role="status">The target exceeds the selected worker pool’s estimated capacity.</p>}
    {!sizeForOutage&&afterOutage!==null&&poolSize!==null&&targetValid&&tenantCount<=poolSize&&tenantCount>afterOutage&&
     <p className="infra-warning" role="status">The selected pool falls short of the target when one worker is unavailable.</p>}
    <label className="infra-estimate-check infra-capacity-option"><input type="checkbox" checked={overlap} onChange={event=>setOverlap(event.target.checked)}/> Allow one build and one backup to overlap on each worker</label>
    <p className="infra-note">Per instance, the model budgets {metricValue(sizing.cpu,'cores')}, {metricValue(sizing.memory,'bytes')} and up to {sizing.volumes} attached volumes. It uses the highest request or current usage plus 25%, whichever is larger. Each worker sets aside 20% of CPU and RAM, two volume slots and {metricValue(capacity.reserve.cpu,'cores')} plus {metricValue(capacity.reserve.memory,'bytes')} for job activity.</p>
    <div className="infra-table-wrap"><table><thead><tr>
     <th scope="col">Worker plan</th><th scope="col">Monthly cost</th><th scope="col">Estimated instances per worker</th><th scope="col">Limiting resource</th><th scope="col">Persistent storage per full worker</th><th scope="col">Workers for target with one unavailable</th><th scope="col">Target monthly cost</th>
    </tr></thead><tbody>{workerPlans.map(item=>{
     const estimate=workerCapacity(item,sizing,overlap);
     const required=requiredWorkers(estimate.slots);
     return <tr key={planLabel(item)}><th scope="row">{planLabel(item)}</th><td>{usd.format(item.cost)}</td><td><strong>{estimate.slots}</strong></td><td>{estimate.limiting}</td><td>{metricValue(estimate.slots*(plannedStorage??0),'bytes')}</td><td>{required??'—'}</td><td>{required===null?'—':amount(costForWorkers(required,item.cost))}</td></tr>;
    })}</tbody></table></div>
    <p className="infra-note">Keep {metricValue(capacity.reserve.scratch,'bytes')} of worker disk free for temporary job files, in addition to container images and node services. Persistent storage in the table uses the largest current project and build backup volume total per tenant. Capacity assumes the modeled jobs and workload size. Validate peak traffic, failover, disk performance and other workloads sharing the pool. <a href="https://docs.digitalocean.com/products/volumes/details/limits/">DigitalOcean volume limits</a></p>
   </>:<p className="infra-note">Capacity estimates need live SaaS project requests and volume inventory.</p>}
   {!!sizing?.capacity.length&&<details className="infra-estimate-inputs">
    <summary>Storage and usage by linked project</summary>
    <p className="infra-note">Project and build backup volumes use provisioned storage. Scheduled backups in object storage and temporary worker scratch are separate. Size the object store using backup frequency and retention.</p>
    <div className="infra-table-wrap"><table><thead><tr>
     <th scope="col">SaaS project</th><th scope="col">CPU used</th><th scope="col">Memory used</th><th scope="col">Project volumes</th><th scope="col">Build backup volumes</th><th scope="col">Monthly volume cost</th>
    </tr></thead><tbody>{sizing.capacity.map(({row,measuredCpu,measuredMemory,project,backup})=><tr key={text(row.name)}>
     <th scope="row"><bdi>{text(row.displayName||row.name)}</bdi></th><td>{metricValue(measuredCpu,'cores')}</td><td>{metricValue(measuredMemory,'bytes')}</td><td>{metricValue(project,'bytes')}</td><td>{metricValue(backup,'bytes')}</td><td>{project===null||backup===null?'—':monthlyVolumeCost(project+backup)}</td>
    </tr>)}</tbody><tfoot><tr><th scope="row" colSpan={3}>Total provisioned</th><td>{metricValue(sumStorage('project'),'bytes')}</td><td>{metricValue(sumStorage('backup'),'bytes')}</td><td>{sumStorage('project')===null||sumStorage('backup')===null?'—':monthlyVolumeCost((sumStorage('project')??0)+(sumStorage('backup')??0))}</td></tr></tfoot></table></div>
   </details>}
  </div>
  {!!workers.length&&<div className="infra-worker-map">
   <h3>HMLAB worker comparison</h3>
   <p className="infra-note">Closest by relative CPU and allocatable RAM difference. The capacity match meets both figures by vCPU count and pod RAM. CPU performance and region availability vary.</p>
   <div className="infra-table-wrap"><table><thead><tr>
    <th scope="col">HMLAB worker</th><th scope="col">Allocatable</th><th scope="col">Closest listed plan</th><th scope="col">Lowest-cost listed capacity match</th>
   </tr></thead><tbody>{workers.map(node=>{
    const allocatable=node.allocatable as Row|undefined;
    const rawCpu=String(allocatable?.cpu),cpu=rawCpu.endsWith('m')?Number(rawCpu.slice(0,-1))/1000:Number(rawCpu);
    const memory=allocatableMemory(allocatable?.memory);
    const comparable=cpu>0&&memory>0;
    const distance=(item:typeof workerPlans[number])=>Math.abs(item.cpu/cpu-1)+Math.abs(item.allocatable/memory-1);
    const closest=comparable?[...workerPlans].sort((a,b)=>distance(a)-distance(b)||a.cost-b.cost)[0]:undefined;
    const match=comparable?workerPlans.find(item=>item.cpu>=cpu&&item.allocatable>=memory):undefined;
    const renderPlan=(item:typeof workerPlans[number]|undefined)=>item?<>{planLabel(item)}<small className="infra-resource-detail">{item.allocatable} GiB allocatable · {usd.format(item.cost)}/mo</small></>:'—';
    return <tr key={String(node.name)}><td>{String(node.name)}</td><td>{comparable?`${cpu} vCPU · ${memory.toFixed(2)} GiB`:'—'}</td><td>{renderPlan(closest)}</td><td>{renderPlan(match)}</td></tr>;
   })}</tbody></table></div>
  </div>}
  <p className="infra-price-links">Rates checked November 13, 2026.
   {' '}<a href="https://www.digitalocean.com/pricing/droplets">Workers</a>
   {' · '}<a href="https://www.digitalocean.com/pricing/kubernetes">Kubernetes</a>
   {' · '}<a href="https://docs.digitalocean.com/products/volumes/details/pricing/">Volumes</a>
   {' · '}<a href="https://docs.digitalocean.com/products/spaces/details/pricing/">Spaces</a>
   {' · '}<a href="https://docs.digitalocean.com/products/kubernetes/details/limits/">Worker limits</a>
  </p>
 </section>;
}
