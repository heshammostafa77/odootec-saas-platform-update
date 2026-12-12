export const publicHost = process.env.CONSULTANT_PUBLIC_HOST
if (publicHost !== undefined && !['demos-lab.erpunity.com', 'portal.demos.dev.erpunity.com'].includes(publicHost)) {
  throw new Error('Unsupported consultant public host')
}
