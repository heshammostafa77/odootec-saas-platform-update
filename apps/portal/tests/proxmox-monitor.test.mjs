import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterStatus, diskAlerts, diskHealth, proxmoxMonitor } from '../chart/app/proxmox-monitor.mjs';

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
  const alertQueries = [];
  const fetcher = async (url, {body}) => {
    const query = body.get('query');
    if (query.startsWith('ALERTS')) { alertQueries.push(query); return {ok:false, json:async () => ({status:'error'})}; }
    const instant = String(url).endsWith('/api/v1/query');
    return {ok:true, json:async () => ({status:'success', data:{resultType:instant ? 'vector' : 'matrix', result:[]}})};
  };
  const data = await proxmoxMonitor({prometheusUrl:'http://prometheus:9090', scope:{host:'hmlab', hours:1}, fetcher, now:NOW * 1000});
  const [cluster, disk] = alertQueries.sort();
  assert.match(disk, /alertstate="firing",alertname=~"HMLABZpoolNotOnline\|.*HMLABDiskHealthStale",proxmox_host="hmlab"/);
  // Cluster alerts are not scoped to the picked host.
  assert.match(cluster, /alertstate="firing",alertname=~"HMLABClusterNotQuorate\|.*HMLABClusterHealthStale"}$/);
  assert.deepEqual(data.alerts, {error:true, firing:[]});
  assert.equal(data.panels.length, 10);
});

