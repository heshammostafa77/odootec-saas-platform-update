import { authority, origin, launchUrls, callApi, validId } from '../../backend'

async function proxy(request, { params }) {
  const { parts } = await params
  const action = parts.join('/')
  const post = request.method === 'POST'
  const launch = parts.length === 3 && parts[2] === 'launch'
  const order = parts[0] === 'orders' && validId(parts[1]) && (parts.length === 2 || launch)
  if (post ? !['login', 'request', 'logout'].includes(action) :
      !order && !['session', 'orders'].includes(action)) return new Response(null, { status: 404 })
  if (request.headers.get('host') !== authority ||
      ((post || request.headers.has('origin')) && request.headers.get('origin') !== origin))
    return new Response(null, { status: 403 })

  let body
  if (action === 'login') {
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return new Response(null, { status: 415 })
    const data = await request.json().catch(() => null)
    if (typeof data?.email !== 'string' || typeof data.password !== 'string')
      return new Response(null, { status: 400 })
    body = JSON.stringify({ email: data.email, password: data.password })
  }

  const headers = new Headers({ 'cache-control': 'no-store' })
  try {
    const response = await callApi(action, request.cookies, request.method, body)
    const cookie = response.headers.get('set-cookie')
    if (cookie?.startsWith('demos_consultant=')) headers.set('set-cookie', cookie)
    if (response.status === 302 && launch) {
      const location = response.headers.get('location')
      if (!launchUrls.includes(location))
        return new Response(null, { status: 502, headers })
      headers.set('location', location)
    }
    if (!post && response.ok) return Response.json(await response.json(), { headers })
    return new Response(null, { status: response.status, headers })
  } catch {
    return new Response(null, { status: 502, headers })
  }
}

export { proxy as GET, proxy as POST }
