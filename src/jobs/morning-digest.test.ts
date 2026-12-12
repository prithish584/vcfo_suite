import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Q10: the 9 AM morning digest. One address: claim its holds, send one mail, release them. A
 * failed send gives the holds back so the next digest carries them; a skip is final.
 */

const holds = {
  systemPendingHoldAddresses: vi.fn(),
  systemClaimHoldsForDigest: vi.fn(),
  systemReleaseHolds: vi.fn(async () => 1),
  systemUnclaimHolds: vi.fn(async () => undefined),
};
const sendEmail = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@/db/repositories/notification-holds', () => holds);
vi.mock('@/lib/email/send-email', () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
vi.mock('@/lib/site-url', () => ({ siteUrl: () => 'https://app.example/' }));
vi.mock('./client', () => ({ inngest: { createFunction: () => ({}) } }));
vi.mock('@/jobs/dev-controls', () => ({ PAUSED: {}, skipWhenPaused: vi.fn(), withRunNow: () => ({}) }));

const { sendMorningDigestTo } = await import('./morning-digest');

const NOW = new Date('2026-12-13T03:30:00Z'); // 09:00 India time
const held = [
  { id: 'h1', channel: 'email', purpose: 'progress.step_completed.lead', title: 'Acme: step done', summary: null, heldAt: '2026-12-12T15:00:00Z' },
  { id: 'h2', channel: 'whatsapp', purpose: 'client_reminder', title: 'Reminder', summary: null, heldAt: '2026-12-12T16:00:00Z' },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('sendMorningDigestTo', () => {
  it('claims for the India day, sends one mail and releases the holds', async () => {
    holds.systemClaimHoldsForDigest.mockResolvedValue(held);
    sendEmail.mockResolvedValue({ ok: true });
    expect(await sendMorningDigestTo('meera@vcfo.local', NOW)).toBe('sent');
    expect(holds.systemClaimHoldsForDigest).toHaveBeenCalledWith('meera@vcfo.local', '2026-12-13', NOW);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0]![0]).toMatchObject({ to: 'meera@vcfo.local', purpose: 'digest.morning', subject: 'Overnight updates: 2 updates' });
    expect(holds.systemReleaseHolds).toHaveBeenCalledWith(['h1', 'h2'], NOW);
    expect(holds.systemUnclaimHolds).not.toHaveBeenCalled();
  });

  it('releases the holds when the mail is skipped on purpose', async () => {
    holds.systemClaimHoldsForDigest.mockResolvedValue(held);
    sendEmail.mockResolvedValue({ ok: false, skipped: true });
    expect(await sendMorningDigestTo('meera@vcfo.local', NOW)).toBe('skipped');
    expect(holds.systemReleaseHolds).toHaveBeenCalledWith(['h1', 'h2'], NOW);
  });

  it('gives the holds back when the send fails', async () => {
    holds.systemClaimHoldsForDigest.mockResolvedValue(held);
    sendEmail.mockResolvedValue({ ok: false, error: 'provider down' });
    expect(await sendMorningDigestTo('meera@vcfo.local', NOW)).toBe('failed');
    expect(holds.systemUnclaimHolds).toHaveBeenCalledWith(['h1', 'h2']);
    expect(holds.systemReleaseHolds).not.toHaveBeenCalled();
  });

  it('sends nothing when nothing is left to claim (a second run the same morning)', async () => {
    holds.systemClaimHoldsForDigest.mockResolvedValue([]);
    expect(await sendMorningDigestTo('meera@vcfo.local', NOW)).toBe('empty');
    expect(sendEmail).not.toHaveBeenCalled();
    expect(holds.systemReleaseHolds).not.toHaveBeenCalled();
  });
});
