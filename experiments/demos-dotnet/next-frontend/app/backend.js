const backend = process.env.API_INTERNAL_URL || 'http://127.0.0.1:18481'
export const authority = '127.0.0.1:18480'
export const origin = 'http://' + authority

// Keep other loopback apps' cookies out of this pilot.
export async function callApi(action, cookies, body) {
  const headers = new Headers()
  const token = cookies.get('demos_next')?.value
  if (token) headers.set('cookie', 'demos_next=' + encodeURIComponent(token))
  if (action !== 'session') headers.set('origin', origin)
  if (body) headers.set('content-type', 'application/json')
  return fetch(backend + '/api/' + action, {
    method: action === 'session' ? 'GET' : 'POST',
    headers, body, redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  })
}
