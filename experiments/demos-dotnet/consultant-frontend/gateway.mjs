import { publicHost as lab, slotPorts } from './public-host.mjs'
import { createServer, request } from 'node:http'
import { pathToFileURL } from 'node:url'

const requestHeaders = ['accept', 'accept-language', 'content-type', 'content-length', 'origin', 'user-agent', 'x-requested-with', 'range']
const responseHeaders = ['content-type', 'content-disposition', 'content-length', 'content-encoding', 'content-range', 'location', 'content-security-policy', 'x-frame-options']
const select = (headers, names) => Object.fromEntries(names.filter(name => headers[name] !== undefined).map(name => [name, headers[name]]))

// The listener determines both the access check and the destination. No request
// header, path, or query parameter can select a service or an account.
export function gateway(slot, port, api, upstream) {
  const host = lab ? slot + '.' + lab : '127.0.0.1:' + port
  const origin = (lab ? 'https://' : 'http://') + host
  const normalPrefix = 'consultant_' + slot + '_'
  const adminPrefix = 'erp_admin_' + slot + '_'
  const adminSlot = lab === 'portal.demos.dev.erpunity.com' && ['c', 'd'].includes(slot)
  const portalOrigin = lab && 'https://' + lab

  function scopedCookies(values, prefix) {
    return values.map(value => {
      const [pair, ...attributes] = value.split(';')
      const scoped = attributes.filter(attr => !/^\s*domain\s*=/i.test(attr))
      if (lab && !scoped.some(attr => attr.trim().toLowerCase() === 'secure')) scoped.push(' Secure')
      return [prefix + pair, ...scoped].join(';')
    })
  }

  async function bootstrap(cookie, res) {
    const auth = await fetch(api + '/api/admin-odoo/' + slot + '/bootstrap', {
      method: 'POST', headers: { cookie, origin: portalOrigin }, redirect: 'error', signal: AbortSignal.timeout(8000)
    })
    if (!auth.ok) {
      await auth.body?.cancel()
      return res.writeHead([401, 404].includes(auth.status) ? auth.status : 502).end()
    }
    const credential = await auth.json()
    if (credential.database !== 'odoo_consultant_' + slot || credential.login !== 'consultant-' + slot ||
        typeof credential.password !== 'string' || credential.password.length < 16)
      return res.writeHead(502).end()

    const login = await fetch('http://' + upstream.hostname + ':' + upstream.port + '/web/session/authenticate', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { host, 'content-type': 'application/json', 'x-forwarded-host': host, 'x-forwarded-proto': 'https',
        'x-forwarded-port': '443' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'call',
        params: { db: credential.database, login: credential.login, password: credential.password }, id: 1 })
    })
    if (!login.ok) {
      await login.body?.cancel()
      return res.writeHead(502).end()
    }
    const data = await login.json()
    const session = login.headers.getSetCookie().filter(value => value.startsWith('session_id='))
    if (!Number.isInteger(data.result?.uid) || data.result.uid <= 0 || session.length === 0)
      return res.writeHead(502).end()
    // Session rotation can emit multiple updates for the same cookie. Forward them in order.
    return res.writeHead(303, { location: '/odoo', 'set-cookie': scopedCookies(session, adminPrefix) }).end()
  }
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const fail = code => res.writeHead(code).end()
    if (req.method === 'GET' && req.url === '/healthz') return res.end('ok')
    if (req.headers.host !== host || !/^\/(?![\/\\])/.test(req.url)) return fail(403)
    if (!['GET', 'HEAD', 'POST'].includes(req.method) || req.headers.upgrade) return fail(405)
    if ((req.method === 'POST' || req.headers.origin) && req.headers.origin !== origin) return fail(403)

    const cookies = (req.headers.cookie || '').split(';').map(part => part.trim())
    const cookie = cookies.find(part => part.startsWith('demos_consultant='))
    const adminCookie = adminSlot && cookies.find(part => part.startsWith('__Secure-demos_admin_odoo='))
    let prefix = normalPrefix
    try {
      if (req.url === '/_erp-admin/launch') {
        if (!adminCookie) return fail(401)
        if (req.method !== 'GET') return fail(405)
        return await bootstrap(adminCookie, res)
      }
      if (adminCookie) {
        const check = await fetch(api + '/api/admin-odoo/' + slot + '/access', {
          headers: { cookie: adminCookie }, redirect: 'error', signal: AbortSignal.timeout(5000)
        })
        await check.body?.cancel()
        if (check.status === 204) prefix = adminPrefix
        else if (!cookie) return fail([401, 404].includes(check.status) ? check.status : 502)
      }
      if (prefix === normalPrefix) {
        if (!cookie) return fail(401)
        const auth = await fetch(api + '/api/access/' + slot, {
          headers: { cookie }, redirect: 'error', signal: AbortSignal.timeout(5000)
        })
        if (auth.status !== 204) {
          await auth.body?.cancel()
          return fail([401, 404].includes(auth.status) ? auth.status : 502)
        }
      }
    } catch {
      return res.headersSent ? res.destroy() : fail(502)
    }
    if (res.destroyed) return

    // Browser cookies are shared across loopback ports. Only send this
    // listener's Odoo cookies upstream, never the consultant token.
    const headers = select(req.headers, requestHeaders)
    headers.host = host
    if (lab) {
      headers['x-forwarded-host'] = host
      headers['x-forwarded-proto'] = 'https'
      headers['x-forwarded-port'] = '443'
    }
    headers.cookie = cookies.filter(part => part.startsWith(prefix)).map(part => part.slice(prefix.length)).join('; ')
    const proxy = request({ ...upstream, method: req.method, path: req.url, headers }, incoming => {
      const output = select(incoming.headers, responseHeaders)
      const set = incoming.headers['set-cookie'] || []
      if (set.length) output['set-cookie'] = scopedCookies(set, prefix)
      if (lab && output.location) {
        // Odoo may generate absolute HTTP redirects on its internal HTTP hop.
        let url
        try {
          url = new URL(output.location, origin + req.url)
        } catch {
          incoming.destroy()
          return fail(502)
        }
        if (url.origin === 'http://' + host) url.protocol = 'https:'
        if (url.origin !== origin || url.username || url.password) {
          incoming.destroy()
          return fail(502)
        }
        output.location = url.href
      }
      res.writeHead(incoming.statusCode, output)
      incoming.on('error', () => res.destroy())
      incoming.pipe(res)
    })
    proxy.setTimeout(60000, () => proxy.destroy(new Error('timeout')))
    proxy.on('error', () => res.headersSent ? res.destroy() : fail(502))
    res.on('close', () => proxy.destroy())
    req.pipe(proxy)
  })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const api = process.env.API_INTERNAL_URL || 'http://127.0.0.1:18581'
  for (const [slot, port] of slotPorts) {
    gateway(slot, port, api, {
      hostname: 'odoo-' + slot + '.' + (process.env.CONSULTANT_NAMESPACE || 'demos-consultant') + '.svc.cluster.local', port: 8069
    }).listen(port, process.env.GATEWAY_BIND || '127.0.0.1')
  }
}
