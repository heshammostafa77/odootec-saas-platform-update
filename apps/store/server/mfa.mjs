// Store administrator second factor: TOTP (RFC 6238, SHA-1, 6 digits, 30 s), which works with
// Google Authenticator, Microsoft Authenticator, 1Password and other authenticator apps.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const PERIOD = 30;
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;
export const RECOVERY_CODES = 10;

export function base32Encode(buffer) {
  let bits = 0, value = 0, output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/=+$/, '');
  let bits = 0, value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('Invalid base32 secret.');
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}

export function hotp(secret, counter) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / PERIOD);

// Returns the matched time step (one step of clock drift allowed each way) or null.
// Steps at or below lastStep are refused so a code works only once.
export function verifyTotp(secret, code, lastStep = 0, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.replace(/\s/g, ''))) return null;
  const supplied = Buffer.from(code.replace(/\s/g, ''));
  const step = currentStep(now);
  for (const candidate of [step - 1, step, step + 1]) {
    if (candidate <= lastStep) continue;
    if (timingSafeEqual(supplied, Buffer.from(hotp(secret, candidate)))) return candidate;
  }
  return null;
}

export const newSecret = () => randomBytes(20);

export function otpauthUri(email, secret) {
  const issuer = 'OdooTec Store';
  return 'otpauth://totp/' + encodeURIComponent(issuer + ':' + email) + '?' + new URLSearchParams({
    secret: base32Encode(secret), issuer, algorithm: 'SHA1', digits: '6', period: String(PERIOD)
  });
}

// STORE_MFA_KEY: 32 random bytes, base64 or base64url. Secrets are bound to their account id.
export function mfaKey(env) {
  const raw = env.STORE_MFA_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (key.length !== 32) throw new Error('STORE_MFA_KEY must be 32 bytes encoded as base64.');
  return key;
}

export function sealSecret(key, accountId, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from('store-admin-mfa:' + accountId));
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return 'v1:' + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openSecret(key, accountId, sealed) {
  if (typeof sealed !== 'string' || !sealed.startsWith('v1:')) throw new Error('Unsupported MFA secret format.');
  const data = Buffer.from(sealed.slice(3), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from('store-admin-mfa:' + accountId));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

// Ten codes such as "k7mq2-x9t4p", about 50 bits each; only their SHA-256 is stored.
export function newRecoveryCodes(count = RECOVERY_CODES) {
  return Array.from({ length: count }, () => {
    const chars = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
    return chars.slice(0, 5) + '-' + chars.slice(5);
  });
}

export const normalizeRecoveryCode = value => typeof value === 'string'
  ? value.toLowerCase().replace(/[\s-]/g, '') : '';

export const recoveryHash = value => createHash('sha256').update('store-recovery:' + normalizeRecoveryCode(value)).digest('hex');
