import React, {useEffect, useRef} from 'react';

const chartDefinitions = [
  ['cpu', 'CPU usage', 1, 'cores'],
  ['memory', 'Memory usage', 1048576, 'MiB'],
  ['database', 'Database size', 1048576, 'MiB'],
  ['filestore', 'Filestore size', 1048576, 'MiB'],
  ['http', 'HTTP requests by response class', 1, 'req/s']
];
const usageGroups = [
  ['Compute and storage',[
    ...chartDefinitions.slice(0,4),
    ['volume','PostgreSQL volume usage and capacity',1048576,'MiB'],
    ['iops','Pod disk operations',1,'ops/s'],
    ['diskRate','Pod disk throughput',1024,'KiB/s']
  ]],
  ['Database activity',[
    ['transactions','Transactions',1,'tx/s'],
    ['rowWrites','Rows inserted, updated and deleted',1,'rows/s'],
    ['blockReads','Cache hits and disk block reads',1,'blocks/s'],
    ['tempWrites','Temporary data writes',1024,'KiB/s'],
    ['dbErrors','Deadlocks and recovery conflicts',1,'events / 15 min']
  ]],
  ['Requests and errors',[
    chartDefinitions[4],
    ['activeRequests','Active upstream requests',1,'requests'],
    ['upstreamLatency','Mean upstream response time',1,'ms'],
    ['odooLatency','Odoo application latency (p95)',1,'s'],
    ['logEvents','Odoo log events',1,'events / 15 min']
  ]]
];
// Series and grid colours come from the console tokens so charts follow light and dark themes.
const seriesTokens = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5'];
const fallback = { '--chart-1':'#9a036c', '--chart-2':'#17705f', '--chart-3':'#c76a1c', '--chart-4':'#2f5b98', '--chart-5':'#7d7a7b', '--chart-grid':'#ebe7da', '--chart-gap':'#f3f0e8' };
const tokenColor = (node, name) => getComputedStyle(node).getPropertyValue(name).trim() || fallback[name];
const number = new Intl.NumberFormat(undefined,{maximumSignificantDigits:3});
const time = new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
const plotMargin = 12;
const dateTime = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});

function axisMaximum(peak) {
  if (!peak) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(peak));
  return magnitude * [1, 2, 2.5, 5, 10].find(step => magnitude * step >= peak);
}

