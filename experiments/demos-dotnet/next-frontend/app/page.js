import { cookies, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { authority, callApi } from './backend'
import Portal from './portal'

export default async function Page() {
  if ((await headers()).get('host') !== authority) notFound()
  let session
  try {
    const response = await callApi('session', await cookies())
    if (response.ok) session = await response.json()
    else if (response.status === 401) session = null
  } catch {
    // Show a retry link without exposing internal service details.
  }
  if (session === undefined) return <article><h1>Cannot reach Demos</h1><a href="/">Try again</a></article>
  return <Portal initial={session} />
}
