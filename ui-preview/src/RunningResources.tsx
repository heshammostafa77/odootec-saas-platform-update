import {useState} from 'react';
import {object,previewHref} from './branch-history';
import {count,date,rows,text,type Row} from './infrastructure-data';
import {metricValue} from './monitor-data';
import {useRemote} from './useRemote';

const title = (row: Row) => text(row.displayName);
const memoryPercent = (row: Row) => {
  const used = count(row.memoryBytes), limit = count(row.memoryLimitBytes);
  return used !== null && limit !== null && limit > 0 ? used / limit * 100 : null;
};
const columns = [
  {label:'Project / subscription', value:title},
  {label:'RAM used', value:(row: Row)=>count(row.memoryBytes), unit:'bytes'},
  {label:'RAM limit', value:(row: Row)=>count(row.memoryLimitBytes), unit:'bytes'},
  {label:'RAM used %', value:memoryPercent},
  {label:'CPU cores', value:(row: Row)=>count(row.cpuCores)},
  {label:'Database', value:(row: Row)=>count(row.databaseBytes), unit:'bytes'},
  {label:'Disk used', value:(row: Row)=>count(row.diskUsedBytes), unit:'bytes'},
  {label:'Disk capacity', value:(row: Row)=>count(row.diskCapacityBytes), unit:'bytes'},
  {label:'RX / sec', value:(row: Row)=>count(row.receiveBytesPerSecond), unit:'Bps'},
  {label:'TX / sec', value:(row: Row)=>count(row.transmitBytesPerSecond), unit:'Bps'}
];

function parseSnapshot(value: unknown) {
  const data = object(value);
  if (typeof data.checkedAt !== 'string' || !Array.isArray(data.instances))
    throw Error('Running resource data is unavailable.');
  return {checkedAt:data.checkedAt, partial:data.partial === true, instances:rows(data.instances)};
}

export function RunningResources({paused, demo, namespace, query}:{
  paused:boolean; demo:boolean; namespace:string; query:string;
}) {
  const remote = useRemote('/api/infrastructure?view=running', parseSnapshot, paused ? 0 : 30000, demo, '', !demo, 15000);
  const [type,setType] = useState('');
  const [environment,setEnvironment] = useState('');
  const [sort,setSort] = useState({index:0, descending:false});
  const search = query.trim().toLocaleLowerCase();
  const instances = remote.data?.instances ?? [];
  const filtered = instances.filter(row =>
    (!namespace || row.namespace === namespace) && (!type || row.type === type) &&
    (!environment || row.environment === environment) &&
    [row.displayName,row.host,row.branch].some(value=>text(value).toLocaleLowerCase().includes(search))
  ).sort((a,b)=>{
    const get = columns[sort.index].value;
    const left = get(a), right = get(b);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    const order = typeof left === 'number' && typeof right === 'number' ? left-right : String(left).localeCompare(String(right));
    return (sort.descending ? -order : order) || title(a).localeCompare(title(b));
  });
  return <section className="infra-section running-resources">
    <h2>Running Odoo environments</h2>
    <div className="infra-controls">
      <label>Project type<select value={type} onChange={event=>setType(event.target.value)}>
        <option value="">All projects</option><option value="saas">SaaS subscriptions</option><option value="project">Regular projects</option>
      </select></label>
      <label>Environment<select value={environment} onChange={event=>setEnvironment(event.target.value)}>
        <option value="">All environments</option><option value="production">Production</option><option value="staging">Staging</option>
      </select></label>
      {remote.data&&<span role="status">{filtered.length} of {instances.length} running · Sampled {date(remote.data.checkedAt)}</span>}
    </div>
    {demo&&<p className="infra-note">This table uses live HMLAB data.</p>}
    {!demo&&!remote.data&&remote.loading&&<p role="status">Loading running environments…</p>}
    {remote.error&&<p role="alert" className="infra-warning">{remote.error} <button className="link" onClick={()=>void remote.refresh()}>Retry</button></p>}
    {remote.data?.partial&&<p role="status" className="infra-note">Some metrics are temporarily unavailable.</p>}
    {remote.data&&!filtered.length&&<p className="infra-note">No running environments match these filters.</p>}
    {filtered.length>0&&<div className="infra-table-wrap" role="region" aria-label="Running Odoo resource table" tabIndex={0}>
      <table><thead><tr>{columns.map(({label},index)=><th key={label} scope="col"
        aria-sort={sort.index===index ? (sort.descending ? 'descending':'ascending') : undefined}>
        <button type="button" onClick={()=>setSort({index,descending:sort.index===index ? !sort.descending : index!==0})}>
          {label}{sort.index===index&&<span aria-hidden="true">{sort.descending?' ↓':' ↑'}</span>}
        </button>
      </th>)}</tr></thead><tbody>{filtered.map(row=><tr key={text(row.id)}>
        <th scope="row"><a href={previewHref(text(row.project),text(row.branch),1,demo,'monitor')}><bdi>{title(row)}</bdi></a>
          <small className="infra-resource-detail" dir="ltr">{text(row.host)}</small>
          <small className="infra-resource-detail">{row.type==='saas'?'SaaS subscription':'Regular project'} · {text(row.branch)}</small>
        </th>
        {columns.slice(1).map(column=>{
          const value = column.value(row);
          return <td key={column.label}>{typeof value !== 'number' ? '—' :
            column.label==='RAM used %' ? <span className="running-resource-meter">
              <meter aria-label="RAM used" min={0} max={100} low={65} high={85} optimum={0} value={Math.min(value,100)}/>
              <span>{value.toFixed(1)}%</span>
            </span> : column.unit ? metricValue(value,column.unit) : value.toLocaleString(undefined,{maximumFractionDigits:3})}</td>;
        })}
      </tr>)}</tbody></table>
    </div>}
    {remote.data&&<p className="infra-note">CPU and network show five-minute averages. RAM shows usage and limits across the Odoo and PostgreSQL pods. Disk covers their bound PostgreSQL volumes. A dash indicates an unavailable measurement.</p>}
  </section>;
}
