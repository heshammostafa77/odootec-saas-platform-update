import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:https'
import { publicHost } from './public-host.mjs'

const host = publicHost ?? 'demos-lab.erpunity.com'
const routes = new Map([
  [host, {hostname: 'demos-consultant-https', port: 3000}],
  ['a.' + host, {hostname: 'demos-gateway-https', port: 18569}],
  ['b.' + host, {hostname: 'demos-gateway-https', port: 18570}],
])
const hopHeaders = ['connection', 'keep-alive', 'proxy-connection', 'proxy-authorization',
  'proxy-authenticate', 'te', 'trailer', 'transfer-encoding', 'upgrade']

function endToEnd(headers) {
  const hop = new Set(hopHeaders.concat((headers.connection ?? '').toLowerCase().split(/\s*,\s*/)))
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !hop.has(name)))
}

const server = createServer({
  cert: readFileSync('/tls/tls.crt'),
  key: readFileSync('/tls/tls.key'),
  minVersion: 'TLSv1.2'
}, (req, res) => {
  if (req.method === 'GET' && req.url === '/edge-healthz') return res.end('ok')
  const authority = req.headers.host
  const upstream = routes.get(authority)
  if (!upstream || req.socket.servername !== authority || !/^\/(?![\/\\])/.test(req.url)) {
    return res.writeHead(421).end()
  }
  const headers = endToEnd(req.headers)
  for (const name of Object.keys(headers)) {
    if (name === 'forwarded' || name.startsWith('x-forwarded-')) delete headers[name]
  }
  headers['x-forwarded-host'] = authority
  headers['x-forwarded-proto'] = 'https'
  headers['x-forwarded-port'] = '443'

  const proxy = request({ ...upstream, headers, method: req.method, path: req.url }, incoming => {
    res.writeHead(incoming.statusCode, endToEnd(incoming.headers))
    incoming.on('error', () => res.destroy())
    incoming.pipe(res)
  })
  proxy.setTimeout(65000, () => proxy.destroy())
  proxy.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end())
  res.on('close', () => proxy.destroy())
  req.pipe(proxy)
})
server.listen(8443, '0.0.0.0')
