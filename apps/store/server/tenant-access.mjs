import { createHmac, timingSafeEqual } from 'node:crypto';

// The access link shows the customer's Odoo login for 24 hours after the instance is ready, or after
// an administrator resets the Odoo password (access_reset_at). A reset makes earlier links invalid.
const issuedAt = order => order.access_reset_at ? new Date(order.access_reset_at) : null;

export function tenantAccessToken(secret, order) {
  if (!secret) return null;
  const reset = issuedAt(order);
  return createHmac('sha256', secret).update('tenant-access:'+order.id+':'+order.account_id+(reset ? ':'+reset.toISOString() : ''))
    .digest('base64url');
}

export function validTenantAccess(secret, order, supplied) {
  const expected = tenantAccessToken(secret, order);
  const from = issuedAt(order)?.getTime() ?? Date.parse(order.ready_at);
  return expected && typeof supplied === 'string' && /^[\w-]{43}$/.test(supplied) &&
    Date.now() < from + 24 * 3600_000 &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
}
