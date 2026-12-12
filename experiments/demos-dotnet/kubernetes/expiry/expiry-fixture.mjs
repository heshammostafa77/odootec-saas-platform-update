import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const template = 'demo:expiry-pilot@' + 'a'.repeat(40);
const managed = '/api/internal/managed-saas';
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const instance = new RegExp('^' + managed + '/managed-(' + uuid + ')(/lifecycle|/remove)?$');

async function readJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > 16384) throw new Error('oversized request');
  }
  return JSON.parse(body);
}

async function exists(path) {
  try { await access(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

export async function startExpiryFixture({ token, bind = '127.0.0.1', port = 0 }) {
  if (!token) throw new Error('The disposable fixture requires a token.');
  const bearer = Buffer.from('Bearer ' + token);
  const root = await mkdtemp(join(tmpdir(), 'odootec-expiry-files.'));
  const fixtures = new Map();
  const server = createServer(async (request, response) => {
    const send = (code, body) => response.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    const auth = Buffer.from(request.headers.authorization ?? '');
    if (request.method === 'GET' && request.url === '/healthz') return send(200, {});
    if (auth.length !== bearer.length || !timingSafeEqual(auth, bearer)) return send(401, {});
    try {
      if (request.method === 'POST' && request.url === managed) {
        const order = await readJson(request);
        if (!new RegExp('^' + uuid + '$').test(order.id) ||
            request.headers['idempotency-key'] !== order.id || order.template !== template ||
            !/^[a-z0-9-]{3,30}$/.test(order.odooSubdomain)) return send(422, {});
        let fixture = fixtures.get(order.id);
        if (!fixture) {
          const directory = join(root, order.id);
          const database = join(directory, 'database.fixture');
          const filestore = join(directory, 'attachment.fixture');
          await mkdir(directory);
          await writeFile(database, 'synthetic database fixture\n', { flag: 'wx' });
          await writeFile(filestore, 'synthetic attachment fixture\n', { flag: 'wx' });
          fixture = {
            id: order.id, host: order.odooSubdomain + '.expiry.example.test', status: 'ready',
            directory, database, filestore, suspendCalls: 0, removeCalls: 0,
            deletes: 0, absentReads: 0, firstRemoveAt: null, misleadingNotFound: false,
          };
          fixtures.set(order.id, fixture);
        }
        return send(202, { id: 'managed-' + fixture.id, host: fixture.host, status: fixture.status });
      }

      const inspection = new RegExp('^/__expiry/(' + uuid + ')$').exec(request.url);
      if (request.method === 'GET' && inspection) {
        const fixture = fixtures.get(inspection[1]);
        if (!fixture) return send(404, {});
        return send(200, {
          status: fixture.status, suspendCalls: fixture.suspendCalls, removeCalls: fixture.removeCalls,
          deletes: fixture.deletes, absentReads: fixture.absentReads, firstRemoveAt: fixture.firstRemoveAt,
          database: await exists(fixture.database), filestore: await exists(fixture.filestore),
        });
      }

      const match = instance.exec(request.url);
      const fixture = match && fixtures.get(match[1]);
      if (!fixture) return send(404, {});
      if (request.method === 'GET' && !match[2]) {
        if (fixture.status === 'deleted') {
          fixture.absentReads += 1;
          return send(404, {});
        }
        if (fixture.misleadingNotFound) {
          fixture.misleadingNotFound = false;
          return send(404, {});
        }
        return send(200, { id: 'managed-' + fixture.id, status: fixture.status, host: fixture.host });
      }
      if (request.method !== 'POST') return send(405, {});
      const body = await readJson(request);
      if (match[2] === '/lifecycle') {
        if (body.action !== 'suspend' || fixture.status === 'deleted') return send(422, {});
        fixture.status = 'suspended';
        fixture.suspendCalls += 1;
        // The first request applies the action, but loses its success response.
        return send(fixture.suspendCalls === 1 ? 502 : 202, {});
      }
      if (match[2] === '/remove') {
        if (body.confirmation !== fixture.host) return send(409, {});
        fixture.removeCalls += 1;
        fixture.firstRemoveAt ??= new Date().toISOString();
        if (fixture.status === 'deleted') return send(404, {});
        if (fixture.status !== 'suspended') return send(409, {});
        if (fixture.removeCalls === 1) {
          // The first removal appears successful, including one temporary 404.
          fixture.misleadingNotFound = true;
          return send(202, {});
        }
        await unlink(fixture.database);
        await unlink(fixture.filestore);
        await rmdir(fixture.directory);
        fixture.status = 'deleted';
        fixture.deletes += 1;
        // The worker must recover even if this successful removal loses its reply.
        return send(502, {});
      }
      return send(404, {});
    } catch {
      return send(500, {});
    }
  });
  server.listen(port, bind);
  await once(server, 'listening');
  return { origin: `http://${bind}:${server.address().port}/`, root,
    async close() {
      await new Promise(resolve => server.close(resolve));
      for (const fixture of fixtures.values()) {
        if (fixture.status === 'deleted') continue;
        await unlink(fixture.database);
        await unlink(fixture.filestore);
        await rmdir(fixture.directory);
      }
      await rmdir(root);
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const fixture = await startExpiryFixture({ token: process.env.DemosEngine__Token, bind: '0.0.0.0', port: 8080 });
  process.on('SIGTERM', async () => { await fixture.close(); process.exit(0); });
}
