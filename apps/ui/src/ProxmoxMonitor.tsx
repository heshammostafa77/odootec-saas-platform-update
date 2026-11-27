import {useState} from 'react';
import {Chart} from './Monitor';
import {metricValue,parseMonitor,ranges,type Series} from './monitor-data';
import {useRemote} from './useRemote';
import {ago,decimalBytes,overall,parseAlerts,parseHealth,powerOn,statusLabel,type DiskHealth,type Drive,type Pool,type Reason,type Status} from './disk-health';

type Readings = {temperatures:Series[]; high:Series[]; critical:Series[]};
type Current = Readings & {fans:Series[]; nvme:Readings; error:boolean};
function parseProxmox(value:unknown) {
 const data=parseMonitor(value),raw=value as {current:Current;health?:unknown;alerts?:unknown};
 const nvme=raw.current?.nvme ?? {temperatures:[],high:[],critical:[]};
 return {...data,current:{...raw.current,nvme},health:parseHealth(raw.health),alerts:parseAlerts(raw.alerts)};
}
const last=(sensor?:Series)=>sensor?.points.at(-1)?.[1] ?? null;
const packageName=(name:string)=>name.replace(/^Package id /,'CPU ');
function SensorColumns({title,sensors,high=[],critical=[],unit,detail}:{title:string;sensors:Series[];high?:Series[];critical?:Series[];unit:string;detail?:(name:string)=>string}) {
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
    {detail?.(sensor.name)&&<small className="proxmox-column-detail">{detail(sensor.name)}</small>}
    {warning!==null&&<small>High {metricValue(warning,unit)}</small>}
    {limit!==null&&<small>Critical {metricValue(limit,unit)}</small>}
   </li>;
  })}</ul>:<p className="infra-note">No current readings from this host.</p>}
 </article>;
}

