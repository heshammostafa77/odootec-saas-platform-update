import { readFile } from 'node:fs/promises';
import { connect } from './db.mjs';
const db = connect();
try { await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8')); }
finally { await db.end(); }
