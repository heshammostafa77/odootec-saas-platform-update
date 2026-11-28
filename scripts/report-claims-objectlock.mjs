// Used by scripts/report-claims-check.sh, run inside the portal pod (node, /app/backup-s3.mjs and the portal's own
// scoped backup credential from its environment). Read-only: lists the newest customer backup archives and HEADs
// them. Prints one line per archive: "<lock mode> <retained days>" — never keys, credentials or contents.
// Usage: node report-claims-objectlock.mjs <endpoint> <bucket> <prefix>
import { signedS3 } from '/app/backup-s3.mjs';
import { request } from 'node:https';
import { readFileSync, existsSync } from 'node:fs';
const [endpoint, bucket, prefix] = process.argv.slice(2);
const settings = { endpoint, bucket, region: 'us-east-1',
  accessKey: process.env.BACKUP_ACCESS_KEY_ID, secretKey: process.env.BACKUP_ACCESS_SECRET_KEY };
const ca = existsSync('/backup-ca/ca.crt') ? readFileSync('/backup-ca/ca.crt') : undefined;
const call = (key, query, method = 'GET') => new Promise((resolve, reject) => {
  const signed = signedS3(settings, key, query, new Date(), method);
  const req = request(signed.url, { method, headers: signed.headers, ca }, res => {
    let data = ''; res.on('data', c => { if (data.length < 1000000) data += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }));
  });
  req.setTimeout(15000, () => req.destroy(Error('timeout'))); req.on('error', reject); req.end();
});
const list = await call('', { 'list-type': '2', prefix, 'max-keys': '1000' });
if (list.status !== 200) { console.log('LIST ' + list.status); process.exit(1); }
const newest = [...list.data.matchAll(/<Contents>.*?<Key>(.*?)<\/Key>.*?<LastModified>(.*?)<\/LastModified>.*?<\/Contents>/gs)]
  .map(m => ({ key: m[1], at: m[2] })).filter(i => i.key.endsWith('.zip')).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3);
if (!newest.length) { console.log('NONE'); process.exit(1); }
for (const item of newest) {
  const head = await call(item.key, {}, 'HEAD');
  const until = Date.parse(head.headers['x-amz-object-lock-retain-until-date'] || '');
  const days = Number.isFinite(until) ? Math.round((until - Date.parse(item.at)) / 86400000) : 0;
  console.log((head.headers['x-amz-object-lock-mode'] || 'NONE') + ' ' + days);
}
