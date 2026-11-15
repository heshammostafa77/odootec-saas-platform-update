import assert from 'node:assert/strict';
import { base32Decode, currentStep, hotp } from '../server/mfa.mjs';

// 32 zero-free bytes, base64: a fixed key for disposable test databases only.
export const testMfaKey = Buffer.alloc(32, 7).toString('base64');
export const codeFor = (secret, offset = 0) => hotp(base32Decode(secret), currentStep() + offset);

// Enroll the signed-in administrator and verify the session. post(path, body) → {status, body}.
export async function enrollAdmin(post) {
  const setup = await post('/mfa/setup', {});
  assert.equal(setup.status, 200, JSON.stringify(setup.body));
  assert.match(setup.body.uri, /^otpauth:\/\/totp\/OdooTec%20Store%3A/);
  assert.match(setup.body.qr, /^data:image\/svg\+xml;base64,/);
  const enabled = await post('/mfa/enable', { code: codeFor(setup.body.secret) });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  assert.equal(enabled.body.recoveryCodes.length, 10);
  return { secret: setup.body.secret, recoveryCodes: enabled.body.recoveryCodes };
}
