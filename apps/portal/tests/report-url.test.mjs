import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { provisionProject, reportUrlStart } from '../chart/app/project-workload.mjs';

// Runs the start step with a fake psql (records its SQL) and a fake entrypoint (records its arguments).
function start(args, { psqlFails = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'report-url-'));
  try {
    writeFileSync(join(dir, 'psql'), `#!/bin/sh\nfor a in "$@"; do last="$a"; done\nprintf '%s' "$last" > ${dir}/sql\nprintf '%s' "$PGPASSWORD" > ${dir}/password\n${psqlFails ? 'exit 2' : 'exit 0'}\n`);
    writeFileSync(join(dir, 'entrypoint'), `#!/bin/sh\nprintf '%s\\n' "$@" > ${dir}/started\n`);
    for (const file of ['psql', 'entrypoint']) chmodSync(join(dir, file), 0o755);
    const [shell, flag, script, name] = reportUrlStart;
    const result = execFileSync(shell, [flag, script.replace('/entrypoint.sh', join(dir, 'entrypoint')), name, ...args],
      { env: { PATH: dir + ':/usr/bin:/bin', HOST: 'db-rw', USER: 'odoo', PASSWORD: 'secret' }, stdio: ['ignore', 'pipe', 'pipe'] });
    return { sql: existsSync(join(dir, 'sql')) ? readFileSync(join(dir, 'sql'), 'utf8') : null,
      password: existsSync(join(dir, 'password')) ? readFileSync(join(dir, 'password'), 'utf8') : null,
      started: readFileSync(join(dir, 'started'), 'utf8').trim().split('\n'), output: result.toString() };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('threaded Odoo keeps report.url on the HTTP port', () => {
  const run = start(['odoo', '-d', 'odoo', '--max-cron-threads=0']);
  assert.match(run.sql, /SET value='http:\/\/127\.0\.0\.1:8069' WHERE key='report\.url'/);
  assert.equal(run.password, 'secret');
  assert.deepEqual(run.started, ['odoo', '-d', 'odoo', '--max-cron-threads=0']);
});

test('HTTP workers send report rendering to the evented port, so PDFs never wait for a free worker', () => {
  assert.match(start(['odoo', '--workers=2', '--gevent-port=8072']).sql, /SET value='http:\/\/127\.0\.0\.1:8072'/);
  assert.match(start(['odoo', '--workers=3', '--gevent-port=9072']).sql, /SET value='http:\/\/127\.0\.0\.1:9072'/);
  assert.match(start(['odoo', '--workers=0', '--gevent-port=8072']).sql, /SET value='http:\/\/127\.0\.0\.1:8069'/);
});

test('only the platform loopback value changes, and garbage arguments fall back safely', () => {
  const sql = start(['odoo', '--workers=2']).sql;
  assert.match(sql, /value ~ '\^http:\/\/127\[\.\]0\[\.\]0\[\.\]1:\[0-9\]\+\$'/);
  assert.match(sql, /SET value='http:\/\/127\.0\.0\.1:8072'/);
  assert.match(start(['odoo', '--workers=x;rm', '--gevent-port=1;drop']).sql, /SET value='http:\/\/127\.0\.0\.1:8069'/);
  assert.match(start(['odoo', '--workers=2', '--gevent-port=$(id)']).sql, /SET value='http:\/\/127\.0\.0\.1:8072'/);
});

test('one-off runs skip the database, and a database failure never blocks Odoo', () => {
  for (const flag of ['--stop-after-init', '--no-http']) {
    const run = start(['odoo', '--workers=2', flag]);
    assert.equal(run.sql, null);
    assert.deepEqual(run.started, ['odoo', '--workers=2', flag]);
  }
  const run = start(['odoo', '--workers=2'], { psqlFails: true });
  assert.deepEqual(run.started, ['odoo', '--workers=2']);
});

test('new environments start Odoo through the report.url step', async () => {
  const objects = [];
  await provisionProject(async (_path, object) => { objects.push(object); return { status: 201 }; },
    { owner: 'admin', provisioning: { odooImage: 'odoo:20', databaseInstances: 1 } },
    { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', workloadDeployment: 'sample-odoo' }, 'test-key');
  const odoo = objects.find(o => o.kind === 'Deployment').spec.template.spec.containers.find(c => c.name === 'odoo');
  assert.deepEqual(odoo.command, reportUrlStart);
  assert.equal(odoo.args[0], 'odoo');
});
