import { describe, expect, it } from 'vitest';
import { checklist } from '@/data/checklist';
import {
  PRE11_RESUBMITTED_BEFORE_OBSERVATION,
  validatePre11Responses,
} from '@/lib/checklist/checklist-pre11-validation';
import { formatResponseSummary } from '@/lib/checklist/checklist-responses';
import { runStepValidation } from '@/lib/checklist/checklist-step-validation';

describe('validatePre11Responses', () => {
  it('accepts an empty step, because MCA may approve the form the first time', () => {
    expect(validatePre11Responses({})).toEqual({ ok: true, errors: {}, warnings: {} });
  });

  it('passes the shared step validator with no answers', () => {
    const result = runStepValidation({ itemId: 'pre-11', responses: {} });
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual({});
  });

  it('accepts a complete resubmission', () => {
    const { ok, errors, warnings } = validatePre11Responses({
      rocObservationReceivedOn: '2026-12-02',
      mcaRemarksSummary: 'Query on registered office proof.',
      clientInformationRequested: 'Updated utility bill.',
      clarificationLetterUrl: 'eng/pre-11/clarification.pdf',
      mcaResubmittedOn: '2026-12-05',
      resubmissionNotes: 'Resubmitted with updated utility bill.',
    });
    expect(ok).toBe(true);
    expect(errors).toEqual({});
    expect(warnings).toEqual({});
  });

  it('accepts a resubmission on the same day as the observation', () => {
    const { warnings } = validatePre11Responses({
      rocObservationReceivedOn: '2026-12-02',
      mcaResubmittedOn: '2026-12-02',
    });
    expect(warnings).toEqual({});
  });

  it('warns, without blocking, when the resubmission date is before the observation date', () => {
    const { ok, errors, warnings } = validatePre11Responses({
      rocObservationReceivedOn: '2026-12-05',
      mcaResubmittedOn: '2026-12-02',
    });
    expect(ok).toBe(true);
    expect(errors).toEqual({});
    expect(warnings.mcaResubmittedOn).toBe(PRE11_RESUBMITTED_BEFORE_OBSERVATION);
  });

  it('does not compare when only one date is filled', () => {
    expect(validatePre11Responses({ mcaResubmittedOn: '2026-12-02' }).warnings).toEqual({});
    expect(validatePre11Responses({ rocObservationReceivedOn: '2026-12-02' }).warnings).toEqual({});
  });
});

describe('pre-11 step summary', () => {
  const item = checklist.find((c) => c.id === 'pre-11')!;

  it('shows the remarks summary when there is one', () => {
    expect(formatResponseSummary(item, { mcaRemarksSummary: 'Query on office proof' }).summary).toBe(
      'Query on office proof',
    );
  });

  it('shows the two dates when there is no remarks summary', () => {
    expect(
      formatResponseSummary(item, {
        rocObservationReceivedOn: '2026-12-02',
        mcaResubmittedOn: '2026-12-05',
      }).summary,
    ).toBe('Observation 2026-12-02 · Resubmitted 2026-12-05');
  });

  it('shows nothing for an empty step', () => {
    expect(formatResponseSummary(item, {}).summary).toBeNull();
  });
});
