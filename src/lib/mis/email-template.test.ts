import { describe, expect, it } from 'vitest';
import { DEFAULT_MIS_EMAIL, misEmailChanges, misEmailEditsSchema, resolveMisEmail, templateOf } from './email-template';

/** What a sender may change in the MIS email, and what is saved for the client (owner, 10 Dec 2026). */
describe('MIS email template', () => {
  it('fills a missing or partial template with the default email', () => {
    expect(resolveMisEmail(null)).toEqual(DEFAULT_MIS_EMAIL);
    expect(resolveMisEmail({ greeting: 'Dear team,', figures: [] })).toEqual({ ...DEFAULT_MIS_EMAIL, greeting: 'Dear team,' });
    expect(resolveMisEmail({ figures: ['pat', 'pat', 'cash'] }).figures).toEqual(['pat', 'cash']);
  });

  it('saves the text, figures and switches, but never the month’s decision notes', () => {
    const saved = templateOf({ greeting: ' Dear team, ', signOff: 'Regards', figures: ['cash'], showHealth: true, decisions: [{ index: 0, text: 'x' }] });
    expect(saved).toEqual({ greeting: 'Dear team,', signOff: 'Regards', figures: ['cash'], showChange: true, showHeadline: true, showHealth: true });
    expect(saved).not.toHaveProperty('decisions');
  });

  it('counts the choices that differ from the default email', () => {
    expect(misEmailChanges({})).toBe(0);
    expect(misEmailChanges({ greeting: 'Dear team,', showChange: false, figures: ['revenue', 'ebitda', 'pat'] })).toBe(2);
  });

  it('refuses five figures, an unknown figure, and too many notes', () => {
    expect(misEmailEditsSchema.safeParse({ figures: ['revenue', 'ebitda', 'pat', 'cash', 'ebitdaPct'] }).success).toBe(false);
    expect(misEmailEditsSchema.safeParse({ figures: ['salaries'] }).success).toBe(false);
    expect(misEmailEditsSchema.safeParse({ figures: [] }).success).toBe(false);
    expect(misEmailEditsSchema.safeParse({ decisions: Array.from({ length: 6 }, (_, index) => ({ index })) }).success).toBe(false);
    expect(misEmailEditsSchema.parse({ figures: ['pat', 'pat'] }).figures).toEqual(['pat']);
  });
});
