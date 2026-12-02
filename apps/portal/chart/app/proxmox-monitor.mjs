const hosts = new Set(['hmlab', 'hmlab2', 'hmlab3']);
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
  // Cluster, replication, backups and the RustFS mirror are cluster-wide: read from every host, whatever the picker shows.
  const anyHost = 'job="hmlab-proxmox"';
  const clusterQuery = async () => {
    const url = new URL('/api/v1/query', prometheusUrl);
    const response = await fetcher(url, {method:'POST', signal:AbortSignal.timeout(7000), body:new URLSearchParams({time:end,
      query:'({__name__=~"hmlab_(cluster|guest|replication|backup|storage|pbs|rustfs)_.+",' + anyHost + '}) and on(instance) ' +
        '((time() - timestamp(up{' + anyHost + '})) <= 65 and up{' + anyHost + '} == 1)'})});
    const result = await response.json();
    if (!response.ok || result.status !== 'success' || result.data?.resultType !== 'vector') throw Error('Cluster query failed.');
    return result.data.result;
  };
  const clusterAlertQuery = async () => {
    const url = new URL('/api/v1/query', prometheusUrl);
    const response = await fetcher(url, {method:'POST', signal:AbortSignal.timeout(7000), body:new URLSearchParams({time:end,
      query:'ALERTS{alertstate="firing",alertname=~"' + CLUSTER_ALERTS + '"}'})});
    const result = await response.json();
    if (!response.ok || result.status !== 'success' || result.data?.resultType !== 'vector') throw Error('Alert query failed.');
    return result.data.result;
  };
  const [history, current, health, alerts, cluster, clusterAlerts] = await Promise.all([
    Promise.all(panels.map(loadPanel)),
    Promise.allSettled([temps('celsius',true), temps('max_celsius',true), temps('crit_celsius',true), fans,
      nvmeTemps('celsius'), nvmeTemps('max_celsius'), nvmeTemps('crit_celsius')]
      .map(expr => query(fresh(expr),'',true))),
    healthQuery().then(samples => ({samples}), () => ({samples:[], error:true})),
    alertQuery().then(samples => samples, () => null),
    clusterQuery().then(samples => clusterStatus(samples, end), () => ({...clusterStatus([], end), error:true})),
    clusterAlertQuery().then(samples => samples, () => null)
  ]);
  const snapshot = current.map(result=>result.status==='fulfilled' ? result.value : []);
  // hwmon converts from Kelvin (32.85 °C); NVMe drives report whole degrees, as smartctl prints them.
  const whole = list => list.map(series => ({...series, points:series.points.map(([t, v]) => [t, v === null ? null : Math.round(v)])}));
  const nvme = {temperatures:whole(snapshot[4]), high:whole(snapshot[5]), critical:whole(snapshot[6])};
  return {start,end,panels:[{title:'Proxmox metrics',type:'row'},...history],
    current:{temperatures:snapshot[0],high:snapshot[1],critical:snapshot[2],fans:snapshot[3],nvme,
      error:current.some(result=>result.status==='rejected')},
    health:{...diskHealth(health.samples, nvme, end), error:health.error === true},
    alerts:alerts === null || clusterAlerts === null ? {error:true, firing:diskAlerts([...alerts ?? [], ...clusterAlerts ?? []])} :
      {error:false, firing:diskAlerts([...alerts, ...clusterAlerts])}, cluster};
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
// Cluster-wide alerts (alerts.yaml, hmlab-proxmox-cluster), shown whichever host is picked.
const clusterAlertText = {
  HMLABClusterNotQuorate: l => `The Proxmox cluster has lost quorum (seen from ${l.proxmox_host}); VMs cannot be started or changed.`,
  HMLABClusterNodeOffline: l => `Cluster node ${l.node} is offline.`,
  HMLABQdeviceNoVote: () => 'The QDevice on the Mini PC gives no vote: one more failure stops the cluster.',
  HMLABReplicationFailing: l => `Replication of ${l.name || 'VM ' + l.guest} to ${l.target} is failing.`,
  HMLABReplicationStale: l => `Replication of ${l.name || 'VM ' + l.guest} to ${l.target} has not completed for over an hour.`,
  HMLABBackupFailed: l => `The last backup run on ${l.proxmox_host} ended with: ${l.status}.`,
  HMLABBackupStale: l => `${l.name || 'VM ' + l.vmid} has no backup on ${l.storage} from the last 26 hours.`,
  HMLABBackupVerifyFailed: l => `The latest backup of ${l.name || 'VM ' + l.vmid} failed verification.`,
  HMLABPbsJobFailed: l => `Backup server ${l.kind} job ${l.id} on ${l.proxmox_host} ended with: ${l.status}.`,
  HMLABPbsSyncStale: l => `The backup copy to ${l.proxmox_host} (${l.id}) has not run for over 26 hours.`,
  HMLABRustfsMirrorStale: l => `The RustFS mirror on ${l.proxmox_host} has not completed for over 26 hours.`,
  HMLABRustfsMirrorFailed: l => `The last RustFS mirror run on ${l.proxmox_host} failed.`,
  HMLABStorageAlmostFull: l => `Storage ${l.storage} on ${l.proxmox_host} is over 85% full.`,
  HMLABClusterHealthStale: l => `Cluster and backup status from ${l.proxmox_host} is not being collected.`
};
const CLUSTER_ALERTS = Object.keys(clusterAlertText).join('|');
Object.assign(alertText, clusterAlertText);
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

