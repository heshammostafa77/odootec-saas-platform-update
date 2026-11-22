import pg from 'pg';
import { readFileSync } from 'node:fs';

export function connect(env = process.env, log = console) {
  if (!env.DATABASE_URL && !env.PGHOST) throw new Error('Set DATABASE_URL or the PostgreSQL connection environment.');
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    ...(env.PG_CA_PATH && { ssl: { ca: readFileSync(env.PG_CA_PATH, 'utf8'), rejectUnauthorized: true } }),
    max: 8, statement_timeout: 8000, connectionTimeoutMillis: 5000
  });
  // PostgreSQL closes idle connections on a restart, switchover or failover, and pg reports that as an
  // 'error' event on the pool. With no listener Node exits on it. pg has already discarded the client;
  // the next query opens a new connection.
  pool.on('error', error => log.warn('PostgreSQL closed an idle connection', error.code || error.name));
  return pool;
}

export async function transaction(pool, action) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // A connection lost mid-transaction cannot roll back. Keep the original error and destroy the client
    // rather than returning it to the pool.
    try { await client.query('ROLLBACK'); } catch (rollbackError) { broken = rollbackError; }
    throw error;
  } finally {
    client.release(broken);
  }
}

export async function enqueue(db, kind, key, payload) {
  await db.query('INSERT INTO jobs(kind,dedupe_key,payload) VALUES ($1,$2,$3) ON CONFLICT (dedupe_key) DO NOTHING', [kind,key,payload]);
}
