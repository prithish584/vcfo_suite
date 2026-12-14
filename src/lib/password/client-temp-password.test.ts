import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const secret = { configured: vi.fn(), get: vi.fn() };
vi.mock('@/lib/secrets/app-secrets', () => ({ clientTempPasswordSecret: secret }));

const { clientTempPassword, clientPasswordFor } = await import('./client-temp-password');
const { SHARED_TEMP_PASSWORD } = await import('./temp-password');

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('clientTempPassword', () => {
  it('uses the secret when it is set', async () => {
    secret.configured.mockReturnValue(true);
    secret.get.mockResolvedValue('Secret-Temp-9');
    await expect(clientTempPassword()).resolves.toBe('Secret-Temp-9');
  });

  it('falls back to the shared default when the secret is not set', async () => {
    secret.configured.mockReturnValue(false);
    await expect(clientTempPassword()).resolves.toBe(SHARED_TEMP_PASSWORD);
    expect(secret.get).not.toHaveBeenCalled();
  });

  it('falls back, without logging the value, when the secret cannot be read or is too short', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    secret.configured.mockReturnValue(true);
    secret.get.mockRejectedValueOnce(new Error('AccessDenied'));
    await expect(clientTempPassword()).resolves.toBe(SHARED_TEMP_PASSWORD);
    secret.get.mockResolvedValueOnce('short');
    await expect(clientTempPassword()).resolves.toBe(SHARED_TEMP_PASSWORD);
    for (const call of warn.mock.calls) expect(String(call[0])).not.toContain('short');
  });
});

describe('clientPasswordFor', () => {
  it('turns a blank or the prefilled shared default into the client temporary password', async () => {
    secret.configured.mockReturnValue(true);
    secret.get.mockResolvedValue('Secret-Temp-9');
    await expect(clientPasswordFor('')).resolves.toBe('Secret-Temp-9');
    await expect(clientPasswordFor(undefined)).resolves.toBe('Secret-Temp-9');
    await expect(clientPasswordFor(SHARED_TEMP_PASSWORD)).resolves.toBe('Secret-Temp-9');
  });

  it('keeps a password staff typed on purpose, and gives the same answer twice', async () => {
    secret.configured.mockReturnValue(true);
    secret.get.mockResolvedValue('Secret-Temp-9');
    await expect(clientPasswordFor('Typed-By-Staff-3')).resolves.toBe('Typed-By-Staff-3');
    await expect(clientPasswordFor(await clientPasswordFor(SHARED_TEMP_PASSWORD))).resolves.toBe('Secret-Temp-9');
  });
});
