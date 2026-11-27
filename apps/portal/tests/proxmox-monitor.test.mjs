import test from 'node:test';
import assert from 'node:assert/strict';
import { diskAlerts, diskHealth, proxmoxMonitor } from '../chart/app/proxmox-monitor.mjs';

// hmlab-disk-health textfile output read from hmlab2 on 2026-11-27 (serials replaced).
const NOW = 1795795125;
const textfile = `
hmlab_nvme_collect_success{device="nvme0"} 1
hmlab_nvme_info{device="nvme0",model="PM981a NVMe Samsung 512GB",serial="TEST0",firmware="15305129"} 1
hmlab_nvme_smart_passed{device="nvme0"} 1
hmlab_nvme_critical_warning{device="nvme0"} 0
hmlab_nvme_available_spare_percent{device="nvme0"} 100
hmlab_nvme_available_spare_threshold_percent{device="nvme0"} 50
hmlab_nvme_percentage_used{device="nvme0"} 5
hmlab_nvme_media_errors_total{device="nvme0"} 0
hmlab_nvme_error_log_entries_total{device="nvme0"} 608
hmlab_nvme_unsafe_shutdowns_total{device="nvme0"} 938
hmlab_nvme_power_on_hours_total{device="nvme0"} 9041
hmlab_nvme_data_written_bytes_total{device="nvme0"} 32598611456000
hmlab_nvme_collect_success{device="nvme3"} 1
hmlab_nvme_info{device="nvme3",model="Samsung SSD 980 PRO 2TB",serial="TEST3",firmware="3B2QGXA7"} 1
hmlab_nvme_smart_passed{device="nvme3"} 1
hmlab_nvme_critical_warning{device="nvme3"} 0
hmlab_nvme_available_spare_percent{device="nvme3"} 52
hmlab_nvme_available_spare_threshold_percent{device="nvme3"} 10
hmlab_nvme_percentage_used{device="nvme3"} 1
hmlab_nvme_media_errors_total{device="nvme3"} 76
hmlab_nvme_unsafe_shutdowns_total{device="nvme3"} 68
hmlab_nvme_power_on_hours_total{device="nvme3"} 14786
hmlab_nvme_data_written_bytes_total{device="nvme3"} 13149492736000
hmlab_zpool_collect_success 1
hmlab_zpool_state{pool="nvme-fast",state="ONLINE"} 1
hmlab_zpool_info{pool="nvme-fast",layout="stripe"} 1
hmlab_zpool_redundant{pool="nvme-fast"} 0
hmlab_zpool_devices{pool="nvme-fast"} 4
hmlab_zpool_device_errors{pool="nvme-fast",type="read"} 0
hmlab_zpool_device_errors{pool="nvme-fast",type="write"} 0
hmlab_zpool_device_errors{pool="nvme-fast",type="checksum"} 0
hmlab_zpool_data_errors{pool="nvme-fast"} 0
hmlab_zpool_size_bytes{pool="nvme-fast"} 7971459301376
hmlab_zpool_allocated_bytes{pool="nvme-fast"} 80860950528
hmlab_zpool_scrub_running{pool="nvme-fast"} 0
hmlab_zpool_created_timestamp_seconds{pool="nvme-fast"} 1795792760
hmlab_disk_health_collected_timestamp_seconds 1795795125
`;
const samples = text => text.trim().split('\n').map(line => {
  const [, name, labels = '', value] = line.match(/^(\w+)(?:\{(.*)\})? (\S+)$/);
  const metric = {__name__:name};
  for (const [, key, val] of labels.matchAll(/(\w+)="([^"]*)"/g)) metric[key] = val;
  return {metric, value:[NOW, value]};
});
const series = (name, value) => ({name, points:[[NOW, value]]});
const nvme = {temperatures:[series('nvme0', 33), series('nvme3', 39)], high:[series('nvme0', 81.85), series('nvme3', 81.85)],
  critical:[series('nvme0', 84.85), series('nvme3', 84.85)]};

test('live hmlab2 readings: boot disk healthy, 980 PRO warning, stripe pool warning', () => {
  const health = diskHealth(samples(textfile), nvme, NOW);
  assert.equal(health.stale, false);
  const [boot, pro] = health.drives;
  assert.equal(boot.device, 'nvme0');
  assert.equal(boot.status, 'healthy');
  assert.deepEqual(boot.reasons, []);
  assert.equal(boot.errorLogEntries, 608);
  assert.equal(boot.temperature, 33);
  assert.equal(pro.status, 'warning');
  assert.deepEqual(pro.reasons.map(r => r.text), [
    'Available spare is down to 52% (threshold 10%).',
    '76 media and data integrity errors recorded.',
    'Firmware 3B2QGXA7 has a known fault that uses up spare blocks; update to 5B2QGXA7 or later.']);
  assert.equal(pro.dataWritten, 13149492736000);
  const [pool] = health.pools;
  assert.equal(pool.state, 'ONLINE');
  assert.equal(pool.layout, 'stripe');
  assert.equal(pool.status, 'warning');
  assert.equal(pool.lastScrub, null);
  assert.deepEqual(pool.reasons.map(r => r.text), ['No redundancy: losing any one drive loses the whole pool.']);
});

