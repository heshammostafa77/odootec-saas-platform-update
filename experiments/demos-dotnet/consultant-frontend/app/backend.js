import { publicHost as lab, slotPorts } from '../public-host.mjs'
const backend = process.env.API_INTERNAL_URL || 'http://127.0.0.1:18581'
export const authority = lab ?? '127.0.0.1:18580'
export const origin = (lab ? 'https://' : 'http://') + authority
export const launchUrls = lab
  ? slotPorts.map(([slot]) => 'https://' + slot + '.' + lab + '/web/login')
  : ['http://127.0.0.1:18569/web/login', 'http://127.0.0.1:18570/web/login']
export const validId = id => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)

export function callApi(action, cookies, method = 'GET', body, requestId) {
  const headers = new Headers()
  const cookie = action.startsWith('admin/') ? '__Host-demos_admin' : 'demos_consultant'
  const token = cookies.get(cookie)?.value
  if (token) headers.set('cookie', cookie + '=' + encodeURIComponent(token))
  if (method === 'POST') headers.set('origin', origin)
  if (requestId) headers.set('idempotency-key', requestId)
  if (body) headers.set('content-type', 'application/json')
  return fetch(backend + '/api/' + action, {
    method, headers, body, redirect: 'manual', cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  })
}
