import { renderAdministrator } from '../render'

export default async function ActivityPage({searchParams}) {
  return renderAdministrator('activity', (await searchParams).before)
}
