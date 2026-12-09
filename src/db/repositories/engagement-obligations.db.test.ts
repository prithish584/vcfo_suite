// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * ENGAGEMENT OBLIGATIONS against a real Postgres (client onboarding M2). It proves, through the real
 * repository and the real tables of migration 0081:
 *   - staff who reach the project read its profile; a lead on another project reads nothing;
 *   - only admins and managers write it, and never from a chat read copy;
 *   - rows set by hand are never overwritten by the tracker or the registrations;
 *   - the registrations held write `exclude` and `include` rows for a Compliances start, and remove
 *     them again when the start point changes;
 *   - including a separate TDS return after general returns were filed starts it the day after the
 *     last filed one, so the client gets no second, overdue copy;
 *   - the generator's system reader returns the profile.
 *
 * It creates its own profiles and project and deletes them afterwards. Run it with:
 *
 *   ENGAGEMENT_OBLIGATIONS_DB_URL=postgresql://vcfo:…@localhost:5432/vcfo npx vitest run src/db/repositories/engagement-obligations.db.test.ts
 *
 * Skipped when ENGAGEMENT_OBLIGATIONS_DB_URL is unset, so `npm run test` never needs a database.
 */
const URL = process.env.ENGAGEMENT_OBLIGATIONS_DB_URL;

vi.mock('server-only', () => ({}));

