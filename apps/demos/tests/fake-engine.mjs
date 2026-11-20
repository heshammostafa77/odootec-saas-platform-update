// A fake demo engine implementing docs/demos-portal/ENGINE-API.md for the integration tests.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

const base = '/api/internal/managed-saas';
const labelRule = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(value) &&
  !/^(?:saas-|xn--)/.test(value) && !['portal','www','api','admin','mail','app'].includes(value);
const hash = value => createHash('sha256').update(value).digest();

export async function startFakeEngine({ token = 'fake-engine-token', domain = 'demos.example.test', maxRunning = 20 } = {}) {
  const state = {
    packages:new Map(), demos:new Map(), calls:[], commits:new Map(), takenLabels:new Set(['taken-name']),
    // Test knobs
    dropNextCreateResponse:false, readyAfterPolls:1, failStatus:new Set(), maxRunning, logs:new Map()
  };
  const record = (method, path, body) => state.calls.push({ method, path, body });
  const fingerprint = order => JSON.stringify([order.template ?? order.package, order.source ?? null, order.company, order.customerEmail, order.odooSubdomain]);

  async function readBody(req) {
    let text = '';
    for await (const chunk of req) { text += chunk; if (text.length > 16384) throw Object.assign(new Error('large'), { status:413 }); }
    return text ? JSON.parse(text) : null;
  }
  function create(order, key, test) {
    if (key !== order?.id || !/^[0-9a-f-]{36}$/.test(order.id || '')) return [422, { error:'Invalid demo order.' }];
    const existing = state.demos.get(order.id);
    if (existing) {
      if (existing.fingerprint !== fingerprint(order)) return [409, { error:'The same id was sent with different input.' }];
      return [202, { id:'managed-' + order.id, status:'queued', host:existing.host }];
    }
    if (!labelRule(order.odooSubdomain) || state.takenLabels.has(order.odooSubdomain) ||
        [...state.demos.values()].some(demo => demo.label === order.odooSubdomain)) return [409, { error:'This address is taken.' }];
    if (test) {
      if (!state.packages.has(order.package) || typeof order.source?.repository !== 'string') return [422, { error:'Unknown template.' }];
    } else {
      const pinned = [...state.packages.values()].some(item => item.source?.revision && 'demo:' + item.id + '@' + item.source.revision === order.template);
      if (!pinned) return [422, { error:'The template is not pinned.' }];
      if (order.term !== 1 || order.seats !== 1) return [422, { error:'Invalid demo order.' }];
    }
    const running = [...state.demos.values()].filter(demo => !demo.suspended).length;
    if (running >= state.maxRunning) return [409, { error:'The demo capacity is full. Try again later.' }];
    const host = order.odooSubdomain + '.' + domain;
    state.demos.set(order.id, { id:order.id, label:order.odooSubdomain, host, polls:0, status:'queued', suspended:false,
      company:order.company, customerEmail:order.customerEmail, test, fingerprint:fingerprint(order) });
    return [202, { id:'managed-' + order.id, status:'queued', host }];
  }
  function statusOf(demo) {
    if (state.failStatus.has(demo.id)) return 'failed';
    if (demo.status !== 'ready' && demo.status !== 'failed') {
      demo.polls += 1;
      demo.status = demo.polls >= state.readyAfterPolls ? 'ready' : 'provisioning';
    }
    return demo.status;
  }

  const server = createServer(async (req, res) => {
    const send = (status, body) => res.writeHead(status, { 'Content-Type':'application/json' }).end(JSON.stringify(body));
    try {
      const url = new URL(req.url, 'http://engine');
      if (!timingSafeEqual(hash(req.headers.authorization ?? ''), hash('Bearer ' + token))) return send(403, { error:'Access denied.' });
      const body = ['POST','PATCH'].includes(req.method) ? await readBody(req) : null;
      record(req.method, url.pathname + url.search, body);
      const path = url.pathname;
      if (path === base + '/packages' && req.method === 'GET') {
        return send(200, { packages:[...state.packages.values()].map(({ commitCheck: _c, ...item }) => item),
          releases:[{ id:'19-enterprise', version:'19.0', edition:'Enterprise' }] });
      }
      if (path === base + '/packages' && req.method === 'PATCH') {
        const id = url.searchParams.get('package');
        if (!/^[a-z][a-z0-9-]{1,30}$/.test(id || '')) return send(422, { error:'Invalid template id.' });
        const current = state.packages.get(id);
        if ((current?.revision ?? null) !== (body?.revision ?? null)) return send(409, { error:'The template changed. Reload it.' });
        let source = null;
        if (body.source) {
          const commits = state.commits.get(body.source.repository);
          if (!commits) return send(422, { error:'The repository is not in the OdooTec Demos App installation.' });
          const sha = body.source.commitSha || commits[0]?.sha;
          if (!commits.some(commit => commit.sha === sha && commit.hasInitialDatabase !== false))
            return send(422, { error:'initial_database/__manifest__.py is missing at that commit.' });
          source = { repository:body.source.repository, repositoryId:'1', ref:body.source.ref, revision:sha, odooRelease:body.source.odooRelease,
            image:'registry.example.test/odoo@sha256:' + 'c'.repeat(64) };
        }
        state.packages.set(id, { id, name:body.name, disabled:Boolean(body.disabled), source, revision:randomUUID() });
        return send(200, { saved:true });
      }
      if (path === base + '/packages/repositories' && req.method === 'GET') {
        return send(200, { accounts:['odootec', 'consultant-org'], repositories:[...state.commits.keys()].map(repository => ({
          account:repository.split('/')[0], accountType:'Organization', repository, private:true, defaultBranch:'main' })) });
      }
      if (path === base + '/packages/branches' && req.method === 'GET') {
        if (!state.commits.has(url.searchParams.get('repository'))) return send(422, { error:'Repository unavailable.' });
        return send(200, { repository:url.searchParams.get('repository'), defaultBranch:'main', branches:['main', 'feature'] });
      }
      if (path === base + '/packages/commits' && req.method === 'GET') {
        const commits = state.commits.get(url.searchParams.get('repository'));
        if (!commits) return send(422, { error:'Repository unavailable.' });
        return send(200, { commits:commits.map(({ hasInitialDatabase: _h, ...commit }) => commit), next:null });
      }
      if (path === base + '/packages/test' && req.method === 'POST') {
        const [status, answer] = create(body, req.headers['idempotency-key'], true);
        return send(status, answer);
      }
      if (path === base + '/source' && req.method === 'GET') {
        const item = state.packages.get(url.searchParams.get('package'));
        if (!item?.source?.revision || item.disabled) return send(404, { error:'No pinned template.' });
        return send(200, { template:'demo:' + item.id + '@' + item.source.revision });
      }
      if (path === base + '/address' && req.method === 'GET') {
        const label = url.searchParams.get('name');
        return send(200, { available:labelRule(label) && !state.takenLabels.has(label) && ![...state.demos.values()].some(demo => demo.label === label) });
      }
      if (path === base && req.method === 'POST') {
        const [status, answer] = create(body, req.headers['idempotency-key'], false);
        // Simulates a lost response: the engine stored the demo, the caller sees a gateway error.
        if (status === 202 && state.dropNextCreateResponse) { state.dropNextCreateResponse = false; return send(502, { error:'upstream reset' }); }
        return send(status, answer);
      }
      const match = new RegExp('^' + base + '/managed-([0-9a-f-]{36})(/[a-z]+)?$').exec(path);
      const demo = match && state.demos.get(match[1]);
      if (!demo) return send(404, { error:'Demo unavailable.' });
      const action = match[2] || '';
      if (action === '' && req.method === 'GET') {
        if (demo.removing) { state.demos.delete(demo.id); return send(404, { error:'Demo unavailable.' }); }
        { const status = statusOf(demo); return send(200, { id:'managed-' + demo.id, status, host:demo.host, ...(status === 'failed' && state.failReason && { error:state.failReason }) }); }
      }
      if (action === '/details' && req.method === 'GET') return send(200, { id:'managed-' + demo.id, status:statusOf(demo), host:demo.host, monitoring:{ availability:1 } });
      if (action === '/logs' && req.method === 'GET') return send(200, { pod:'odoo', logs:state.logs.get(demo.id) ?? 'INFO ok\n' });
      if (action === '/access' && req.method === 'POST') return send(200, { login:demo.customerEmail, password:'p'.repeat(24) });
      if (action === '/password' && req.method === 'POST') return send(200, { login:demo.customerEmail });
      if (action === '/lifecycle' && req.method === 'POST') {
        if (!['suspend','resume'].includes(body?.action)) return send(422, { error:'Choose Suspend or Resume.' });
        demo.suspended = body.action === 'suspend';
        return send(202, { suspended:demo.suspended });
      }
      if (action === '/remove' && req.method === 'POST') {
        if (body?.confirmation !== demo.host) return send(422, { error:'Type the exact host to confirm.' });
        demo.removing = true;
        return send(202, { phase:'removing' });
      }
      send(405, { error:'Method not allowed.' });
    } catch (failure) {
      send(failure.status || 500, { error:'Fake engine failure.' });
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url:'http://127.0.0.1:' + server.address().port, token, state, close:() => new Promise(resolve => server.close(resolve)) };
}
