import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * `clients.createProjectWithClient` (item 2.3): preparing makes a card and creates nothing; applying
 * creates the client and project through the repository with the card origin; the welcome email
 * goes only when the card says so; the email on the card can be corrected.
 */

const createProjectWithClient = vi.fn();
const listEngagements = vi.fn();
const listInternOptions = vi.fn();
const listManagerOptions = vi.fn();
const isEmailRegistered = vi.fn();
const sendWelcomeEmail = vi.fn();
const requestComplianceRegenerate = vi.fn();
const recordAuditEvent = vi.fn();
vi.mock('@/db/repositories/engagements', () => ({
  createProjectWithClient: (...a: unknown[]) => createProjectWithClient(...a),
  listEngagements: (...a: unknown[]) => listEngagements(...a),
}));
vi.mock('@/db/repositories/profiles', () => ({
  listInternOptions: (...a: unknown[]) => listInternOptions(...a),
  listManagerOptions: (...a: unknown[]) => listManagerOptions(...a),
  isEmailRegistered: (...a: unknown[]) => isEmailRegistered(...a),
  listStaffPeople: async () => [],
}));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a) }));
vi.mock('@/lib/email/welcome-email', () => ({ sendWelcomeEmail: (...a: unknown[]) => sendWelcomeEmail(...a), resolvePortalUrl: () => 'https://app.test' }));
vi.mock('@/lib/password/client-temp-password', () => ({ clientTempPassword: async () => 'Test-Client-Temp-1' }));
vi.mock('@/lib/compliance/regenerate-event', () => ({ requestComplianceRegenerate: (...a: unknown[]) => requestComplianceRegenerate(...a) }));

const { createProjectWithClientAction: action, pickPerson } = await import('./create');

const admin: AuthContext = { userId: 'u-admin', email: 'a@x.test', name: 'Asha', role: 'admin' };
const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lena', role: 'intern' };
const actx = (auth: AuthContext) => ({ auth, engagementId: null, conversationId: 'c', runId: 'r', now: new Date('2026-12-01T10:00:00Z'), via: 'ask' as const });
const parse = (raw: Record<string, unknown>) => action.input.parse(raw);

beforeEach(() => {
  vi.clearAllMocks();
  listEngagements.mockResolvedValue([{ companyName: 'Routeware Private Limited', deletedAt: null }]);
  listInternOptions.mockResolvedValue([{ id: 'i-lena', profileId: 'u-lead', name: 'Lena Lead', email: 'l@x.test' }]);
  listManagerOptions.mockResolvedValue([{ id: 'u-mira', name: 'Mira Manager', email: 'm@x.test' }]);
  createProjectWithClient.mockResolvedValue({
    engagement: { id: 'eng-new', slug: 'webpt', companyName: 'WebPT India Private Limited', stage: 'Pre-Incorporation', health: 'on-track', createdAt: '2026-12-01' },
    clientId: 'cl-1',
    clientUserId: 'cu-1',
  });
  sendWelcomeEmail.mockResolvedValue({ ok: true });
  isEmailRegistered.mockResolvedValue(false);
});

