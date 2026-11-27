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
  // NVMe drives report their Composite reading as temp1; the drive name comes from the chip (nvme_nvme1).
  const nvmeTemps = suffix => metric('hwmon_temp_' + suffix, ',chip=~"nvme_.+",sensor="temp1"');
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
    ['NVMe temperatures', 'celsius', [['', peak(nvmeTemps('celsius'))]]],
    ['Disk throughput', 'Bps', [['Read', rate('disk_read_bytes_total', disk)], ['Write', rate('disk_written_bytes_total', disk)]]],
    ['Memory used', 'bytes', [['Used', metric('memory_MemTotal_bytes') + ' - ' + metric('memory_MemAvailable_bytes')], ['Total', metric('memory_MemTotal_bytes')]]],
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
      const drive = chip?.startsWith('nvme_') ? chip.slice(5) : '';
      const core = chip?.startsWith('platform_coretemp_') && !sensorLabel?.startsWith('Package') ?
        'CPU ' + chip.split('_').at(-1) + ' · ' : '';
      return {name: [core + (drive || sensorLabel || device || ''), label].filter(Boolean).join(' · '),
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
  const healthQuery = async () => {
    const url = new URL('/api/v1/query', prometheusUrl);
    const response = await fetcher(url, {method:'POST', signal:AbortSignal.timeout(7000), body:new URLSearchParams({time:end,
      query:fresh('{__name__=~"hmlab_(nvme|zpool|disk_health)_.+",' + filter + '}')})});
    const result = await response.json();
    if (!response.ok || result.status !== 'success' || result.data?.resultType !== 'vector') throw Error('Disk health query failed.');
    return result.data.result;
  };
  // Disk alerts Alertmanager is e-mailing now (providers/hmlab/manifests/monitoring/alerts.yaml, hmlab-proxmox-disks).
  const alertQuery = async () => {
    const url = new URL('/api/v1/query', prometheusUrl);
    const response = await fetcher(url, {method:'POST', signal:AbortSignal.timeout(7000), body:new URLSearchParams({time:end,
      query:'ALERTS{alertstate="firing",alertname=~"' + DISK_ALERTS + '",proxmox_host=' + JSON.stringify(scope.host) + '}'})});
    const result = await response.json();
    if (!response.ok || result.status !== 'success' || result.data?.resultType !== 'vector') throw Error('Alert query failed.');
    return result.data.result;
  };
  const [history, current, health, alerts] = await Promise.all([
    Promise.all(panels.map(loadPanel)),
    Promise.allSettled([temps('celsius',true), temps('max_celsius',true), temps('crit_celsius',true), fans,
      nvmeTemps('celsius'), nvmeTemps('max_celsius'), nvmeTemps('crit_celsius')]
      .map(expr => query(fresh(expr),'',true))),
    healthQuery().then(samples => ({samples}), () => ({samples:[], error:true})),
    alertQuery().then(samples => samples, () => null)
  ]);
  const snapshot = current.map(result=>result.status==='fulfilled' ? result.value : []);
  // hwmon converts from Kelvin (32.85 °C); NVMe drives report whole degrees, as smartctl prints them.
  const whole = list => list.map(series => ({...series, points:series.points.map(([t, v]) => [t, v === null ? null : Math.round(v)])}));
  const nvme = {temperatures:whole(snapshot[4]), high:whole(snapshot[5]), critical:whole(snapshot[6])};
  return {start,end,panels:[{title:'Proxmox metrics',type:'row'},...history],
    current:{temperatures:snapshot[0],high:snapshot[1],critical:snapshot[2],fans:snapshot[3],nvme,
      error:current.some(result=>result.status==='rejected')},
    health:{...diskHealth(health.samples, nvme, end), error:health.error === true},
    alerts:alerts === null ? {error:true, firing:[]} : {error:false, firing:diskAlerts(alerts)}};
}

