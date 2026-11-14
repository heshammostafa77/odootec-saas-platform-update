const hosts = new Set(['hmlab', 'hmlab2']);
const ranges = new Set([1, 6, 24, 48, 168, 336]);

export function proxmoxScope(params) {
  const host = params.get('host') ?? 'hmlab2';
  const hours = Number(params.get('hours') ?? 24);
  return hosts.has(host) && ranges.has(hours) ? {host, hours} : null;
}

export async function proxmoxMonitor({prometheusUrl, scope, fetcher = fetch, now = Date.now()}) {
  const duration = scope.hours * 3600;
  const step = Math.max(30, Math.ceil(duration / 240));
  const end = Math.floor(now / 1000);
  const start = end - duration;
  const filter = 'job="hmlab-proxmox",proxmox_host=' + JSON.stringify(scope.host);
  const metric = (name, labels = '') => 'node_' + name + '{' + filter + labels + '}';
  const named = expr => expr +
    ' * on (instance,chip,sensor) group_left(label) ' + metric('hwmon_sensor_label');
  const temps = (suffix, packages) => named(metric('hwmon_temp_' + suffix,
    ',chip=~"platform_coretemp_.+"' + (packages ? ',sensor="temp1"' : ',sensor!="temp1"')));
  const fans = named(metric('hwmon_fan_rpm')) +
    ' and on (instance,chip) ' + metric('hwmon_chip_names', ',chip_name="hp_wmi_sensors"');
  const peak = expr => step > 30 ? 'max_over_time((' + expr + ')[' + step + 's:30s])' : expr;
  const rate = (name, labels) => 'rate(' + metric(name, labels) + '[5m])';
  const disk = ',device=~"(sd|vd|xvd)[a-z]+|nvme[0-9]+n[0-9]+|mmcblk[0-9]+"';
  const network = ',device=~"en.*|eth.*|nic[0-9]+|wl.*|bond.*"';
  const panels = [
    ['CPU package temperatures', 'celsius', [['', peak(temps('celsius', true))], ['High', temps('max_celsius', true)], ['Critical', temps('crit_celsius', true)]]],
    ['Fan speeds', 'rpm', [['', fans]]],
    ['Host load', 'load', [1, 5, 15].map(min => [min + ' minute', metric('load' + min)])],
    ['CPU utilization', 'percent', [['Busy', '100 * (1 - avg(' + rate('cpu_seconds_total', ',mode="idle"') + '))']]],
    ['Memory used', 'bytes', [['Used', metric('memory_MemTotal_bytes') + ' - ' + metric('memory_MemAvailable_bytes')], ['Total', metric('memory_MemTotal_bytes')]]],
    ['Disk throughput', 'Bps', [['Read', rate('disk_read_bytes_total', disk)], ['Write', rate('disk_written_bytes_total', disk)]]],
    ['Network throughput', 'Bps', [['Receive', rate('network_receive_bytes_total', network)], ['Transmit', rate('network_transmit_bytes_total', network)]]],
    ['CPU core temperatures', 'celsius', [['', peak(temps('celsius', false))]]]
  ];
  async function query(expr, label, instant = false) {
    const url = new URL(instant ? '/api/v1/query' : '/api/v1/query_range', prometheusUrl);
    const response = await fetcher(url, {method:'POST', body:new URLSearchParams(instant ? {query:expr, time:end} :
      {query:expr, start, end, step}), signal:AbortSignal.timeout(7000)});
    const result = await response.json();
    if (!response.ok || result.status !== 'success' || result.data?.resultType !== (instant ? 'vector' : 'matrix'))
      throw Error('Proxmox metric query failed.');
    return result.data.result.map(item => {
      const {chip, label:sensorLabel, device} = item.metric;
      const core = chip?.startsWith('platform_coretemp_') && !sensorLabel?.startsWith('Package') ?
        'CPU ' + chip.split('_').at(-1) + ' · ' : '';
      return {name: [core + (sensorLabel || device || ''), label].filter(Boolean).join(' · '),
        points:(instant ? [item.value] : item.values).map(([time,value]) =>
          [time, Number.isFinite(Number(value)) ? Number(value) : null])};
    }).sort((a,b) => a.name.localeCompare(b.name, undefined, {numeric:true}));
  }
  const loadPanel = async ([title, unit, definitions]) => {
    const results = await Promise.allSettled(definitions.map(([label,expr]) => query(expr,label)));
    return {title, unit, type:'timeseries', error:results.some(result=>result.status==='rejected'),
      series:results.flatMap(result=>result.status==='fulfilled' ? result.value : [])};
  };
  // Look back only two scrapes for live values. A stopped exporter cannot show a stale reading as current.
  const fresh = expr => '(' + expr + ') and on(instance) ((' + 'time() - timestamp(' +
    'up{' + filter + '})) <= 65 and up{' + filter + '} == 1)';
  const [history, current] = await Promise.all([
    Promise.all(panels.map(loadPanel)),
    Promise.allSettled([temps('celsius',true), temps('max_celsius',true), temps('crit_celsius',true), fans]
      .map(expr => query(fresh(expr),'',true)))
  ]);
  const snapshot = current.map(result=>result.status==='fulfilled' ? result.value : []);
  return {start,end,panels:[{title:'Proxmox metrics',type:'row'},...history],
    current:{temperatures:snapshot[0],high:snapshot[1],critical:snapshot[2],fans:snapshot[3],
      error:current.some(result=>result.status==='rejected')}};
}
