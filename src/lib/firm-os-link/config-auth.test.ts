// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { actingEmailOf, bearerOf, chooseActor, tokenMatches } from './auth';
import { cleanEmail, readFirmOsLinkConfig } from './config';

const KEY = 'k'.repeat(40);
const req = (headers: Record<string, string>) => new Request('https://vcfo.test/api/mcp', { method: 'POST', headers });

describe('Firm OS link settings', () => {
  it('is not ready with no key, and names the missing setting', () => {
    const c = readFirmOsLinkConfig({});
    expect(c.ready).toBe(false);
    expect(c.missing).toEqual(['FIRM_OS_MCP_TOKEN']);
    expect(c.writes).toBe(false);
  });

  it('is ready with a key in env or in Secrets Manager, and the off switch wins', () => {
    expect(readFirmOsLinkConfig({ FIRM_OS_MCP_TOKEN: KEY }).keySource).toBe('env');
    expect(readFirmOsLinkConfig({ FIRM_OS_MCP_TOKEN_SECRET_ID: 'arn:x' }).keySource).toBe('secrets_manager');
    expect(readFirmOsLinkConfig({ FIRM_OS_MCP_TOKEN: KEY }).ready).toBe(true);
    expect(readFirmOsLinkConfig({ FIRM_OS_MCP_TOKEN: KEY, FIRM_OS_MCP_OFF: '1' }).ready).toBe(false);
  });

  it('turns on cards only for the exact word, and keeps only a clean service email', () => {
    expect(readFirmOsLinkConfig({ FIRM_OS_MCP_WRITES: 'cards' }).writes).toBe(true);
    expect(readFirmOsLinkConfig({ FIRM_OS_MCP_WRITES: 'yes' }).writes).toBe(false);
    expect(readFirmOsLinkConfig({ FIRM_OS_MCP_SERVICE_EMAIL: ' Ops@SBC.test ' }).serviceEmail).toBe('ops@sbc.test');
    expect(readFirmOsLinkConfig({ FIRM_OS_MCP_SERVICE_EMAIL: 'not an email' }).serviceEmail).toBeNull();
    expect(cleanEmail('a@b.co; x@y.co')).toBeNull();
  });
});

describe('Firm OS link key and person', () => {
  it('accepts only the exact key, and never a short secret', () => {
    expect(tokenMatches(bearerOf(req({ authorization: `Bearer ${KEY}` })), KEY)).toBe(true);
    expect(tokenMatches(bearerOf(req({ authorization: `Bearer ${KEY}x` })), KEY)).toBe(false);
    expect(tokenMatches(bearerOf(req({})), KEY)).toBe(false);
    expect(tokenMatches('short', 'short')).toBe(false);
    expect(tokenMatches(KEY, undefined)).toBe(false);
  });

  it('reads the person from the header, and falls back to the service login only when none is named', () => {
    expect(actingEmailOf(req({ 'x-vcfo-acting-user': 'Farhath@SBC.test' }))).toBe('farhath@sbc.test');
    expect(actingEmailOf(req({ 'x-vcfo-acting-user': '<script>' }))).toBeNull();
    expect(chooseActor('a@sbc.test', 'svc@sbc.test')).toEqual({ kind: 'person', email: 'a@sbc.test' });
    expect(chooseActor(null, 'svc@sbc.test')).toEqual({ kind: 'service', email: 'svc@sbc.test' });
    expect(chooseActor(null, null)).toEqual({ kind: 'none' });
  });
});
