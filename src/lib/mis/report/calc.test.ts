import { describe, expect, it } from 'vitest';
import { evaluate, resolveCalc, type CalcContext } from './calc';

/**
 * The arithmetic behind a table cell's `calc`: `evaluate` works out plain arithmetic, and
 * `resolveCalc` swaps the tokens for cell addresses (the Excel formula) and for the cells' numbers
 * (the figure the formula gives).
 */

type Kind = 'total' | 'subtotal' | 'rest' | undefined;

/** A context over a small grid of numbers, addressed as a sheet starting at A1. */
function ctxOf(grid: Array<Array<number | null>>, kinds: Kind[], row: number, col: number): CalcContext {
  return {
    row,
    col,
    kinds,
    ref: (r, c) => `${String.fromCharCode(65 + c)}${r + 1}`,
    val: (r, c) => grid[r]?.[c] ?? null,
  };
}

/** Three plain rows and a total; the second column has no figure on the total row. */
const GRID: Array<Array<number | null>> = [
  [10, 2],
  [20, 4],
  [30, 6],
  [60, null],
];
const KINDS: Kind[] = [undefined, undefined, undefined, 'total'];

describe('evaluate', () => {
  it('multiplies and divides before it adds and subtracts', () => {
    expect(evaluate('1+2*3')).toBe(7);
    expect(evaluate('10-6/3')).toBe(8);
    expect(evaluate('2*3+4*5')).toBe(26);
  });

  it('works from left to right within one level', () => {
    expect(evaluate('8-3-2')).toBe(3);
    expect(evaluate('8/4/2')).toBe(1);
  });

  it('works out brackets first, however deep', () => {
    expect(evaluate('(1+2)*3')).toBe(9);
    expect(evaluate('((1+2)*(3+4))/7')).toBe(3);
    expect(evaluate('(100.50-0.50)/(4)')).toBe(25);
  });

  it('reads a leading minus and a minus after an operator', () => {
    expect(evaluate('-3+5')).toBe(2);
    expect(evaluate('2*-3')).toBe(-6);
    expect(evaluate('-(2+3)')).toBe(-5);
    expect(evaluate('--4')).toBe(4);
  });

  it('reads a negative number in brackets', () => {
    expect(evaluate('5-(-2.50)')).toBe(7.5);
    expect(evaluate('(-1143878.95)+(-0.05)')).toBeCloseTo(-1143879, 6);
    expect(evaluate('(-6)/(-3)')).toBe(2);
  });

  it('ignores spaces and reads decimals', () => {
    expect(evaluate(' 10 / 4 ')).toBe(2.5);
    expect(evaluate('0.1 + 0.2')).toBeCloseTo(0.3, 12);
    expect(evaluate('42')).toBe(42);
  });

  it('gives null when it would divide by zero', () => {
    expect(evaluate('1/0')).toBeNull();
    expect(evaluate('5/(2-2)')).toBeNull();
    expect(evaluate('0/0')).toBeNull();
    expect(evaluate('0/5')).toBe(0);
  });

  it('gives null for text that is not arithmetic', () => {
    for (const junk of ['', ' ', 'abc', '1+', '*2', '(1+2', '1+2)', '1 2', '1..2', '.5', '1,000', '2^3', 'A1+B2', 'SUM(A1:A3)', '{i:0}', '1e3', '()']) expect(evaluate(junk), junk).toBeNull();
  });
});