test('failing drives and pools, stale data and old scrubs', () => {
  const broken = textfile
    .replace('hmlab_nvme_smart_passed{device="nvme0"} 1', 'hmlab_nvme_smart_passed{device="nvme0"} 0')
    .replace('hmlab_nvme_critical_warning{device="nvme0"} 0', 'hmlab_nvme_critical_warning{device="nvme0"} 5')
    .replace('available_spare_percent{device="nvme3"} 52', 'available_spare_percent{device="nvme3"} 10')
    .replace('state="ONLINE"', 'state="DEGRADED"')
    .replace('hmlab_zpool_data_errors{pool="nvme-fast"} 0', 'hmlab_zpool_data_errors{pool="nvme-fast"} 2')
    .replace('hmlab_zpool_redundant{pool="nvme-fast"} 0', 'hmlab_zpool_redundant{pool="nvme-fast"} 1');
  const later = NOW + 41 * 86400;
  const health = diskHealth(samples(broken), {...nvme, temperatures:[series('nvme0', 85), series('nvme3', 82)]}, later);
  assert.equal(health.stale, true);
  const [boot, pro] = health.drives;
  assert.equal(boot.status, 'failing');
  assert.ok(boot.reasons.some(r => r.text === 'Critical warning: available spare below threshold, reliability degraded.'));
  assert.ok(boot.reasons.some(r => r.text === 'Temperature is at or above the critical limit.'));
  assert.equal(pro.status, 'failing');
  assert.ok(pro.reasons.some(r => r.text === 'Temperature is at or above the warning limit.'));
  const [pool] = health.pools;
  assert.equal(pool.status, 'failing');
  assert.deepEqual(pool.reasons.map(r => r.level), ['warning', 'failing', 'warning']);
  assert.equal(pool.reasons.at(-1).text, 'The pool has never been scrubbed.');
});

test('no textfile yet: empty health, temperatures still shown', () => {
  assert.deepEqual(diskHealth([], {}, NOW), {collectedAt:null, stale:false, poolsError:false, drives:[], pools:[]});
});

test('NVMe temperature chart and current gauges are named by drive', async () => {
  const queries = [];
  const fetcher = async (url, {body}) => {
    const query = body.get('query');
    queries.push(query);
    const instant = String(url).endsWith('/api/v1/query');
    const isNvme = query.includes('chip=~"nvme_.+"');
    const isHealth = query.includes('hmlab_(nvme|zpool|disk_health)');
    const result = isHealth ? samples(textfile) : isNvme ? [{metric:{chip:'nvme_nvme3', sensor:'temp1'},
      ...(instant ? {value:[NOW, query.includes('crit') ? '84.85' : query.includes('max') ? '81.85' : '39']} : {values:[[NOW - 60, '38'], [NOW, '39']]})}] : [];
    return {ok:true, json:async () => ({status:'success', data:{resultType:instant ? 'vector' : 'matrix', result}})};
  };
  const data = await proxmoxMonitor({prometheusUrl:'http://prometheus:9090', scope:{host:'hmlab2', hours:1}, fetcher, now:NOW * 1000});
  const titles = data.panels.map(panel => panel.title);
  assert.deepEqual(titles.slice(5, 7), ['NVMe temperatures', 'Disk throughput']);
  assert.deepEqual(data.panels[5].series.map(s => s.name), ['nvme3']);
  assert.equal(data.current.nvme.temperatures[0].name, 'nvme3');
  assert.equal(data.current.nvme.critical[0].points[0][1], 85);
  assert.equal(data.health.drives[1].temperature, 39);
  assert.equal(data.health.error, false);
  assert.ok(queries.some(q => q.includes('max_over_time') === false && q.includes('nvme_.+')));
  assert.ok(queries.every(q => !q.includes('nvme_.+') || q.includes('job="hmlab-proxmox",proxmox_host="hmlab2"')));
});

test('firing disk alerts become page text, critical first, warnings of the same alert hidden', () => {
  const alert = labels => ({metric:{__name__:'ALERTS', alertstate:'firing', proxmox_host:'hmlab2', ...labels}, value:[NOW, '1']});
  const firing = diskAlerts([
    alert({alertname:'HMLABNvmeSpareDropped', severity:'warning', model:'Samsung SSD 980 PRO 2TB', serial:'TEST3'}),
    alert({alertname:'HMLABZpoolNotOnline', severity:'critical', pool:'nvme-fast', state:'DEGRADED'}),
    alert({alertname:'HMLABNvmeHot', severity:'warning', chip:'nvme_nvme1'}),
    alert({alertname:'HMLABNvmeHot', severity:'critical', chip:'nvme_nvme1'}),
    alert({alertname:'KubeJobFailed', severity:'warning'})]);
  assert.deepEqual(firing, [
    {name:'HMLABNvmeHot', severity:'critical', text:'nvme1 is at its critical temperature.'},
    {name:'HMLABZpoolNotOnline', severity:'critical', text:'Pool nvme-fast is DEGRADED.'},
    {name:'HMLABNvmeSpareDropped', severity:'warning', text:'Samsung SSD 980 PRO 2TB serial TEST3: available spare fell in the last 24 hours.'}]);
});

test('alerts query is scoped to the host and its failure does not hide the page', async () => {
  let alertQuery = '';
  const fetcher = async (url, {body}) => {
    const query = body.get('query');
    if (query.startsWith('ALERTS')) { alertQuery = query; return {ok:false, json:async () => ({status:'error'})}; }
    const instant = String(url).endsWith('/api/v1/query');
    return {ok:true, json:async () => ({status:'success', data:{resultType:instant ? 'vector' : 'matrix', result:[]}})};
  };
  const data = await proxmoxMonitor({prometheusUrl:'http://prometheus:9090', scope:{host:'hmlab', hours:1}, fetcher, now:NOW * 1000});
  assert.match(alertQuery, /alertstate="firing",alertname=~"HMLABZpoolNotOnline\|.*HMLABDiskHealthStale",proxmox_host="hmlab"/);
  assert.deepEqual(data.alerts, {error:true, firing:[]});
  assert.equal(data.panels.length, 10);
});
