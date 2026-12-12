// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * APPROVALS FLOW against a real Postgres (owner answers Q5, Q6, Q12): leave routing through the
 * real engagement scope, reminder audiences and their idempotent claim, and an approve-from-email
 * link used once. It makes its own throwaway people and one engagement, and deletes them after.
 *
 *   APPROVALS_DB_URL=postgresql://…/vcfo npx vitest run src/db/repositories/approval-flow.db.test.ts
 *
 * Skipped when APPROVALS_DB_URL is unset, so `npm run test` never needs a database. Every email
 * and WhatsApp send is replaced by a recorder, so nothing leaves the machine.
 */
const URL = process.env.APPROVALS_DB_URL;

const sent: Array<{ to: unknown; subject: string; html: string; purpose?: string }> = [];
vi.mock('@/lib/email/send-email', async (orig) => ({
  ...(await orig<typeof import('@/lib/email/send-email')>()),
  sendEmail: vi.fn(async (input: { to: unknown; subject: string; html: string; purpose?: string }) => {
    sent.push(input);
    return { ok: true };
  }),
}));
vi.mock('@/lib/notify/send-whatsapp', async (orig) => ({
  ...(await orig<typeof import('@/lib/notify/send-whatsapp')>()),
  sendWhatsAppTemplate: vi.fn(async () => ({ ok: false, skipped: true })),
  queueWhatsAppSend: vi.fn(async () => undefined),
  queueWhatsAppSends: vi.fn(async () => undefined),
}));

