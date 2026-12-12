import { beforeEach, describe, expect, it, vi } from 'vitest';

/** BUG-13: the in-process staff alert sends one email per recipient outside their quiet hours. */

const person = (id: string, quietHours = false) => ({
  profileId: id,
  email: `${id}@sbc.in`,
  name: 'Mira Manager',
  role: 'manager',
  quiet: { quietHours, quietStart: '00:00', quietEnd: '23:59', tz: 'Asia/Kolkata' },
});
vi.mock('@/db/repositories/staff-alerts', () => ({
  systemApprovalAlertRecipients: vi.fn(async () => ({ companyName: 'Acme', recipients: [person('m1'), person('m2', true)] })),
  systemEscalationAlertRecipients: vi.fn(async () => null),
}));
vi.mock('@/lib/notify/prefs-gate', () => ({
  quietHoursEnd: (prefs: { quietHours?: boolean }) => (prefs.quietHours ? new Date() : null),
}));
const sendEmail = vi.fn(async (_input: { to: string; subject: string; html?: string; text?: string }) => ({ ok: true }));
vi.mock('@/lib/email/send-email', () => ({ sendEmail: (input: { to: string; subject: string }) => sendEmail(input) }));
// Q12: the steps that still wait, for this person's own Approve and Send back buttons.
const waiting = vi.fn(async (_id: string, _steps: string[]) => new Map<string, string>());
vi.mock('@/db/repositories/approval-flow', () => ({ systemStepsWaitingSince: (id: string, steps: string[]) => waiting(id, steps) }));

const { alertHref, sendStaffAlertNow } = await import('@/lib/notify/staff-alerts-send');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('sendStaffAlertNow', () => {
  it('emails each recipient outside quiet hours', async () => {
    const sent = await sendStaffAlertNow({ kind: 'approval', engagementDbId: 'db-1', stepIds: ['reg-1'] });
    expect(sent).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0]?.[0]).toMatchObject({ to: 'm1@sbc.in' });
    expect(sendEmail.mock.calls[0]?.[0].subject).toContain('Acme');
  });

  it('sends nothing when there is no plan', async () => {
    const sent = await sendStaffAlertNow({ kind: 'escalation', engagementDbId: 'db-1', escalationId: 'x', assignedTo: null, reason: 'Stuck' });
    expect(sent).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('adds signed Approve and Send back buttons for a step that still waits (Q12)', async () => {
    process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'test-secret';
    waiting.mockResolvedValueOnce(new Map([['reg-1', '2026-12-10T00:00:00.000Z']]));
    await sendStaffAlertNow({ kind: 'approval', engagementDbId: 'db-1', stepIds: ['reg-1'] });
    const mail = sendEmail.mock.calls[0]?.[0];
    expect(mail?.html?.match(/\/approval-link\?t=/g)).toHaveLength(2);
    expect(mail?.text).toContain('Approve: ');
    expect(mail?.text).toContain('Send back: ');
  });

  it('leaves the buttons out when the step moved on', async () => {
    await sendStaffAlertNow({ kind: 'approval', engagementDbId: 'db-1', stepIds: ['reg-1'] });
    expect(sendEmail.mock.calls[0]?.[0].html).not.toContain('/approval-link');
  });

  it('links by role', () => {
    expect(alertHref('approval', 'manager')).toBe('/app/manager/approvals');
    expect(alertHref('escalation', 'super_admin')).toBe('/app/super/risks');
    expect(alertHref('escalation', 'admin')).toBe('/app/admin/dashboard');
  });
});