const alertText = {
  HMLABZpoolNotOnline: l => `Pool ${l.pool} is ${l.state}.`,
  HMLABZpoolDataErrors: l => `Pool ${l.pool} has permanent data errors.`,
  HMLABZpoolDeviceErrors: l => `Pool ${l.pool} reports read, write, checksum or scrub errors.`,
  HMLABZpoolScrubOverdue: l => `Pool ${l.pool} has not been scrubbed for over 40 days.`,
  HMLABNvmeFailing: l => `${l.device} (${l.model}, serial ${l.serial}) is failing.`,
  HMLABNvmeSpareDropped: l => `${l.model} serial ${l.serial}: available spare fell in the last 24 hours.`,
  HMLABNvmeMediaErrorsRising: l => `${l.model} serial ${l.serial}: new media errors in the last 24 hours.`,
  HMLABNvmeHot: l => `${String(l.chip ?? '').replace(/^nvme_/, '')} is at its ${l.severity === 'critical' ? 'critical' : 'warning'} temperature.`,
  HMLABDiskHealthStale: () => 'Disk health readings are not being collected.'
};
const DISK_ALERTS = Object.keys(alertText).join('|');
// Firing alerts as page text, critical first. A critical alert hides the warning with the same name and subject,
// as Alertmanager's inhibit rule does in the e-mail.
export function diskAlerts(samples) {
  const items = samples.flatMap(({metric}) => alertText[metric.alertname] ? [{name:metric.alertname,
    severity:metric.severity === 'critical' ? 'critical' : 'warning', text:alertText[metric.alertname](metric)}] : []);
  const critical = new Set(items.filter(item => item.severity === 'critical').map(item => item.name));
  return items.filter(item => item.severity === 'critical' || !critical.has(item.name))
    .filter((item, index, all) => all.findIndex(other => other.text === item.text) === index)
    .sort((a, b) => (a.severity === 'critical' ? 0 : 1) - (b.severity === 'critical' ? 0 : 1) || a.text.localeCompare(b.text));
}

// NVMe SMART and ZFS pool health from the hmlab-disk-health textfile (providers/hmlab/manifests/monitoring/proxmox).
// Each drive and pool gets healthy / warning / failing with the reasons, so the page never relies on colour alone.
const STALE_SECONDS = 900;
const criticalBits = [[1,'available spare below threshold'],[2,'temperature outside limits'],[4,'reliability degraded'],
  [8,'media is read-only'],[16,'volatile memory backup failed'],[32,'persistent memory region read-only']];
// Samsung 980 PRO firmware 3B2QGXA7 loses spare blocks quickly and can fail without warning; 5B2QGXA7 fixes it.
const knownBadFirmware = [{model:/980 PRO/i, firmware:'3B2QGXA7', fixed:'5B2QGXA7'}];
const rank = {healthy:0, unknown:1, warning:2, failing:3};
const worst = reasons => reasons.reduce((status, reason) => rank[reason.level] > rank[status] ? reason.level : status, 'healthy');

