// @vitest-environment node
// The route runs on the server, where siteUrl() reads SITE_URL; in jsdom it would prefer the
// browser's own origin and the fallback could not be tested at all.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { falconApiKey, falconDomain, falconGet, falconProviderError } from './falcon';

const base = { ...process.env } as NodeJS.ProcessEnv;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('falconDomain', () => {
  it('uses FALCON_API_DOMAIN when it is set', () => {
    expect(falconDomain({ ...base, FALCON_API_DOMAIN: 'sbctrack.in' })).toBe('sbctrack.in');
  });

  it('tolerates a pasted URL, because that is what people paste', () => {
    expect(falconDomain({ ...base, FALCON_API_DOMAIN: 'https://vcfosuite.com/' })).toBe('vcfosuite.com');
    expect(falconDomain({ ...base, FALCON_API_DOMAIN: ' http://sbctrack.in ' })).toBe('sbctrack.in');
  });

  it('falls back to the host the Suite runs on, so nothing has to be configured', () => {
    vi.stubEnv('SITE_URL', 'https://vcfosuite.com');
    expect(falconDomain({ ...base, FALCON_API_DOMAIN: undefined })).toBe('vcfosuite.com');
  });

  it('falls back to localhost in development rather than failing', () => {
    vi.stubEnv('SITE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(falconDomain({ ...base, FALCON_API_DOMAIN: '' })).toBe('localhost');
  });
});

describe('falconApiKey', () => {
  it('is empty when the key is missing or blank', () => {
    expect(falconApiKey({ ...base, FALCON_API_KEY: undefined })).toBe('');
    expect(falconApiKey({ ...base, FALCON_API_KEY: '  ' })).toBe('');
    expect(falconApiKey({ ...base, FALCON_API_KEY: ' abc ' })).toBe('abc');
  });
});

describe('falconProviderError', () => {
  it('reads the error array FalconeBiz sends inside a 200', () => {
    expect(falconProviderError([{ error_code: '205', error_msg: 'Access Denied - Invalid API' }])).toEqual({
      code: '205',
      message: 'Access Denied - Invalid API',
    });
  });

  it('reads a bare error object', () => {
    expect(falconProviderError({ error: 'Credits exhausted' })).toEqual({ code: '', message: 'Credits exhausted' });
  });

  it('reads a message-only body, such as exhausted credits', () => {
    expect(falconProviderError({ status: false, message: 'Insufficient credits' })).toEqual({ code: '', message: 'Insufficient credits' });
  });

  it('does not take a record that also carries a message for an error', () => {
    expect(falconProviderError({ message: 'ok', din: '06419899', name: 'A' })).toBeNull();
  });

  it('is null for a record', () => {
    expect(falconProviderError({ company_details: { cin: 'U1' } })).toBeNull();
    expect(falconProviderError(null)).toBeNull();
  });
});

describe('falconGet', () => {
  const env = { ...base, FALCON_API_KEY: 'key-1', FALCON_API_DOMAIN: 'vcfosuite.com' } as NodeJS.ProcessEnv;
  const input = { url: 'https://falcon.test/api/company_details', lookup: { Company: 'U1' }, notFound: 'Not on MCA', env };

  function answer(body: unknown, status = 200) {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('sends the key, the lookup header and the domain', async () => {
    const fetchMock = answer({ company_details: { cin: 'U1' } });
    const result = await falconGet(input);
    expect(result).toEqual({ ok: true, raw: { company_details: { cin: 'U1' } } });
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers).toMatchObject({ Authorization: 'key-1', Company: 'U1', Domain: 'vcfosuite.com' });
  });

  it('turns error 205 inside a 200 into a 502 that names the domain', async () => {
    answer([{ error_code: '205', error_msg: 'Access Denied - Invalid API' }]);
    const result = await falconGet(input);
    expect(result.ok).toBe(false);
    if (result.ok === false) {
      expect(result.status).toBe(502);
      expect(result.error).toContain('vcfosuite.com');
      expect(result.error).toContain('205');
    }
  });

  it('turns error 206 (company not found) into a 404 with the caller message', async () => {
    answer([{ error_code: '206', error_msg: 'Access Denied - Company not found' }]);
    expect(await falconGet(input)).toEqual({ ok: false, status: 404, error: 'Not on MCA' });
  });

  it('unwraps a record sent in a one-item array', async () => {
    answer([{ company_details: { cin: 'U1' } }]);
    expect(await falconGet(input)).toEqual({ ok: true, raw: { company_details: { cin: 'U1' } } });
  });

  it('turns a page that is not JSON into a 502, never a not-found', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Maintenance</html>', { status: 200 })));
    expect(await falconGet(input)).toMatchObject({ ok: false, status: 502 });
  });

  it('passes a message-only body on as a 502 with its text', async () => {
    answer({ message: 'Insufficient credits' });
    expect(await falconGet(input)).toMatchObject({ status: 502, error: expect.stringContaining('Insufficient credits') });
  });

  it('maps HTTP 403 and 429 to 502', async () => {
    answer('nope', 403);
    expect((await falconGet(input)) as { status: number }).toMatchObject({ status: 502 });
    answer('slow down', 429);
    expect(await falconGet(input)).toMatchObject({ status: 502, error: expect.stringContaining('rate limiting') });
  });

  it('says MCA was slow when the call times out', async () => {
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeout));
    expect(await falconGet(input)).toMatchObject({ status: 502, error: expect.stringContaining('30 seconds') });
  });
});
