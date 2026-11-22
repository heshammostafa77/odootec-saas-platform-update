import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, transaction } from '../server/db.mjs';

test('a connection PostgreSQL closes while idle is logged, not fatal (Demos)', async () => {
  const warnings = [];
  const pool = connect({ DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' }, { warn: (...args) => warnings.push(args) });
  try {
    assert.ok(pool.listenerCount('error') >= 1, 'the pool must listen for idle-client errors');
    const closed = Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });
    assert.doesNotThrow(() => pool.emit('error', closed));
    assert.deepEqual(warnings, [['PostgreSQL closed an idle connection', '57P01']]);
  } finally { await pool.end(); }
});

test('a transaction on a lost connection keeps its error and destroys the client (Demos)', async () => {
  const released = [];
  const lost = Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' });
  const client = {
    query: async sql => { if (sql === 'ROLLBACK') throw lost; },
    release: error => released.push(error)
  };
  const failure = new Error('the action failed');
  await assert.rejects(transaction({ connect: async () => client }, async () => { throw failure; }), failure);
  assert.deepEqual(released, [lost], 'the broken client is released with its error, so pg destroys it');

  released.length = 0;
  const healthy = { query: async () => {}, release: error => released.push(error) };
  assert.equal(await transaction({ connect: async () => healthy }, async () => 'done'), 'done');
  assert.deepEqual(released, [undefined], 'a healthy client goes back to the pool');
});

test('the pool survives PostgreSQL terminating its idle connection', { skip: !process.env.DEMOS_TEST_DATABASE_URL && 'needs DEMOS_TEST_DATABASE_URL' }, async () => {
  const warnings = [];
  const pool = connect({ DATABASE_URL: process.env.DEMOS_TEST_DATABASE_URL }, { warn: (...args) => warnings.push(args) });
  const admin = connect({ DATABASE_URL: process.env.DEMOS_TEST_DATABASE_URL }, { warn: () => {} });
  try {
    const { rows: [{ pid }] } = await pool.query('SELECT pg_backend_pid() AS pid');
    // What a restart, switchover or failover does to every idle connection.
    await admin.query('SELECT pg_terminate_backend($1)', [pid]);
    for (let i = 0; i < 50 && !warnings.length; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(warnings, [['PostgreSQL closed an idle connection', '57P01']]);
    const { rows: [{ ok }] } = await pool.query('SELECT 1 AS ok');
    assert.equal(ok, 1, 'the next query opens a new connection');
  } finally { await pool.end(); await admin.end(); }
});
