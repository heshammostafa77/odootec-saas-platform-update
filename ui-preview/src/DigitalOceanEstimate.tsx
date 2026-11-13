import {useState} from 'react';
import type {Row} from './infrastructure-data';

const workerPlans = [
 {name:'Basic Regular', cpu:4, memory:8, cost:48, allocatable:6},
 {name:'Basic Regular', cpu:8, memory:16, cost:96, allocatable:13},
 {name:'General Purpose', cpu:4, memory:16, cost:126, allocatable:13},
 {name:'Memory-Optimized', cpu:4, memory:32, cost:168, allocatable:28},
 {name:'General Purpose', cpu:8, memory:32, cost:252, allocatable:28}
];
const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const storageRate = 0.10;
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

export function DigitalOceanEstimate({nodes:inventory,workerNames}:{nodes:Row[];workerNames:string[]}){
 const workers=inventory.filter(node=>workerNames.includes(String(node.name)));
 const [plan,setPlan]=useState(1),[nodes,setNodes]=useState('2'),[tenants,setTenants]=useState('10');
 const [storage,setStorage]=useState('20'),[extras,setExtras]=useState('0'),[direct,setDirect]=useState('0');
 const [margin,setMargin]=useState('60'),[ha,setHa]=useState(true);
 const worker=workerPlans[plan];
 const tenantCount=Number(tenants);
 const shared=Number(nodes)*worker.cost+(ha?40:0)+12+5+Number(extras);
 const monthly=shared+Number(storage)*storageRate*tenantCount;
 const perTenant=tenantCount>0?monthly/tenantCount:NaN;
 const price=(perTenant+Number(direct))/(1-Number(margin)/100);
 const valid=[nodes,tenants,storage,extras,direct,margin].every(value=>value!==''&&Number.isFinite(Number(value))) &&
  Number.isInteger(Number(nodes)) && Number(nodes)>=1 && Number.isInteger(tenantCount) && tenantCount>=1 &&
  [storage,extras,direct,margin].every(value=>Number(value)>=0) && Number(margin)<=99;
 const amount=(value:number)=>valid?usd.format(value):'—';
 return <section className="infra-section infra-estimate" aria-labelledby="do-estimate-title">
  <h2 id="do-estimate-title">DigitalOcean cost estimate</h2>
  <p className="infra-note">USD per month. Adjust the scenario to compare migration costs and set a SaaS price.</p>
  <div className="infra-figure-grid">
   <Figure label="Cluster infrastructure" value={amount(monthly)} detail="Workers, networking, backups and volumes" tone="blue"/>
   <Figure label="Infrastructure per instance" value={amount(perTenant)} detail="Shared costs spread across paying instances" tone="teal"/>
   <Figure label="Price per instance" value={amount(price)} detail={`At ${margin || '0'}% gross margin, including direct costs entered below`} tone="purple"/>
  </div>
  <details className="infra-estimate-inputs">
   <summary>Adjust pricing assumptions</summary>
   <div className="infra-estimate-fields infra-controls">
    <label>Worker plan<select value={plan} onChange={event=>setPlan(Number(event.target.value))}>
     {workerPlans.map((item,index)=><option key={planLabel(item)} value={index}>{planLabel(item)} · {usd.format(item.cost)}/mo</option>)}
    </select></label>
    <label>Workers<input type="number" min="1" step="1" value={nodes} onChange={event=>setNodes(event.target.value)}/></label>
    <label>Paying instances<input type="number" min="1" step="1" value={tenants} onChange={event=>setTenants(event.target.value)}/></label>
    <label>Volume GiB per instance<input type="number" min="0" step="any" value={storage} onChange={event=>setStorage(event.target.value)}/></label>
    <label>Other shared costs ($/mo)<input type="number" min="0" step="any" value={extras} onChange={event=>setExtras(event.target.value)}/></label>
    <label>Direct costs per instance ($/mo)<input type="number" min="0" step="any" value={direct} onChange={event=>setDirect(event.target.value)}/></label>
    <label>Gross margin (%)<input type="number" min="0" max="99" step="any" value={margin} onChange={event=>setMargin(event.target.value)}/></label>
   </div>
   <label className="infra-estimate-check"><input type="checkbox" checked={ha} onChange={event=>setHa(event.target.checked)}/> High-availability control plane ($40/month)</label>
   <p className="infra-note">Includes one $12 load balancer, $5 for Spaces and $0.10 per provisioned GiB. Enter licensing, support and additional services in the cost fields as applicable. Taxes and usage overages vary.</p>
  </details>
  {!valid&&<p role="status" className="infra-warning">Enter at least one worker and paying instance, nonnegative costs and a margin from 0% to 99%.</p>}
  <p className="infra-note">Each selected worker provides about {worker.allocatable} GiB allocatable to pods. Paying instances are a pricing assumption. Validate placement and build peaks before sizing the cluster.</p>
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
