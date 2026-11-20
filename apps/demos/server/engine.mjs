// Client for the demo engine's internal API (docs/demos-portal/ENGINE-API.md). The engine is a
// second install of the portal chart, reached only inside the cluster with the demos-provider token.

// In-cluster Service names never leave the cluster network, so plain HTTP is allowed for them.
export const clusterServiceUrl = url => url.protocol === 'http:' && !url.username && !url.password &&
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.svc(?:\.cluster\.local)?$/.test(url.hostname);

export const templateId = /^[a-z][a-z0-9-]{1,30}$/;
export const repositoryName = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
export const gitRef = /^(?!.*\.\.)(?!\/)[A-Za-z0-9._\/-]{1,100}$/;
export const commitSha = /^[0-9a-f]{40}$/;
export const releaseId = /^[a-z0-9][a-z0-9.-]{0,40}$/;
const reserved = new Set(['portal','www','api','admin','mail','app']);
// Same rule as the engine's address check, so the dialog can refuse bad labels without a call.
export const validLabel = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(value)
  && !/^(?:saas-|xn--)/.test(value) && !reserved.has(value);

export class EngineError extends Error {
  constructor(status, detail) {
    super('Demo engine request failed (' + status + ').');
    this.status = status;
    this.detail = typeof detail === 'string' ? detail.slice(0, 300) : undefined;
  }
}

export function engine(env) {
  const base = env.DEMOS_ENGINE_URL, token = env.DEMOS_ENGINE_TOKEN;
  if (!base || !token) return null;
  const origin = new URL(base);
  if (origin.protocol !== 'https:' && !clusterServiceUrl(origin) &&
      !(env.NODE_ENV !== 'production' && ['127.0.0.1','localhost'].includes(origin.hostname))) {
    throw new Error('The demo engine URL must be HTTPS or an in-cluster Service URL.');
  }
  const managed = '/api/internal/managed-saas';
  async function call(path, { method = 'GET', body, headers, timeoutMs = 10000 } = {}) {
    const text = body === undefined ? undefined : JSON.stringify(body);
    if (text && Buffer.byteLength(text) > 16384) throw new EngineError(413, 'Request too large.');
    let response;
    try {
      response = await fetch(new URL(managed + path, origin), {
        method, body:text, redirect:'error', signal:AbortSignal.timeout(timeoutMs),
        headers:{ Authorization:'Bearer ' + token, ...(text && {'Content-Type':'application/json'}), ...headers }
      });
    } catch (failure) {
      throw Object.assign(new EngineError(503, 'The demo engine is unreachable.'), { cause:failure });
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new EngineError(response.status, data?.error);
    return data ?? {};
  }
  const instance = id => '/managed-' + encodeURIComponent(id);
  return {
    // Templates
    packages: () => call('/packages'),
    savePackage: (id, input) => call('/packages?' + new URLSearchParams({package:id}), { method:'PATCH', body:input }),
    repositories: () => call('/packages/repositories'),
    branches: repository => call('/packages/branches?' + new URLSearchParams({repository})),
    commits: (repository, ref, page) => call('/packages/commits?' + new URLSearchParams({repository, ref, page:String(page)})),
    async source(id) {
      try {
        const result = await call('/source?' + new URLSearchParams({package:id}));
        if (typeof result?.template !== 'string' || !result.template || result.template.length > 120) throw new EngineError(502, 'Invalid template reference.');
        return result.template;
      } catch (failure) {
        if (failure.status === 404) return null;
        throw failure;
      }
    },
    // Demos
    async addressAvailable(label) {
      const result = await call('/address?' + new URLSearchParams({name:label}));
      return result?.available === true;
    },
    create: input => call('', { method:'POST', body:input, headers:{'Idempotency-Key':input.id} }),
    createTest: input => call('/packages/test', { method:'POST', body:input, headers:{'Idempotency-Key':input.id} }),
    status: id => call(instance(id)),
    details: id => call(instance(id) + '/details'),
    logs: id => call(instance(id) + '/logs'),
    access: id => call(instance(id) + '/access', { method:'POST' }),
    password: id => call(instance(id) + '/password', { method:'POST' }),
    lifecycle: (id, action) => call(instance(id) + '/lifecycle', { method:'POST', body:{action} }),
    // The engine scrubs and recycles both demo volumes before it answers: allow two minutes.
    remove: (id, host) => call(instance(id) + '/remove', { method:'POST', body:{confirmation:host}, timeoutMs:120000 })
  };
}

// The engine's host for a demo: the "host" field, or the hostname of a "url" (older engines).
export function engineHost(body) {
  const value = typeof body?.host === 'string' ? body.host : (() => {
    try { return new URL(body?.url).hostname; } catch { return ''; }
  })();
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(value) ? value : null;
}

// Recent errors from the engine's log answer: a string, a list of lines, or {lines}/{logs}.
export function recentErrors(body, limit = 20) {
  const raw = Array.isArray(body) ? body : Array.isArray(body?.lines) ? body.lines :
    typeof body?.logs === 'string' ? body.logs.split('\n') : Array.isArray(body?.logs) ? body.logs : [];
  return raw.map(line => typeof line === 'string' ? line : typeof line?.message === 'string' ? line.message : '')
    .filter(line => /\b(ERROR|CRITICAL|Traceback|FATAL)\b/.test(line))
    .slice(-limit).map(line => line.slice(0, 500));
}
