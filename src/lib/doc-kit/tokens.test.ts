import { describe, expect, it } from 'vitest';
import { REPORT, REPORT_SERIES, SBC_SERIES } from '@/lib/mis/report/brand';
import { bare, COLOR, REPORT_SERIES_HEX, SBC_SERIES_HEX } from './tokens';

describe('doc-kit tokens', () => {
  it('holds the approved SBC palette', () => {
    expect(COLOR).toMatchObject({
      navy: '#14305E',
      navyMid: '#1E4384',
      orange: '#EC6A1F',
      orangeSoft: '#FDEEDD',
      ink: '#0F1F3D',
      muted: '#5E6E85',
      line: '#DCE3ED',
      page: '#F3F6FB',
      card: '#FFFFFF',
      rowAlt: '#F7F9FC',
      subtotal: '#F5F7FA',
      positive: '#15803D',
      warning: '#B26A00',
      danger: '#C0182F',
      info: '#2F6FEB',
    });
  });

  it('strips the hash for Excel', () => {
    expect(bare('#EC6A1F')).toBe('EC6A1F');
    expect(bare('EC6A1F')).toBe('EC6A1F');
  });

  it('is the single source of the MIS brand file (same values, nothing copied)', () => {
    expect(REPORT.navy).toBe(bare(COLOR.navy));
    expect(REPORT.orange).toBe(bare(COLOR.orange));
    expect(REPORT.rowAlt).toBe(bare(COLOR.rowAlt));
    expect([...REPORT_SERIES]).toEqual(REPORT_SERIES_HEX.map(bare));
    expect([...SBC_SERIES]).toEqual(SBC_SERIES_HEX.map(bare));
  });
});
