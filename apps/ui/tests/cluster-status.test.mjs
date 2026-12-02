import test from 'node:test';
import assert from 'node:assert/strict';
import {duration,hostLabel,parseCluster,since,until,worstOf} from '../src/cluster-status.ts';

const ok = {status:'healthy', reasons:[]};
const sample = {error:false, hosts:[{host:'hmlab2', collectedAt:100, stale:false, failedParts:['pbs_tasks', 7]}, {stale:true}],
  cluster:{name:'hmlab', quorate:true, totalVotes:3, expectedVotes:3, quorumVotes:2, qdeviceVotes:1, seenFrom:'hmlab2', ...ok,
    nodes:[{name:'hmpve', nodeid:1, ip:'10.0.0.70', online:true}, {nodeid:2}]},
  guests:[{vmid:201, name:'k8s-cp01', node:'hmpve', type:'qemu', running:true}, {vmid:'x'}],
  replication:[{id:'201-0', guest:201, name:'k8s-cp01', target:'hmlab3', lastSync:90, duration:292.2, failCount:0, status:'bogus', reasons:[{level:'warning', text:'Old'}, {level:'x'}]}],
  backups:{jobs:[{id:'nightly', storage:'pbs-hmlab3', schedule:'21:30', nextRun:200}], lastRuns:[{host:'hmlab2', end:50, ok:true, ...ok}, {host:'hmlab3'}],
    guests:[{vmid:201, storage:'pbs-hmlab3', latest:40, verified:false, status:'failing', reasons:[]}]},
  pbs:[{host:'hmlab3', datastores:[{store:'backup-hdd', total:10, used:1, ...ok}], jobs:[{kind:'gc', id:'backup-hdd', lastEnd:null, ok:null, status:'unknown'}]}],
  mirror:{host:'hmlab3', lastSuccess:20, snapshots:2, used:5, failed:false, ...ok},
  storage:[{host:'shared', storage:'pbs-hmlab3', type:'pbs', total:10, used:1, ...ok}]};

test('cluster status parsing bounds values and normalizes verdicts', () => {
  const c = parseCluster({...sample, extra:{deep:{deeper:{deepest:{too:{deep:{x:1}}}}}}});
  assert.deepEqual(c.hosts[0], {host:'hmlab2', collectedAt:100, stale:false, failedParts:['pbs_tasks', 7]});
  assert.deepEqual(c.hosts[1], {stale:true, failedParts:[]});
  assert.equal(c.cluster.nodes.length, 2);
  assert.equal(c.replication[0].status, 'unknown');
  assert.deepEqual(c.replication[0].reasons.map(r => r.level), ['warning', 'unknown']);
  assert.deepEqual(c.pbs[0].jobs[0].reasons, []);
  assert.equal(c.backups.guests[0].verified, false);
  assert.equal(c.mirror.snapshots, 2);
  assert.equal(c.storage[0].host, 'shared');
  const long = parseCluster({hosts:[{host:'x'.repeat(500), collectedAt:Infinity}], cluster:[1]});
  assert.equal(long.hosts[0].host.length, 240);
  assert.equal(long.hosts[0].collectedAt, null);
  assert.equal(long.cluster, null);
});

test('an older portal response without cluster status is empty, not an error', () => {
  assert.deepEqual(parseCluster(undefined), {error:false, hosts:[], cluster:null, guests:[], replication:[],
    backups:{jobs:[], lastRuns:[], guests:[]}, pbs:[], mirror:null, storage:[]});
});

test('summary verdicts, host names and times', () => {
  assert.equal(worstOf([]), 'unknown');
  assert.equal(worstOf([{status:'healthy'}, {status:'unknown'}]), 'healthy');
  assert.equal(worstOf([{status:'unknown'}]), 'unknown');
  assert.equal(worstOf([{status:'healthy'}, {status:'warning'}, {status:'failing'}]), 'failing');
  assert.equal(hostLabel('hmpve'), 'HP Z6 G4 Gold · hmlab2 (hmpve)');
  assert.equal(hostLabel('hmlab3'), 'HP Z6 G4 Platinum · hmlab3');
  assert.equal(hostLabel('hmlab'), 'Mini PC · hmlab');
  assert.equal(since(1000 - 30, 1000), 'just now');
  assert.equal(since(1000 - 1200, 1000), '20 min ago');
  assert.equal(since(100000 - 7 * 3600, 100000), '7 h ago');
  assert.equal(since(null), 'never');
  assert.equal(until(1000 + 600, 1000), 'in 10 min');
  assert.equal(duration(292.2), '5 min');
  assert.equal(duration(40), '40 s');
});

test('Proxmox schedules read as words', async () => {
  const {schedule} = await import('../src/cluster-status.ts');
  assert.deepEqual(['21:30', '*-*-* 07:00', 'sat 06:00', '*/15', 'mon..fri 02:00'].map(schedule),
    ['Daily 21:30', 'Daily 07:00', 'Saturdays 06:00', 'Every 15 minutes', 'mon..fri 02:00']);
});
