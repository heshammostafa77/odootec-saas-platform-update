import { cookies, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { authority, callApi, validId } from './backend'
import Portal from './portal'

export async function renderPortal(id) {
  if ((await headers()).get('host') !== authority || (id !== undefined && !validId(id))) notFound()
  const jar = await cookies()
  let session, order
  try {
    const response = await callApi('session', jar)
    if (response.status === 401) {
      const registration = await callApi('registration', jar).catch(() => null)
      return <Portal registrationEnabled={registration?.ok} />
    }
    if (!response.ok) throw new Error()
    session = await response.json()
    if (id) {
      const detail = await callApi('orders/' + id, jar)
      if (detail.status === 401) return <Portal />
      if (detail.ok) order = await detail.json()
      else if (detail.status !== 404) throw new Error()
    }
  } catch {
    return <article><h1>Cannot reach Demos</h1><a href="/">Try again</a></article>
  }
  if (id && !order) notFound()
  return <Portal session={session} order={order} />
}
