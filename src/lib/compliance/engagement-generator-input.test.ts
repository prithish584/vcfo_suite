import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Engagement } from '@/data/engagements';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { computeAllFilings } from '@/lib/compliance/compliance-store';
import { engagementGeneratorInput, engagementTriggers } from '@/lib/compliance/engagement-generator-input';
import { generateComplianceInstances } from '@/lib/compliance/generate-instances';

const asOfDate = new Date(2026, 11, 9);

describe('engagementGeneratorInput', () => {
  it('passes the track-from month and the questionnaire exclusions to the generator', () => {
    const input = engagementGeneratorInput({
      engagement: {
        id: 'eng-1',
        entityLegalForm: 'company',
        incorporationDate: '2021-08-17',
        complianceStartOn: '2026-04-01',
        complianceQuestionnaire: null,
      },
      checklistState: {},
      ownerId: 'owner-1',
      asOfDate,
    });
    expect(input).toMatchObject({
      engagementId: 'eng-1',
      entityLegalForm: 'company',
      ownerId: 'owner-1',
      asOfDate,
      assumeRegistered: true,
      trackFrom: '2026-04-01',
      triggers: { incorporationDate: '2021-08-17' },
    });
    expect(typeof input?.exclude).toBe('function');
  });

  it('passes the compliance profile, so both generators honour it', () => {
    const profile = [{ obligationId: 'stpi-softex', mode: 'include' as const }];
    const input = engagementGeneratorInput({
      engagement: { id: 'eng-1', incorporationDate: '2021-08-17', complianceStartOn: '2026-04-01', obligationProfile: profile },
      checklistState: {},
      ownerId: 'owner-1',
      asOfDate,
    });
    expect(input?.profile).toEqual(profile);
    expect(generateComplianceInstances(input!).some((i) => i.obligationId === 'stpi-softex')).toBe(true);
    // Without a profile the opt-in Softex form is not generated.
    const bare = engagementGeneratorInput({ engagement: { id: 'eng-1', incorporationDate: '2021-08-17' }, checklistState: {}, ownerId: 'o', asOfDate });
    expect(bare?.profile).toBeNull();
    expect(generateComplianceInstances(bare!).some((i) => i.obligationId === 'stpi-softex')).toBe(false);
  });

  it('keeps the look-back when the project has no track-from month', () => {
    const input = engagementGeneratorInput({
      engagement: { id: 'eng-1', incorporationDate: '2021-08-17' },
      checklistState: null,
      ownerId: 'owner-1',
    });
    expect(input?.trackFrom).toBeNull();
    expect(input?.entityLegalForm).toBe('company');
    expect(input).not.toHaveProperty('asOfDate');
  });

  it('returns null when there is no date to build a calendar from', () => {
    expect(
      engagementGeneratorInput({ engagement: { id: 'eng-1', complianceStartOn: '2026-04-01' }, checklistState: {}, ownerId: 'o' }),
    ).toBeNull();
  });

  it('reads the checklist first, then the stored triggers, then the engagement, then the expected COI date', () => {
    const checklistState = { 'pre-12': { responses: { dateOfIncorporation: '2021-08-17' } }, 'reg-4': { responses: { gstRegistrationDate: '2021-10-01' } } };
    expect(
      engagementTriggers({ engagement: { id: 'e', incorporationDate: '2020-01-01' }, checklistState }),
    ).toMatchObject({ incorporationDate: '2021-08-17', gstRegistrationDate: '2021-10-01' });
    expect(
      engagementTriggers({ engagement: { id: 'e', incorporationDate: '2020-01-01' }, checklistState: {}, storedTriggers: { incorporationDate: '2019-05-05', agmDate: '2025-09-20' } }),
    ).toMatchObject({ incorporationDate: '2019-05-05', agmDate: '2025-09-20' });
    expect(engagementTriggers({ engagement: { id: 'e', incorporationDate: '2020-01-01', expectedCoiOn: '2027-01-15' }, checklistState: {} }).incorporationDate).toBe('2020-01-01');
    expect(engagementTriggers({ engagement: { id: 'e', expectedCoiOn: '2027-01-15' }, checklistState: {} }).incorporationDate).toBe('2027-01-15');
  });
});

describe('the browser copy (computeAllFilings)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const acme = {
    id: 'e-acme',
    clientId: 'c-acme',
    companyName: 'Nimbus Softworks India Private Limited',
    companyType: 'domestic',
    entityLegalForm: 'company',
    incorporationDate: '2021-08-17',
    complianceStartOn: '2026-04-01',
    internId: 'lead-1',
    adminId: 'admin-1',
    createdAt: '2026-12-09',
    stage: 'Operational Readiness',
    health: 'on-track',
  } as Engagement;
  const checklist: Record<string, Record<string, ChecklistItemStateSlice>> = {
    'e-acme': { 'reg-4': { status: 'completed', responses: { gstRegistrationDate: '2021-10-01' } } },
  };

  it('builds the same calendar as the server input, from the track-from month', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(asOfDate);

    const browser = computeAllFilings([acme], checklist);
    const server = generateComplianceInstances(
      engagementGeneratorInput({ engagement: acme, checklistState: checklist['e-acme'], ownerId: acme.internId, asOfDate })!,
    );
    expect(browser.map((f) => f.id).sort()).toEqual(server.map((i) => i.id).sort());
    expect(browser.some((f) => f.filing === 'GSTR-3B Filing' && f.periodLabel === 'Apr 2026')).toBe(true);
    expect(browser.some((f) => f.periodLabel === 'Mar 2026')).toBe(false);
    expect(browser.every((f) => f.nextDue >= '2026-05-01')).toBe(true);
  });

  it('shows nothing for a project with no incorporation or expected COI date, as the job does', () => {
    const bare = { ...acme, id: 'e-bare', incorporationDate: null, complianceStartOn: null } as Engagement;
    expect(computeAllFilings([bare], {})).toEqual([]);
  });
});
