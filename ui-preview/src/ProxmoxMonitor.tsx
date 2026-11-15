import {useState} from 'react';
import {Chart} from './Monitor';
import {metricValue,parseMonitor,ranges,type Series} from './monitor-data';
import {useRemote} from './useRemote';

type Current = {temperatures:Series[]; high:Series[]; critical:Series[]; fans:Series[]; error:boolean};
function parseProxmox(value:unknown) {
 const data=parseMonitor(value);
 return {...data,current:(value as {current:Current}).current};
}
const last=(sensor?:Series)=>sensor?.points.at(-1)?.[1] ?? null;
const packageName=(name:string)=>name.replace(/^Package id /,'CPU ');
function SensorColumns({title,sensors,high=[],critical=[],unit}:{title:string;sensors:Series[];high?:Series[];critical?:Series[];unit:string}) {
 const ceiling=Math.max(1,...[...sensors,...critical].map(sensor=>last(sensor) ?? 0));
 return <article className="infra-history-chart proxmox-columns">
  <h3>{title}</h3>
  {sensors.length?<ul>{sensors.map(sensor=>{
   const value=last(sensor),warning=last(high.find(item=>item.name===sensor.name)),limit=last(critical.find(item=>item.name===sensor.name));
   const tone=value!==null&&limit!==null&&value>=limit?'critical':value!==null&&warning!==null&&value>=warning?'high':'normal';
   return <li key={sensor.name}>
    <strong>{metricValue(value,unit)}</strong>
    <div className="proxmox-column-track" aria-hidden="true"><span data-tone={tone} style={{height:100*(value??0)/ceiling+'%'}}/></div>
    <span>{packageName(sensor.name)}</span>
    {warning!==null&&<small>High {metricValue(warning,unit)}</small>}
    {limit!==null&&<small>Critical {metricValue(limit,unit)}</small>}
   </li>;
  })}</ul>:<p className="infra-note">No current readings from this host.</p>}
 </article>;
}

export function ProxmoxMonitor({demo,paused}:{demo:boolean;paused:boolean}) {
 const [host,setHost]=useState('hmlab2'),[hours,setHours]=useState(24);
 const {data,error,loading,refresh}=useRemote('/api/infrastructure?'+new URLSearchParams({view:'proxmox',host,hours:String(hours)}),
  parseProxmox,paused?0:30000,demo,'',!demo,15000);
 const metrics=data?.sections.flatMap(section=>section.metrics) || [];
 const [expanded,setExpanded]=useState(false);
 const [cursor,setCursor]=useState<number>();
 return <section className="infra-section" aria-labelledby="proxmox-heading">
  <h2 id="proxmox-heading">Proxmox host monitoring</h2>
  <div className="infra-controls infra-history-controls">
   <label>Host<select value={host} onChange={event=>{setHost(event.target.value);setExpanded(false);setCursor(undefined);}}>
    <option value="hmlab2">hmlab2 (hmpve)</option><option value="hmlab">hmlab</option>
   </select></label>
   <label>Time range<select value={hours} onChange={event=>{setHours(Number(event.target.value));setCursor(undefined);}}>
    {[...ranges,[336,'Last 14 days']].map(([value,label])=><option key={value} value={value}>{label}</option>)}
   </select></label>
  </div>
  <p className="infra-note">Move across any chart to compare load, temperature and fan RPM at the same time. Longer temperature ranges show the highest sampled reading in each interval.</p>
  {demo&&<p className="infra-note">Physical host readings are available in HMLAB.</p>}
  {!demo&&!data&&loading&&<p role="status">Loading Proxmox metrics…</p>}
  {error&&<p role="alert" className="infra-warning">{error} <button className="link" onClick={()=>void refresh()}>Retry</button></p>}
  {data&&<>
   {data.current.error&&<p className="infra-note" role="status">Some current sensor readings are unavailable.</p>}
   <div className="infra-history-grid">
    <SensorColumns title="Current CPU package temperatures" sensors={data.current.temperatures} high={data.current.high} critical={data.current.critical} unit="celsius"/>
    <SensorColumns title="Current fan speeds" sensors={data.current.fans} unit="rpm"/>
   </div>
   <p className="infra-note proxmox-chart-time">{cursor===undefined?'Move across a chart to inspect a time.':new Date(cursor*1000).toLocaleString()}</p>
   <div className="infra-history-grid proxmox-history">{metrics.filter(metric=>metric.title!=='CPU core temperatures'||expanded).map(metric=><article className="infra-history-chart" key={metric.title}>
    <h3>{metric.title}</h3>
    {metric.error&&<p className="infra-note" role="status">Some queries are unavailable.</p>}
    {metric.series.some(series=>series.points.some(([,value])=>value!==null))?
     <Chart metric={metric} start={data.start} end={data.end} light cursor={cursor} onCursor={setCursor}/>:<p className="infra-note">No samples in this time range.</p>}
   </article>)}</div>
   <button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Hide CPU core temperatures':'Show CPU core temperatures'}</button>
   <p className="infra-note">Fan speeds come from hp-wmi-sensors where available. Network charts show physical and bonded interfaces. Prometheus keeps collecting when this page is closed.</p>
  </>}
 </section>;
}
