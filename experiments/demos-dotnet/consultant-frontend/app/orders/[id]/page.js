import { renderPortal } from '../../render'

export default async function Detail({ params }) {
  return renderPortal((await params).id)
}
