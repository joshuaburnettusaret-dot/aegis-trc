import { createHmac, timingSafeEqual } from 'node:crypto';

export interface VerifiedUser {
  id: string;
  email?: string;
  token: string;
  /** Authenticator assurance level: 'aal2' once the second factor is verified. */
  aal: string;
  /** Platform (Aegis staff) admin; only with a two-factor session, as in the database. */
  platformAdmin: boolean;
}

const b64urlDecode = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** Verifies a GoTrue HS256 access token. Returns null for anything that is not a valid, unexpired user token. */
export function verifyUserToken(header: string | undefined, secret: string): VerifiedUser | null {
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const head = JSON.parse(b64urlDecode(parts[0]).toString('utf8'));
    if (head.alg !== 'HS256') return null;
    const expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
    const given = b64urlDecode(parts[2]);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const claims = JSON.parse(b64urlDecode(parts[1]).toString('utf8'));
    if (claims.role !== 'authenticated' || typeof claims.sub !== 'string') return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) return null;
    return {
      id: claims.sub,
      email: claims.email,
      token,
      aal: typeof claims.aal === 'string' ? claims.aal : 'aal1',
      platformAdmin: claims.app_metadata?.platform_admin === true && claims.aal === 'aal2',
    };
  } catch {
    return null;
  }
}
