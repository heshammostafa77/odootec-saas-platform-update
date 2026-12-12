import { cookies, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { authority, callApi } from '../backend'
import Administrator from './administrator'

export async function renderAdministrator(section, before) {
  if ((await headers()).get('host') !== authority) notFound()
  const jar = await cookies()
  let response
  try {
    const cursor = section === 'activity' && typeof before === 'string' && /^[1-9]\d{0,17}$/.test(before)
      ? '?before=' + before : ''
    response = await callApi('admin/' + section + cursor, jar)
  } catch {
    return <main className="page"><h1>Administration is unavailable</h1><a href="/admin">Try again</a></main>
  }
  if (response.status === 404) notFound()
  if (response.status === 401) return <Administrator />
  if (!response.ok) return <main className="page"><h1>Administration is unavailable</h1><a href="/admin">Try again</a></main>
  return <Administrator overview={await response.json()} section={section} />
}
