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

// The managed HMLAB API is the only provisioning provider. The legacy construction pilot
// provisioner (/v1/instances) and its package reader were retired (security finding L4);
// subscriptions it created keep their records but have no live instance.
export function hmlab(env) {
  const managed = client(env, env.HMLAB_MANAGED_API_URL, env.HMLAB_MANAGED_API_TOKEN);
  if (!managed) return null;
  const managedPath = '/api/internal/managed-saas';
  function instance(id, suffix = '', options) {
    if (!id.startsWith('managed-')) throw Error('The legacy pilot provider has been retired.');
    return managed(managedPath + '/' + encodeURIComponent(id) + suffix, options);
  }
  return {
    managed: true,
    async addressAvailable(label) {
      const result = await managed(managedPath + '/address?' + new URLSearchParams({name:label}));
      return result.available === true;
    },
    async resolveTemplate(solution) {
      try {
        const result = await managed(managedPath + '/source?' + new URLSearchParams({ package: solution }));
        const reference = /^(?:project:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|package:(?:construction|property|fund))@[0-9a-f]{64}$/;
        if (!reference.test(result?.template)) {
          throw new Error('Invalid SaaS source reference.');
        }
        return result.template;
      } catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    },
    provision(request) {
      return managed(managedPath, {
        method:'POST', headers:{'Content-Type':'application/json','Idempotency-Key':request.id}, body:JSON.stringify(request)
      });
    },
    status: id => instance(id),
    details: id => instance(id, '/details'),
    lifecycle: (id, action) => instance(id, '/lifecycle', action && {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action})
    }),
    restore: ((id,input) => instance(id,'/restore',input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    })),
    retirement: (id,input) => instance(id,'/retirement',input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    }),
    users: id => instance(id,'/users'),
    database: (id,input) => instance(id,'/database',input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    }),
    steps: id => instance(id,'/steps'),
    retry: (id,mode) => instance(id,'/retry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode})}),
    backups: id => instance(id,'/backups'),
    logs: id => instance(id,'/logs'),
    usage: (id,hours) => instance(id,'/usage?'+new URLSearchParams({hours})),
    sizingDefaults: (input => managed(managedPath+'/sizing-defaults', input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    })),
    sizing: ((id,input) => instance(id,'/sizing',input && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    })),
    resources: () => managed(managedPath+'/resources'),
    sharedDatabases: () => managed(managedPath+'/shared-databases'),
    rollout: (input,solution='construction') => managed(managedPath+'/rollout?'+new URLSearchParams({solution}),input ? {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    } : undefined),
    updates: (id,input,solution='construction') => instance(id,'/updates?'+new URLSearchParams({solution}),input ? {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)
    } : undefined),
    access: id => instance(id, '/access', {method:'POST'}),
    password: id => instance(id, '/password', {method:'POST'})
  };
}

export function safeInstanceUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
