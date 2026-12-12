export const publicHost = process.env.CONSULTANT_PUBLIC_HOST
if (publicHost !== undefined && !['demos-lab.erpunity.com', 'portal.demos.dev.erpunity.com'].includes(publicHost)) {
  throw new Error('Unsupported consultant public host')
}

export const slotPorts = Object.freeze([
  ['a', 18569], ['b', 18570],
  ...(publicHost === 'portal.demos.dev.erpunity.com' && process.env.CONSULTANT_REGISTERED_CAPACITY === '1'
    ? [['c', 18571], ['d', 18572]] : [])
])
