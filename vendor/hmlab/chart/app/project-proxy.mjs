// Shared by new projects and the explicit administrator migration.
export function projectProxyRules(service) {
  const backendRefs = [{ name: service, port: 80 }];
  return [
    { matches: [{ path: { type: 'Exact', value: '/healthz' } }],
      filters: [{ type: 'RequestRedirect', requestRedirect: {
        path: { type: 'ReplaceFullPath', replaceFullPath: '/' }, statusCode: 302 } }] },
    // WebSockets in both threaded and worker mode must not have an HTTP deadline.
    { matches: [{ path: { type: 'PathPrefix', value: '/websocket' } }],
      timeouts: { request: '0s', backendRequest: '0s' }, backendRefs },
    { timeouts: { request: '900s', backendRequest: '900s' }, backendRefs }
  ];
}
