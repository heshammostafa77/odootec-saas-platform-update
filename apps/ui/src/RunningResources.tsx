import {useState} from 'react';
import {Avatar,EmptyState,Icon,Loading,Meter,meterLevel} from './console/ui';
import {object,previewHref} from './branch-history';
import {count,date,resourceTotal,rows,text,type Row} from './infrastructure-data';
import {metricValue} from './monitor-data';
import {useRemote} from './useRemote';

const title = (row: Row) => text(row.displayName);
const memoryPercent = (used: number|null, limit: number|null) =>
  used !== null && limit !== null && limit > 0 ? used / limit * 100 : null;
// Odoo and PostgreSQL run in separate pods; the API reports each next to the combined figures.
const roles = [['odoo','Odoo'],['postgres','DB']] as const;
const part = (row: Row, role: 'odoo'|'postgres', key: string) => count(object(row[role])[key]);
const rolePercent = (row: Row, role: 'odoo'|'postgres') =>
  memoryPercent(part(row,role,'memoryBytes'),part(row,role,'memoryLimitBytes'));
// Pressure follows the busiest single pod, so one pod near its own limit is not hidden by a quiet neighbour.
const pressure = (row: Row) => {
  const values = roles.map(([role])=>rolePercent(row,role)).filter((value): value is number => value !== null);
  return values.length ? Math.max(...values) : memoryPercent(count(row.memoryBytes),count(row.memoryLimitBytes));
};
const busiest = (row: Row) => {
  const found = roles.map(([role,label])=>({label,value:rolePercent(row,role)})).filter(item=>item.value !== null);
  return found.length ? found.reduce((a,b)=>(b.value as number)>(a.value as number)?b:a).label : '';
};
// Idle booking: the environment uses under a tenth of the CPU its pods reserve, so the reservation could shrink.
const idleCpu = (row: Row) => {
  const used = count(row.cpuCores), request = count(row.cpuRequestCores);
  return used !== null && request !== null && request > 0 && used / request < 0.1;
};
const volumePercent = (row: Row) => memoryPercent(count(row.diskUsedBytes),count(row.diskCapacityBytes));
const metricColumn = (label:string, key:string, unit?:string) => ({
  label, unit, value:(row:Row)=>count(row[key]), total:(data:Row[])=>resourceTotal(data,key,'sum')
});
const roleColumn = (label:string, role:'odoo'|'postgres', key:string, unit?:string) => ({
  label, unit, value:(row:Row)=>part(row,role,key),
  total:(data:Row[])=>{
    const values = data.map(row=>part(row,role,key)).filter((value): value is number => value !== null);
    return {value:values.length ? values.reduce((a,b)=>a+b,0) : null, missing:data.length-values.length};
  }
});
const percentColumn = {
  label:'Busiest pod RAM %',
  value:pressure,
  total:(data:Row[])=>{
    const values = data.map(pressure).filter((value): value is number => value !== null);
    return {value:values.length ? Math.max(...values) : null,missing:data.length-values.length};
  },
  unit:'percent'
};
const metrics = [
  metricColumn('RAM used (Odoo + DB)','memoryBytes','bytes'),
  roleColumn('Odoo RAM','odoo','memoryBytes','bytes'),
  roleColumn('DB RAM','postgres','memoryBytes','bytes'),
  metricColumn('RAM requested (Odoo + DB)','memoryRequestBytes','bytes'),
  metricColumn('RAM limit (Odoo + DB)','memoryLimitBytes','bytes'),
  roleColumn('Odoo RAM limit','odoo','memoryLimitBytes','bytes'),
  roleColumn('DB RAM limit','postgres','memoryLimitBytes','bytes'),
  percentColumn,
  metricColumn('CPU used (Odoo + DB, cores)','cpuCores'),
  roleColumn('Odoo CPU (cores)','odoo','cpuCores'),
  roleColumn('DB CPU (cores)','postgres','cpuCores'),
  metricColumn('CPU requested (Odoo + DB, cores)','cpuRequestCores'),
  metricColumn('CPU limit (Odoo + DB, cores)','cpuLimitCores'),
  metricColumn('odoo database size','databaseBytes','bytes'),
  metricColumn('DB volume used','diskUsedBytes','bytes'),
  metricColumn('DB volume capacity','diskCapacityBytes','bytes'),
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
  return {checkedAt:data.checkedAt, partial:data.partial === true, instances:rows(data.instances), cluster:data.cluster ? object(data.cluster) : null};
}

