import { describe, expect, it } from 'vitest';

import { generateComplianceInstances, type GenerateInstancesInput } from '@/lib/compliance/generate-instances';
import { questionnaireExclusion } from '@/lib/compliance/questionnaire-applicability';

/**
 * EXISTING ENGAGEMENTS ARE UNCHANGED (client onboarding M2).
 *
 * The snapshot beside this file was written by the generator as it stood before the compliance
 * profile, the opt-in catalogue additions and the new due-rule kinds were added. A project with no
 * profile rows must still get exactly those periods: the same obligations, labels, periods and due
 * dates. The status is left out on purpose, because it depends on the day the test runs.
 *
 * If this test fails, an existing client's calendar would change. Do not update the snapshot unless
 * that change is intended and the owner has agreed to it.
 */

const asOfDate = new Date(2026, 11, 9);

/** One line per period, so the snapshot stays short and a difference is easy to read. */
function lines(input: GenerateInstancesInput): string[] {
  return generateComplianceInstances(input).map((i) =>
    [i.id, i.obligationId, i.periodLabel ?? '', i.dueDate, i.periodStart ?? '', i.periodEnd ?? '', i.fyLabel ?? '', i.frequency, i.filing].join(' | '),
  );
}

const FIXTURES: Record<string, GenerateInstancesInput> = {
  'company, every registration dated, 12-month look-back': {
    engagementId: 'e-company',
    entityLegalForm: 'company',
    ownerId: 'owner',
    asOfDate,
    triggers: {
      incorporationDate: '2021-08-17',
      gstRegistrationDate: '2021-10-01',
      tanRegistrationDate: '2021-09-01',
      pfRegistrationDate: '2022-01-01',
      esiRegistrationDate: '2022-02-01',
      ptRegistrationDate: '2022-03-01',
    },
  },
  'company with a track-from month and registrations assumed': {
    engagementId: 'e-acme',
    entityLegalForm: 'company',
    ownerId: 'owner',
    asOfDate,
    assumeRegistered: true,
    trackFrom: '2026-04-01',
    triggers: { incorporationDate: '2021-08-17', gstRegistrationDate: '2021-10-01', pfRegistrationDate: '2022-01-01' },
  },
  'new company incorporated this year, registrations assumed': {
    engagementId: 'e-new',
    entityLegalForm: 'company',
    ownerId: 'owner',
    asOfDate,
    assumeRegistered: true,
    triggers: { incorporationDate: '2026-11-15' },
  },
  'LLP with an AGM date': {
    engagementId: 'e-llp',
    entityLegalForm: 'llp',
    ownerId: 'owner',
    asOfDate,
    assumeRegistered: true,
    triggers: { incorporationDate: '2024-06-10', agmDate: '2025-09-20', gstRegistrationDate: '2024-07-01' },
  },
  'partnership whose questionnaire rules out TDS and advance tax': {
    engagementId: 'e-firm',
    entityLegalForm: 'partnership',
    ownerId: 'owner',
    asOfDate,
    assumeRegistered: true,
    exclude: questionnaireExclusion({ 'TAX-01': false, 'TAX-04': false }),
    triggers: { incorporationDate: '2023-04-01' },
  },
};

describe('generateComplianceInstances for a project with no compliance profile', () => {
  for (const [name, input] of Object.entries(FIXTURES)) {
    it(`is unchanged: ${name}`, () => {
      expect(lines(input)).toMatchSnapshot();
    });
  }
});
