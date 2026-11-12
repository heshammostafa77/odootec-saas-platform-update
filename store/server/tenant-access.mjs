import { createHmac, timingSafeEqual } from 'node:crypto';

export function tenantAccessToken(secret, order) {
  if (!secret) return null;
  return createHmac('sha256', secret).update('tenant-access:'+order.id+':'+order.account_id).digest('base64url');
}

export function validTenantAccess(secret, order, supplied) {
  const expected = tenantAccessToken(secret, order);
  return expected && typeof supplied === 'string' && /^[\w-]{43}$/.test(supplied) &&
    Date.now() < Date.parse(order.ready_at) + 24 * 3600_000 &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
}