// Icon plus label, so status never depends on colour alone.
const statusTone:Record<Status,string>={healthy:'infra-good',warning:'infra-warn',failing:'infra-bad',unknown:''};
const statusIcon:Record<Status,string>={healthy:'✓',warning:'!',failing:'✕',unknown:'?'};
function StatusBadge({status}:{status:Status}) {
 return <span className={'infra-badge disk-status '+statusTone[status]}><span aria-hidden="true">{statusIcon[status]}</span> {statusLabel[status]}</span>;
}
function Reasons({reasons}:{reasons:Reason[]}) {
 return reasons.length?<ul className="disk-reasons">{reasons.map(reason=><li key={reason.text} data-level={reason.level}>
  <span aria-hidden="true">{statusIcon[reason.level]}</span><span className="sr-only">{statusLabel[reason.level]}: </span>{reason.text}</li>)}</ul>:null;
}
const count=(value:number|null)=>value===null?'—':value.toLocaleString('en');
const shortModel=(model:string)=>model.replace(/^Samsung SSD /,'').replace(/ NVMe Samsung/,'');
function DriveCard({drive}:{drive:Drive}) {
 const rows:[string,string][]=[
  ['Temperature',drive.temperature===null?'—':metricValue(drive.temperature,'celsius')+(drive.high!==null?' · warns at '+metricValue(drive.high,'celsius'):'')],
  ['SMART self-assessment',drive.smartPassed===null?'—':drive.smartPassed?'Passed':'Failed'],
  ['Critical warning',drive.criticalWarning===null?'—':drive.criticalWarning===0?'None':'0x'+drive.criticalWarning.toString(16).padStart(2,'0')],
  ['Available spare',drive.availableSpare===null?'—':drive.availableSpare+'% (threshold '+(drive.spareThreshold ?? '—')+'%)'],
  ['Wear (percentage used)',drive.percentageUsed===null?'—':drive.percentageUsed+'%'],
  ['Media and integrity errors',count(drive.mediaErrors)],
  ['Error log entries',count(drive.errorLogEntries)],
  ['Unsafe shutdowns',count(drive.unsafeShutdowns)],
  ['Power-on time',powerOn(drive.powerOnHours)],
  ['Data written',decimalBytes(drive.dataWritten)],
  ['Data read',decimalBytes(drive.dataRead)],
  ['Firmware',drive.firmware||'—'],
  ['Serial',drive.serial||'—']];
 return <article className="disk-card" aria-label={drive.device+' health'}>
  <header><div><h4>{drive.device}</h4><small>{drive.model}{drive.capacity!==null?' · '+decimalBytes(drive.capacity):''}</small></div><StatusBadge status={drive.status}/></header>
  <Reasons reasons={drive.reasons}/>
  <dl>{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
 </article>;
}
function PoolCard({pool}:{pool:Pool}) {
 const errors=[pool.readErrors,pool.writeErrors,pool.checksumErrors].map(count).join(' / ');
 const rows:[string,string][]=[
  ['State',pool.state],
  ['Layout',(pool.layout||'—')+(pool.devices!==null?' · '+pool.devices+' drives':'')+(pool.redundant===false?' · no redundancy':'')],
  ['Used',pool.size===null?'—':decimalBytes(pool.allocated)+' of '+decimalBytes(pool.size)],
  ['Read / write / checksum errors',errors],
  ['Data errors',pool.dataErrors===0?'No known data errors':count(pool.dataErrors)],
  ['Last scrub',pool.scrubRunning?'Running now':pool.lastScrub===null?'Never':ago(pool.lastScrub)+' · '+new Date(pool.lastScrub*1000).toLocaleDateString()+(pool.scrubErrors?' · '+pool.scrubErrors+' errors':' · no errors')]];
 return <div className="disk-pool">
  <header><h4>{pool.name}</h4><StatusBadge status={pool.status}/></header>
  <Reasons reasons={pool.reasons}/>
  <dl>{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
 </div>;
}
function PoolHealth({health}:{health:DiskHealth}) {
 return <article className="infra-history-chart disk-pools">
  <h3>ZFS pool health</h3>
  {health.pools.length?health.pools.map(pool=><PoolCard key={pool.name} pool={pool}/>):
   <p className="infra-note">{health.error||health.poolsError?'Pool health could not be read.':'No ZFS pool health from this host. Install the disk health timer (operations guide, Proxmox monitoring).'}</p>}
 </article>;
}

export function ProxmoxMonitor({demo,paused}:{demo:boolean;paused:boolean}) {
 const [host,setHost]=useState('hmlab2'),[hours,setHours]=useState(24);
 const {data,error,loading,refresh}=useRemote('/api/infrastructure?'+new URLSearchParams({view:'proxmox',host,hours:String(hours)}),
  parseProxmox,paused?0:30000,demo,'',true,15000);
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
  {demo&&<p className="infra-note">Demo readings: modelled on hmlab2; the live page reads HMLAB Prometheus.</p>}
  {!data&&loading&&<p role="status">Loading Proxmox metrics…</p>}
  {error&&<p role="alert" className="infra-warning">{error} <button className="link" onClick={()=>void refresh()}>Retry</button></p>}
  {data&&<>
   {data.alerts.firing.length>0&&<div className="disk-alerts" role="alert">
    <h3>Disk alerts e-mailed to the owner</h3>
    <ul className="disk-reasons">{data.alerts.firing.map(alert=><li key={alert.name+alert.text} data-level={alert.severity==='critical'?'failing':'warning'}>
     <span aria-hidden="true">{alert.severity==='critical'?'✕':'!'}</span><span><strong>{alert.severity==='critical'?'Critical':'Warning'}:</strong> {alert.text}</span></li>)}</ul>
   </div>}
   {data.alerts.error&&<p className="infra-note" role="status">Firing disk alerts could not be read.</p>}
   {data.current.error&&<p className="infra-note" role="status">Some current sensor readings are unavailable.</p>}
   <div className="infra-history-grid">
    <SensorColumns title="Current CPU package temperatures" sensors={data.current.temperatures} high={data.current.high} critical={data.current.critical} unit="celsius"/>
    <SensorColumns title="Current fan speeds" sensors={data.current.fans} unit="rpm"/>
    <SensorColumns title="Current NVMe temperatures" sensors={data.current.nvme.temperatures} high={data.current.nvme.high} critical={data.current.nvme.critical} unit="celsius"
     detail={name=>shortModel(data.health.drives.find(drive=>drive.device===name)?.model ?? '')}/>
    <PoolHealth health={data.health}/>
   </div>
   <article className="infra-history-chart disk-drives" aria-labelledby="nvme-health-heading">
    <h3 id="nvme-health-heading">NVMe drive health {data.health.drives.length>0&&<StatusBadge status={overall({...data.health,pools:[]})}/>}</h3>
    {data.health.stale&&<p className="infra-note" role="status">Health readings are from {new Date((data.health.collectedAt ?? 0)*1000).toLocaleString()}; the collector has not refreshed them for over 15 minutes.</p>}
    {data.health.error&&<p className="infra-note" role="status">Drive health could not be read.</p>}
    {data.health.drives.length?<div className="disk-grid">{data.health.drives.map(drive=><DriveCard key={drive.device} drive={drive}/>)}</div>:
     !data.health.error&&<p className="infra-note">No SMART readings from this host. Temperatures above come from the kernel sensors; install the disk health timer to add SMART and ZFS health.</p>}
    <p className="infra-note">SMART and ZFS health refresh every 5 minutes. Warning: errors, reduced spare, high wear or temperature, no pool redundancy or an overdue scrub. Failing: a failed SMART check, a critical warning, spare at its threshold, or pool data errors.</p>
   </article>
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
