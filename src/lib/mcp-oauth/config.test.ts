import { describe, expect, it } from 'vitest';
import { authorizationServerMetadata, challengeHeader, cleanOrigin, protectedResourceMetadata, readMcpOAuthConfig } from './config';

describe('MCP sign-in settings', () => {
  it('uses MCP_OAUTH_ISSUER when it is a clean https origin, else the site address', () => {
    expect(readMcpOAuthConfig({ MCP_OAUTH_ISSUER: 'https://vcfosuite.com/' }, 'http://localhost:3000')).toEqual({
      off: false,
      origin: 'https://vcfosuite.com',
      resource: 'https://vcfosuite.com/api/mcp',
    });
    expect(readMcpOAuthConfig({ MCP_OAUTH_ISSUER: 'http://vcfosuite.com' }, 'https://site.test/').origin).toBe('https://site.test');
    expect(readMcpOAuthConfig({}, 'https://site.test').resource).toBe('https://site.test/api/mcp');
  });

  it('is off with MCP_OAUTH_OFF or the link off switch', () => {
    expect(readMcpOAuthConfig({ MCP_OAUTH_OFF: '1' }, 'https://s.test').off).toBe(true);
    expect(readMcpOAuthConfig({ FIRM_OS_MCP_OFF: 'true' }, 'https://s.test').off).toBe(true);
  });

  it('accepts only a bare origin', () => {
    expect(cleanOrigin('https://a.test')).toBe('https://a.test');
    expect(cleanOrigin('http://localhost:3000')).toBe('http://localhost:3000');
    expect(cleanOrigin('https://a.test/path')).toBeNull();
    expect(cleanOrigin('https://u:p@a.test')).toBeNull();
    expect(cleanOrigin('https://a.test?x=1')).toBeNull();
    expect(cleanOrigin('ftp://a.test')).toBeNull();
    expect(cleanOrigin('nope')).toBeNull();
  });

  it('publishes the metadata the contract names', () => {
    const c = readMcpOAuthConfig({}, 'https://vcfosuite.com');
    expect(protectedResourceMetadata(c)).toEqual({
      resource: 'https://vcfosuite.com/api/mcp',
      authorization_servers: ['https://vcfosuite.com'],
      scopes_supported: ['mcp'],
      bearer_methods_supported: ['header'],
      resource_name: 'VCFO Suite',
    });
    expect(authorizationServerMetadata(c)).toMatchObject({
      issuer: 'https://vcfosuite.com',
      authorization_endpoint: 'https://vcfosuite.com/oauth/authorize',
      token_endpoint: 'https://vcfosuite.com/api/oauth/token',
      registration_endpoint: 'https://vcfosuite.com/api/oauth/register',
      revocation_endpoint: 'https://vcfosuite.com/api/oauth/revoke',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['mcp'],
    });
    expect(challengeHeader(c)).toBe('Bearer resource_metadata="https://vcfosuite.com/.well-known/oauth-protected-resource", scope="mcp"');
  });
});