function MetricChart({title, divisor, unit, series, start, end}) {
  const canvas = useRef(null);
  const duration=end-start;
  const sampleGap=1.5*Math.max(30,Math.ceil(duration/240));
  const axisTime=duration>=86400 || new Date(start*1000).toDateString()!==new Date(end*1000).toDateString()?dateTime:time;
  const lines = (series || []).filter(line=>line.points.length);
  const peak = Math.max(...lines.flatMap(line=>line.points.map(([,value])=>value)),0);
  const ceiling = axisMaximum(peak / divisor) * divisor;
  const firstSample = Math.min(...lines.map(line=>line.points[0][0]));
  const missingStart = firstSample - start > sampleGap;
  const format = value => number.format(value/divisor)+' '+unit;
  useEffect(()=>{
    if (!canvas.current) return;
    const node = canvas.current;
    function draw() {
      const {width,height} = node.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      node.width = width*scale;
      node.height = height*scale;
      const context = node.getContext('2d');
      context.scale(scale,scale);
      const xAt = timestamp => 3 + (width-6)*(timestamp-start)/(end-start);
      if (missingStart) {
        const gapWidth = xAt(firstSample);
        const plotHeight = height-2*plotMargin;
        context.fillStyle = tokenColor(node,'--chart-gap');
        context.fillRect(0,plotMargin,gapWidth,plotHeight);
        context.strokeStyle = tokenColor(node,'--chart-grid');
        context.save();
        context.beginPath();
        context.rect(0,plotMargin,gapWidth,plotHeight);
        context.clip();
        context.beginPath();
        for (let x = -plotHeight; x < gapWidth; x += 9) {
          context.moveTo(x, height-plotMargin);
          context.lineTo(x+plotHeight, plotMargin);
        }
        context.stroke();
        context.restore();
      }
      for (const fraction of [0, 0.5, 1]) {
        const y = plotMargin + fraction*(height-2*plotMargin);
        context.strokeStyle = tokenColor(node,'--chart-grid');
        context.beginPath();
        context.moveTo(0,y);
        context.lineTo(width,y);
        context.stroke();
      }
      lines.forEach(({points},index)=>{
        context.strokeStyle = context.fillStyle = tokenColor(node,seriesTokens[index % seriesTokens.length]);
        context.lineWidth = 2;
        context.beginPath();
        let previous = -Infinity;
        for (const [timestamp,value] of points) {
          const x = xAt(timestamp);
          const y = height-plotMargin - (height-2*plotMargin)*value/ceiling;
          if (timestamp-previous > sampleGap) {
            context.moveTo(x,y);
            context.fillRect(x-1,y-1,3,3);
          } else context.lineTo(x,y);
          previous = timestamp;
        }
        context.stroke();
      });
    }
    const observer = new ResizeObserver(draw);
    observer.observe(node);
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});
    const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
    scheme?.addEventListener('change', draw);
    draw();
    return ()=>{ observer.disconnect(); theme.disconnect(); scheme?.removeEventListener('change', draw); };
  },[series,start,end,ceiling,firstSample,missingStart,sampleGap]);
  return <section className="panel monitoring-chart">
    <h3>{title}</h3>
    {lines.length ? <>
      <div className="chart-plot" style={{'--plot-margin':plotMargin+'px'}}>
        <div className="chart-y-axis">
          {[ceiling,ceiling/2,0].map(value=><span key={value}>{format(value)}</span>)}
        </div>
        <canvas ref={canvas} role="img" aria-label={title+' over the selected time range'}/>
        <div className="chart-time-axis"><span>{axisTime.format(start*1000)}</span><span>{axisTime.format(end*1000)}</span></div>
      </div>
      {missingStart && <p className="muted chart-gap-note">Shaded period has no samples.</p>}
      <ul className="chart-legend" aria-label="Latest readings"><li className="chart-legend-label">Latest</li>{lines.map(({name,points},index)=><li key={name}>
        <span className="chart-dot" data-series={index % seriesTokens.length} aria-hidden="true"/>
        {name} <strong>{format(points.at(-1)[1])}</strong>
      </li>)}</ul>
    </> : <p className="muted">No samples for this time range.</p>}
  </section>;
}

export function MetricCharts({metrics, usageOnly=false}) {
  const groups=usageOnly ? usageGroups : [[null,chartDefinitions]];
  const render=([key,title,divisor,unit])=><MetricChart key={key} title={title}
    divisor={divisor} unit={unit} series={metrics?.charts[key]} start={metrics?.start} end={metrics?.end}/>;
  return <>
    {!usageOnly && <h3 className="monitoring-range">Last 24 hours</h3>}
    {groups.map(([group,definitions])=><React.Fragment key={group || 'monitoring'}>
      {group && <h3>{group}</h3>}
      <div className="instance-metrics chart-pairs">{definitions.map(render)}</div>
    </React.Fragment>)}
  </>;
}

export function Monitoring({monitoring, expanded}) {
  const {metrics, availability, readiness, status} = monitoring || {};
  return <>
    <div className="instance-metrics">
      <section className="panel"><h3>Current status</h3><p className="metric" data-health={status}>{status || 'Unavailable'}</p></section>
      <section className="panel"><h3>Availability · Last 24 hours</h3>
        <p className={Number.isFinite(availability) || readiness?'metric':'muted'}>
          {Number.isFinite(availability)?availability.toFixed(2)+'%':readiness?
            readiness.observedPercent.toFixed(2)+'% observed':'No readiness samples'}
        </p>
        {readiness && !Number.isFinite(availability) && <p className="muted">{Math.round(readiness.coverage*100)}% of the time window sampled.</p>}
        {expanded && <p className="muted">Based on Odoo replica readiness, sampled every 5 minutes.</p>}
      </section>
    </div>
    {expanded && <MetricCharts metrics={metrics}/>}
  </>;
}
