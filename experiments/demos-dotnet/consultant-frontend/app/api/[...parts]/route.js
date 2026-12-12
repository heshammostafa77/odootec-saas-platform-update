import { authority, origin, launchUrls, callApi, validId } from '../../backend'

async function proxy(request, { params }) {
  const { parts } = await params
  const action = parts.join('/')
  const post = request.method === 'POST'
  const launch = parts.length === 3 && parts[2] === 'launch'
  const order = parts[0] === 'orders' && validId(parts[1]) && (parts.length === 2 || launch)
  const review = parts.length === 4 && parts[0] === 'admin' && parts[1] === 'consultants' &&
    validId(parts[2]) && parts[3] === 'decision'
  const settings = action === 'admin/settings'
  const consultantAction = parts.length === 4 && parts[0] === 'admin' && parts[1] === 'consultants' &&
    validId(parts[2]) && ['status', 'limit'].includes(parts[3])
  const exportRoster = !post && action === 'admin/consultants.csv'
  const lifecycle = parts.length === 4 && parts[0] === 'admin' && parts[1] === 'demos' &&
    validId(parts[2]) && ['lifecycle', 'extend', 'extend-running'].includes(parts[3])
  const adminDemo = parts.length === 4 && parts[0] === 'admin' && parts[1] === 'demos' && validId(parts[2])
  const adminLogin = adminDemo && parts[3] === 'login'
  const deleteDemo = adminDemo && parts[3] === 'delete'
  const retryDemo = adminDemo && parts[3] === 'retry'
  const diagnostics = adminDemo && parts[3] === 'diagnostics'
  const adminExtension = lifecycle && parts[3] !== 'lifecycle'
  const extension = parts[0] === 'orders' && validId(parts[1]) && parts.length === 3 && parts[2] === 'extend'
  const allowed = post
    ? review || settings || consultantAction || lifecycle || extension || adminLogin || deleteDemo || retryDemo || ['login', 'request', 'logout', 'registration', 'registration/verify', 'admin/sign-in', 'admin/sign-out'].includes(action)
    : order || diagnostics || exportRoster || settings || ['session', 'orders', 'registration', 'admin/overview', 'admin/consultants'].includes(action)
  if (!allowed) return new Response(null, { status: 404 })
  if (request.headers.get('host') !== authority ||
      ((post || request.headers.has('origin')) && request.headers.get('origin') !== origin))
    return new Response(null, { status: 403 })

  const requestId = action === 'request' ? request.headers.get('idempotency-key') : null
  if (requestId !== null && !validId(requestId)) return new Response(null, { status: 400 })
  let body
  if (post && (review || settings || consultantAction || lifecycle || extension || deleteDemo ||
      ['login', 'admin/sign-in', 'registration', 'registration/verify'].includes(action))) {
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return new Response(null, { status: 415 })
    const data = await request.json().catch(() => null)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return new Response(null, { status: 400 })
    if (settings) {
      const keys = ['defaultLimit','poolCap','lifetimeSeconds','warningSeconds','graceSeconds','extensionDays','extensionsAllowed']
      if (!validId(data.revision) || typeof data.allowedDomain !== 'string' || data.allowedDomain.length > 253 ||
          keys.some(key => !Number.isInteger(data[key]))) return new Response(null, { status: 400 })
      body = JSON.stringify({ revision: data.revision, allowedDomain: data.allowedDomain,
        ...Object.fromEntries(keys.map(key => [key, data[key]])) })
    } else if (consultantAction) {
      if (parts[3] === 'status') {
        if (!['active', 'disabled'].includes(data.status)) return new Response(null, { status: 400 })
        body = JSON.stringify({ status: data.status })
      } else {
        if (data.demoLimit !== null && (!Number.isInteger(data.demoLimit) || data.demoLimit < 0 || data.demoLimit > 2))
          return new Response(null, { status: 400 })
        body = JSON.stringify({ demoLimit: data.demoLimit })
      }
    } else if (deleteDemo) {
      if (data.confirmation !== parts[2]) return new Response(null, { status: 400 })
      body = JSON.stringify({ confirmation: data.confirmation })
    } else if (review) {
      body = JSON.stringify({ decision: data.decision })
    } else if (extension) {
      if (!Number.isInteger(data.days) || data.days < 1 || data.days > 30) return new Response(null, { status: 400 })
      body = JSON.stringify({ days: data.days })
    } else if (lifecycle) {
      if (typeof data.requestId !== 'string' || !validId(data.requestId))
        return new Response(null, { status: 400 })
      if (adminExtension) {
        if (!Number.isInteger(data.days) || data.days < 1 || data.days > 30)
          return new Response(null, { status: 400 })
        body = JSON.stringify({ requestId: data.requestId, days: data.days })
      } else {
        if (!['suspend', 'resume'].includes(data.action)) return new Response(null, { status: 400 })
        body = JSON.stringify({ requestId: data.requestId, action: data.action })
      }
    } else {
      if (typeof data.password !== 'string' || data.password.length > 256) return new Response(null, { status: 400 })
      if (action !== 'registration/verify' && (typeof data.email !== 'string' || data.email.length > 254))
        return new Response(null, { status: 400 })
      if (action === 'admin/sign-in' && (typeof data.code !== 'string' || !/^\d{6}$/.test(data.code)))
        return new Response(null, { status: 400 })
      body = JSON.stringify({
        ...(action !== 'registration/verify' && { email: data.email }),
        ...(action === 'registration' && { fullName: data.fullName }),
        ...((action === 'admin/sign-in' || action === 'registration/verify') && { code: data.code }),
        password: data.password
      })
    }
  }

  const headers = new Headers({ 'cache-control': 'no-store' })
  try {
    const response = await callApi(action, request.cookies, request.method, body, requestId)
    const cookie = response.headers.get('set-cookie')
    const sessionCookie = adminLogin ? '__Secure-demos_admin_odoo' :
      action.startsWith('admin/') ? '__Host-demos_admin' : 'demos_consultant'
    if (cookie?.startsWith(sessionCookie + '=')) headers.set('set-cookie', cookie)
    if (response.status === 302 && launch) {
      const location = response.headers.get('location')
      if (!launchUrls.includes(location))
        return new Response(null, { status: 502, headers })
      headers.set('location', location)
    }
    if (exportRoster && response.ok && response.headers.get('content-type')?.startsWith('text/csv')) {
      headers.set('content-type', 'text/csv; charset=utf-8')
      headers.set('content-disposition', 'attachment; filename="erpunity-consultants.csv"')
      return new Response(response.body, { headers, status: response.status })
    }
    const returnBody = (!post || adminLogin || settings) && response.ok || action.startsWith('registration') || action === 'login' && response.status === 403 || (action === 'request' || extension) && response.status === 409
    if (returnBody && response.headers.get('content-type')?.startsWith('application/json'))
      return Response.json(await response.json(), { headers, status: response.status })
    return new Response(null, { status: response.status, headers })
  } catch {
    return new Response(null, { status: 502, headers })
  }
}

export { proxy as GET, proxy as POST }
