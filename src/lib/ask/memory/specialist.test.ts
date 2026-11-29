import { describe, expect, it } from 'vitest';
import { isSpecialistId, pickSpecialist, specialistName, specialistOptions } from './specialist';

describe('specialists', () => {
  it('knows the catalog tasks by id and by their robot names', () => {
    expect(isSpecialistId('gstr-3b')).toBe(true);
    expect(isSpecialistId('not-an-agent')).toBe(false);
    expect(isSpecialistId(undefined)).toBe(false);
    expect(specialistName('gstr-3b')).toBe('GSTR-3B Agent');
    expect(specialistName('msme-1')).toBe('MSME dues return agent');
    expect(specialistName('nope')).toBeNull();
    expect(specialistOptions().map((o) => o.id)).toEqual(expect.arrayContaining(['spice-a', 'gstr-1', 'challan-281']));
  });

  it('picks the one specialist a request names by its form', () => {
    expect(pickSpecialist('Prepare the GSTR-3B for Routeware for October')).toBe('gstr-3b');
    expect(pickSpecialist('file the gstr-9c reconciliation')).toBe('gstr-9c');
    expect(pickSpecialist('Start the GSTR-9 annual return')).toBe('gstr-9');
    expect(pickSpecialist('Fill SPICe+ Part A for Kestrel')).toBe('spice-a');
    expect(pickSpecialist('Draft the DIR-3 KYC reminders')).toBe('dir-3-kyc');
  });

  it('picks nobody when the request names none or two', () => {
    expect(pickSpecialist('What is due this week?')).toBeNull();
    expect(pickSpecialist('Compare GSTR-1 and GSTR-3B for Routeware')).toBeNull();
  });
});
