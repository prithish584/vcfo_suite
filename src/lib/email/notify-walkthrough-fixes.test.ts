import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * BUG-01 and BUG-05 from the end-to-end walkthrough. A manager who sends a project lead's own
 * request back reaches the lead (bell and email, with the reason); the client hears nothing of it.
 * An accept gives the client one bell row, not two. Every bell row carries a structured detail.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/server', async () => {
  const actual = await vi.importActual<typeof import('next/server')>('next/server');
  return { ...actual, after: (fn: () => unknown) => void fn() };
});

const client = { userId: 'client-1', email: 'kiran@acme.in', name: 'Kiran Rao' };
const lead = { userId: 'lead-1', email: 'lead@sbc.in', name: 'Lena Lead' };
const manager = { userId: 'mgr-1', email: 'mgr@sbc.in', name: 'Mira Manager' };
const recipients = {
  dbId: 'db-1',
  appId: 'eng-1',
  slug: 'acme',
  companyName: 'Acme Pvt Ltd',
  client,
  clients: [client],
  lead,
  leads: [lead],
  manager,
  managers: [manager],
  admins: [],
  progressCc: [],
};

type Draft = { userId: string; title: string; body: string; detail?: Record<string, string> };
const createNotificationsForUsers = vi.fn(async (_drafts: Draft[]) => undefined);
vi.mock('@/db/repositories/engagement-recipients', () => ({ resolveEngagementRecipients: vi.fn(async () => recipients) }));
vi.mock('@/db/repositories/notifications', () => ({
  createNotificationsForUsers: (drafts: Draft[]) => createNotificationsForUsers(drafts),
}));
vi.mock('@/db/repositories/outlook-connections', () => ({ sendMailViaOutlook: vi.fn(), getOutlookStatus: vi.fn() }));
vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: vi.fn(async () => ({ ok: true, dbId: 'db-1' })) }));
const sendEmail = vi.fn(async (_input: { to: string; subject: string; text: string }) => ({ ok: true, id: 'm1' }));
vi.mock('@/lib/email/send-email', async () => {
  const shared = await vi.importActual<typeof import('@/lib/email/send-email-shared')>('@/lib/email/send-email-shared');
  return { ...shared, sendEmail: (input: { to: string; subject: string; text: string }) => sendEmail(input) };
});
vi.mock('@/lib/email/record-email-sent', () => ({ recordEmailSent: vi.fn(async () => undefined) }));
vi.mock('@/lib/notify/send-whatsapp', () => ({ queueWhatsAppSends: vi.fn(async () => undefined) }));

const { notifyEngagementEvent } = await import('@/lib/email/notify-engagement-event');

function rows(): Draft[] {
  return createNotificationsForUsers.mock.calls.flatMap((call) => call[0]);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('a lead request sent back by the manager (BUG-01)', () => {
  it('reaches the lead with the reason and never the client', async () => {
    const email = await notifyEngagementEvent({
      engagementId: 'eng-1',
      itemId: 'reg-1',
      event: 'review_rejected',
      note: 'Use the new PAN.',
      actorUserId: 'mgr-1',
      actorRole: 'manager',
      reviewSource: 'lead_manager_request',
    });
    const all = rows();
    expect(all.some((r) => r.userId === 'client-1')).toBe(false);
    const toLead = all.find((r) => r.userId === 'lead-1');
    expect(toLead?.title).toBe('Sent back to you');
    expect(toLead?.body).toContain('Use the new PAN.');
    expect(toLead?.detail).toMatchObject({ reason: 'Use the new PAN.' });
    expect(email.outgoingDraft).toBeUndefined();
    const mails = sendEmail.mock.calls.map((c) => c[0]);
    expect(mails.map((m) => m.to)).toEqual(['lead@sbc.in']);
    expect(mails[0]?.subject).toContain('sent back to you');
    expect(mails[0]?.text).toContain('Use the new PAN.');
  });

  it("still tells the client when the client's own submission is sent back", async () => {
    const email = await notifyEngagementEvent({
      engagementId: 'eng-1',
      itemId: 'reg-1',
      event: 'review_rejected',
      note: 'The PAN copy is blurred.',
      actorUserId: 'mgr-1',
      actorRole: 'manager',
      reviewSource: 'client_submission',
    });
    const toClient = rows().find((r) => r.userId === 'client-1');
    expect(toClient?.title).toBe('Corrections requested');
    expect(toClient?.body).toContain('The PAN copy is blurred.');
    expect(email.outgoingDraft?.to).toEqual(['kiran@acme.in']);
  });
});

describe('an accept (BUG-05)', () => {
  it('adds no client row: the approval request is the one row the client gets', async () => {
    await notifyEngagementEvent({
      engagementId: 'eng-1',
      itemId: 'reg-1',
      event: 'review_accepted',
      actorUserId: 'mgr-1',
      actorRole: 'manager',
    });
    expect(rows().some((r) => r.userId === 'client-1')).toBe(false);
    expect(rows().some((r) => r.userId === 'lead-1')).toBe(true);
  });
});

describe('structured detail', () => {
  it('names the phase and the step on every row', async () => {
    await notifyEngagementEvent({
      engagementId: 'eng-1',
      itemId: 'reg-1',
      event: 'review_accepted',
      actorUserId: 'mgr-1',
      actorRole: 'manager',
    });
    for (const row of rows()) {
      expect(row.detail?.step).toBeTruthy();
      expect(row.detail?.phase).toBeTruthy();
    }
  });
});

describe('a reopen by the manager (BUG-12)', () => {
  it('names the manager as the manager', async () => {
    await notifyEngagementEvent({
      engagementId: 'eng-1',
      itemId: 'pre-4',
      event: 'step_reopened',
      actorUserId: 'mgr-1',
      actorName: 'Mira Manager',
      actorRole: 'manager',
    });
    const bodies = rows().map((r) => r.body);
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) {
      expect(body).toContain('Mira Manager (Manager)');
      expect(body).not.toContain('(Project Lead)');
    }
  });
});
