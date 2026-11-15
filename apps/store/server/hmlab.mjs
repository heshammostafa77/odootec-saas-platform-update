// In-cluster Service names never leave the cluster network, so plain HTTP is allowed for them.
// This matches the existing Envoy-to-backend hop, which is also plain HTTP inside the cluster.
export const clusterServiceUrl = url => url.protocol === 'http:' && !url.username && !url.password &&
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.svc(?:\.cluster\.local)?$/.test(url.hostname);

function client(env, base, token) {
  if (!base || !token) return null;
  const origin = new URL(base);
  if (origin.protocol !== 'https:' && !clusterServiceUrl(origin) &&
      !(env.NODE_ENV !== 'production' && ['127.0.0.1','localhost'].includes(origin.hostname))) {
    throw new Error('HMLAB integration requires HTTPS or an in-cluster Service URL.');
  }
  async function call(path, options = {}) {
    const response = await fetch(new URL(path, origin), {
      ...options, redirect:'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token, ...options.headers }
    });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw Object.assign(new Error('HMLAB request failed (' + response.status + ').'), { status: response.status, detail:body?.error });
      }
    return response.json();
  }
  return call;
}

export function hmlab(env) {
  const call = client(env, env.HMLAB_STORE_API_URL, env.HMLAB_STORE_API_TOKEN);
  const managed = client(env, env.HMLAB_MANAGED_API_URL, env.HMLAB_MANAGED_API_TOKEN);
  if (!call && !managed) return null;
  const readPackage = client(env, env.HMLAB_PACKAGE_API_URL, env.HMLAB_PACKAGE_READER_TOKEN);
  const managedPath = '/api/internal/managed-saas';
  function instance(id, suffix = '', options) {
    const isManaged = id.startsWith('managed-');
    const request = isManaged ? managed : call;
    if (!request) throw Error('The original provisioning provider is unavailable.');
    return request((isManaged ? managedPath : '/v1/instances') + '/' + encodeURIComponent(id) + suffix, options);
  }
  return {
    managed: Boolean(managed),
    async addressAvailable(label) {
      if (!managed) return false;
      const result = await managed(managedPath + '/address?' + new URLSearchParams({name:label}));
      return result.available === true;
    },
    async resolveTemplate(solution) {
      const source = managed || readPackage;
      if (!source) return null;
      try {
        const result = await source((managed ? managedPath + '/source?' : '/api/saas-packages/source?') + new URLSearchParams({ package: solution }));
        const reference = managed ? /^(?:project:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|package:(?:construction|property|fund))@[0-9a-f]{64}$/ :
          /^project:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
        if (!reference.test(result?.template)) {
          throw new Error('Invalid SaaS source reference.');
        }
        return result.template;
      } catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    },
    provision(request, useManaged = false) {
      const send = useManaged ? managed : call;
      if (!send) throw Error('The original provisioning provider is unavailable.');
      return send(useManaged ? managedPath : '/v1/instances', {
        method:'POST', headers:{'Content-Type':'application/json','Idempotency-Key':request.id}, body:JSON.stringify(request)
      });
    },
    status: id => instance(id),
    details: id => instance(id, '/details'),
    lifecycle: (id, action) => instance(id, '/lifecycle', action && {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action})
    }),
    restore: managed && ((id,input) => instance(id,'/restore',input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    })),
    retirement: (id,input) => instance(id,'/retirement',input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    }),
    backups: id => instance(id,'/backups'),
    logs: id => instance(id,'/logs'),
    usage: (id,hours) => instance(id,'/usage?'+new URLSearchParams({hours})),
    sizingDefaults: managed && (input => managed(managedPath+'/sizing-defaults', input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    })),
    sizing: managed && ((id,input) => instance(id,'/sizing',input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    })),
    resources: managed && (()=>managed(managedPath+'/resources')),
    rollout: (input,solution='construction') => managed(managedPath+'/rollout?'+new URLSearchParams({solution}),input ? {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    } : undefined),
    updates: (id,input,solution='construction') => instance(id,'/updates?'+new URLSearchParams({solution}),input ? {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    } : undefined),
    access: id => instance(id, '/access', {method:'POST'})
  };
}

export function safeInstanceUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
