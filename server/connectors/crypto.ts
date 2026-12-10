/** AES-256-GCM for connector credentials at rest. The key (CONNECTOR_KEY, 32 bytes hex) never leaves the API service. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function key(hex: string) {
  const k = Buffer.from(hex, 'hex');
  if (k.length !== 32) throw new Error('CONNECTOR_KEY must be 32 bytes of hex (openssl rand -hex 32)');
  return k;
}

export function seal(value: unknown, keyHex: string): { v: 1; iv: string; tag: string; data: string } {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(keyHex), iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

export function open<T>(box: { iv: string; tag: string; data: string }, keyHex: string): T {
  const d = createDecipheriv('aes-256-gcm', key(keyHex), Buffer.from(box.iv, 'base64'));
  d.setAuthTag(Buffer.from(box.tag, 'base64'));
  const out = Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]);
  return JSON.parse(out.toString('utf8')) as T;
}