// Cluster quorum, guests, replication, backups, the backup server (PBS) and the RustFS mirror, from the
// hmlab-cluster-health textfile (providers/hmlab/manifests/monitoring/proxmox/cluster-health-textfile.py) on every host.
// Each item gets healthy / warning / failing / unknown with reasons, like diskHealth.
const DAY = 86400;
const HOST_STALE_SECONDS = 600;
const minutes = seconds => seconds < 5400 ? Math.round(seconds / 60) + ' minutes' : Math.round(seconds / 3600) + ' hours';
const percent = (used, total) => total > 0 ? used / total : null;
const byName = (a, b) => String(a).localeCompare(String(b), undefined, {numeric:true});

export function clusterStatus(samples, now = Date.now() / 1000) {
  const hosts = new Map();
  const host = name => hosts.get(name) ?? hosts.set(name, {host:name, collectedAt:null, failedParts:[], values:{}, rows:[]}).get(name);
  for (const {metric, value} of samples) {
    const v = Number(value?.[1]);
    if (!metric.proxmox_host || !Number.isFinite(v)) continue;
    const h = host(metric.proxmox_host), name = metric.__name__;
    if (name === 'hmlab_cluster_health_collected_timestamp_seconds') h.collectedAt = v;
    else if (name === 'hmlab_cluster_health_collect_success') { if (v !== 1) h.failedParts.push(metric.part); }
    else h.rows.push({name, metric, v});
  }
  const rows = (prefix, list = [...hosts.values()]) => list.flatMap(h => h.rows.filter(r => r.name.startsWith(prefix)).map(r => ({...r, host:h.host})));
  const fresh = [...hosts.values()].filter(h => h.collectedAt !== null && now - h.collectedAt <= HOST_STALE_SECONDS);
  const result = {error:false, hosts:[...hosts.values()].map(h => ({host:h.host, collectedAt:h.collectedAt,
    stale:h.collectedAt === null || now - h.collectedAt > HOST_STALE_SECONDS, failedParts:h.failedParts.sort()})).sort((a, b) => byName(a.host, b.host))};

  // Cluster: from the freshest host that reports quorum (every member sees the same votes).
  const voter = fresh.filter(h => h.rows.some(r => r.name === 'hmlab_cluster_info') && h.rows.some(r => r.name === 'hmlab_cluster_quorate')).sort((a, b) => b.collectedAt - a.collectedAt)[0];
  if (voter) {
    const value = name => voter.rows.find(r => r.name === name)?.v ?? null;
    const nodes = voter.rows.filter(r => r.name === 'hmlab_cluster_node_online')
      .map(r => ({name:r.metric.node, nodeid:Number(r.metric.nodeid) || null, ip:r.metric.ip ?? '', online:r.v === 1})).sort((a, b) => a.nodeid - b.nodeid);
    const reasons = [], add = (level, text) => reasons.push({level, text});
    const quorate = value('hmlab_cluster_quorate') === 1;
    if (!quorate) add('failing', 'The cluster has no quorum: VMs keep running but cannot be started, moved or changed.');
    for (const node of nodes) if (!node.online) add('failing', `Node ${node.name} is offline.`);
    const qdevice = value('hmlab_cluster_qdevice_votes');
    if (qdevice === 0) add('warning', 'The QDevice (Mini PC) gives no vote: losing one more vote stops the cluster.');
    const total = value('hmlab_cluster_total_votes'), expected = value('hmlab_cluster_expected_votes');
    if (quorate && total !== null && expected !== null && total < expected) add('warning', `${total} of ${expected} votes present.`);
    result.cluster = {name:voter.rows.find(r => r.name === 'hmlab_cluster_info')?.metric.cluster ?? '', quorate,
      totalVotes:total, expectedVotes:expected, quorumVotes:value('hmlab_cluster_quorum_votes'), qdeviceVotes:qdevice,
      nodes, seenFrom:voter.host, status:worst(reasons), reasons};
  } else result.cluster = null;

  // Guests: each host reports its own, so a VM shows on the node that runs it.
  result.guests = rows('hmlab_guest_running', fresh).map(r => ({vmid:Number(r.metric.vmid), name:r.metric.name ?? '',
    node:r.metric.node ?? r.host, type:r.metric.type ?? '', running:r.v === 1})).sort((a, b) => a.vmid - b.vmid);

  // Replication: jobs are reported by their source node.
  const jobs = new Map();
  for (const r of rows('hmlab_replication_', fresh)) {
    const job = jobs.get(r.metric.id) ?? jobs.set(r.metric.id, {id:r.metric.id, source:r.host, lastSync:null, lastTry:null,
      nextSync:null, duration:null, failCount:0, running:false, error:''}).get(r.metric.id);
    const field = r.name.slice('hmlab_replication_'.length);
    if (field === 'info') Object.assign(job, {guest:Number(r.metric.guest), name:r.metric.name ?? '', target:r.metric.target ?? '',
      schedule:r.metric.schedule ?? '', disabled:r.metric.disabled === '1'});
    else if (field === 'error') job.error = r.metric.error ?? '';
    else if (field === 'running') job.running = r.v === 1;
    else ({last_sync_timestamp_seconds:() => job.lastSync = r.v, last_try_timestamp_seconds:() => job.lastTry = r.v,
      next_sync_timestamp_seconds:() => job.nextSync = r.v, duration_seconds:() => job.duration = r.v,
      fail_count:() => job.failCount = r.v})[field]?.();
  }
  result.replication = [...jobs.values()].filter(job => job.target !== undefined).map(job => {
    const reasons = [], add = (level, text) => reasons.push({level, text});
    if (job.disabled) add('warning', 'The job is disabled.');
    if (job.error) add('failing', 'Last error: ' + job.error);
    else if (job.failCount > 0) add('warning', `${job.failCount} failed attempts in a row.`);
    if (job.lastSync === null) add(job.running ? 'unknown' : 'warning', job.running ? 'First full sync is running.' : 'Never synced.');
    else if (now - job.lastSync > 3600 && !job.running) add('warning', `Last completed sync was ${minutes(now - job.lastSync)} ago.`);
    return {...job, status:worst(reasons), reasons};
  }).sort((a, b) => a.guest - b.guest);

  // Backups: job config and PBS backup lists are shared, so keep one copy; the last vzdump run is per node.
  const backupJobs = new Map();
  for (const r of rows('hmlab_backup_job_', fresh)) {
    const job = backupJobs.get(r.metric.id) ?? backupJobs.set(r.metric.id, {id:r.metric.id, nextRun:null}).get(r.metric.id);
    if (r.name === 'hmlab_backup_job_info') Object.assign(job, {storage:r.metric.storage ?? '', schedule:r.metric.schedule ?? '',
      guests:r.metric.guests ?? '', enabled:r.metric.enabled !== '0'});
    else job.nextRun = r.v;
  }
  const lastRuns = fresh.flatMap(h => {
    const value = name => h.rows.find(r => r.name === name)?.v ?? null;
    const end = value('hmlab_backup_task_last_end_timestamp_seconds');
    if (end === null) return [];
    const status = h.rows.find(r => r.name === 'hmlab_backup_task_last_status')?.metric.status ?? '';
    const ok = value('hmlab_backup_task_last_ok') === 1;
    return [{host:h.host, start:value('hmlab_backup_task_last_start_timestamp_seconds'), end, ok, statusText:status,
      status:ok ? 'healthy' : 'failing', reasons:ok ? [] : [{level:'failing', text:'The run ended with: ' + status}]}];
  });
  const backups = new Map();
  for (const r of rows('hmlab_backup_', fresh)) {
    if (!r.metric.vmid || !r.metric.storage) continue;
    const key = r.metric.storage + '/' + r.metric.vmid;
    const item = backups.get(key) ?? backups.set(key, {vmid:Number(r.metric.vmid), storage:r.metric.storage, name:'', latest:null,
      size:null, count:null, verified:null}).get(key);
    const field = r.name.slice('hmlab_backup_'.length);
    if (field === 'guest_info') item.name ||= r.metric.name ?? '';
    else if (field === 'latest_timestamp_seconds') item.latest = Math.max(item.latest ?? 0, r.v);
    else if (field === 'latest_size_bytes') item.size = r.v;
    else if (field === 'count') item.count = Math.max(item.count ?? 0, r.v);
    else if (field === 'latest_verified') item.verified = r.v === 1;
  }
  result.backups = {jobs:[...backupJobs.values()].sort((a, b) => byName(a.id, b.id)), lastRuns,
    guests:[...backups.values()].map(item => {
      const reasons = [], add = (level, text) => reasons.push({level, text});
      if (item.latest === null) add('warning', 'No backup yet.');
      else if (now - item.latest > 50 * 3600) add('failing', `Newest backup is ${Math.floor((now - item.latest) / DAY)} days old.`);
      else if (now - item.latest > 26 * 3600) add('warning', 'No backup in the last 26 hours.');
      if (item.verified === false) add('failing', 'The newest backup failed verification.');
      return {...item, status:worst(reasons), reasons};
    }).sort((a, b) => a.vmid - b.vmid || byName(a.storage, b.storage))};

  // Backup server (PBS) per host: datastores, jobs and the last run of each.
  result.pbs = fresh.flatMap(h => {
    const mine = h.rows.filter(r => r.name.startsWith('hmlab_pbs_'));
    if (!mine.length) return [];
    const datastores = new Map();
    for (const r of mine.filter(r => r.name.startsWith('hmlab_pbs_datastore_'))) {
      const store = datastores.get(r.metric.store) ?? datastores.set(r.metric.store, {store:r.metric.store, total:null, used:null, fullAt:null}).get(r.metric.store);
      ({hmlab_pbs_datastore_total_bytes:() => store.total = r.v, hmlab_pbs_datastore_used_bytes:() => store.used = r.v,
        hmlab_pbs_datastore_estimated_full_timestamp_seconds:() => store.fullAt = r.v})[r.name]?.();
    }
    const tasks = new Map();
    for (const r of mine.filter(r => r.name.startsWith('hmlab_pbs_task_'))) {
      const key = r.metric.kind + ' ' + r.metric.id;
      const task = tasks.get(key) ?? tasks.set(key, {kind:r.metric.kind, id:r.metric.id}).get(key);
      ({hmlab_pbs_task_last_end_timestamp_seconds:() => task.end = r.v, hmlab_pbs_task_last_duration_seconds:() => task.duration = r.v,
        hmlab_pbs_task_last_ok:() => task.ok = r.v === 1, hmlab_pbs_task_last_status:() => task.statusText = r.metric.status ?? ''})[r.name]?.();
    }
    const limits = {sync:26 * 3600, gc:26 * 3600, prune:26 * 3600, verify:8 * DAY};
    const jobs = mine.filter(r => r.name === 'hmlab_pbs_job_info').map(r => {
      const {kind, id, store = '', schedule = '', remote = ''} = r.metric;
      // Scheduled runs log the job id (prefixed with the store or remote); manual runs and GC log the store.
      const last = [...tasks.values()].filter(t => t.kind === kind && (t.id === id || t.id.endsWith(':' + id) || t.id === store))
        .sort((a, b) => (b.end ?? 0) - (a.end ?? 0))[0];
      const reasons = [], add = (level, text) => reasons.push({level, text});
      if (!last) add('unknown', 'Not run yet.');
      else {
        if (!last.ok) add(String(last.statusText).startsWith('WARNINGS') ? 'warning' : 'failing', 'Last run ended with: ' + last.statusText);
        if (now - last.end > limits[kind]) add('warning', `Last run was ${Math.floor((now - last.end) / 3600)} hours ago.`);
      }
      return {kind, id, store, schedule, remote, lastEnd:last?.end ?? null, duration:last?.duration ?? null, ok:last?.ok ?? null,
        statusText:last?.statusText ?? '', status:worst(reasons), reasons};
    }).sort((a, b) => byName(a.kind + a.id, b.kind + b.id));
    const stores = [...datastores.values()].map(store => {
      const reasons = [], used = percent(store.used, store.total);
      if (used !== null && used >= 0.95) reasons.push({level:'failing', text:'The datastore is over 95% full.'});
      else if (used !== null && used >= 0.85) reasons.push({level:'warning', text:'The datastore is over 85% full.'});
      return {...store, status:worst(reasons), reasons};
    }).sort((a, b) => byName(a.store, b.store));
    return [{host:h.host, datastores:stores, jobs}];
  }).sort((a, b) => byName(a.host, b.host));

  // RustFS mirror: newest nightly snapshot = last successful copy.
  result.mirror = fresh.flatMap(h => {
    const value = name => h.rows.find(r => r.name === name)?.v ?? null;
    const snapshots = value('hmlab_rustfs_mirror_snapshots');
    if (snapshots === null) return [];
    const lastSuccess = value('hmlab_rustfs_mirror_last_success_timestamp_seconds'), failed = value('hmlab_rustfs_mirror_failed') === 1;
    const reasons = [], add = (level, text) => reasons.push({level, text});
    if (failed) add('failing', 'The last run failed; see `journalctl -u hmlab-rustfs-copy` on the host.');
    if (lastSuccess === null) add('warning', 'No successful copy yet.');
    else if (now - lastSuccess > 26 * 3600) add('warning', `Last successful copy was ${Math.floor((now - lastSuccess) / 3600)} hours ago.`);
    return [{host:h.host, lastSuccess, snapshots, used:value('hmlab_rustfs_mirror_used_bytes'), failed, status:worst(reasons), reasons}];
  })[0] ?? null;

  // Storage per host (shared PBS storage shows once, from the first host).
  const seenShared = new Set();
  result.storage = fresh.flatMap(h => {
    const info = new Map(h.rows.filter(r => r.name === 'hmlab_storage_info').map(r => [r.metric.storage, r.metric]));
    return [...info.entries()].flatMap(([name, meta]) => {
      if (meta.shared === '1' && seenShared.has(name)) return [];
      if (meta.shared === '1') seenShared.add(name);
      const value = metric => h.rows.find(r => r.name === metric && r.metric.storage === name)?.v ?? null;
      const total = value('hmlab_storage_total_bytes'), used = value('hmlab_storage_used_bytes'), share = percent(used, total);
      const reasons = [];
      if (share !== null && share >= 0.95) reasons.push({level:'failing', text:'Over 95% full.'});
      else if (share !== null && share >= 0.85) reasons.push({level:'warning', text:'Over 85% full.'});
      return [{host:meta.shared === '1' ? 'shared' : h.host, storage:name, type:meta.type ?? '', content:meta.content ?? '', total, used,
        status:worst(reasons), reasons}];
    });
  }).sort((a, b) => byName(a.host + a.storage, b.host + b.storage));
  return result;
}
