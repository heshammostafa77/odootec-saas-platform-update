const backend = process.env.API_INTERNAL_URL || 'http://127.0.0.1:18581'
export const authority = '127.0.0.1:18580'
export const origin = 'http://' + authority
export const validId = id => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)

export function callApi(action, cookies, method = 'GET', body) {
  const headers = new Headers()
  const token = cookies.get('demos_consultant')?.value
  if (token) headers.set('cookie', 'demos_consultant=' + encodeURIComponent(token))
  if (method === 'POST') headers.set('origin', origin)
  if (body) headers.set('content-type', 'application/json')
  return fetch(backend + '/api/' + action, {
    method, headers, body, redirect: 'manual', cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  })
}
