import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);

export const newToken = () => randomBytes(32).toString('base64url');
export const digest = token => createHash('sha256').update(token).digest('hex');
export const normalizeEmail = input => typeof input === 'string' ? input.trim().toLowerCase() : '';
export const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const validPassword = password => typeof password === 'string' && password.length >= 12 && password.length <= 128;

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password, salt, 64)).toString('hex');
}

export async function checkPassword(password, stored) {
  if (typeof password !== 'string' || password.length > 128) return false;
  const [salt, hash] = (stored || '00000000000000000000000000000000:' + '0'.repeat(128)).split(':');
  const key = await derive(password, salt, 64);
  return timingSafeEqual(key, Buffer.from(hash, 'hex')) && Boolean(stored);
}
