import { cookies, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { authority, callApi } from '../backend'
import Registration from './registration'

export default async function RegisterPage() {
  if ((await headers()).get('host') !== authority) notFound()
  const response = await callApi('registration', await cookies()).catch(() => null)
  if (response?.status === 404) notFound()
  if (!response?.ok) return <main className="page"><h1>Registration is unavailable</h1><a href="/register">Try again</a></main>
  return <Registration emailDomain={(await response.json()).emailDomain} />
}
