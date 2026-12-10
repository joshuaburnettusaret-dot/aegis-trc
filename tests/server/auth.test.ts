import { createHmac } from 'node:crypto';
import { verifyUserToken } from '../../server/auth';

const SECRET = 'test-secret-for-unit-tests-only';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims: Record<string, unknown>, secret = SECRET, alg = 'HS256') {
  const head = b64({ alg, typ: 'JWT' });
  const body = b64({ role: 'authenticated', sub: 'u1', exp: Math.floor(Date.now() / 1000) + 600, ...claims });
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `Bearer ${head}.${body}.${sig}`;
}

describe('verifyUserToken', () => {
  it('accepts a valid user token and reports its assurance level', () => {
    const u = verifyUserToken(token({ aal: 'aal2' }), SECRET);
    expect(u?.id).toBe('u1');
    expect(u?.aal).toBe('aal2');
  });

  it('treats a token without aal as one-factor', () => {
    expect(verifyUserToken(token({}), SECRET)?.aal).toBe('aal1');
  });

  it('grants platform admin only with a two-factor session', () => {
    expect(verifyUserToken(token({ app_metadata: { platform_admin: true }, aal: 'aal1' }), SECRET)?.platformAdmin).toBe(false);
    expect(verifyUserToken(token({ app_metadata: { platform_admin: true }, aal: 'aal2' }), SECRET)?.platformAdmin).toBe(true);
    expect(verifyUserToken(token({ aal: 'aal2' }), SECRET)?.platformAdmin).toBe(false);
  });

  it('rejects wrong signatures, other algorithms, expired and non-user tokens', () => {
    expect(verifyUserToken(token({}, 'other-secret'), SECRET)).toBeNull();
    expect(verifyUserToken(token({}, SECRET, 'none'), SECRET)).toBeNull();
    expect(verifyUserToken(token({ exp: 1 }), SECRET)).toBeNull();
    expect(verifyUserToken(token({ role: 'service_role' }), SECRET)).toBeNull();
    expect(verifyUserToken(undefined, SECRET)).toBeNull();
  });
});
