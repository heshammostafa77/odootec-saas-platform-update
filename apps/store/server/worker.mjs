import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from './db.mjs';
import { hmlab } from './hmlab.mjs';
import { workOnce } from './jobs.mjs';
import { smtp } from './mail.mjs';
const db = connect();
const options = { db,provider:hmlab(process.env),deliver:smtp(process.env),origin:process.env.STORE_ORIGIN || 'http://127.0.0.1:4173',
  tenantAccessKey:process.env.STORE_TENANT_ACCESS_KEY };
let stopping = false;
process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });
try {
  while (!stopping) {
    try { if (await workOnce(options)) continue; }
    catch (error) { console.error('Store worker failed',error.code || error.name); }
    await sleep(2000);
  }
} finally { await db.end(); }
