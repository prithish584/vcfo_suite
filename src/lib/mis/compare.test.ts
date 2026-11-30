import { describe, expect, it } from 'vitest';
import { compareSnapshots } from './compare';
import type { MisSnapshot } from './model';

const snap = (over: { revenue?: number; ebitda?: number; lineEbitda?: number; notes?: string[] } = {}) =>
  ({
    statement: {
      revenue: over.revenue ?? 1000,
      direct: 600,
      directOverheads: 50,
      corporateOverheads: 100,
      ebitda: over.ebitda ?? 250,
      pat: 240,
      cashClosing: 5000,
      lines: [{ serviceLineId: 'ta', name: 'TA', ebitda: over.lineEbitda ?? 250 }],
    },
    salary: null,
    notes: (over.notes ?? []).map((text) => ({ category: 'margin', flag: 'info', text })),
  }) as unknown as MisSnapshot;

describe('compareSnapshots', () => {
  it('lists only figures that moved by a rupee or more', () => {
    const d = compareSnapshots(snap(), snap({ revenue: 1100, ebitda: 350, lineEbitda: 350 }));
    expect(d.figures).toEqual([
      { label: 'Revenue', before: 1000, after: 1100, change: 100 },
      { label: 'EBITDA', before: 250, after: 350, change: 100 },
      { label: 'TA EBITDA', before: 250, after: 350, change: 100 },
    ]);
  });

  it('says nothing changed for identical versions, and lists notes added and removed', () => {
    expect(compareSnapshots(snap(), snap()).figures).toEqual([]);
    const d = compareSnapshots(snap({ notes: ['Old note'] }), snap({ notes: ['New note'] }));
    expect(d.notesAdded).toEqual(['New note']);
    expect(d.notesRemoved).toEqual(['Old note']);
  });
});
