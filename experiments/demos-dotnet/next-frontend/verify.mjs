// Run after npm run build. Both servers use disposable loopback ports.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

const host = '127.0.0.1:18480'
const origin = 'http://' + host
const email = 'pilot@example.test'
const cookie = 'demos_next=test'
let status = 'new'
let active = false
const backend = createServer(async (req, res) => {
  if (req.method === 'POST') assert.equal(req.headers.origin, origin)
  if (req.headers.cookie) assert.equal(req.headers.cookie, cookie)
  if (req.url === '/api/login') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    assert.deepEqual(JSON.parse(raw), { email, password: 'dummy' })
    active = true
    res.setHeader('Set-Cookie', cookie + '; Path=/; HttpOnly; SameSite=Strict')
  } else if (!active || req.headers.cookie !== cookie) {
    return res.writeHead(401).end()
  } else if (req.url === '/api/session') {
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ email, status }))
  } else if (req.url === '/api/request') {
    status = 'queued'
  } else {
    assert.equal(req.url, '/api/logout')
    active = false
    res.setHeader('Set-Cookie', 'demos_next=; Max-Age=0; Path=/')
  }
  res.writeHead(204).end()
})
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}
const portProbe = createServer()
const port = await listen(portProbe)
portProbe.close()
const apiPort = await listen(backend)
const app = spawn(process.execPath, ['.next/standalone/server.js'], {
  env: { PATH: process.env.PATH, PORT: String(port), HOSTNAME: '127.0.0.1',
    API_INTERNAL_URL: 'http://127.0.0.1:' + apiPort, NEXT_TELEMETRY_DISABLED: '1' },
  stdio: 'inherit'
})
async function call(path, method = 'GET', headers = {}, body) {
  const req = request({ hostname: '127.0.0.1', port, path, method,
    headers: { host, origin, cookie: 'other=ignore; ' + cookie, ...headers } })
  req.end(body)
  const [res] = await once(req, 'response')
  let text = ''
  for await (const chunk of res) text += chunk
  return { status: res.statusCode, headers: res.headers, text }
}
try {
  for (let i = 0; i < 100; i++) {
    if ((await call('/healthz').catch(() => null))?.status === 200) break
    await delay(50)
  }
  const page = await call('/')
  assert.match(page.text, /Sign in to Demos/)
  const asset = page.text.match(/src="(\/_next\/static\/[^"]+\.js)"/)[1]
  assert.equal((await call(asset)).status, 200)
  assert.equal((await call('/api/session')).status, 401)
  assert.equal((await call('/api/request', 'POST', { origin: 'http://localhost' })).status, 403)
  const login = await call('/api/login', 'POST', { 'content-type': 'application/json' },
    JSON.stringify({ email, password: 'dummy' }))
  assert.equal(login.status, 204)
  assert.match(login.headers['set-cookie'][0], /HttpOnly/i)
  assert.match((await call('/')).text, /Request a demo/)
  assert.equal((await call('/api/request', 'POST')).status, 204)
  assert.match((await call('/')).text, /Request queued/)
  status = 'provisioning'
  assert.equal(JSON.parse((await call('/api/session')).text).status, status)
  assert.match((await call('/')).text, /Setting up Odoo/)
  status = 'ready'
  assert.match((await call('/')).text, /href="http:\/\/localhost:18469\/odoo"/)
  const logout = await call('/api/logout', 'POST')
  assert.equal(logout.status, 204)
  assert.match(logout.headers['set-cookie'][0], /Max-Age=0/i)
  assert.match((await call('/')).text, /Sign in to Demos/)
  console.log('Standalone pages, static assets, API proxy and session transitions passed')
} finally {
  app.kill()
  backend.close()
}
