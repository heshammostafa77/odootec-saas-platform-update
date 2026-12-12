import { createServer, request } from 'node:http'
import { pathToFileURL } from 'node:url'

const requestHeaders = ['accept', 'accept-language', 'content-type', 'content-length', 'origin', 'user-agent', 'x-requested-with', 'range']
const responseHeaders = ['content-type', 'content-disposition', 'content-length', 'content-encoding', 'content-range', 'location', 'content-security-policy', 'x-frame-options']
const select = (headers, names) => Object.fromEntries(names.filter(name => headers[name] !== undefined).map(name => [name, headers[name]]))

// The listener determines both the access check and the destination. No request
// header, path, or query parameter can select a service or an account.
export function gateway(slot, port, api, upstream) {
  const lab = process.env.CONSULTANT_PUBLIC_HOST
  if (lab !== undefined && lab !== 'demos-lab.erpunity.com') throw new Error('Unsupported consultant public host')
  const host = lab ? slot + '.' + lab : '127.0.0.1:' + port
  const origin = (lab ? 'https://' : 'http://') + host
  const prefix = 'consultant_' + slot + '_'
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
    if (!cookie) return fail(401)
    try {
      const auth = await fetch(api + '/api/access/' + slot, {
        headers: { cookie }, redirect: 'error', signal: AbortSignal.timeout(5000)
      })
      if (auth.status !== 204) {
        await auth.body?.cancel()
        return fail([401, 404].includes(auth.status) ? auth.status : 502)
      }
    } catch {
      return fail(502)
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
      if (set.length) output['set-cookie'] = set.map(value => {
        // Keep Odoo cookies host-only even if upstream specifies a parent domain.
        const [pair, ...attributes] = value.split(';')
        const scoped = attributes.filter(attr => !/^\s*domain\s*=/i.test(attr))
        if (lab && !scoped.some(attr => attr.trim().toLowerCase() === 'secure')) scoped.push(' Secure')
        return [prefix + pair, ...scoped].join(';')
      })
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
  for (const [slot, port] of [['a', 18569], ['b', 18570]]) {
    gateway(slot, port, api, {
      hostname: 'odoo-' + slot + '.demos-consultant.svc.cluster.local', port: 8069
    }).listen(port, process.env.GATEWAY_BIND || '127.0.0.1')
  }
}