export function diskHealth(samples, nvme = {}, now = Date.now() / 1000) {
  const drives = new Map(), pools = new Map();
  let collectedAt = null, poolsCollected = null;
  const entry = (map, key, init) => map.get(key) ?? map.set(key, init()).get(key);
  for (const {metric, value} of samples) {
    const name = metric.__name__, sample = Number(value?.[1]);
    if (!Number.isFinite(sample)) continue;
    if (name === 'hmlab_disk_health_collected_timestamp_seconds') collectedAt = sample;
    else if (name === 'hmlab_zpool_collect_success') poolsCollected = sample === 1;
    else if (name.startsWith('hmlab_nvme_') && /^nvme\d+$/.test(metric.device ?? '')) {
      const drive = entry(drives, metric.device, () => ({device:metric.device}));
      const field = name.slice('hmlab_nvme_'.length);
      if (field === 'info') Object.assign(drive, {model:metric.model ?? '', serial:metric.serial ?? '', firmware:metric.firmware ?? ''});
      else drive[field] = sample;
    } else if (name.startsWith('hmlab_zpool_') && metric.pool) {
      const pool = entry(pools, metric.pool, () => ({name:metric.pool}));
      const field = name.slice('hmlab_zpool_'.length);
      if (field === 'state') pool.state = metric.state;
      else if (field === 'info') pool.layout = metric.layout;
      else if (field === 'device_errors') pool[metric.type + '_errors'] = sample;
      else pool[field] = sample;
    }
  }
  const reading = (list = [], device) => list.find(series => series.name === device)?.points.at(-1)?.[1] ?? null;
  const driveList = [...drives.values()].map(d => {
    const temperature = reading(nvme.temperatures, d.device) ?? d.temperature_celsius ?? null;
    const high = reading(nvme.high, d.device), critical = reading(nvme.critical, d.device);
    const reasons = [];
    const add = (level, text) => reasons.push({level, text});
    if (d.collect_success !== 1) add('unknown', 'SMART data could not be read.');
    if (d.smart_passed === 0) add('failing', 'The drive failed its SMART self-assessment.');
    if (d.critical_warning > 0) add('failing', 'Critical warning: ' + (criticalBits.filter(([bit]) => d.critical_warning & bit)
      .map(([,text]) => text).join(', ') || 'code ' + d.critical_warning) + '.');
    const spare = d.available_spare_percent, threshold = d.available_spare_threshold_percent;
    if (spare !== undefined && threshold !== undefined) {
      if (spare <= threshold) add('failing', `Available spare ${spare}% is at or below its ${threshold}% threshold.`);
      else if (spare < 100 && spare <= (threshold + 100) / 2) add('warning', `Available spare is down to ${spare}% (threshold ${threshold}%).`);
    }
    if (d.percentage_used >= 100) add('failing', 'The rated write endurance is used up.');
    else if (d.percentage_used >= 80) add('warning', `${d.percentage_used}% of the rated write endurance is used.`);
    if (d.media_errors_total > 0) add('warning', `${d.media_errors_total.toLocaleString('en')} media and data integrity errors recorded.`);
    if (temperature !== null && critical !== null && temperature >= critical) add('failing', 'Temperature is at or above the critical limit.');
    else if (temperature !== null && high !== null && temperature >= high) add('warning', 'Temperature is at or above the warning limit.');
    const bad = knownBadFirmware.find(item => item.model.test(d.model ?? '') && item.firmware === d.firmware);
    if (bad) add('warning', `Firmware ${bad.firmware} has a known fault that uses up spare blocks; update to ${bad.fixed} or later.`);
    return {device:d.device, model:d.model ?? '', serial:d.serial ?? '', firmware:d.firmware ?? '', status:worst(reasons), reasons,
      temperature, high, critical, smartPassed:d.smart_passed === undefined ? null : d.smart_passed === 1,
      criticalWarning:d.critical_warning ?? null, availableSpare:spare ?? null, spareThreshold:threshold ?? null,
      percentageUsed:d.percentage_used ?? null, mediaErrors:d.media_errors_total ?? null, errorLogEntries:d.error_log_entries_total ?? null,
      unsafeShutdowns:d.unsafe_shutdowns_total ?? null, powerOnHours:d.power_on_hours_total ?? null,
      dataWritten:d.data_written_bytes_total ?? null, dataRead:d.data_read_bytes_total ?? null, capacity:d.capacity_bytes ?? null};
  }).sort((a, b) => a.device.localeCompare(b.device, undefined, {numeric:true}));
  const poolList = [...pools.values()].map(p => {
    const reasons = [];
    const add = (level, text) => reasons.push({level, text});
    const state = p.state ?? 'UNKNOWN';
    if (['FAULTED', 'UNAVAIL', 'SUSPENDED'].includes(state)) add('failing', `The pool is ${state}.`);
    else if (state !== 'ONLINE') add('warning', `The pool is ${state}.`);
    if (p.data_errors > 0) add('failing', `${p.data_errors} files have permanent data errors.`);
    const deviceErrors = (p.read_errors ?? 0) + (p.write_errors ?? 0) + (p.checksum_errors ?? 0);
    if (deviceErrors > 0) add('warning', `Devices reported ${p.read_errors ?? 0} read, ${p.write_errors ?? 0} write and ${p.checksum_errors ?? 0} checksum errors.`);
    if (p.scrub_errors > 0) add('warning', `The last scrub repaired or found ${p.scrub_errors} errors.`);
    if (p.redundant === 0) add('warning', 'No redundancy: losing any one drive loses the whole pool.');
    const scrubbed = p.last_scrub_timestamp_seconds ?? null, created = p.created_timestamp_seconds ?? null;
    const lastCheck = scrubbed ?? created;
    if (!p.scrub_running && lastCheck !== null && now - lastCheck > 40 * 86400)
      add('warning', scrubbed === null ? 'The pool has never been scrubbed.' : 'The last scrub is more than 40 days old.');
    return {name:p.name, state, layout:p.layout ?? '', redundant:p.redundant === undefined ? null : p.redundant === 1,
      devices:p.devices ?? null, readErrors:p.read_errors ?? null, writeErrors:p.write_errors ?? null,
      checksumErrors:p.checksum_errors ?? null, dataErrors:p.data_errors ?? null, size:p.size_bytes ?? null,
      allocated:p.allocated_bytes ?? null, lastScrub:scrubbed, scrubErrors:p.scrub_errors ?? null,
      scrubRunning:p.scrub_running === 1, created, status:worst(reasons), reasons};
  }).sort((a, b) => a.name.localeCompare(b.name));
  return {collectedAt, stale:collectedAt !== null && now - collectedAt > STALE_SECONDS,
    poolsError:poolsCollected === false, drives:driveList, pools:poolList};
}
