function client(env, base, token) {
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
    if (!response.ok) throw Object.assign(new Error('HMLAB request failed (' + response.status + ').'), { status: response.status });
    return response.json();
  }
  return call;
}

export function hmlab(env) {
  const call = client(env, env.HMLAB_STORE_API_URL, env.HMLAB_STORE_API_TOKEN);
  if (!call) return null;
  const readPackage = client(env, env.HMLAB_PACKAGE_API_URL, env.HMLAB_PACKAGE_READER_TOKEN);
  const instancePath = id => '/v1/instances/' + encodeURIComponent(id);
  return {
    async resolveTemplate(solution) {
      if (!readPackage) return null;
      try {
        const result = await readPackage('/api/saas-packages/source?' + new URLSearchParams({ package: solution }));
        if (!/^project:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(result?.template)) {
          throw new Error('Invalid SaaS source project reference.');
        }
        return result.template;
      } catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    },
    provision: request => call('/v1/instances', {
      method:'POST', headers:{'Content-Type':'application/json','Idempotency-Key':request.id}, body:JSON.stringify(request)
    }),
    status: id => call(instancePath(id)),
    details: id => call(instancePath(id) + '/details'),
    access: id => call(instancePath(id) + '/access', {method:'POST'})
  };
}

export function safeInstanceUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
