import { authority, origin, callApi } from '../../backend'

async function proxy(request, { params }) {
  const { action } = await params
  const post = request.method === 'POST'
  if (!(post ? ['login', 'request', 'logout'] : ['session']).includes(action))
    return new Response(null, { status: 404 })
  if (request.headers.get('host') !== authority || (post && request.headers.get('origin') !== origin))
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
    const response = await callApi(action, request.cookies, body)
    const cookie = response.headers.get('set-cookie')
    if (cookie?.startsWith('demos_next=')) headers.set('set-cookie', cookie)
    if (!post && response.ok) return Response.json(await response.json(), { headers })
    return new Response(null, { status: response.status, headers })
  } catch {
    return new Response(null, { status: 502, headers })
  }
}

export { proxy as GET, proxy as POST }
