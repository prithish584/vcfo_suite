import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/db/client', () => ({ db: {} }));
const repo = vi.hoisted(() => ({
  systemClaimReminder: vi.fn(),
  systemReminderAudience: vi.fn(),
  systemEscalationAudience: vi.fn(),
  systemSetReminderReach: vi.fn(),
}));
const bells = vi.hoisted(() => ({ createNotificationsForUsers: vi.fn() }));
vi.mock('@/db/repositories/approval-flow', () => repo);
vi.mock('@/db/repositories/notifications', () => bells);

import { approvalsPath, deliverApprovalReminders, reminderEmailFor, type PlannedReminder, type ReminderEmailPlan } from './reminder-run';

const quiet = { quietHours: false, quietStart: '21:00', quietEnd: '08:00', tz: 'Asia/Kolkata' };
const person = (id: string, role = 'manager') => ({ profileId: id, email: `${id}@example.test`, name: `Person ${id}`, role, quiet });
const plan = (over: Partial<PlannedReminder> = {}): PlannedReminder => ({
  engagementDbId: 'e-1',
  stepId: 'post-4',
  itemId: 'post-4',
  since: '2026-12-10T00:00:00.000Z',
  kind: 'remind',
  hours: 26,
  appId: 'e-1',
  slug: 'acme',
  companyName: 'Acme Private Limited',
  title: 'Lead request: Bank account',
  review: true,
  ...over,
});

describe('approval reminders run (Q5)', () => {
  beforeEach(() => {
    process.env.AUTH_SECRET = 'test-secret';
    vi.clearAllMocks();
    repo.systemClaimReminder.mockResolvedValue(true);
    repo.systemReminderAudience.mockResolvedValue({ bell: [{ profileId: 'm-1', role: 'manager' }], email: [person('m-1')] });
    repo.systemEscalationAudience.mockResolvedValue({ bell: [{ profileId: 'a-1', role: 'admin' }], email: [person('a-1', 'admin')] });
  });

  it('sends nothing for a round another run already claimed', async () => {
    repo.systemClaimReminder.mockResolvedValue(false);
    expect(await deliverApprovalReminders([plan()])).toEqual([]);
    expect(bells.createNotificationsForUsers).not.toHaveBeenCalled();
  });

  it('bells each recipient and groups one email per person and kind', async () => {
    const emails = await deliverApprovalReminders([plan(), plan({ stepId: 'post-5', itemId: 'post-5' }), plan({ kind: 'escalate', hours: 50 })]);
    expect(emails.map((e) => `${e.profileId}:${e.kind}:${e.lines.length}`)).toEqual(['m-1:remind:2', 'a-1:escalate:1']);
    expect(bells.createNotificationsForUsers).toHaveBeenCalledTimes(3);
    const [first] = bells.createNotificationsForUsers.mock.calls[0]![0];
    expect(first).toMatchObject({ userId: 'm-1', title: 'Approval waiting 26 hours', body: 'Lead request: Bank account for Acme Private Limited' });
    expect(repo.systemSetReminderReach).toHaveBeenCalledWith(expect.objectContaining({ kind: 'remind' }), 1);
  });

  it('puts signed Approve and Send back buttons on review steps only', () => {
    const p: ReminderEmailPlan = { ...person('m-1'), kind: 'remind', lines: [plan(), plan({ stepId: 'post-6:send', itemId: 'post-6', review: false, title: 'Send to client: PAN' })] };
    const mail = reminderEmailFor(p);
    expect(mail.subject).toBe('Reminder: 2 approvals are waiting for you');
    expect(mail.html.match(/\/approval-link\?t=/g)).toHaveLength(2);
    expect(mail.text).toContain('Approve: ');
    expect(mail.text).toContain('Send back: ');
    expect(mail.html).toContain('/app/manager/approvals');
  });

  it('words the escalation and points admins at their own approvals page', () => {
    const mail = reminderEmailFor({ ...person('a-1', 'admin'), kind: 'escalate', lines: [plan({ kind: 'escalate', hours: 50 })] });
    expect(mail.subject).toBe('Overdue approval: Lead request: Bank account for Acme Private Limited');
    expect(mail.text).toContain('Waiting 2 days');
    expect(approvalsPath('admin')).toBe('/app/admin/approvals');
    expect(approvalsPath('super_admin')).toBe('/app/admin/approvals');
  });
});