describe.skipIf(!URL)('engagement obligations (real database)', () => {
  type Ctx = import('@/auth/guards').AuthContext;
  type Repo = typeof import('@/db/repositories/engagement-obligations');
  let repo: Repo;
  let dbMod: typeof import('@/db/client');
  let schema: typeof import('@/db/schema');
  let orm: typeof import('drizzle-orm');

  const run = Math.random().toString(36).slice(2, 8);
  let engagementId = '';
  let otherEngagementId = '';
  const profileIds: string[] = [];
  let admin: Ctx;
  let manager: Ctx;
  let lead: Ctx;
  let otherLead: Ctx;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    [dbMod, schema, orm, repo] = await Promise.all([
      import('@/db/client'),
      import('@/db/schema'),
      import('drizzle-orm'),
      import('@/db/repositories/engagement-obligations'),
    ]);
    const { db } = dbMod;
    const people = await db
      .insert(schema.profiles)
      .values([
        { email: `admin+${run}@obligations.test`, role: 'admin', name: 'Test Admin' },
        { email: `manager+${run}@obligations.test`, role: 'manager', name: 'Test Manager' },
        { email: `lead+${run}@obligations.test`, role: 'intern', name: 'Test Lead', internId: `lead-${run}` },
        { email: `other+${run}@obligations.test`, role: 'intern', name: 'Other Lead', internId: `other-${run}` },
      ] as Array<typeof schema.profiles.$inferInsert>)
      .returning({ id: schema.profiles.id, email: schema.profiles.email });
    profileIds.push(...people.map((p) => p.id));
    const id = (prefix: string) => people.find((p) => p.email.startsWith(prefix))!.id;
    admin = { userId: id('admin'), email: 'admin', name: 'Test Admin', role: 'admin' } as Ctx;
    manager = { userId: id('manager'), email: 'manager', name: 'Test Manager', role: 'manager' } as Ctx;
    lead = { userId: id('lead'), email: 'lead', name: 'Test Lead', role: 'intern', internId: `lead-${run}` } as Ctx;
    otherLead = { userId: id('other'), email: 'other', name: 'Other Lead', role: 'intern', internId: `other-${run}` } as Ctx;

    const [eng, other] = await db
      .insert(schema.engagements)
      .values([
        {
          slug: `obligations-test-${run}`,
          companyName: `Obligations Test ${run}`,
          clientId: `client-${run}`,
          internId: `lead-${run}`,
          managerId: manager.userId,
          entityLegalForm: 'company',
          incorporationDate: '2021-08-17',
          complianceStartOn: '2026-04-01',
        },
        {
          slug: `obligations-other-${run}`,
          companyName: `Obligations Other ${run}`,
          clientId: `client-other-${run}`,
          internId: `other-${run}`,
        },
      ] as Array<typeof schema.engagements.$inferInsert>)
      .returning({ id: schema.engagements.id });
    engagementId = eng!.id;
    otherEngagementId = other!.id;
  });

  afterAll(async () => {
    if (!dbMod) return;
    const { db } = dbMod;
    const { inArray } = orm;
    const ids = [engagementId, otherEngagementId].filter(Boolean);
    if (ids.length) {
      await db.delete(schema.complianceInstances).where(inArray(schema.complianceInstances.engagementId, ids));
      await db.delete(schema.engagements).where(inArray(schema.engagements.id, ids));
    }
    if (profileIds.length) await db.delete(schema.profiles).where(inArray(schema.profiles.id, profileIds));
  });

  it('lets the lead read the profile of their own project only, and not change it', async () => {
    const state = await repo.getEngagementObligations(lead, engagementId);
    expect(state).toMatchObject({ engagementId, entityLegalForm: 'company', rows: [], canEdit: false });
    expect(state!.view.find((v) => v.obligationId === 'stpi-softex')).toMatchObject({ optIn: true, effectiveOn: false });
    expect(await repo.getEngagementObligations(otherLead, engagementId)).toBeNull();
    expect(await repo.getEngagementObligations(lead, 'not-a-uuid')).toBeNull();
    await expect(repo.upsertEngagementObligations(lead, engagementId, [{ obligationId: 'stpi-softex', mode: 'include' }], 'profile')).rejects.toThrow('not_permitted');
    await expect(
      repo.upsertEngagementObligations({ ...admin, chat: true } as Ctx, engagementId, [{ obligationId: 'stpi-softex', mode: 'include' }], 'profile'),
    ).rejects.toThrow('not_permitted');
  });

  it('lets the manager include an opt-in obligation with its settings, and rejects an unknown one', async () => {
    const result = await repo.upsertEngagementObligations(
      manager,
      engagementId,
      [{ obligationId: 'pt-monthly', mode: 'include', params: { dueDay: 10, state: 'Telangana' }, note: 'Telangana PT.' }],
      'profile',
    );
    expect(result.written).toBe(1);
    expect(result.state.canEdit).toBe(true);
    expect(result.state.rows).toEqual([
      expect.objectContaining({ obligationId: 'pt-monthly', mode: 'include', source: 'profile', params: { dueDay: 10, state: 'Telangana' }, note: 'Telangana PT.' }),
    ]);
    expect(result.state.view.find((v) => v.obligationId === 'pt-monthly')).toMatchObject({ effectiveOn: true, mode: 'include' });
    await expect(repo.upsertEngagementObligations(manager, engagementId, [{ obligationId: 'made-up', mode: 'include' }], 'profile')).rejects.toThrow(
      'unknown_obligation',
    );
    // A manager who does not own the other project cannot reach it.
    await expect(repo.upsertEngagementObligations(manager, otherEngagementId, [{ obligationId: 'pt-monthly', mode: 'include' }], 'profile')).rejects.toThrow(
      'not_found',
    );
  });

  it('never lets the tracker overwrite a row set by hand', async () => {
    const result = await repo.upsertEngagementObligations(
      admin,
      engagementId,
      [
        { obligationId: 'pt-monthly', mode: 'exclude' },
        { obligationId: 'stpi-mpr', mode: 'include' },
      ],
      'tracker',
    );
    expect(result.keptManual).toEqual(['pt-monthly']);
    const rows = new Map(result.state.rows.map((r) => [r.obligationId, r]));
    expect(rows.get('pt-monthly')).toMatchObject({ mode: 'include', source: 'profile' });
    expect(rows.get('stpi-mpr')).toMatchObject({ mode: 'include', source: 'tracker' });
  });

  it('writes and later removes the rows the registrations held imply, leaving other rows alone', async () => {
    const first = await repo.applyRegistrationsHeldProfile(lead, engagementId, { startPoint: 'compliances', held: ['gst', 'tan', 'pf'] });
    expect(first.changed).toBe(true);
    // pt-monthly (by hand) and stpi-mpr (tracker) keep their rows.
    expect(first.keptManual.sort()).toEqual(['pt-monthly', 'stpi-mpr']);
    let state = (await repo.getEngagementObligations(admin, engagementId))!;
    const by = new Map(state.rows.map((r) => [r.obligationId, r]));
    expect(by.get('labour-esi-return')).toMatchObject({ mode: 'exclude', source: 'registrations' });
    expect(by.get('stpi-softex')).toMatchObject({ mode: 'exclude', source: 'registrations' });
    expect(by.get('pt-monthly')).toMatchObject({ mode: 'include', source: 'profile' });
    expect(by.has('gst-gstr-3b')).toBe(false);

    // Saving the same registrations again changes nothing.
    expect((await repo.applyRegistrationsHeldProfile(lead, engagementId, { startPoint: 'compliances', held: ['gst', 'tan', 'pf'] })).changed).toBe(false);

    // Now the client holds STPI too: Softex flips to include.
    await repo.applyRegistrationsHeldProfile(lead, engagementId, { startPoint: 'compliances', held: ['gst', 'tan', 'pf', 'stpi'] });
    state = (await repo.getEngagementObligations(admin, engagementId))!;
    expect(state.rows.find((r) => r.obligationId === 'stpi-softex')).toMatchObject({ mode: 'include', source: 'registrations' });

    // A Registrations start removes every row the registrations wrote, and only those.
    const back = await repo.applyRegistrationsHeldProfile(lead, engagementId, { startPoint: 'registrations', held: [] });
    expect(back.removed).toBeGreaterThan(0);
    state = (await repo.getEngagementObligations(admin, engagementId))!;
    expect(state.rows.map((r) => r.source).sort()).toEqual(['profile', 'tracker']);

    await expect(repo.applyRegistrationsHeldProfile(otherLead, engagementId, { startPoint: 'compliances', held: [] })).rejects.toThrow('not_found');
  });

  it('starts a separate TDS return the day after the last filed general return', async () => {
    const { db } = dbMod;
    const { systemEnsureObligationsSeeded } = await import('@/db/repositories/compliance');
    await systemEnsureObligationsSeeded();
    await db.insert(schema.complianceInstances).values({
      engagementId,
      obligationId: 'it-tds-return-q2',
      dueDate: '2026-10-31',
      periodLabel: 'TDS Return Filing Q2 2026',
      status: 'filed',
    } as typeof schema.complianceInstances.$inferInsert);

    const result = await repo.upsertEngagementObligations(manager, engagementId, [{ obligationId: 'it-tds-26q', mode: 'include' }], 'profile');
    expect(result.state.rows.find((r) => r.obligationId === 'it-tds-26q')?.params).toEqual({ from: '2026-11-01' });
    // A date given by hand is kept.
    const given = await repo.upsertEngagementObligations(manager, engagementId, [{ obligationId: 'it-tds-24q', mode: 'include', params: { from: '2027-01-01' } }], 'profile');
    expect(given.state.rows.find((r) => r.obligationId === 'it-tds-24q')?.params).toEqual({ from: '2027-01-01' });
  });

  it('resets rows to the default and gives the generator the profile', async () => {
    const reset = await repo.removeEngagementObligations(admin, engagementId, ['it-tds-24q']);
    expect(reset.removed).toBe(1);
    const profiles = await repo.systemObligationProfiles([engagementId, 'not-a-uuid']);
    const mine = profiles.get(engagementId) ?? [];
    expect(mine.map((r) => r.obligationId).sort()).toEqual(['it-tds-26q', 'pt-monthly', 'stpi-mpr']);
    expect(mine.find((r) => r.obligationId === 'pt-monthly')).toEqual({ obligationId: 'pt-monthly', mode: 'include', params: { dueDay: 10, state: 'Telangana' } });
    expect((await repo.systemObligationProfiles(['not-a-uuid'])).size).toBe(0);
  });
});
