export function hmlab(env) {
  const base = env.HMLAB_STORE_API_URL;
  const token = env.HMLAB_STORE_API_TOKEN;
  if (!base || !token) return null;
  const origin = new URL(base);
  if (origin.protocol !== 'https:' && !(env.NODE_ENV !== 'production' && ['127.0.0.1','localhost'].includes(origin.hostname))) {
    throw new Error('HMLAB integration requires HTTPS.');
  }
  async function call(path, options = {}) {
    const response = await fetch(new URL(path, origin), {
      ...options, redirect:'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token, ...options.headers }
    });
    if (!response.ok) throw new Error('HMLAB request failed (' + response.status + ').');
    return response.json();
  }
  const instancePath = id => '/v1/instances/' + encodeURIComponent(id);
  return {
    provision: request => call('/v1/instances', {
      method:'POST', headers:{'Content-Type':'application/json','Idempotency-Key':request.id}, body:JSON.stringify(request)
    }),
    status: id => call(instancePath(id)),
    details: id => call(instancePath(id) + '/details')
  };
}

export function safeInstanceUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
