// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { StaffAreaContext } from './staff-areas';
import { CALCULATE_TOOL, calculate, CalcError, evaluateExpression } from './calculate';

const NOW = new Date('2026-12-01T06:00:00Z');
const run = (input: Record<string, unknown>) =>
  CALCULATE_TOOL.run({ ctx: { userId: 'u1', role: 'intern' }, data: { engagements: [], filings: [], now: NOW } } as unknown as StaffAreaContext, input) as Promise<Record<string, unknown>>;

describe('arithmetic', () => {
  it('follows precedence, brackets, powers and unary minus', () => {
    expect(evaluateExpression('2 + 3 * 4')).toBe(14);
    expect(evaluateExpression('(2 + 3) * 4')).toBe(20);
    expect(evaluateExpression('2 ^ 3 ^ 2')).toBe(512);
    expect(evaluateExpression('-5 + 10 / 4')).toBe(-2.5);
    expect(evaluateExpression('100 × 3 ÷ 4')).toBe(75);
  });

  it('reads Indian and western number formats, rupee signs, lakh and crore', () => {
    expect(evaluateExpression('1,25,000')).toBe(125000);
    expect(evaluateExpression('1,00,00,000 + 125,000.50')).toBe(10125000.5);
    expect(evaluateExpression('₹ 2,50,000 + Rs. 50,000')).toBe(300000);
    expect(evaluateExpression('2.5 lakh + 1 crore')).toBe(10250000);
    expect(() => evaluateExpression('1,2,3')).toThrow(CalcError);
  });

  it('treats % as per cent and "of" as times', () => {
    expect(evaluateExpression('18% of 1,25,000')).toBe(22500);
    expect(evaluateExpression('1,25,000 * 18%')).toBe(22500);
  });

  it('refuses code and any word it does not know, and never evaluates it', async () => {
    for (const code of ['process.exit(1)', 'require("fs")', 'constructor', '1; while(true){}', 'Math.max(1,2)', '`${1}`', 'a = 1', '[1,2]']) {
      expect(() => evaluateExpression(code), code).toThrow(CalcError);
    }
    expect(await run({ op: 'arithmetic', expression: 'globalThis.fetch("x")' })).toMatchObject({ error: 'cannot_calculate' });
    expect(() => evaluateExpression('1 / 0')).toThrow('divides by zero');
    expect(() => evaluateExpression('(1 + 2')).toThrow('not closed');
    expect(() => evaluateExpression('9'.repeat(301))).toThrow('too long');
  });

  it('answers through the tool with the Indian grouping', async () => {
    expect(await run({ op: 'arithmetic', expression: '45,000 * 12 + 1,25,000' })).toMatchObject({ result: 665000, formatted: '6,65,000' });
  });
});

describe('GST', () => {
  it('18% GST on 1,25,000 within a state splits into CGST and SGST', async () => {
    expect(await run({ op: 'gst', amount: '1,25,000', rate: 18 })).toMatchObject({
      taxable: 125000,
      gst: 22500,
      total: 147500,
      split: { cgst: 11250, sgst: 11250 },
      formatted: { gst: '22,500', total: '1,47,500' },
    });
  });

  it('is all IGST between states, and backs the tax out of an inclusive amount', () => {
    expect(calculate({ op: 'gst', amount: 1000, rate: '12%', interState: true })).toMatchObject({ gst: 120, split: { igst: 120 } });
    expect(calculate({ op: 'gst', amount: 1180, inclusive: true })).toMatchObject({ taxable: 1000, gst: 180, total: 1180, rate: 18 });
  });

  it('rounds to paise and keeps CGST plus SGST equal to the tax', () => {
    const r = calculate({ op: 'gst', amount: 999.99, rate: 5 }) as { gst: number; split: { cgst: number; sgst: number } };
    expect(r.gst).toBe(50);
    expect(r.split.cgst + r.split.sgst).toBe(r.gst);
  });

  it('refuses a rate outside 0 to 100', () => {
    expect(() => calculate({ op: 'gst', amount: 100, rate: 180 })).toThrow(CalcError);
  });
});

describe('TDS', () => {
  it('uses the section rate, a rate passed in, and 20% without a PAN', () => {
    expect(calculate({ op: 'tds', amount: '50,000', section: '194J' })).toMatchObject({ rate: 10, tds: 5000, net: 45000 });
    expect(calculate({ op: 'tds', amount: 100000, section: '194c_individual' })).toMatchObject({ rate: 1, tds: 1000 });
    expect(calculate({ op: 'tds', amount: 100000, section: '194H' })).toMatchObject({ rate: 2, tds: 2000 });
    expect(calculate({ op: 'tds', amount: 100000, rate: 7.5 })).toMatchObject({ rate: 7.5, tds: 7500 });
    expect(calculate({ op: 'tds', amount: 100000, section: '194C', noPan: true })).toMatchObject({ rate: 20, tds: 20000 });
  });

  it('asks for a rate when the section is unknown', () => {
    expect(() => calculate({ op: 'tds', amount: 100, section: '999Z' })).toThrow('I do not have a rate');
  });
});

describe('dates', () => {
  it('days between 1 Apr and 30 Sep this year', async () => {
    expect(await run({ op: 'days_between', from: '1 Apr', to: '30 Sep' })).toMatchObject({ from: '2026-04-01', to: '2026-09-30', days: 182, inclusiveDays: 183 });
  });

  it('reads ISO, day-first and month-first dates, across a leap year', () => {
    expect(calculate({ op: 'days_between', from: '2024-02-01', to: '01/03/2024' })).toMatchObject({ days: 29 });
    expect(calculate({ op: 'days_between', from: 'Mar 31 2027', to: '1st April 2026' })).toMatchObject({ days: -364 });
  });

  it('adds days and refuses dates that do not exist', () => {
    expect(calculate({ op: 'add_days', from: '2026-11-20', days: 30 }, NOW)).toMatchObject({ date: '2026-12-20' });
    expect(calculate({ op: 'add_days', from: '2026-03-01', days: -1 }, NOW)).toMatchObject({ date: '2026-02-28' });
    expect(() => calculate({ op: 'days_between', from: '31 Feb', to: '1 Mar' }, NOW)).toThrow('not a real date');
    expect(() => calculate({ op: 'days_between', from: 'tomorrow-ish', to: '1 Mar' }, NOW)).toThrow(CalcError);
  });
});

it('refuses an unknown op', async () => {
  expect(await run({ op: 'exec' })).toMatchObject({ error: 'cannot_calculate' });
});
