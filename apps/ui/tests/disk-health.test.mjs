import test from 'node:test';
import assert from 'node:assert/strict';
import * as alertsModule from '../src/disk-health.ts';
import {ago,decimalBytes,overall,parseHealth,powerOn} from '../src/disk-health.ts';

const drive = {device:'nvme3',model:'Samsung SSD 980 PRO 2TB',serial:'TEST3',firmware:'3B2QGXA7',status:'warning',
  reasons:[{level:'warning',text:'76 media and data integrity errors recorded.'}],temperature:39,high:81.85,critical:84.85,smartPassed:true,
  criticalWarning:0,availableSpare:52,spareThreshold:10,percentageUsed:1,mediaErrors:76,errorLogEntries:76,unsafeShutdowns:68,
  powerOnHours:14786,dataWritten:13149492736000,dataRead:null,capacity:2000398934016};
const pool = {name:'nvme-fast',state:'ONLINE',layout:'stripe',redundant:false,devices:4,readErrors:0,writeErrors:0,checksumErrors:0,dataErrors:0,
  size:7971459301376,allocated:80860950528,lastScrub:null,scrubErrors:null,scrubRunning:false,created:1795792760,status:'warning',reasons:[]};

test('health parsing keeps valid drives and pools and drops malformed entries', () => {
  const health = parseHealth({collectedAt:1795795125,stale:false,drives:[drive,{device:'sda'},{...drive,device:'nvme4',status:'bogus',availableSpare:'52'}],
    pools:[pool,{state:'ONLINE'}]});
  assert.equal(health.drives.length, 2);
  assert.equal(health.drives[0].mediaErrors, 76);
  assert.equal(health.drives[1].status, 'unknown');
  assert.equal(health.drives[1].availableSpare, null);
  assert.equal(health.pools.length, 1);
  assert.equal(health.pools[0].redundant, false);
  assert.equal(overall(health), 'warning');
});

test('missing health (old portal or host without the timer) is empty, not an error', () => {
  const health = parseHealth(undefined);
  assert.deepEqual(health, {collectedAt:null,stale:false,error:false,poolsError:false,drives:[],pools:[]});
  assert.equal(overall(health), 'unknown');
  assert.equal(overall(parseHealth({drives:[{...drive,status:'healthy'}],pools:[{...pool,status:'failing'}]})), 'failing');
});

test('drive units read like smartctl', () => {
  assert.equal(decimalBytes(13149492736000), '13.1 TB');
  assert.equal(decimalBytes(2000398934016), '2 TB');
  assert.equal(decimalBytes(null), '—');
  assert.equal(powerOn(14786), '14,786 h (1.7 years)');
  assert.equal(ago(null), 'never');
  assert.equal(ago(1000 - 3 * 86400, 1000), '3 days ago');
});

test('firing alerts keep only well-formed entries', () => {
  const {parseAlerts} = alertsModule;
  assert.deepEqual(parseAlerts({firing:[{name:'HMLABZpoolNotOnline', severity:'critical', text:'Pool nvme-fast is DEGRADED.'}, {name:1}, {name:'X', severity:'info', text:'t'}]}),
    {error:false, firing:[{name:'HMLABZpoolNotOnline', severity:'critical', text:'Pool nvme-fast is DEGRADED.'}, {name:'X', severity:'warning', text:'t'}]});
  assert.deepEqual(parseAlerts(undefined), {error:false, firing:[]});
});
