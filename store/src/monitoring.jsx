import React, {useEffect, useRef} from 'react';

const chartDefinitions = [
  ['cpu', 'CPU usage', 1, 'cores'],
  ['memory', 'Memory usage', 1048576, 'MiB'],
  ['database', 'Database size', 1048576, 'MiB'],
  ['filestore', 'Filestore size', 1048576, 'MiB'],
  ['http', 'HTTP requests by response class', 1, 'req/s']
];
const colors = ['#08746f', '#5c49b5', '#b36b19', '#ae3945', '#45607d'];
const number = new Intl.NumberFormat(undefined,{maximumFractionDigits:3});
const time = new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});

function MetricChart({title, divisor, unit, series, start, end}) {
  const canvas = useRef(null);
  const lines = (series || []).filter(line=>line.points.length);
  const peak = Math.max(...lines.flatMap(line=>line.points.map(([,value])=>value)),0);
  const ceiling = peak || divisor;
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
      const margin = 12;
      for (const fraction of [0, 0.5, 1]) {
        const y = margin + fraction*(height-2*margin);
        context.strokeStyle = '#dfded7';
        context.beginPath();
        context.moveTo(0,y);
        context.lineTo(width,y);
        context.stroke();
      }
      lines.forEach(({points},index)=>{
        context.strokeStyle = context.fillStyle = colors[index];
        context.lineWidth = 2;
        context.beginPath();
        let previous = -Infinity;
        for (const [timestamp,value] of points) {
          const x = 3 + (width-6)*(timestamp-start)/(end-start);
          const y = height-margin - (height-2*margin)*value/ceiling;
          if (timestamp-previous > 540) {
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
    draw();
    return ()=>observer.disconnect();
  },[series,start,end,ceiling]);
  return <section className="panel monitoring-chart">
    <h3>{title}</h3>
    {lines.length ? <>
      <div className="chart-scale"><span>{format(ceiling)}</span><span>{format(0)}</span></div>
      <canvas ref={canvas} role="img" aria-label={title+' over the last 24 hours'}/>
      <div className="chart-scale"><span>Yesterday {time.format(start*1000)}</span><span>Today {time.format(end*1000)}</span></div>
      <ul className="chart-legend">{lines.map(({name,points},index)=><li key={name}>
        <span className="chart-dot" style={{backgroundColor:colors[index]}} aria-hidden="true"/>
        {name} · {format(points.at(-1)[1])}
      </li>)}</ul>
    </> : <p className="muted">No samples for the last 24 hours.</p>}
  </section>;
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
    {expanded && <>
      <h3 className="monitoring-range">Last 24 hours</h3>
      <div className="instance-metrics">
        {chartDefinitions.map(([key,title,divisor,unit])=><MetricChart key={key}
          title={title} divisor={divisor} unit={unit} series={metrics?.charts[key]} start={metrics?.start} end={metrics?.end}/>)}
      </div>
    </>}
  </>;
}
