import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The inline fallback: production has no Inngest keys, so a project change must still rebuild its
 * calendar. Without keys, or when the send fails, the one-engagement generation runs in-process.
 */

const send = vi.fn();
const generate = vi.fn();

vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...a) } }));
vi.mock('@/db/repositories/compliance', () => ({
  systemGenerateComplianceInstances: (...a: unknown[]) => generate(...a),
}));

const { requestComplianceRegenerate, COMPLIANCE_REGENERATE_EVENT } = await import('@/lib/compliance/regenerate-event');

const ENGAGEMENT = '11111111-2222-3333-4444-555555555555';

beforeEach(() => {
  send.mockReset();
  generate.mockReset();
  generate.mockResolvedValue({ engagements: 1, generated: 3, upserted: 3, reconciled: 0, digest: [] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('requestComplianceRegenerate', () => {
  it('runs the generation inline when the Inngest keys are missing, without trying to send', async () => {
    vi.stubEnv('INNGEST_EVENT_KEY', '');
    vi.stubEnv('INNGEST_DEV', '');

    await expect(requestComplianceRegenerate(ENGAGEMENT)).resolves.toBe('inline');
    expect(send).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0]).toBeInstanceOf(Date);
    expect(generate.mock.calls[0][1]).toEqual({ engagementDbId: ENGAGEMENT });
  });

  it('queues the job when Inngest takes the event', async () => {
    vi.stubEnv('INNGEST_EVENT_KEY', 'test-key');
    send.mockResolvedValue({ ids: ['evt-1'] });

    await expect(requestComplianceRegenerate(ENGAGEMENT)).resolves.toBe('queued');
    expect(send).toHaveBeenCalledWith({ name: COMPLIANCE_REGENERATE_EVENT, data: { engagementDbId: ENGAGEMENT } });
    expect(generate).not.toHaveBeenCalled();
  });

  it('falls back to the inline run when the send fails', async () => {
    vi.stubEnv('INNGEST_EVENT_KEY', 'test-key');
    send.mockRejectedValue(new Error('Failed to send event'));

    await expect(requestComplianceRegenerate(ENGAGEMENT)).resolves.toBe('inline');
    expect(generate).toHaveBeenCalledWith(expect.any(Date), { engagementDbId: ENGAGEMENT });
  });

  it('never throws, even when the inline run fails', async () => {
    vi.stubEnv('INNGEST_EVENT_KEY', '');
    vi.stubEnv('INNGEST_DEV', '');
    generate.mockRejectedValue(new Error('database down'));

    await expect(requestComplianceRegenerate(ENGAGEMENT)).resolves.toBe('failed');
  });
});
