import {decimalBytes,type Status} from './disk-health';
import {Reasons,StatusBadge} from './StatusBadge';
import {duration,hostLabel,pbsKind,schedule,since,until,worstOf,type ClusterStatus} from './cluster-status';

const at=(seconds:number|null)=>seconds===null?'':new Date(seconds*1000).toLocaleString();
const When=({seconds}:{seconds:number|null})=>seconds===null?<>never</>:<time dateTime={new Date(seconds*1000).toISOString()} title={at(seconds)}>{since(seconds)}</time>;
const share=(used:number|null,total:number|null)=>used===null||!total?'—':decimalBytes(used)+' of '+decimalBytes(total)+' ('+Math.round(100*used/total)+'%)';

function Summary({title,status,value,detail}:{title:string;status:Status;value:string;detail:string}) {
 return <article className="infra-summary cluster-summary">
  <header><h3>{title}</h3><StatusBadge status={status}/></header>
  <strong>{value}</strong><p>{detail}</p>
 </article>;
}

// Cluster-wide view above the per-host charts: quorum, where the VMs run, replication, backups, the backup server,
// the RustFS mirror and storage. Data: hmlab-cluster-health on each host (operations guide, Proxmox cluster).
export function ClusterOverview({status}:{status:ClusterStatus}) {
 const {cluster,replication,backups,pbs,mirror,storage,guests}=status;
 const nightly=backups.jobs[0],lastRun=[...backups.lastRuns].sort((a,b)=>b.end-a.end)[0];
 const syncs=pbs.flatMap(host=>host.jobs.filter(job=>job.kind==='sync').map(job=>({...job,host:host.host})));
 const newest=Math.max(0,...replication.map(job=>job.lastSync ?? 0));
 const targets=[...new Set(replication.map(job=>job.target).filter(Boolean))];
 const qdevice=cluster?.qdeviceVotes;
 const stale=status.hosts.filter(host=>host.stale||host.failedParts.length);
 if(!status.hosts.length)return <section className="infra-section cluster-overview" aria-labelledby="cluster-heading">
  <h2 id="cluster-heading">Proxmox cluster and backups</h2>
  <p className="infra-note">{status.error?'Cluster status could not be read.':'No cluster status yet. Install the cluster health timer on the hosts (operations guide, Proxmox cluster).'}</p>
 </section>;
 return <section className="infra-section cluster-overview" aria-labelledby="cluster-heading">
  <h2 id="cluster-heading">Proxmox cluster{cluster?.name?' “'+cluster.name+'”':''} and backups</h2>
  {status.error&&<p className="infra-note" role="status">Cluster status could not be read.</p>}
  {stale.length>0&&<p className="infra-note" role="status">{stale.map(host=>hostLabel(host.host)+(host.stale?': readings are older than 10 minutes':': could not read '+host.failedParts.join(', '))).join('; ')}.</p>}
  <div className="infra-cards cluster-cards">
   <Summary title="Cluster" status={cluster?.status ?? 'unknown'} value={cluster?(cluster.quorate?'Quorate':'No quorum'):'—'}
    detail={cluster?`${cluster.totalVotes ?? '—'} of ${cluster.expectedVotes ?? '—'} votes (needs ${cluster.quorumVotes ?? '—'}) · QDevice ${qdevice===null?'not set up':qdevice?'voting':'not voting'}`:'Not reported'}/>
   <Summary title="Replication" status={worstOf(replication)} value={replication.length+(replication.length===1?' VM':' VMs')}
    detail={(targets.length?'To '+targets.join(', ')+' · ':'')+(newest?'newest copy '+since(newest):'no completed sync yet')}/>
   <Summary title="Nightly backup" status={worstOf([...backups.guests,...backups.lastRuns])} value={lastRun?(lastRun.ok?'OK':'Failed')+' · '+since(lastRun.end):'No run yet'}
    detail={nightly?`${schedule(nightly.schedule)} to ${nightly.storage} · next ${until(nightly.nextRun)}`:'No backup job'}/>
   <Summary title="Second backup copy" status={worstOf(syncs)} value={syncs[0]?.lastEnd?since(syncs[0].lastEnd):'—'}
    detail={syncs.length?syncs.map(job=>`${schedule(job.schedule)} to ${hostLabel(job.host)} from ${job.remote||job.store}`).join(' · '):'No sync job'}/>
   <Summary title="RustFS mirror" status={mirror?.status ?? 'unknown'} value={mirror?.lastSuccess?since(mirror.lastSuccess):'—'}
    detail={mirror?`${decimalBytes(mirror.used)} on ${mirror.host} · ${mirror.snapshots ?? 0} nightly snapshot${mirror.snapshots===1?'':'s'} kept`:'Not reported'}/>
  </div>
  {cluster&&<Reasons reasons={cluster.reasons}/>}

  <div className="cluster-grid">
   <article className="infra-history-chart">
    <h3>Nodes</h3>
    <div className="infra-table-wrap"><table>
     <thead><tr><th scope="col">Node</th><th scope="col">Address</th><th scope="col">State</th><th scope="col">Running VMs</th></tr></thead>
     <tbody>
      {(cluster?.nodes ?? []).map(node=>{const mine=guests.filter(guest=>guest.node===node.name);return <tr key={node.name}>
       <th scope="row">{hostLabel(node.name)}</th><td className="cluster-nowrap">{node.ip}</td><td><StatusBadge status={node.online?'healthy':'failing'} label={node.online?'Online':'Offline'}/></td>
       <td>{mine.filter(guest=>guest.running).map(guest=>guest.vmid+' '+guest.name).join('\n')||'None'}
        {mine.some(guest=>!guest.running)&&<small className="cluster-muted">{'\nStopped: '+mine.filter(guest=>!guest.running).map(guest=>guest.vmid+' '+guest.name).join(', ')}</small>}</td>
      </tr>;})}
      {cluster&&<tr><th scope="row">{hostLabel('hmlab')} · QDevice</th><td className="cluster-nowrap">10.0.0.50</td>
       <td><StatusBadge status={qdevice===null?'unknown':qdevice?'healthy':'warning'} label={qdevice===null?'Not reported':qdevice?'Voting':'Not voting'}/></td><td>Vote only</td></tr>}
     </tbody>
    </table></div>
   </article>

   <article className="infra-history-chart">
    <h3>Replication (Proxmox, every 15 minutes)</h3>
    {replication.length?<div className="infra-table-wrap"><table>
     <thead><tr><th scope="col">VM</th><th scope="col">To</th><th scope="col">Last copy</th><th scope="col">Took</th><th scope="col">Next</th><th scope="col">Status</th></tr></thead>
     <tbody>{replication.map(job=><tr key={job.id}>
      <th scope="row">{job.guest} {job.name}</th><td>{job.target}</td><td><When seconds={job.lastSync}/></td><td>{duration(job.duration)}</td>
      <td>{job.running?'Syncing now':until(job.nextSync)}</td><td><StatusBadge status={job.status}/><Reasons reasons={job.reasons}/></td>
     </tr>)}</tbody>
    </table></div>:<p className="infra-note">No replication jobs reported.</p>}
   </article>
  </div>

  <article className="infra-history-chart cluster-block">
   <h3>Backups on the backup server (newest per VM)</h3>
   {nightly&&<p className="infra-note">Job {nightly.id}: {schedule(nightly.schedule)} to {nightly.storage} ({nightly.guests}){nightly.enabled?'':' · disabled'}.
    {lastRun?` Last run ended ${since(lastRun.end)} on ${hostLabel(lastRun.host)}${lastRun.ok?' with OK':' with: '+lastRun.statusText}${lastRun.start?', took '+duration(lastRun.end-lastRun.start):''}.`:''} Next run {at(nightly.nextRun)}.</p>}
   {backups.guests.length?<div className="infra-table-wrap"><table>
    <thead><tr><th scope="col">VM</th><th scope="col">Newest backup</th><th scope="col">Size</th><th scope="col">Kept</th><th scope="col">Verified</th><th scope="col">Status</th></tr></thead>
    <tbody>{backups.guests.map(item=><tr key={item.storage+item.vmid}>
     <th scope="row">{item.vmid} {item.name}</th><td><When seconds={item.latest}/>{item.latest!==null&&<small className="cluster-muted">{'\n'+at(item.latest)}</small>}</td>
     <td>{decimalBytes(item.size)}</td><td>{item.count ?? '—'}</td><td>{item.verified===null?'Not yet':item.verified?'OK':'Failed'}</td>
     <td><StatusBadge status={item.status}/><Reasons reasons={item.reasons}/></td>
    </tr>)}</tbody>
   </table></div>:<p className="infra-note">No backups reported.</p>}
  </article>

  <div className="cluster-grid">
   {pbs.map(host=><article className="infra-history-chart" key={host.host}>
    <h3>Backup server on {hostLabel(host.host)}</h3>
    {host.datastores.map(store=><div key={store.store} className="cluster-store">
     <p><strong>Datastore {store.store}</strong> <StatusBadge status={store.status}/></p>
     <p className="infra-note">{share(store.used,store.total)}{store.fullAt?' · full around '+new Date(store.fullAt*1000).toLocaleDateString():''}</p>
     <Reasons reasons={store.reasons}/>
    </div>)}
    {host.jobs.length?<div className="infra-table-wrap"><table>
     <thead><tr><th scope="col">Job</th><th scope="col">Schedule</th><th scope="col">Last run</th><th scope="col">Status</th></tr></thead>
     <tbody>{host.jobs.map(job=><tr key={job.kind+job.id}>
      <th scope="row">{pbsKind[job.kind] ?? job.kind}<small className="cluster-muted">{'\n'+(job.remote?job.remote+' → '+job.store:job.store)}</small></th>
      <td>{schedule(job.schedule)}</td><td><When seconds={job.lastEnd}/>{job.duration!==null&&<small className="cluster-muted">{'\ntook '+duration(job.duration)}</small>}</td>
      <td><StatusBadge status={job.status}/><Reasons reasons={job.reasons}/></td>
     </tr>)}</tbody>
    </table></div>:<p className="infra-note">No scheduled jobs.</p>}
   </article>)}
   {mirror&&<article className="infra-history-chart">
    <h3>RustFS mirror on {hostLabel(mirror.host)} <StatusBadge status={mirror.status}/></h3>
    <dl className="cluster-facts">
     <div><dt>Last successful copy</dt><dd><When seconds={mirror.lastSuccess}/>{mirror.lastSuccess!==null&&' · '+at(mirror.lastSuccess)}</dd></div>
     <div><dt>Schedule</dt><dd>Daily 06:30, then a ZFS snapshot (14 kept)</dd></div>
     <div><dt>Snapshots</dt><dd>{mirror.snapshots ?? '—'}</dd></div>
     <div><dt>Space used</dt><dd>{decimalBytes(mirror.used)}</dd></div>
    </dl>
    <Reasons reasons={mirror.reasons}/>
   </article>}
  </div>

  {storage.length>0&&<article className="infra-history-chart cluster-block">
   <h3>Proxmox storage</h3>
   <div className="infra-table-wrap"><table>
    <thead><tr><th scope="col">Host</th><th scope="col">Storage</th><th scope="col">Type</th><th scope="col">Used</th><th scope="col">Status</th></tr></thead>
    <tbody>{storage.map(item=><tr key={item.host+item.storage}>
     <td>{item.host==='shared'?'Both (shared)':hostLabel(item.host)}</td><th scope="row">{item.storage}</th><td>{item.type}</td>
     <td>{share(item.used,item.total)}</td><td><StatusBadge status={item.status}/><Reasons reasons={item.reasons}/></td>
    </tr>)}</tbody>
   </table></div>
  </article>}
  <p className="infra-note">Cluster, replication and backup status refresh every 2 minutes on each host. Times are in your browser's time zone.</p>
 </section>;
}
