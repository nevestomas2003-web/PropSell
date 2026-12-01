import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';

export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
export const novoToken = () => randomBytes(32).toString('base64url');

const scryptP = (pw, salt) => new Promise((res, rej) => scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const k = await scryptP(pw, salt);
  return `scrypt$16384$8$1$${salt.toString('base64')}$${k.toString('base64')}`;
}
export async function verifyPassword(pw, stored) {
  try {
    const [alg, , , , s, h] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const k = await scryptP(pw, Buffer.from(s, 'base64'));
    const exp = Buffer.from(h, 'base64');
    return k.length === exp.length && timingSafeEqual(k, exp);
  } catch { return false; }
}

