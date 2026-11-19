import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from './db.mjs';
import { engine } from './engine.mjs';
import { sweeper, workOnce } from './jobs.mjs';
import { smtp } from './mail.mjs';
const db = connect();
const options = { db, engine:engine(process.env), deliver:smtp(process.env), origin:process.env.DEMOS_ORIGIN || 'http://127.0.0.1:4174' };
// The expiry timeline (warning, stop, delete after grace, test-demo cleanup) runs when the queue is idle.
const timeline = sweeper(db, Math.max(15, Number(process.env.DEMOS_SWEEP_SECONDS) || 60) * 1000);
let stopping = false;
process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });
try {
  while (!stopping) {
    try { if (await workOnce(options) || await timeline()) continue; }
    catch (error) { console.error('Demos worker failed', error.code || error.name); }
    await sleep(2000);
  }
} finally { await db.end(); }