const bytes = (value:number|null) => metricValue(value,'bytes');
const rate = (value:number|null) => metricValue(value,'Bps');
const cores = (value:number|null) => value === null ? '—' : value.toLocaleString(undefined,{maximumFractionDigits:3});
const roleSort = (role:'odoo'|'postgres', key:string) => (row:Row)=>
  key==='memory' ? rolePercent(row,role) : part(row,role,'cpuCores');
const compact = [
  {label:'Environment', hint:'', value:title},
  {label:'Odoo memory', hint:'The Odoo pod only, against its own limit. The tick marks its Kubernetes request.', value:roleSort('odoo','memory')},
  {label:'Database memory', hint:'The PostgreSQL pod only, against its own limit.', value:roleSort('postgres','memory')},
  {label:'Odoo CPU', hint:'The Odoo pod only, five-minute average, in cores.', value:roleSort('odoo','cpu')},
  {label:'Database CPU', hint:'The PostgreSQL pod only, five-minute average, in cores.', value:roleSort('postgres','cpu')},
  {label:'Database volume', hint:'The PostgreSQL data volume only: database, WAL and overhead. Odoo build-backup volumes are not counted.', value:volumePercent},
  {label:'Network · Odoo + DB', hint:'Both pods, five-minute average.', value:(row:Row)=>(count(row.receiveBytesPerSecond) ?? 0)+(count(row.transmitBytesPerSecond) ?? 0)}
];
const roleMeter = (row:Row, role:'odoo'|'postgres', key:'memory'|'cpu') => {
  const memory = key==='memory', format = memory ? bytes : cores;
  return <Meter label={title(row)+(role==='odoo'?' Odoo ':' database ')+key}
    used={part(row,role,memory?'memoryBytes':'cpuCores')} limit={part(row,role,memory?'memoryLimitBytes':'cpuLimitCores')}
    request={part(row,role,memory?'memoryRequestBytes':'cpuRequestCores')} format={format}/>;
};
const roleTotal = (data:Row[], role:'odoo'|'postgres', key:string) => {
  const values = data.map(row=>part(row,role,key)).filter((value): value is number => value !== null);
  return values.length ? values.reduce((a,b)=>a+b,0) : null;
};

