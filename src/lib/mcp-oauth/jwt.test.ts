import { describe, expect, it } from 'vitest';
import { keyringOf, signToken, verifyToken } from './jwt';

const ring = keyringOf(['secret-one-secret-one-secret-one-1']);
const NOW = 1_800_000_000;

describe('MCP sign-in tokens', () => {
  it('signs and verifies a token of one kind, with iat and exp', () => {
    const t = signToken(ring, 'at', { sub: 'p-1' }, NOW, 60);
    expect(verifyToken(ring, 'at', t, NOW + 59)).toMatchObject({ sub: 'p-1', typ: 'at', iat: NOW, exp: NOW + 60 });
    expect(verifyToken(ring, 'at', t, NOW + 60)).toBeNull();
  });

  it('never lets one kind pass as another, even with the same claims', () => {
    const code = signToken(ring, 'code', { sub: 'p-1', sid: 's-1' }, NOW, 120);
    expect(verifyToken(ring, 'at', code, NOW)).toBeNull();
    expect(verifyToken(ring, 'rt', code, NOW)).toBeNull();
    const at = signToken(ring, 'at', { sub: 'p-1', sid: 's-1' }, NOW, 60);
    expect(verifyToken(ring, 'rt', at, NOW)).toBeNull();
    expect(verifyToken(ring, 'client', at, NOW)).toBeNull();
  });

  it('refuses a token from another secret, an edited payload, or a changed header', () => {
    const t = signToken(ring, 'client', { n: 'Claude', r: ['https://a.test/cb'] }, NOW);
    expect(verifyToken(keyringOf(['another-secret-another-secret-12']), 'client', t, NOW)).toBeNull();
    const [h, p, s] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ n: 'Claude', r: ['https://evil.test/cb'], typ: 'client', iat: NOW })).toString('base64url');
    expect(verifyToken(ring, 'client', `${h}.${forged}.${s}`, NOW)).toBeNull();
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    expect(verifyToken(ring, 'client', `${none}.${p}.${s}`, NOW)).toBeNull();
    expect(verifyToken(ring, 'client', `${h}.${p}.`, NOW)).toBeNull();
    expect(verifyToken(ring, 'client', 'x'.repeat(30_000), NOW)).toBeNull();
    expect(verifyToken(ring, 'client', 42, NOW)).toBeNull();
  });

  it('still verifies with the previous secret after a rotation, and signs with the new one', () => {
    const old = keyringOf(['old-secret-old-secret-old-secret-1']);
    const rotated = keyringOf(['new-secret-new-secret-new-secret-1', 'old-secret-old-secret-old-secret-1']);
    expect(verifyToken(rotated, 'at', signToken(old, 'at', { sub: 'p' }, NOW, 60), NOW)).not.toBeNull();
    expect(verifyToken(old, 'at', signToken(rotated, 'at', { sub: 'p' }, NOW, 60), NOW)).toBeNull();
  });

  it('cannot sign without a secret', () => {
    expect(() => signToken(keyringOf([]), 'at', {}, NOW)).toThrow(/AUTH_SECRET/);
    expect(verifyToken(keyringOf([]), 'at', signToken(ring, 'at', {}, NOW), NOW)).toBeNull();
  });
});
