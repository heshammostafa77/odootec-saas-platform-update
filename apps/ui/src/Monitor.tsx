import {useLayoutEffect,useRef,useState} from 'react';
import {useRemote} from './useRemote';
import {chartDomain,chartPath,isolatedPoints,metricValue,parseMonitor,ranges,type Marker,type Metric} from './monitor-data';
const colors=['#8bd178','#78b3ff','#f0c46b','#ff999b','#d2a1ff','#78dfd2'];
const time=(value:number)=>new Date(value*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
export function Chart({metric,start,end,light=false,cursor,onCursor,markers=[]}:{metric:Metric;start:number;end:number;light?:boolean;cursor?:number;onCursor?:(time:number|undefined)=>void;markers?:Marker[]}){
  const palette=light?['#007b80','#4446a1','#9b5507','#a23d6c','#655197','#226838']:colors;
  const svg=useRef<SVGSVGElement>(null);
  const [width,setWidth]=useState(620);

  useLayoutEffect(()=>{
    const element=svg.current!;
    const resize=()=>{
      const measured=element.clientWidth;
      if(measured>0)setWidth(measured);
    };
    resize();
    const observer=new ResizeObserver(resize);
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);

  const height=244;
  const left=94,right=Math.max(left+1,width-12),top=12,bottom=214;
  const {minimum,maximum}=chartDomain(metric.series);
  const project=(time:number,value:number):[number,number]=>[
    left+(right-left)*(time-start)/(end-start),
    bottom-(bottom-top)*(value-minimum)/(maximum-minimum)
  ];
  const ticks=width<440?[start,end]:[start,(start+end)/2,end];

  const sample=(points:Metric['series'][number]['points'])=>{
    if(cursor===undefined)return points.at(-1)?.[1];
    const nearest=points.reduce<(typeof points)[number]|undefined>((best,point)=>
      !best||Math.abs(point[0]-cursor)<Math.abs(best[0]-cursor)?point:best,undefined);
    return nearest&&Math.abs(nearest[0]-cursor)<=Math.max(30,Math.ceil((end-start)/240))?nearest[1]:null;
  };
  return <>
    <svg ref={svg} onPointerLeave={onCursor?()=>onCursor(undefined):undefined} onPointerMove={onCursor?event=>{
      const pos=event.clientX-event.currentTarget.getBoundingClientRect().left;
      onCursor(start+(end-start)*Math.min(1,Math.max(0,(pos-left)/(right-left))));
    }:undefined} viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={metric.title}>
      <title>{metric.title} · {time(start)} to {time(end)}</title>
      {[0,1,2,3,4].map(i=>{
        const value=maximum-(maximum-minimum)*i/4;
        const [,y]=project(start,value);
        return <g key={i}>
          <line x1={left} x2={right} y1={y} y2={y} stroke={light?"#dce0e4":"#3a424c"}/>
          <text x={left-9} y={y+4} textAnchor="end" fill="currentColor">{metricValue(value,metric.unit)}</text>
        </g>;
      })}
      {metric.series.map((series,i)=>{
        const color=palette[i%palette.length];
        return <g key={i}>
          <path d={chartPath(series.points,start,end,project)} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"/>
          {isolatedPoints(series.points,start,end).map(([t,v])=>{
            const [x,y]=project(t,v!);
            return <circle key={t} cx={x} cy={y} r="3" fill={color}/>;
          })}
        </g>;
      })}
      {markers.map(m=>{const [x]=project(m.time,minimum);return <g key={m.kind+m.time} className={'monitor-marker monitor-marker--'+m.kind}><title>{m.label} · {time(m.time)}</title>
        <line x1={x} x2={x} y1={top} y2={bottom} stroke="#e5484d" strokeWidth="1.5" strokeDasharray="5 4"/><path d={`M${x-4},${bottom+1} L${x+4},${bottom+1} L${x},${bottom-6} Z`} fill="#e5484d"/>
        <line x1={x} x2={x} y1={top} y2={bottom} stroke="transparent" strokeWidth="10"/></g>;})}
      {cursor!==undefined&&<line x1={project(cursor,0)[0]} x2={project(cursor,0)[0]} y1={top} y2={bottom} stroke="currentColor" strokeDasharray="4 4"/>}
      {ticks.map(t=><text key={t} x={project(t,minimum)[0]} y={height-6}
        textAnchor={t===start?'start':t===end?'end':'middle'} fill="currentColor">{time(t)}</text>)}
    </svg>
    <div className="monitor-legend">{metric.series.map((series,i)=>
      <span key={i} style={{color:palette[i%palette.length]}}>● {series.name} · {metricValue(sample(series.points),metric.unit)}</span>
    )}</div>
  </>;
}
export function Monitor({project,branch,demo,saas=false}:{project:string;branch:string;demo:boolean;saas?:boolean}){
 const [hours,setHours]=useState(6),[open,setOpen]=useState(new Set(['System','HTTP']));
 const resource=useRemote((saas?'/api/saas-subscription-monitor?':'/api/project-monitor?')+new URLSearchParams({project,branch,hours:String(hours)}),parseMonitor,30000,demo,'',true,15000),data=resource.data;
 const partial=data?.sections.some(s=>s.metrics.some(p=>p.error));
 return <section className="monitor" aria-label="Odoo monitoring dashboard"><div className="monitor-controls"><select aria-label="Monitoring time range" value={hours} onChange={e=>setHours(Number(e.target.value))}>{ranges.map(([hours,label])=><option value={hours} key={hours}>{label}</option>)}</select><p className="monitor-status" role="status">{data?(partial?'Some metrics are unavailable · ':'')+'Updated '+new Date(data.updatedAt).toLocaleTimeString()+' · Refreshes every 30 seconds':resource.loading?'Loading monitoring data…':'Monitoring unavailable.'}</p></div>
 {resource.error&&<p className="monitor-note monitor-error" role="alert">{resource.error} {data?'Showing the last successful measurement. ':''}<button className="link" onClick={()=>void resource.refresh()}>Retry</button></p>}
 {!data&&resource.loading&&<div className="history-loading" role="status" aria-busy="true"><span className="history-loading-spinner" aria-hidden="true"/>Loading monitoring data…</div>}
 {data?.sections.map((section,index)=><details key={section.title+index} open={open.has(section.title)} onToggle={e=>{const expanded=e.currentTarget.open;setOpen(previous=>{if(previous.has(section.title)===expanded)return previous;const next=new Set(previous);if(expanded)next.add(section.title);else next.delete(section.title);return next;});}}><summary>{section.title}</summary><div className={'monitor-grid'+(section.title==='HTTP'?' monitor-grid--http':'')}>{section.metrics.map((metric,i)=><article className={'monitor-card'+(metric.type==='stat'&&metric.series.length===1?' monitor-card--tile':'')} key={metric.title+i}><h3>{metric.title}</h3>{metric.description&&<p className="monitor-note">{metric.description}</p>}{metric.error&&<p className="monitor-note monitor-error">Some metric queries are unavailable.</p>}{!metric.series.some(s=>s.points.some(p=>p[1]!==null))?<p className="monitor-note">{metric.error?'Metric unavailable.':'No samples in this time range.'}</p>:metric.type==='stat'&&metric.series.length===1?<p className="monitor-tile">{metricValue(metric.series[0].points.at(-1)?.[1],metric.unit)}</p>:metric.type==='stat'?metric.series.map((s,i)=><div className="monitor-stat" key={i}><span>{s.name}</span><strong>{metricValue(s.points.at(-1)?.[1],metric.unit)}</strong></div>):<Chart metric={metric} start={data.start} end={data.end} markers={section.title==='HTTP'?data.markers:[]}/>}</article>)}</div></details>)}
 </section>;
}