describe('resolveCalc', () => {
  it('{i:N} reads row N of the same column', () => {
    expect(resolveCalc('{i:0}', ctxOf(GRID, KINDS, 3, 0))).toEqual({ formula: 'A1', value: 10 });
    expect(resolveCalc('{i:2}', ctxOf(GRID, KINDS, 0, 1))).toEqual({ formula: 'B3', value: 6 });
  });

  it('{c:M} reads column M of the same row', () => {
    expect(resolveCalc('{c:1}', ctxOf(GRID, KINDS, 0, 0))).toEqual({ formula: 'B1', value: 2 });
    expect(resolveCalc('{c:0}', ctxOf(GRID, KINDS, 2, 1))).toEqual({ formula: 'A3', value: 30 });
  });

  it('{i:N,c:M} reads row N of column M, in either order', () => {
    expect(resolveCalc('{i:1,c:1}', ctxOf(GRID, KINDS, 0, 0))).toEqual({ formula: 'B2', value: 4 });
    expect(resolveCalc('{c:1,i:1}', ctxOf(GRID, KINDS, 0, 0))).toEqual({ formula: 'B2', value: 4 });
  });

  it('a negative row counts from the end of the table', () => {
    expect(resolveCalc('{i:-1}', ctxOf(GRID, KINDS, 0, 0))).toEqual({ formula: 'A4', value: 60 });
    expect(resolveCalc('{i:-2}', ctxOf(GRID, KINDS, 0, 0))).toEqual({ formula: 'A3', value: 30 });
    const share = resolveCalc('{c:0}/{i:-1,c:0}', ctxOf(GRID, KINDS, 1, 1))!;
    expect(share.formula).toBe('A2/A4');
    expect(share.value).toBeCloseTo(20 / 60, 12);
  });

  it('keeps the arithmetic and the literal numbers around the tokens', () => {
    expect(resolveCalc('{i:0}-{i:1}-{i:2}', ctxOf(GRID, KINDS, 3, 0))).toEqual({ formula: 'A1-A2-A3', value: -40 });
    expect(resolveCalc('({i:0}+{i:1})*{c:1}/200.00', ctxOf(GRID, KINDS, 2, 0))).toEqual({ formula: '(A1+A2)*B3/200.00', value: 0.9 });
    expect(resolveCalc('(100.00-25.00)/100.00', ctxOf(GRID, KINDS, 0, 0))).toEqual({ formula: '(100.00-25.00)/100.00', value: 0.75 });
  });

  it('puts a negative cell in brackets when it works out the figure', () => {
    const grid = [[10], [-5], [null]];
    expect(resolveCalc('{i:0}-{i:1}', ctxOf(grid, [undefined, undefined, 'total'], 2, 0))).toEqual({ formula: 'A1-A2', value: 15 });
    expect(resolveCalc('{i:0}+{i:1}', ctxOf(grid, [undefined, undefined, 'total'], 2, 0))).toEqual({ formula: 'A1+A2', value: 5 });
  });

  it('gives null when a token points at an empty cell', () => {
    expect(resolveCalc('{i:3,c:1}', ctxOf(GRID, KINDS, 0, 0))).toBeNull();
    expect(resolveCalc('{i:-1}', ctxOf(GRID, KINDS, 0, 1))).toBeNull();
    expect(resolveCalc('{i:0}+{i:-1}', ctxOf(GRID, KINDS, 1, 1))).toBeNull();
  });

  it('gives null when a token points at the cell itself', () => {
    expect(resolveCalc('{i:0}', ctxOf(GRID, KINDS, 0, 0))).toBeNull();
    expect(resolveCalc('{c:1}', ctxOf(GRID, KINDS, 2, 1))).toBeNull();
    expect(resolveCalc('{i:-1}', ctxOf(GRID, KINDS, 3, 0))).toBeNull();
    expect(resolveCalc('{i:1,c:0}*2', ctxOf(GRID, KINDS, 1, 0))).toBeNull();
  });

  it('gives null for a row outside the table and for a token it does not know', () => {
    expect(resolveCalc('{i:4}', ctxOf(GRID, KINDS, 0, 0))).toBeNull();
    expect(resolveCalc('{i:-5}', ctxOf(GRID, KINDS, 0, 0))).toBeNull();
    for (const junk of ['{x}', '{}', '{i}', '{i:a}', '{r:1}', '{i:1;c:1}', '{total}']) expect(resolveCalc(junk, ctxOf(GRID, KINDS, 0, 0)), junk).toBeNull();
  });

  it('gives null when what is left is not arithmetic, or divides by zero', () => {
    expect(resolveCalc('{i:0}+', ctxOf(GRID, KINDS, 3, 0))).toBeNull();
    expect(resolveCalc('{i:0} {i:1}', ctxOf(GRID, KINDS, 3, 0))).toBeNull();
    expect(resolveCalc('={i:0}', ctxOf(GRID, KINDS, 3, 0))).toBeNull();
    const zero = [
      [10, 0],
      [20, 4],
    ];
    expect(resolveCalc('{c:0}/{c:1}', ctxOf(zero, [undefined, undefined], 0, 2))).toBeNull();
    expect(resolveCalc('{i:0}/0.00', ctxOf(GRID, KINDS, 3, 0))).toBeNull();
  });

  it('{sum} adds up every row above as one range', () => {
    expect(resolveCalc('{sum}', ctxOf(GRID, KINDS, 3, 0))).toEqual({ formula: 'SUM(A1:A3)', value: 60 });
    expect(resolveCalc('{sum}', ctxOf(GRID, KINDS, 3, 1))).toEqual({ formula: 'SUM(B1:B3)', value: 12 });
    expect(resolveCalc('{sum}', ctxOf(GRID, KINDS, 2, 0))).toEqual({ formula: 'SUM(A1:A2)', value: 30 });
    expect(resolveCalc('{sum}', ctxOf(GRID, KINDS, 1, 0))).toEqual({ formula: 'SUM(A1:A1)', value: 10 });
  });

  it('{sum} includes subtotal and rest rows above, counts an empty cell as nothing, and needs a row above', () => {
    const grid = [[10], [null], [5], [-2], [null]];
    expect(resolveCalc('{sum}', ctxOf(grid, [undefined, undefined, 'subtotal', 'rest', 'total'], 4, 0))).toEqual({ formula: 'SUM(A1:A4)', value: 13 });
    expect(resolveCalc('{sum}', ctxOf(GRID, KINDS, 0, 0))).toBeNull();
  });

  it('{plain} adds up the plain rows as a range when they sit together', () => {
    expect(resolveCalc('{plain}', ctxOf(GRID, KINDS, 3, 0))).toEqual({ formula: 'SUM(A1:A3)', value: 60 });
    const grid = [[10], [20], [7], [3], [40]];
    const kinds: Kind[] = [undefined, undefined, 'rest', 'rest', 'total'];
    expect(resolveCalc('{i:-1}-{plain}', ctxOf(grid, kinds, 2, 0))).toEqual({ formula: 'A5-SUM(A1:A2)', value: 10 });
    expect(resolveCalc('{plain}', ctxOf(grid, kinds, 4, 0))).toEqual({ formula: 'SUM(A1:A2)', value: 30 });
  });

  it('{plain} skips total, subtotal and rest rows, and lists the cells when the plain rows are apart', () => {
    const grid = [[10], [99], [30], [5], [45]];
    expect(resolveCalc('{plain}', ctxOf(grid, [undefined, 'subtotal', undefined, 'rest', 'total'], 4, 0))).toEqual({ formula: '(A1+A3)', value: 40 });
    expect(resolveCalc('{plain}', ctxOf(grid, [undefined, 'rest', undefined, 'total', 'total'], 4, 0))).toEqual({ formula: '(A1+A3)', value: 40 });
    expect(resolveCalc('{plain}', ctxOf(grid, [undefined, 'total', undefined, 'rest', 'total'], 3, 0))).toEqual({ formula: '(A1+A3)', value: 40 });
    expect(resolveCalc('{i:-1}-{plain}', ctxOf(grid, [undefined, 'subtotal', undefined, 'rest', 'total'], 3, 0))).toEqual({ formula: 'A5-(A1+A3)', value: 5 });
  });

  it('{plain} leaves out the cell’s own row, and gives null when no plain row is left', () => {
    const grid = [[10], [20], [30]];
    expect(resolveCalc('{plain}', ctxOf(grid, [undefined, undefined, undefined], 1, 0))).toEqual({ formula: '(A1+A3)', value: 40 });
    expect(resolveCalc('{plain}', ctxOf(grid, [undefined, undefined, undefined], 0, 0))).toEqual({ formula: 'SUM(A2:A3)', value: 50 });
    expect(resolveCalc('{plain}', ctxOf(grid, ['rest', 'subtotal', 'total'], 2, 0))).toBeNull();
    expect(resolveCalc('{plain}', ctxOf([[10]], [undefined], 0, 0))).toBeNull();
  });
});
