import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { startFakeEngine } from '../../apps/demos/tests/fake-engine.mjs';

const engine = await startFakeEngine({ maxRunning: 1 });
engine.state.packages.set('pilot', { id: 'pilot', source: { revision: 'a'.repeat(40) } });
engine.state.dropNextCreateResponse = true;
try {
  const project = fileURLToPath(new URL('Demos.Pilot.csproj', import.meta.url));
  const child = spawn('dotnet', ['run', '--project', project, '--', '--verify-engine-contract', engine.url], {
    stdio: 'inherit',
    env: { ...process.env, DEMOS_PILOT_TEST_TOKEN: engine.token },
  });
  const [exitCode] = await once(child, 'exit');
  assert.equal(exitCode, 0);
  const createCalls = engine.state.calls.filter(call => call.method === 'POST' &&
    call.path === '/api/internal/managed-saas');
  assert.equal(createCalls.length, 2);
  assert.deepEqual(createCalls[0].body, createCalls[1].body);
  const lifecycle = engine.state.calls.filter(call => call.path.endsWith('/lifecycle'));
  assert.deepEqual(lifecycle.map(call => call.body), [{ action: 'suspend' }]);
  assert.equal(engine.state.demos.size, 0);
} finally {
  await engine.close();
}