describe('clients.createProjectWithClient', () => {
  it('is a T2 action every staff role may propose', () => {
    expect(action.tier).toBe('T2');
    expect(action.roles).toEqual(expect.arrayContaining(['super_admin', 'admin', 'manager', 'intern']));
    expect(action.roles).not.toContain('client');
  });

  it('prepares a card with the email as its value, no client tied, and creates nothing', async () => {
    const draft = await action.preview(actx(admin), parse({ companyName: 'WebPT India Private Limited', lead: 'Lena', manager: 'mira', value: 'Ops@WebPT.com' }));
    expect(draft).toMatchObject({ tier: 'T2', engagementId: null, title: 'New client WebPT India Private Limited' });
    expect(draft!.rows).toHaveLength(1);
    expect(draft!.rows[0]).toMatchObject({ action: 'clients.createProjectWithClient', newValue: 'ops@webpt.com' });
    expect(draft!.rows[0]!.heldReason).toBeUndefined();
    expect(draft!.rows[0]!.displayNew).toContain('no welcome email');
    expect(draft!.rows[0]!.target).toMatchObject({ companyName: 'WebPT India Private Limited', sendWelcomeEmail: false });
    expect(createProjectWithClient).not.toHaveBeenCalled();
  });

  it('holds the card for a company that is already a client, or with no lead named', async () => {
    const dup = await action.preview(actx(admin), parse({ companyName: 'Routeware Private Limited', lead: 'Lena', manager: 'Mira', value: 'a@b.co' }));
    expect(dup!.rows[0]!.heldReason).toMatch(/already a client/);
    const noLead = await action.preview(actx(admin), parse({ companyName: 'New Co', manager: 'Mira', value: 'a@b.co' }));
    expect(noLead!.rows[0]!.heldReason).toBe('Name the project lead.');
  });

  it('applies by creating the client and project with the card origin, and sends no welcome email by default', async () => {
    const out = await action.execute(actx(admin), parse({ companyName: 'WebPT India Private Limited', lead: 'Lena', manager: 'Mira', value: 'ops@webpt.com' }));
    expect(out).toMatchObject({ ok: true, href: '/app/admin/projects/webpt' });
    const [ctx, input, opts] = createProjectWithClient.mock.calls[0]!;
    expect(ctx).toBe(admin);
    expect(opts).toEqual({ origin: 'ask_card' });
    expect(input).toMatchObject({ companyName: 'WebPT India Private Limited', clientEmail: 'ops@webpt.com', internIds: ['i-lena'], managerId: 'u-mira', companyType: 'foreign', ownershipType: 'subsidiary' });
    // The shared client temporary password (Secrets Manager), changed at first sign-in.
    expect(input.clientPassword).toBe('Test-Client-Temp-1');
    expect(sendWelcomeEmail).not.toHaveBeenCalled();
    expect(requestComplianceRegenerate).toHaveBeenCalledTimes(1);
    expect(recordAuditEvent.mock.calls[0]![1]).toMatchObject({ action: 'engagement.create', metadata: { via: 'ask', welcomeEmailRequested: false } });
  });

  it('sends the welcome email only when the card says so', async () => {
    await action.execute(actx(admin), parse({ companyName: 'WebPT', lead: 'Lena', manager: 'Mira', sendWelcomeEmail: true, value: 'ops@webpt.com' }));
    expect(sendWelcomeEmail).toHaveBeenCalledTimes(1);
    expect(sendWelcomeEmail.mock.calls[0]![0]).toMatchObject({ clientEmail: 'ops@webpt.com', clientPassword: createProjectWithClient.mock.calls[0]![1].clientPassword });
  });

  it('lets a project lead create one from a card, leading it under their own manager', async () => {
    const draft = await action.preview(actx(lead), parse({ companyName: 'WebPT', value: 'ops@webpt.com' }));
    expect(draft!.rows[0]!.heldReason).toBeUndefined();
    expect(listInternOptions).not.toHaveBeenCalled();
    await action.execute(actx(lead), parse({ companyName: 'WebPT', value: 'ops@webpt.com' }));
    const [, input, opts] = createProjectWithClient.mock.calls[0]!;
    expect(opts).toEqual({ origin: 'ask_card' });
    expect(input.internIds).toBeUndefined();
    expect(input.managerId).toBeUndefined();
  });

  it('checks a corrected email on the card, and refuses one that is not an email', async () => {
    const corrected = await action.recheck!(actx(admin), parse({ companyName: 'WebPT', lead: 'Lena', manager: 'Mira', value: 'Finance@WebPT.com ' }), {});
    expect(corrected.value).toBe('finance@webpt.com');
    expect(action.input.safeParse({ companyName: 'WebPT', value: 'not an email' }).success).toBe(false);
  });

  it('turns a taken email into a line the person can act on', async () => {
    createProjectWithClient.mockRejectedValueOnce(new Error('email_already_registered'));
    expect(await action.execute(actx(admin), parse({ companyName: 'WebPT', lead: 'Lena', manager: 'Mira', value: 'ops@webpt.com' }))).toEqual({
      ok: false,
      error: 'That email already has an account. Change the email on the card.',
    });
  });

  it('holds the card before Save when the client email already has an account', async () => {
    isEmailRegistered.mockResolvedValue(true);
    const draft = await action.preview(actx(admin), parse({ companyName: 'Acumatica India Private Limited', lead: 'Lena', manager: 'mira', value: 'taken@x.test' }));
    expect(draft!.rows[0]!.heldReason).toContain('taken@x.test already has an account');
    expect(createProjectWithClient).not.toHaveBeenCalled();
  });

  it('matches a person once by id, email or name', () => {
    const people = [
      { id: 'a', name: 'Lena Lead', email: 'lena@x.test' },
      { id: 'b', name: 'Lena Other', email: 'lo@x.test' },
    ];
    expect(pickPerson(people, 'LENA@x.test')?.id).toBe('a');
    expect(pickPerson(people, 'Lena')).toBeNull();
    expect(pickPerson(people, 'lena other')?.id).toBe('b');
    expect(pickPerson(people, undefined)).toBeNull();
  });
});