export function RunningResources({paused, demo, namespace, query}:{
  paused:boolean; demo:boolean; namespace:string; query:string;
}) {
  const remote = useRemote('/api/infrastructure?view=running', parseSnapshot, paused ? 0 : 30000, demo, '', !demo, 15000);
  const [type,setType] = useState('');
  const [environment,setEnvironment] = useState('');
  const [hot,setHot] = useState(false);
  const [idle,setIdle] = useState(false);
  const [view,setView] = useState<'compact'|'detail'>('compact');
  const [sort,setSort] = useState({index:0, descending:false});
  const search = query.trim().toLocaleLowerCase();
  const instances = remote.data?.instances ?? [];
  const sortColumns: {label:string; value:(row:Row)=>unknown}[] = view === 'compact' ? compact : columns;
  const filtered = instances.filter(row =>
    (!namespace || row.namespace === namespace) && (!type || row.type === type) &&
    (!environment || row.environment === environment) &&
    (!hot || (pressure(row) ?? 0) >= 65) && (!idle || idleCpu(row)) &&
    [row.displayName,row.host,row.branch].some(value=>text(value).toLocaleLowerCase().includes(search))
  ).sort((a,b)=>{
    const get = (sortColumns[sort.index] ?? sortColumns[0]).value;
    const left = get(a), right = get(b);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    const order = typeof left === 'number' && typeof right === 'number' ? left-right : String(left).localeCompare(String(right));
    return (sort.descending ? -order : order) || title(a).localeCompare(title(b));
  });
  const sum = (key:string, data=instances) => resourceTotal(data,key,'sum').value;
  const percentOfRow = pressure;
  const near = instances.filter(row=>(percentOfRow(row) ?? 0) >= 85);
  const warm = instances.filter(row=>(percentOfRow(row) ?? 0) >= 65);
  const idleCount = instances.filter(idleCpu).length;
  const cluster = remote.data?.cluster;
  const saas = instances.filter(row=>row.type === 'saas').length;
  const header = (label:string, index:number, numeric=false, hint?:string) => <th key={label} scope="col" className={numeric?'num':undefined} title={(hint?hint+' ':'')+'Click to sort.'}
    aria-sort={sort.index===index ? (sort.descending ? 'descending':'ascending') : undefined}>
    <button type="button" className="sort" onClick={()=>setSort({index,descending:sort.index===index ? !sort.descending : index!==0})}>
      {label}{sort.index===index&&<Icon name={sort.descending?'arrowDown':'arrowUp'}/>}
    </button>
  </th>;
  const name = (row:Row) => <div className="cell-person"><Avatar name={title(row)} small/><div className="cell-main">
    <span className="name-line"><a href={previewHref(text(row.project),text(row.branch),1,demo,'monitor')}><bdi>{title(row)}</bdi></a> <span className="badge" data-tone={row.environment==='staging'?'warn':'ok'}>{text(row.branch)}</span></span>
    <small className="mono" dir="ltr">{text(row.host)}</small>
    <small>{row.type==='saas'?'SaaS subscription':'Regular project'} · {row.environment==='staging'?'Staging':'Production'}</small></div></div>;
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
      <div className="kpi" data-tone="accent"><span className="kpi-label">Memory in use · Odoo + DB</span><span className="kpi-value">{bytes(sum('memoryBytes'))}</span>
        <Meter label="Total memory" used={sum('memoryBytes')} limit={sum('memoryLimitBytes')} request={sum('memoryRequestBytes')} format={bytes}/>
        {cluster&&count(cluster.memoryAllocatableBytes)!==null&&<span className="kpi-sub">Booked {bytes(count(cluster.memoryBookedBytes))} of {bytes(count(cluster.memoryAllocatableBytes))} on the {text(cluster.workers)} workers (whole cluster, see Capacity)</span>}</div>
      <div className="kpi" data-tone="info"><span className="kpi-label">CPU in use · Odoo + DB</span><span className="kpi-value">{cores(sum('cpuCores'))}<small>cores</small></span>
        <Meter label="Total CPU" used={sum('cpuCores')} limit={sum('cpuLimitCores')} request={sum('cpuRequestCores')} format={value=>cores(value)+' cores'}/>
        {cluster&&count(cluster.cpuAllocatableCores)!==null&&<span className="kpi-sub">Booked {cores(count(cluster.cpuBookedCores))} of {cores(count(cluster.cpuAllocatableCores))} cores on the workers</span>}</div>
      <button type="button" className="kpi" data-tone={near.length?'bad':warm.length?'warn':'ok'} data-alert={near.length>0} aria-pressed={hot} onClick={()=>setHot(value=>!value)}>
        <span className="kpi-label">Memory pressure · busiest pod</span><span className="kpi-value">{warm.length}<small>at 65 % or more</small></span>
        <span className="kpi-sub">{near.length ? near.map(row=>title(row)+' ('+busiest(row)+')').join(', ')+' above 85 %' : warm.length ? 'Nothing above 85 %' : 'All environments have headroom'}</span></button>
    </div>}
    <div className="card-surface flush">
      <div className="data-toolbar">
        <div className="chips" role="group" aria-label="Project type">
          {[['','All'],['saas','SaaS'],['project','Regular projects']].map(([value,label])=><button key={value} type="button" className="chip" aria-pressed={type===value} onClick={()=>setType(value)}>{label}</button>)}
        </div>
        <div className="chips" role="group" aria-label="Environment">
          {[['','All environments'],['production','Production'],['staging','Staging']].map(([value,label])=><button key={value} type="button" className="chip" aria-pressed={environment===value} onClick={()=>setEnvironment(value)}>{label}</button>)}
          <button type="button" className="chip" aria-pressed={idle} title="CPU used is under 10 % of the CPU the pods reserve (request)" onClick={()=>setIdle(value=>!value)}>Idle CPU booking ({idleCount})</button>
          {hot&&<button type="button" className="chip" aria-pressed="true" onClick={()=>setHot(false)}>busiest pod ≥ 65 % memory ✕</button>}
        </div>
        {remote.data&&<span className="data-toolbar-meta" role="status">{filtered.length} of {instances.length}</span>}
      </div>
      {demo&&<p className="infra-note" style={{padding:'0 16px'}}>This table uses live HMLAB data.</p>}
      {!demo&&!remote.data&&remote.loading&&<Loading label="Loading running environments…"/>}
      {remote.error&&<p role="alert" className="infra-warning" style={{margin:16}}>{remote.error} <button className="link" onClick={()=>void remote.refresh()}>Retry</button></p>}
      {remote.data?.partial&&<p role="status" className="infra-note" style={{padding:'0 16px'}}>Some metrics are temporarily unavailable.</p>}
      {remote.data&&!filtered.length&&<EmptyState icon="activity" title="No environments match">Clear the filters or search to see every running environment.</EmptyState>}
      {filtered.length>0&&<div className="data-wrap" role="region" aria-label="Running Odoo resource table" tabIndex={0}>
        {view==='compact' ? <table className="data-table"><thead><tr>{compact.map(({label,hint},index)=>header(label,index,false,hint))}</tr></thead>
          <tbody>{filtered.map(row=><tr key={text(row.id)}>
            <th scope="row">{name(row)}</th>
            <td>{roleMeter(row,'odoo','memory')}</td>
            <td>{roleMeter(row,'postgres','memory')}</td>
            <td>{roleMeter(row,'odoo','cpu')}</td>
            <td>{roleMeter(row,'postgres','cpu')}</td>
            <td><Meter label={title(row)+' database volume'} used={count(row.diskUsedBytes)} limit={count(row.diskCapacityBytes)} format={bytes}/>
              <span className="cell-sub">odoo database {bytes(count(row.databaseBytes))} (volume also holds WAL)</span>
              {(volumePercent(row) ?? 0)>=80&&<span className="badge" data-tone="bad">Volume above 80 %</span>}</td>
            <td><div className="net"><span><i>↓</i>{rate(count(row.receiveBytesPerSecond))}</span><span><i>↑</i>{rate(count(row.transmitBytesPerSecond))}</span></div></td>
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Total · {filtered.length} {filtered.length===1?'environment':'environments'}</th>
            <td>{bytes(roleTotal(filtered,'odoo','memoryBytes'))} / {bytes(roleTotal(filtered,'odoo','memoryLimitBytes'))}</td>
            <td>{bytes(roleTotal(filtered,'postgres','memoryBytes'))} / {bytes(roleTotal(filtered,'postgres','memoryLimitBytes'))}</td>
            <td>{cores(roleTotal(filtered,'odoo','cpuCores'))} / {cores(roleTotal(filtered,'odoo','cpuLimitCores'))} cores</td>
            <td>{cores(roleTotal(filtered,'postgres','cpuCores'))} / {cores(roleTotal(filtered,'postgres','cpuLimitCores'))} cores</td>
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
      {remote.data&&<div className="table-foot"><span>Odoo and PostgreSQL are shown separately, each against its own limit; the header cards and network add the two pods. Bars show use against the limit; the tick marks the Kubernetes request. Memory pressure follows the busiest single pod. CPU and network are five-minute averages; database volume is the PostgreSQL data volume only.</span></div>}
    </div>
  </section>;
}
