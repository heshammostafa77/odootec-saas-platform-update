import { createServer } from 'node:http';
import { startFakeEngine } from './fake-engine.mjs';

const token = process.env.DEMOS_ENGINE_TOKEN;
if (!token) throw new Error('DEMOS_ENGINE_TOKEN is required');
const engine = await startFakeEngine({ token });
engine.state.packages.set('pilot', { id: 'pilot', source: { revision: 'a'.repeat(40) } });
const held = new Set();
const managed = '/api/internal/managed-saas';

createServer(async (request, response) => {
  try {
    const origin = 'http://fake-engine';
    const url = new URL(request.url, origin);
    if (url.origin !== origin) return response.writeHead(400).end();
    if (request.method === 'GET' && url.pathname === '/healthz') return response.writeHead(200).end();
    if (request.method === 'GET' && url.pathname === '/__pilot/summary') {
      const id = url.searchParams.get('id');
      const creates = engine.state.calls.filter(call => call.method === 'POST' &&
        call.path === managed && call.body?.id === id).length;
      return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        creates,
        instances: Number(engine.state.demos.has(id)),
        firstResponseHeld: held.has(id),
      }));
    }

    const create = request.method === 'POST' && url.pathname === managed;
    const status = request.method === 'GET' &&
      new RegExp('^' + managed + '/managed-[0-9a-f-]{36}$').test(url.pathname);
    if (!create && !status) return response.writeHead(404).end();
    const headers = {};
    for (const name of ['authorization', 'content-type', 'idempotency-key']) {
      if (request.headers[name]) headers[name] = request.headers[name];
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      if (length > 16 * 1024) return response.writeHead(413).end();
      chunks.push(chunk);
    }
    const body = create ? Buffer.concat(chunks) : undefined;
    const upstream = await fetch(new URL(url.pathname, engine.url), {
      method: request.method,
      body,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    const bytes = Buffer.from(await upstream.arrayBuffer());
    const id = create ? JSON.parse(body).id : null;
    if (upstream.status === 202 && id && !held.has(id)) {
      // Persist the synthetic instance, then wait for the test to stop the calling worker.
      held.add(id);
      const deadline = setTimeout(() => response.writeHead(502).end(), 30000);
      response.once('close', () => clearTimeout(deadline));
      return;
    }
    response.writeHead(upstream.status, { 'Content-Type': 'application/json' }).end(bytes);
  } catch {
    if (!response.headersSent) response.writeHead(502).end();
  }
}).listen(8080, '0.0.0.0');