describe.skipIf(!URL)('approvals flow (real database)', () => {
  type Ctx = import('@/auth/guards').AuthContext;
  const tag = `apf${Date.now().toString(36)}`;
  const ids = { leaver: '', delegate: '', admin: '', engagement: '' };
  let delegateCtx: Ctx;
  let leaverCtx: Ctx;
  let adminCtx: Ctx;
  let m: {
    db: typeof import('@/db/client').db;
    schema: typeof import('@/db/schema');
    orm: typeof import('drizzle-orm');
    leave: typeof import('@/db/repositories/staff-leave');
    flow: typeof import('@/db/repositories/approval-flow');
    read: typeof import('@/db/repositories/engagements/read');
  };
  const since = new Date(Date.now() - 50 * 3_600_000).toISOString();
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'approvals-db-test-secret';
    const [{ db }, schema, orm, leave, flow, read] = await Promise.all([
      import('@/db/client'),
      import('@/db/schema'),
      import('drizzle-orm'),
      import('@/db/repositories/staff-leave'),
      import('@/db/repositories/approval-flow'),
      import('@/db/repositories/engagements/read'),
    ]);
    m = { db, schema, orm, leave, flow, read };
    const { profiles, engagements } = schema;
    const person = (who: string, role: 'manager' | 'admin') => ({
      email: `${tag}-${who}@example.test`,
      name: `Test ${who}`,
      role,
      status: 'active',
    });
    const [admin] = await db.insert(profiles).values(person('admin', 'admin')).returning();
    const [leaver] = await db
      .insert(profiles)
      .values({ ...person('leaver', 'manager'), reportsToAdminId: admin!.id })
      .returning();
    const [delegate] = await db.insert(profiles).values(person('delegate', 'manager')).returning();
    ids.admin = admin!.id;
    ids.leaver = leaver!.id;
    ids.delegate = delegate!.id;
    const [eng] = await db
      .insert(engagements)
      .values({
        slug: `${tag}-co`,
        companyName: `${tag} Private Limited`,
        clientId: `${tag}-client`,
        managerId: leaver!.id,
        adminId: admin!.id,
        stage: 'Pre-Incorporation',
        // Client Details (pre-1) is done, so the step's own gate lets a decision through.
        checklistState: { 'pre-1': { status: 'not-applicable' }, 'pre-2': { reviewStatus: 'reviewing', clientSubmittedAt: since } },
      })
      .returning();
    ids.engagement = eng!.id;
    const ctx = (id: string, role: Ctx['role'], who: string): Ctx => ({ userId: id, email: `${tag}-${who}@example.test`, name: `Test ${who}`, role });
    leaverCtx = ctx(leaver!.id, 'manager', 'leaver');
    delegateCtx = ctx(delegate!.id, 'manager', 'delegate');
    adminCtx = ctx(admin!.id, 'admin', 'admin');
  }, 60_000);

  afterAll(async () => {
    if (!m) return;
    const { db, schema, orm } = m;
    const { eq, inArray, like } = orm;
    const people = [ids.leaver, ids.delegate, ids.admin].filter(Boolean);
    await db.delete(schema.approvalLinkUses).where(eq(schema.approvalLinkUses.engagementId, ids.engagement)).catch(() => undefined);
    if (people.length) {
      await db.delete(schema.notifications).where(inArray(schema.notifications.userId, people)).catch(() => undefined);
      await db.delete(schema.auditEvents).where(inArray(schema.auditEvents.actorUserId, people)).catch(() => undefined);
    }
    if (ids.engagement) await db.delete(schema.engagements).where(eq(schema.engagements.id, ids.engagement));
    await db.delete(schema.staffLeave).where(inArray(schema.staffLeave.profileId, people)).catch(() => undefined);
    await db.delete(schema.profiles).where(like(schema.profiles.email, `${tag}-%`));
  }, 60_000);

  it('Q6: the delegate reads the engagement only while the leave is on', async () => {
    expect(await m.read.getEngagementById(delegateCtx, ids.engagement)).toBeFalsy();
    expect(await m.read.getEngagementById(leaverCtx, ids.engagement)).toBeTruthy();

    // A manager cannot name an admin, and cannot set leave for someone else.
    await expect(
      m.leave.setLeave(leaverCtx, { delegateId: ids.admin, startsOn: today(), endsOn: today() }),
    ).rejects.toThrow(/same role/);
    await expect(
      m.leave.setLeave(delegateCtx, { profileId: ids.leaver, delegateId: ids.delegate, startsOn: today(), endsOn: today() }),
    ).rejects.toThrow(/Only an admin/);

    // An admin sets it for the leaver.
    const saved = await m.leave.setLeave(adminCtx, { profileId: ids.leaver, delegateId: ids.delegate, startsOn: today(), endsOn: today() });
    expect(saved.leave.active).toBe(true);
    expect((await m.leave.getLeave(leaverCtx))?.delegateId).toBe(ids.delegate);
    expect(await m.read.getEngagementById(delegateCtx, ids.engagement)).toBeTruthy();
    // The leaver keeps their own access.
    expect(await m.read.getEngagementById(leaverCtx, ids.engagement)).toBeTruthy();
    const target = await m.leave.systemLeaveNoticeTarget(saved.leave.id);
    expect(target?.delegate.profileId).toBe(ids.delegate);
  });

  it('Q5: the reminder goes to the delegate and the escalation to the admin above', async () => {
    const remind = await m.flow.systemReminderAudience(ids.engagement);
    expect(remind.bell.map((p) => p.profileId)).toEqual([ids.delegate]);
    const escalate = await m.flow.systemEscalationAudience(ids.engagement);
    expect(escalate.bell.map((p) => p.profileId)).toEqual([ids.admin]);
  });

  it('Q5: plans both rounds for a 50-hour wait, sends each once, and never again', async () => {
    const { planApprovalReminders, deliverApprovalReminders, sendReminderEmail } = await import('@/lib/approvals/reminder-run');
    const mine = (await planApprovalReminders(new Date())).filter((p) => p.engagementDbId === ids.engagement);
    expect(mine.map((p) => `${p.stepId}:${p.kind}`).sort()).toEqual(['pre-2:escalate', 'pre-2:remind']);

    const emails = await deliverApprovalReminders(mine);
    expect(emails.map((e) => `${e.profileId}:${e.kind}`).sort()).toEqual([`${ids.admin}:escalate`, `${ids.delegate}:remind`].sort());
    sent.length = 0;
    for (const e of emails) expect(await sendReminderEmail(e)).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent.every((s) => s.html.includes('/approval-link?t='))).toBe(true);

    // A second run (or a second worker with the same plan) sends nothing.
    expect(await deliverApprovalReminders(mine)).toEqual([]);
    expect((await planApprovalReminders(new Date())).filter((p) => p.engagementDbId === ids.engagement)).toEqual([]);
  });

  it('Q12: a send-back link works once, then refuses', async () => {
    const { signApprovalLink } = await import('@/lib/approvals/action-token');
    const { actOnApprovalLink, viewApprovalLink } = await import('@/lib/approvals/approval-link-act');
    const token = signApprovalLink({ approverId: ids.delegate, engagementDbId: ids.engagement, stepId: 'pre-2', action: 'reject', since });

    const view = await viewApprovalLink(token);
    expect(view.ok).toBe(true);
    // Viewing changed nothing.
    expect((await m.flow.systemStepsWaitingSince(ids.engagement, ['pre-2'])).get('pre-2')).toBe(since);

    expect(await actOnApprovalLink(token, '')).toEqual({ ok: false, reason: 'reason_required' });
    const done = await actOnApprovalLink(token, 'Please attach the board resolution.');
    expect(done).toMatchObject({ ok: true, action: 'reject' });
    expect(await m.flow.systemStepsWaitingSince(ids.engagement, ['pre-2'])).toEqual(new Map());

    expect(await actOnApprovalLink(token, 'again')).toMatchObject({ ok: false });
    const audit = await m.db
      .select({ action: m.schema.auditEvents.action, result: m.schema.auditEvents.result })
      .from(m.schema.auditEvents)
      .where(m.orm.eq(m.schema.auditEvents.actorUserId, ids.delegate));
    expect(audit.some((a) => a.action === 'checklist.review_email_link' && a.result === 'ok')).toBe(true);
  });

  it('Q12: a link for another approver round is refused as moved', async () => {
    const { signApprovalLink } = await import('@/lib/approvals/action-token');
    const { actOnApprovalLink } = await import('@/lib/approvals/approval-link-act');
    const token = signApprovalLink({ approverId: ids.delegate, engagementDbId: ids.engagement, stepId: 'pre-2', action: 'accept', since });
    expect(await actOnApprovalLink(token, null)).toEqual({ ok: false, reason: 'moved' });
  });

  it('Q6: cancelling the leave returns routing at once', async () => {
    expect(await m.leave.cancelLeave(leaverCtx)).toBe(true);
    expect(await m.read.getEngagementById(delegateCtx, ids.engagement)).toBeFalsy();
    const remind = await m.flow.systemReminderAudience(ids.engagement);
    expect(remind.bell.map((p) => p.profileId)).toEqual([ids.leaver]);
  });
});
