import { describe, expect, it } from 'vitest';
import { sendBackReason } from '@/lib/checklist/send-back-reason';

describe('sendBackReason', () => {
  it('reads an empty or blank note as no reason', () => {
    expect(sendBackReason(undefined)).toBeNull();
    expect(sendBackReason(null)).toBeNull();
    expect(sendBackReason('   ')).toBeNull();
  });

  it('keeps a reason, trimmed', () => {
    expect(sendBackReason('  Add the ESI challan. ')).toBe('Add the ESI challan.');
  });
});
