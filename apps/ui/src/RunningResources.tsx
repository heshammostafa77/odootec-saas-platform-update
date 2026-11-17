import {useState} from 'react';
import {Avatar,EmptyState,Icon,Loading,Meter,meterLevel} from './console/ui';
import {object,previewHref} from './branch-history';
import {count,date,resourceTotal,rows,text,type Row} from './infrastructure-data';
import {metricValue} from './monitor-data';
import {useRemote} from './useRemote';

const title = (row: Row) => text(row.displayName);
const memoryPercent = (used: number|null, limit: number|null) =>
  used !== null && limit !== null && limit > 0 ? used / limit * 100 : null;
const metricColumn = (label:string, key:string, unit?:string) => ({
  label, unit, value:(row:Row)=>count(row[key]), total:(data:Row[])=>resourceTotal(data,key,'sum')
});
const percentColumn = {
  label:'RAM used %',
  value:(row:Row)=>memoryPercent(count(row.memoryBytes),count(row.memoryLimitBytes)),
  total:(data:Row[])=>{
    const used = resourceTotal(data,'memoryBytes','sum');
    const limit = resourceTotal(data,'memoryLimitBytes','sum');
    return {value:used.missing || limit.missing ? null : memoryPercent(used.value,limit.value),missing:0};
  },
  unit:'percent'
};
const metrics = [
  metricColumn('RAM used','memoryBytes','bytes'),
  metricColumn('RAM requested','memoryRequestBytes','bytes'),
  metricColumn('RAM limit','memoryLimitBytes','bytes'),
  percentColumn,
  metricColumn('CPU used (cores)','cpuCores'),
  metricColumn('CPU requested (cores)','cpuRequestCores'),
  metricColumn('CPU limit (cores)','cpuLimitCores'),
  metricColumn('Database','databaseBytes','bytes'),
  metricColumn('Disk used','diskUsedBytes','bytes'),
  metricColumn('Disk capacity','diskCapacityBytes','bytes'),
  metricColumn('RX / sec','receiveBytesPerSecond','Bps'),
  metricColumn('TX / sec','transmitBytesPerSecond','Bps')
];
const columns = [
  {label:'Project / subscription', value:title},
  ...metrics
];
function formatMetric(value:number|null,unit?:string) {
  if (value === null) return '—';
  if (unit === 'percent') return value.toFixed(1)+'%';
  return unit ? metricValue(value,unit) : value.toLocaleString(undefined,{maximumFractionDigits:3});
}

function parseSnapshot(value: unknown) {
  const data = object(value);
  if (typeof data.checkedAt !== 'string' || !Array.isArray(data.instances))
    throw Error('Running resource data is unavailable.');
  return {checkedAt:data.checkedAt, partial:data.partial === true, instances:rows(data.instances)};
}

const bytes = (value:number|null) => metricValue(value,'bytes');
const rate = (value:number|null) => metricValue(value,'Bps');
const cores = (value:number|null) => value === null ? '—' : value.toLocaleString(undefined,{maximumFractionDigits:3});
const compact = [
  {label:'Environment', value:title},
  {label:'Memory', value:(row:Row)=>memoryPercent(count(row.memoryBytes),count(row.memoryLimitBytes))},
  {label:'CPU', value:(row:Row)=>count(row.cpuCores)},
  {label:'Storage', value:(row:Row)=>count(row.diskUsedBytes)},
  {label:'Network', value:(row:Row)=>(count(row.receiveBytesPerSecond) ?? 0)+(count(row.transmitBytesPerSecond) ?? 0)}
];

