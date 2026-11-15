import pg from 'pg';
import { readFileSync } from 'node:fs';

export function connect(env = process.env) {
  if (!env.DATABASE_URL && !env.PGHOST) throw new Error('Set DATABASE_URL or the PostgreSQL connection environment.');
  return new pg.Pool({
    connectionString: env.DATABASE_URL,
    ...(env.PG_CA_PATH && { ssl: { ca: readFileSync(env.PG_CA_PATH, 'utf8'), rejectUnauthorized: true } }),
    max: 8, statement_timeout: 8000, connectionTimeoutMillis: 5000
  });
}

export async function transaction(pool, action) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function enqueue(db, kind, key, payload) {
  await db.query('INSERT INTO jobs(kind,dedupe_key,payload) VALUES ($1,$2,$3) ON CONFLICT (dedupe_key) DO NOTHING', [kind,key,payload]);
}