// hmlab-cluster-health textfile read from hmlab2 (hmpve) and hmlab3 on 2026-12-02, during the first replication sync.
const CNOW = 1796222700;
const clusterText = {hmlab2:`
hmlab_cluster_quorate 1
hmlab_cluster_expected_votes 3
hmlab_cluster_total_votes 3
hmlab_cluster_quorum_votes 2
hmlab_cluster_qdevice_votes 1
hmlab_cluster_info{cluster="hmlab"} 1
hmlab_cluster_node_online{node="hmpve",nodeid="1",ip="10.0.0.70"} 1
hmlab_cluster_node_online{node="hmlab3",nodeid="2",ip="10.0.0.90"} 1
hmlab_guest_running{vmid="201",name="k8s-cp01",node="hmpve",type="qemu"} 1
hmlab_guest_running{vmid="220",name="pentest-vm",node="hmpve",type="qemu"} 0
hmlab_cluster_health_collect_success{part="guests"} 1
hmlab_replication_info{id="201-0",guest="201",name="k8s-cp01",target="hmlab3",schedule="*/15",disabled="0"} 1
hmlab_replication_last_sync_timestamp_seconds{id="201-0"} 1796222281
hmlab_replication_duration_seconds{id="201-0"} 292.198188
hmlab_replication_fail_count{id="201-0"} 0
hmlab_replication_running{id="201-0"} 0
hmlab_replication_info{id="202-0",guest="202",name="k8s-w01",target="hmlab3",schedule="*/15",disabled="0"} 1
hmlab_replication_fail_count{id="202-0"} 0
hmlab_replication_running{id="202-0"} 1
hmlab_replication_info{id="203-0",guest="203",name="k8s-w02",target="hmlab3",schedule="*/15",disabled="0"} 1
hmlab_replication_fail_count{id="203-0"} 3
hmlab_replication_running{id="203-0"} 0
hmlab_replication_error{id="203-0",error="command 'zfs send' failed"} 1
hmlab_backup_job_info{id="nightly-pbs-hmlab3",storage="pbs-hmlab3",schedule="21:30",guests="201,202,203,204,210,211",enabled="1"} 1
hmlab_backup_job_next_run_timestamp_seconds{id="nightly-pbs-hmlab3"} 1796239800
hmlab_backup_task_last_end_timestamp_seconds 1796220250
hmlab_backup_task_last_start_timestamp_seconds 1796219158
hmlab_backup_task_last_ok 1
hmlab_backup_task_last_status{status="OK"} 1
hmlab_storage_info{type="zfspool",content="rootdir,images",shared="0",storage="nvme-fast"} 1
hmlab_storage_total_bytes{storage="nvme-fast"} 3862249340928
hmlab_storage_used_bytes{storage="nvme-fast"} 109588840448
hmlab_storage_info{type="pbs",content="backup",shared="1",storage="pbs-hmlab3"} 1
hmlab_storage_total_bytes{storage="pbs-hmlab3"} 6597069766656
hmlab_storage_used_bytes{storage="pbs-hmlab3"} 58159267840
hmlab_backup_guest_info{name="k8s-cp01",storage="pbs-hmlab3",vmid="201"} 1
hmlab_backup_latest_timestamp_seconds{storage="pbs-hmlab3",vmid="201"} 1796219158
hmlab_backup_count{storage="pbs-hmlab3",vmid="201"} 1
hmlab_backup_guest_info{name="hmlab-backup",storage="pbs-hmlab3",vmid="204"} 1
hmlab_backup_latest_timestamp_seconds{storage="pbs-hmlab3",vmid="204"} 1796000000
hmlab_backup_latest_verified{storage="pbs-hmlab3",vmid="204"} 0
hmlab_pbs_job_info{kind="gc",id="backup-copy",store="backup-copy",schedule="*-*-* 08:00",remote=""} 1
hmlab_pbs_datastore_total_bytes{store="backup-copy"} 15873631350784
hmlab_pbs_datastore_used_bytes{store="backup-copy"} 85986623488
hmlab_pbs_job_info{kind="sync",id="pull-hmlab3",store="backup-copy",schedule="*-*-* 07:00",remote="hmlab3:backup-hdd"} 1
hmlab_pbs_task_last_end_timestamp_seconds{kind="sync",id="backup-copy"} 1796221002
hmlab_pbs_task_last_duration_seconds{kind="sync",id="backup-copy"} 615
hmlab_pbs_task_last_ok{kind="sync",id="backup-copy"} 1
hmlab_pbs_task_last_status{status="OK",kind="sync",id="backup-copy"} 1
hmlab_cluster_health_collected_timestamp_seconds 1796222688
`, hmlab3:`
hmlab_cluster_quorate 1
hmlab_cluster_qdevice_votes 1
hmlab_cluster_health_collect_success{part="replication"} 1
hmlab_cluster_health_collect_success{part="pbs_tasks"} 0
hmlab_storage_info{type="pbs",content="backup",shared="1",storage="pbs-hmlab3"} 1
hmlab_storage_total_bytes{storage="pbs-hmlab3"} 6597069766656
hmlab_storage_used_bytes{storage="pbs-hmlab3"} 58159267840
hmlab_storage_info{type="zfspool",content="rootdir,images",shared="0",storage="hdd-bulk"} 1
hmlab_storage_total_bytes{storage="hdd-bulk"} 100
hmlab_storage_used_bytes{storage="hdd-bulk"} 90
hmlab_backup_guest_info{name="k8s-cp01",storage="pbs-hmlab3",vmid="201"} 1
hmlab_backup_latest_timestamp_seconds{storage="pbs-hmlab3",vmid="201"} 1796219158
hmlab_backup_count{storage="pbs-hmlab3",vmid="201"} 1
hmlab_pbs_job_info{kind="gc",id="backup-hdd",store="backup-hdd",schedule="*-*-* 05:00",remote=""} 1
hmlab_pbs_job_info{kind="verify",id="verify-backup-hdd",store="backup-hdd",schedule="sat 06:00",remote=""} 1
hmlab_pbs_task_last_end_timestamp_seconds{kind="verify",id="backup-hdd:verify-backup-hdd"} 1796000000
hmlab_pbs_task_last_ok{kind="verify",id="backup-hdd:verify-backup-hdd"} 0
hmlab_pbs_task_last_status{status="TASK ERROR: verification failed",kind="verify",id="backup-hdd:verify-backup-hdd"} 1
hmlab_rustfs_mirror_snapshots 1
hmlab_rustfs_mirror_last_success_timestamp_seconds 1796220187
hmlab_rustfs_mirror_used_bytes 5120954368
hmlab_rustfs_mirror_failed 0
hmlab_cluster_health_collected_timestamp_seconds 1796222694
`};
const clusterSamples = Object.entries(clusterText).flatMap(([host, text]) => samples(text).map(s => ({...s, metric:{...s.metric, proxmox_host:host}})));

