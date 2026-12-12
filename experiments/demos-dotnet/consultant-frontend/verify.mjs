// Run after npm run build. All services bind to disposable loopback ports.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { gateway } from './.next/standalone/gateway.mjs'

const hostname = '127.0.0.1'
const lab = process.env.CONSULTANT_PUBLIC_HOST
const portal = lab ?? hostname + ':18580'
const scheme = lab ? 'https://' : 'http://'
const origin = scheme + portal
const first = lab ? 'a.' + lab : hostname + ':18569'
const id = '11111111-1111-1111-1111-111111111111'
const other = '22222222-2222-2222-2222-222222222222'
const email = 'consultant-a@example.test'
const token = 'demos_consultant=test-a'
const cookies = 'consultant_a_session_id=one; consultant_b_session_id=two; other=ignored'
let location = scheme + first + '/web/login'
let active = false
let status = 'new'
const api = createServer(async (req, res) => {
  if (req.method === 'POST') assert.equal(req.headers.origin, origin)
  if (req.headers.cookie) assert.match(req.headers.cookie, /^demos_consultant=test-[ab]$/)
  const json = obj => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(obj))
  if (req.url === '/api/login') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    assert.deepEqual(JSON.parse(raw), { email, password: 'dummy' })
    active = true
    res.setHeader('Set-Cookie', token + '; Path=/; HttpOnly; SameSite=Strict' + (lab ? '; Secure; Domain=' + lab : ''))
    return res.writeHead(204).end()
  }
  if (req.headers.cookie === 'demos_consultant=test-b') return res.writeHead(404).end()
  if (!active || req.headers.cookie !== token) return res.writeHead(401).end()
  const orders = status === 'new' ? [] : [{ id, status }]
  switch (req.url) {
    case '/api/session': return json({ email, status, orders })
    case '/api/orders': return json(orders)
    case '/api/orders/' + id: return json(orders[0])
    case '/api/orders/' + id + '/launch':
      return status === 'ready' ? res.writeHead(302, { location }).end() : res.writeHead(409).end()
    case '/api/access/a': return res.writeHead(status === 'ready' ? 204 : 404).end()
    case '/api/request': status = 'queued'; break
    case '/api/logout':
      active = false
      res.setHeader('Set-Cookie', 'demos_consultant=; Max-Age=0; Path=/')
      break
    default: return res.writeHead(404).end()
  }
  res.writeHead(204).end()
})
let visits = 0
const odoo = createServer((req, res) => {
  assert.equal(req.headers.host, first)
  assert.equal(req.headers.cookie, 'session_id=one')
  assert.equal(req.headers.authorization, undefined)
  assert.equal(req.url, '/web/login')
  assert.equal(req.headers['x-forwarded-host'], lab ? first : undefined)
  assert.equal(req.headers['x-forwarded-proto'], lab ? 'https' : undefined)
  visits++
  res.setHeader('Set-Cookie', 'session_id=rotated; HttpOnly; Path=/; Domain=erpunity.com')
  if (lab) res.setHeader('Location', 'http://' + first + '/web')
  res.end('ok')
})
async function listen(server) {
  server.listen(0, hostname)
  await once(server, 'listening')
  return server.address().port
}
const probe = createServer()
const port = await listen(probe)
probe.close()
const apiUrl = 'http://' + hostname + ':' + await listen(api)
const upstream = { hostname, port: await listen(odoo) }
const gate = gateway('a', 18569, apiUrl, upstream)
const gatewayPort = await listen(gate)
const app = spawn(process.execPath, ['.next/standalone/server.js'], {
  env: { PATH: process.env.PATH, PORT: String(port), HOSTNAME: hostname,
    CONSULTANT_PUBLIC_HOST: lab, API_INTERNAL_URL: apiUrl, NEXT_TELEMETRY_DISABLED: '1' }, stdio: 'inherit'
})
async function call(path, method = 'GET', headers = {}, body, target = port) {
  const req = request({ hostname, port: target, path, method,
    headers: { host: portal, cookie: cookies + '; ' + token, ...headers } })
  req.end(body)
  const [res] = await once(req, 'response')
  let text = ''
  for await (const chunk of res) text += chunk
  return { status: res.statusCode, headers: res.headers, text }
}
const direct = (headers, method) => call('/web/login', method, { host: first, ...headers }, undefined, gatewayPort)
try {
  for (let i = 0; i < 100; i++) {
    if ((await call('/healthz').catch(() => null))?.status === 200) break
    await delay(50)
  }
  assert.equal((await call('/api/session', 'GET', { host: first })).status, 403)
  assert.equal((await call('/api/session', 'GET', { origin: scheme + first })).status, 403)
  const page = await call('/')
  assert.match(page.text, /Sign in to Demos/)
  const asset = page.text.match(/src="(\/_next\/static\/[^"]+\.js)"/)[1]
  assert.equal((await call(asset)).status, 200)
  assert.equal((await call('/api/session')).status, 401)
  assert.equal((await call('/api/request', 'POST')).status, 403)
  assert.equal((await direct({ cookie: cookies })).status, 401)
  const login = await call('/api/login', 'POST', { origin, 'content-type': 'application/json' },
    JSON.stringify({ email, password: 'dummy' }))
  assert.equal(login.status, 204)
  const session = login.headers['set-cookie'][0].toLowerCase().split('; ')
  assert.ok(session.includes('httponly'))
  assert.equal(session.includes('secure'), Boolean(lab))
  assert.equal(session.find(attr => attr.startsWith('domain=')), lab ? 'domain=' + lab : undefined)
  assert.match((await call('/')).text, /Request a demo/)
  assert.equal((await call('/api/request', 'POST', { origin })).status, 204)
  assert.match((await call('/')).text, /Request queued/)
  status = 'provisioning'
  assert.match((await call('/orders/' + id)).text, /Setting up Odoo/)
  assert.equal((await call('/api/orders/' + id + '/launch')).status, 409)
  assert.equal((await direct()).status, 404)
  status = 'ready'
  assert.deepEqual(JSON.parse((await call('/api/orders')).text), [{ id, status }])
  assert.match((await call('/orders/' + id)).text, /Open Odoo/)
  assert.equal((await call('/api/orders/' + id + '/launch')).headers.location, location)
  location = 'https://invalid.example/web/login'
  assert.equal((await call('/api/orders/' + id + '/launch')).status, 502)
  for (const path of ['/api/access/a', '/api/orders/' + other, '/api/orders/' + other + '/launch', '/orders/' + other])
    assert.equal((await call(path)).status, 404, path)
  assert.equal((await direct({ host: portal })).status, 403)
  assert.equal((await direct({ origin }, 'POST')).status, 403)
  assert.equal((await direct({ cookie: cookies + '; demos_consultant=test-b' })).status, 404)
  assert.equal(visits, 0)
  const open = await direct({ authorization: 'ignored', 'x-forwarded-host': portal, 'x-forwarded-proto': 'http' })
  assert.equal(open.status, 200)
  assert.match(open.headers['set-cookie'][0], /^consultant_a_session_id=rotated; HttpOnly/)
  assert.doesNotMatch(open.headers['set-cookie'][0], /domain=/i)
  if (lab) {
    assert.match(open.headers['set-cookie'][0], /; secure/i)
    assert.equal(open.headers.location, scheme + first + '/web')
  }
  assert.equal((await direct({ origin: scheme + first }, 'POST')).status, 200)
  assert.equal((await call('/api/logout', 'POST', { origin })).status, 204)
  assert.equal((await direct()).status, 401)
  assert.equal(visits, 2)
  assert.match((await call('/')).text, /Sign in to Demos/)
  console.log('Standalone consultant portal, order routes and gateway isolation passed')
} finally {
  app.kill()
  for (const server of [gate, api, odoo]) server.close()
}