export function RunningResources({paused, demo, namespace, query}:{
  paused:boolean; demo:boolean; namespace:string; query:string;
}) {
  const remote = useRemote('/api/infrastructure?view=running', parseSnapshot, paused ? 0 : 30000, demo, '', !demo, 15000);
  const [type,setType] = useState('');
  const [environment,setEnvironment] = useState('');
  const [hot,setHot] = useState(false);
  const [view,setView] = useState<'compact'|'detail'>('compact');
  const [sort,setSort] = useState({index:0, descending:false});
  const search = query.trim().toLocaleLowerCase();
  const instances = remote.data?.instances ?? [];
  const sortColumns: {label:string; value:(row:Row)=>unknown}[] = view === 'compact' ? compact : columns;
  const filtered = instances.filter(row =>
    (!namespace || row.namespace === namespace) && (!type || row.type === type) &&
    (!environment || row.environment === environment) &&
    (!hot || (memoryPercent(count(row.memoryBytes),count(row.memoryLimitBytes)) ?? 0) >= 65) &&
    [row.displayName,row.host,row.branch].some(value=>text(value).toLocaleLowerCase().includes(search))
  ).sort((a,b)=>{
    const get = (sortColumns[sort.index] ?? sortColumns[0]).value;
    const left = get(a), right = get(b);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    const order = typeof left === 'number' && typeof right === 'number' ? left-right : String(left).localeCompare(String(right));
    return (sort.descending ? -order : order) || title(a).localeCompare(title(b));
  });
  const sum = (key:string, data=instances) => resourceTotal(data,key,'sum').value;
  const percentOfRow = (row:Row) => memoryPercent(count(row.memoryBytes),count(row.memoryLimitBytes));
  const near = instances.filter(row=>(percentOfRow(row) ?? 0) >= 85);
  const warm = instances.filter(row=>(percentOfRow(row) ?? 0) >= 65);
  const saas = instances.filter(row=>row.type === 'saas').length;
  const header = (label:string, index:number, numeric=false) => <th key={label} scope="col" className={numeric?'num':undefined}
    aria-sort={sort.index===index ? (sort.descending ? 'descending':'ascending') : undefined}>
    <button type="button" className="sort" onClick={()=>setSort({index,descending:sort.index===index ? !sort.descending : index!==0})}>
      {label}{sort.index===index&&<Icon name={sort.descending?'arrowDown':'arrowUp'}/>}
    </button>
  </th>;
  const name = (row:Row) => <div className="cell-person"><Avatar name={title(row)} small/><div className="cell-main">
    <a href={previewHref(text(row.project),text(row.branch),1,demo,'monitor')}><bdi>{title(row)}</bdi></a>
    <small className="mono" dir="ltr">{text(row.host)}</small>
    <small>{row.type==='saas'?'SaaS subscription':'Regular project'} · {text(row.branch)}</small></div></div>;
  return <section className="running-resources" aria-labelledby="running-title">
    <div className="saas-list-head">
      <div className="page-head"><div><p className="page-eyebrow">Live workloads</p><h2 id="running-title" style={{font:'600 var(--text-2xl)/1.1 var(--display)',margin:0}}>Running Odoo environments</h2>
        {remote.data&&<div className="page-meta"><span className="live">{instances.length} running</span><span>Sampled {date(remote.data.checkedAt)}</span></div>}</div></div>
      <div className="segmented" role="group" aria-label="Table detail">
        <button type="button" aria-pressed={view==='compact'} onClick={()=>{setView('compact');setSort({index:0,descending:false});}}>Overview</button>
        <button type="button" aria-pressed={view==='detail'} onClick={()=>{setView('detail');setSort({index:0,descending:false});}}>All metrics</button>
      </div>
    </div>
    {remote.data&&<div className="kpis">
      <div className="kpi" data-tone="ok"><span className="kpi-label">Running environments</span><span className="kpi-value">{instances.length}</span>
        <span className="kpi-sub">{saas} SaaS · {instances.length-saas} regular projects</span></div>
      <div className="kpi" data-tone="accent"><span className="kpi-label">Memory in use</span><span className="kpi-value">{bytes(sum('memoryBytes'))}</span>
        <Meter label="Total memory" used={sum('memoryBytes')} limit={sum('memoryLimitBytes')} request={sum('memoryRequestBytes')} format={bytes}/></div>
      <div className="kpi" data-tone="info"><span className="kpi-label">CPU in use</span><span className="kpi-value">{cores(sum('cpuCores'))}<small>cores</small></span>
        <Meter label="Total CPU" used={sum('cpuCores')} limit={sum('cpuLimitCores')} request={sum('cpuRequestCores')} format={value=>cores(value)+' cores'}/></div>
      <button type="button" className="kpi" data-tone={near.length?'bad':warm.length?'warn':'ok'} data-alert={near.length>0} aria-pressed={hot} onClick={()=>setHot(value=>!value)}>
        <span className="kpi-label">Memory pressure</span><span className="kpi-value">{warm.length}<small>at 65 % or more</small></span>
        <span className="kpi-sub">{near.length ? near.map(title).join(', ')+' above 85 %' : warm.length ? 'Nothing above 85 %' : 'All environments have headroom'}</span></button>
    </div>}
    <div className="card-surface flush">
      <div className="data-toolbar">
        <div className="chips" role="group" aria-label="Project type">
          {[['','All'],['saas','SaaS'],['project','Regular projects']].map(([value,label])=><button key={value} type="button" className="chip" aria-pressed={type===value} onClick={()=>setType(value)}>{label}</button>)}
        </div>
        <div className="chips" role="group" aria-label="Environment">
          {[['','All environments'],['production','Production'],['staging','Staging']].map(([value,label])=><button key={value} type="button" className="chip" aria-pressed={environment===value} onClick={()=>setEnvironment(value)}>{label}</button>)}
          {hot&&<button type="button" className="chip" aria-pressed="true" onClick={()=>setHot(false)}>≥ 65 % memory ✕</button>}
        </div>
        {remote.data&&<span className="data-toolbar-meta" role="status">{filtered.length} of {instances.length}</span>}
      </div>
      {demo&&<p className="infra-note" style={{padding:'0 16px'}}>This table uses live HMLAB data.</p>}
      {!demo&&!remote.data&&remote.loading&&<Loading label="Loading running environments…"/>}
      {remote.error&&<p role="alert" className="infra-warning" style={{margin:16}}>{remote.error} <button className="link" onClick={()=>void remote.refresh()}>Retry</button></p>}
      {remote.data?.partial&&<p role="status" className="infra-note" style={{padding:'0 16px'}}>Some metrics are temporarily unavailable.</p>}
      {remote.data&&!filtered.length&&<EmptyState icon="activity" title="No environments match">Clear the filters or search to see every running environment.</EmptyState>}
      {filtered.length>0&&<div className="data-wrap" role="region" aria-label="Running Odoo resource table" tabIndex={0}>
        {view==='compact' ? <table className="data-table"><thead><tr>{compact.map(({label},index)=>header(label,index))}</tr></thead>
          <tbody>{filtered.map(row=><tr key={text(row.id)}>
            <th scope="row">{name(row)}</th>
            <td><Meter label={title(row)+' memory'} used={count(row.memoryBytes)} limit={count(row.memoryLimitBytes)} request={count(row.memoryRequestBytes)} format={bytes}/></td>
            <td><Meter label={title(row)+' CPU'} used={count(row.cpuCores)} limit={count(row.cpuLimitCores)} request={count(row.cpuRequestCores)} format={cores}/></td>
            <td><Meter label={title(row)+' storage'} used={count(row.diskUsedBytes)} limit={count(row.diskCapacityBytes)} format={bytes}/>
              <span className="cell-sub">Database {bytes(count(row.databaseBytes))}</span></td>
            <td><div className="net"><span><i>↓</i>{rate(count(row.receiveBytesPerSecond))}</span><span><i>↑</i>{rate(count(row.transmitBytesPerSecond))}</span></div></td>
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Total · {filtered.length} {filtered.length===1?'environment':'environments'}</th>
            <td>{bytes(sum('memoryBytes',filtered))} / {bytes(sum('memoryLimitBytes',filtered))}</td>
            <td>{cores(sum('cpuCores',filtered))} / {cores(sum('cpuLimitCores',filtered))} cores</td>
            <td>{bytes(sum('diskUsedBytes',filtered))} / {bytes(sum('diskCapacityBytes',filtered))}</td>
            <td>↓ {rate(sum('receiveBytesPerSecond',filtered))}<br/>↑ {rate(sum('transmitBytesPerSecond',filtered))}</td></tr></tfoot>
        </table> : <table className="data-table"><thead><tr>{columns.map(({label},index)=>header(label,index,index>0))}</tr></thead>
          <tbody>{filtered.map(row=><tr key={text(row.id)}>
            <th scope="row">{name(row)}</th>
            {metrics.map(column=>{
              const value = column.value(row);
              const formatted = formatMetric(value,column.unit);
              return <td className="num" key={column.label}>{column.unit==='percent' && value!==null ? <span className="badge" data-tone={meterLevel(value)}>{formatted}</span> : formatted}</td>;
            })}
          </tr>)}</tbody><tfoot><tr>
            <th scope="row">Total · {filtered.length}</th>
            {metrics.map(column=>{
              const {value,missing} = column.total(filtered);
              return <td className="num" key={column.label}>{formatMetric(value,column.unit)}
                {value!==null && missing>0 && <small className="cell-sub"> · {missing} missing</small>}
              </td>;
            })}
          </tr></tfoot></table>}
      </div>}
      {remote.data&&<div className="table-foot"><span>Bars show use against the limit; the tick marks the Kubernetes request. CPU and network are five-minute averages; storage covers bound PostgreSQL volumes.</span></div>}
    </div>
  </section>;
}
