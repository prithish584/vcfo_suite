import { describe, expect, it } from 'vitest';
import { createAgentRunSchema, proposePatchSchema, updateAgentRunSchema } from './api-schemas';
import { srnToWrite } from './record-srn';

describe('assist agent request bodies', () => {
  it('accepts progress with heals and an SRN, upper-casing the SRN', () => {
    const parsed = updateAgentRunSchema.parse({
      status: 'done',
      state: 'READ_SRN',
      fieldsFilled: 7,
      heals: [{ field: 'company.type', tier: 'T1', ok: true }],
      srn: 'aa1234567',
    });
    expect(parsed.srn).toBe('AA1234567');
  });

  it('refuses a refusal target or an error that carries personal data', () => {
    expect(updateAgentRunSchema.safeParse({ refusals: [{ kind: 'otp', target: 'OTP sent to 9876543210' }] }).success).toBe(false);
    expect(updateAgentRunSchema.safeParse({ error: 'PAN ABCDE1234F not accepted' }).success).toBe(false);
  });

  it('refuses unknown fields, so the portal engine cannot write the AI counters', () => {
    expect(updateAgentRunSchema.safeParse({ aiTokens: 0 }).success).toBe(false);
    expect(createAgentRunSchema.safeParse({ subAgent: 'spice-a', portalHost: 'localhost', userId: 'x' }).success).toBe(false);
  });

  it('refuses patch evidence that carries a value', () => {
    const base = { recipeId: 'spice-a', recipeVersion: '1.0.0', fieldKey: 'company.type', proposed: { som: 'a[0].b[0]' }, sourceTier: 'T3' };
    expect(proposePatchSchema.safeParse({ ...base, evidence: { fieldLabel: 'Type of company' } }).success).toBe(true);
    expect(proposePatchSchema.safeParse({ ...base, evidence: { candidateLabels: ['director@example.com'] } }).success).toBe(false);
    expect(proposePatchSchema.safeParse({ ...base, proposed: {} }).success).toBe(false);
    expect(proposePatchSchema.safeParse({ ...base, sourceTier: 'T0' }).success).toBe(false);
  });
});

describe('labels-only check reads text fields, never ids', () => {
  // The first group is all digits (a bare DIN) and the last is twelve digits (an Aadhaar shape).
  const runId = '12345678-1234-4234-8234-123456789012';
  const base = { recipeId: 'spice-a', recipeVersion: '1.0.0', fieldKey: 'company.type', proposed: { som: 'a[0].b[0]' }, sourceTier: 'T1' };

  it('accepts a patch whose run id has digit-only groups', () => {
    expect(proposePatchSchema.safeParse({ ...base, runId, evidence: { fieldLabel: 'Type of company' } }).success).toBe(true);
  });

  it('still refuses personal data in the proposed label or the field key', () => {
    expect(proposePatchSchema.safeParse({ ...base, runId, proposed: { label: 'PAN ABCDE1234F' } }).success).toBe(false);
    expect(proposePatchSchema.safeParse({ ...base, fieldKey: 'x 9876543210' }).success).toBe(false);
  });

  it('accepts progress with an SRN and refuses a value in a heal field name', () => {
    expect(updateAgentRunSchema.safeParse({ srn: 'A12345678', state: 'DONE', heals: [{ field: 'company.type', tier: 'T0', ok: true }] }).success).toBe(true);
    expect(updateAgentRunSchema.safeParse({ heals: [{ field: 'director@example.com', tier: 'T1', ok: true }] }).success).toBe(false);
  });
});

describe('SRN write-back value (SA-01)', () => {
  it('fills an empty acknowledgement number with the SRN', () => {
    expect(srnToWrite(undefined, 'AA1234567')).toEqual({ write: 'AA1234567' });
    expect(srnToWrite('  ', 'AA1234567')).toEqual({ write: 'AA1234567' });
  });
  it('never replaces a number the lead typed', () => {
    expect(srnToWrite('aa1234567', 'AA1234567')).toEqual({ keep: 'same' });
    expect(srnToWrite('BB7654321', 'AA1234567')).toEqual({ keep: 'differs' });
  });
});

describe('evidence and blanks in the run bodies', () => {
  it('takes the MCA login label (an email is fine: it is the staff member’s own login), the device and the version', () => {
    const body = { subAgent: 'spice-a', portalHost: 'localhost', mcaLoginLabel: 'lead@sbc.in', device: { installId: '0f6c1a2e-1111-4222-8333-944445555666', userAgent: 'Mozilla/5.0' }, engineVersion: '0.2.0' };
    expect(createAgentRunSchema.safeParse(body).success).toBe(true);
    expect(createAgentRunSchema.safeParse({ ...body, mcaPassword: 'x' }).success).toBe(false);
    expect(createAgentRunSchema.safeParse({ ...body, device: { installId: 'bad id!', userAgent: 'x' } }).success).toBe(false);
  });

  it('takes blanks by key and reason, and signer references only', () => {
    expect(updateAgentRunSchema.safeParse({ blanks: [{ field: 'directors[0].mobile', reason: 'placeholder' }] }).success).toBe(true);
    expect(updateAgentRunSchema.safeParse({ blanks: [{ field: 'x', reason: 'guess' }] }).success).toBe(false);
    expect(updateAgentRunSchema.safeParse({ dscSigners: ['director:e3', 'professional:self'] }).success).toBe(true);
    expect(updateAgentRunSchema.safeParse({ dscSigners: ['Asha Rao'] }).success).toBe(false);
  });
});
