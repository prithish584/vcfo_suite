import { describe, expect, it } from 'vitest';
import { bandMembersLine, bandOf, bandRule, bandRuleText } from './bands';

describe('performance bands', () => {
  it('sets the bands from the group’s own average margin', () => {
    const rule = bandRule(1000, 240, 'clients')!;
    expect(rule.average).toBeCloseTo(0.24, 10);
    expect(rule.good).toBeCloseTo(0.24, 10);
    expect(rule.floor).toBeCloseTo(0.12, 10);
    expect(bandOf(rule, 100, 24)).toBe('good');
    expect(bandOf(rule, 100, 30)).toBe('good');
    expect(bandOf(rule, 100, 12)).toBe('average');
    expect(bandOf(rule, 100, 11.9)).toBe('bad');
    expect(bandOf(rule, 100, -5)).toBe('bad');
  });

  it('calls cost with no revenue Bad, and a row with neither not judged', () => {
    const rule = bandRule(1000, 240, 'clients')!;
    expect(bandOf(rule, 0, -500)).toBe('bad');
    expect(bandOf(rule, null, -500)).toBe('bad');
    expect(bandOf(rule, null, 0)).toBe('none');
  });

  it('when the group makes a loss, any profit is Good and a smaller loss is Average', () => {
    const rule = bandRule(1000, -100, 'service lines')!;
    expect(bandOf(rule, 100, 1)).toBe('good');
    expect(bandOf(rule, 100, -5)).toBe('average');
    expect(bandOf(rule, 100, -20)).toBe('bad');
    expect(bandRuleText(rule)).toMatch(/make a loss of 10\.00% on average/);
  });

  it('has no rule without revenue', () => {
    expect(bandRule(0, 0, 'clients')).toBeNull();
  });

  it('says how the bands were set this month', () => {
    expect(bandRuleText(bandRule(1000, 242.7, 'clients')!)).toBe('Bands this month: Good ≥ 24.27% (the average across clients) · Average 12.13%–24.27% · Bad < 12.13% or a loss');
  });

  it('names the first three members and counts the rest', () => {
    expect(bandMembersLine(['A', 'B'])).toBe('A, B');
    expect(bandMembersLine(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C +2 more');
  });
});
