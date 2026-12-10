// RFC 6238 TOTP (SHA-1, 6 digits, 30 s), for signing test users in with a second factor.
import { createHmac } from 'node:crypto';

function base32(s) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function totp(secret, at = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac('sha1', base32(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Enrols a TOTP factor for a signed-in supabase-js client and upgrades its session to aal2. */
export async function enrolTotp(client) {
  const { data: f, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `test-${Date.now()}` });
  if (error) throw new Error(`enroll: ${error.message}`);
  await verifyTotp(client, f.id, f.totp.secret);
  return { factorId: f.id, secret: f.totp.secret };
}

export async function verifyTotp(client, factorId, secret) {
  const { data: c, error } = await client.auth.mfa.challenge({ factorId });
  if (error) throw new Error(`challenge: ${error.message}`);
  const { error: vErr } = await client.auth.mfa.verify({ factorId, challengeId: c.id, code: totp(secret) });
  if (vErr) throw new Error(`verify: ${vErr.message}`);
}