test('cluster status: quorum with QDevice, replication during the first sync, backups and the mirror', () => {
  const status = clusterStatus(clusterSamples, CNOW);
  assert.equal(status.cluster.name, 'hmlab');
  assert.equal(status.cluster.status, 'healthy');
  assert.deepEqual(status.cluster.nodes.map(n => [n.name, n.online]), [['hmpve', true], ['hmlab3', true]]);
  assert.deepEqual(status.hosts.map(h => [h.host, h.stale, h.failedParts]), [['hmlab2', false, []], ['hmlab3', false, ['pbs_tasks']]]);
  assert.deepEqual(status.guests.map(g => [g.vmid, g.node, g.running]), [[201, 'hmpve', true], [220, 'hmpve', false]]);
  const [cp, w01, w02] = status.replication;
  assert.equal(cp.status, 'healthy');
  assert.equal(cp.duration, 292.198188);
  assert.deepEqual([w01.status, w01.reasons[0].text], ['unknown', 'First full sync is running.']);
  assert.equal(w02.status, 'failing');
  assert.equal(w02.reasons[0].text, "Last error: command 'zfs send' failed");
  assert.equal(status.backups.jobs[0].nextRun, 1796239800);
  assert.deepEqual(status.backups.lastRuns.map(r => [r.host, r.ok]), [['hmlab2', true]]);
  // The shared PBS list is reported by both hosts but shows once per guest.
  assert.deepEqual(status.backups.guests.map(g => [g.vmid, g.name, g.status]), [[201, 'k8s-cp01', 'healthy'], [204, 'hmlab-backup', 'failing']]);
  assert.deepEqual(status.backups.guests[1].reasons.map(r => r.text), ['Newest backup is 2 days old.', 'The newest backup failed verification.']);
  const [gold, platinum] = status.pbs;
  assert.deepEqual(gold.jobs.map(j => [j.kind, j.status]), [['gc', 'unknown'], ['sync', 'healthy']]);
  assert.equal(gold.jobs[1].lastEnd, 1796221002);
  assert.deepEqual(platinum.jobs.map(j => [j.kind, j.status]), [['gc', 'unknown'], ['verify', 'failing']]);
  assert.equal(status.mirror.status, 'healthy');
  assert.equal(status.mirror.host, 'hmlab3');
  assert.deepEqual(status.storage.map(s => [s.host, s.storage, s.status]),
    [['hmlab2', 'nvme-fast', 'healthy'], ['hmlab3', 'hdd-bulk', 'warning'], ['shared', 'pbs-hmlab3', 'healthy']]);
});

test('cluster status: lost quorum, offline node, QDevice without a vote and stale replication', () => {
  const broken = clusterSamples.map(s => {
    const {metric} = s;
    if (metric.__name__ === 'hmlab_cluster_quorate') return {...s, value:[CNOW, '0']};
    if (metric.__name__ === 'hmlab_cluster_qdevice_votes') return {...s, value:[CNOW, '0']};
    if (metric.__name__ === 'hmlab_cluster_node_online' && metric.node === 'hmlab3') return {...s, value:[CNOW, '0']};
    return s;
  });
  const later = CNOW + 7200;
  const status = clusterStatus(broken.map(s => s.metric.__name__ === 'hmlab_cluster_health_collected_timestamp_seconds' ?
    {...s, value:[later, String(later - 60)]} : s), later);
  assert.equal(status.cluster.status, 'failing');
  assert.deepEqual(status.cluster.reasons.map(r => r.level), ['failing', 'failing', 'warning']);
  assert.equal(status.replication[0].reasons[0].text, 'Last completed sync was 2 hours ago.');
});

test('no cluster textfile yet: empty status, a stale host is not used', () => {
  assert.deepEqual(clusterStatus([], CNOW), {error:false, hosts:[], cluster:null, guests:[], replication:[],
    backups:{jobs:[], lastRuns:[], guests:[]}, pbs:[], mirror:null, storage:[]});
  const status = clusterStatus(clusterSamples, CNOW + 3600);
  assert.equal(status.cluster, null);
  assert.ok(status.hosts.every(h => h.stale));
});
