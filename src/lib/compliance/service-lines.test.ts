import { describe, expect, it } from 'vitest';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import type { FilingRow } from '@/lib/compliance/filings';
import {
  SERVICE_LINES,
  isServiceLineId,
  rowsInServiceLine,
  serviceLineHref,
  serviceLineOf,
  summariseServiceLines,
  type ServiceLineId,
} from '@/lib/compliance/service-lines';

const lineOf = (id: string): ServiceLineId => {
  const o = COMPLIANCE_OBLIGATIONS.find((x) => x.id === id);
  if (!o) throw new Error(`no obligation ${id}`);
  return serviceLineOf({ obligationId: o.id, authority: o.authority, compliance: o.complianceArea, particular: o.particular });
};

describe('serviceLineOf', () => {
  it('puts each seeded compliance in the line the firm runs it in', () => {
    expect(['gst-gstr-1', 'gst-gstr-3b', 'gst-gstr-9', 'gst-gstr-9c'].map(lineOf)).toEqual(['gst', 'gst', 'gst', 'gst']);
    expect(['it-advance-tax-q1', 'it-itr', 'it-tax-audit', 'it-tp-3ceb', 'it-sft', 'it-gratuity-trust-itr'].map(lineOf)).toEqual(
      Array(6).fill('corporate-tax'),
    );
    expect(['it-tds-payment', 'it-tds-return-q1', 'it-tds-24q', 'it-tds-26q', 'it-tds-27q', 'it-tcs-27eq', 'it-form-16', 'it-tds-cert-16a'].map(lineOf)).toEqual(
      Array(8).fill('tds'),
    );
    expect(['mca-aoc-4', 'mca-mgt-7', 'mca-dir3-kyc', 'mca-dpt-3', 'mca-msme-1-apr', 'llp-form-11', 'llp-form-8', 'mca-pas-6'].map(lineOf)).toEqual(
      Array(8).fill('roc'),
    );
    expect(['labour-pf-payment', 'labour-esi-return', 'pt-monthly', 'payroll-nps', 'labour-registers', 'lwf-annual', 'posh-annual'].map(lineOf)).toEqual(
      Array(7).fill('payroll'),
    );
    expect(['fema-fla', 'apr-annual', 'stpi-mpr', 'stpi-softex', 'dgft-iec-update'].map(lineOf)).toEqual(Array(5).fill('fema'));
  });

  it('gives every seeded compliance a line, and every line at least one compliance', () => {
    const used = new Set(COMPLIANCE_OBLIGATIONS.map((o) => lineOf(o.id)));
    expect([...used].sort()).toEqual(SERVICE_LINES.map((l) => l.id).sort());
  });

  it('falls back to the compliance area for an authority it does not know', () => {
    expect(serviceLineOf({ authority: 'Other', compliance: 'GST' })).toBe('gst');
    expect(serviceLineOf({ authority: 'Other', compliance: 'Labour Laws' })).toBe('payroll');
    expect(serviceLineOf({ authority: 'Other', compliance: 'Something new' })).toBe('roc');
  });
});

function row(over: Partial<FilingRow>): FilingRow {
  return {
    id: over.id ?? 'i1',
    engagementId: 'e1',
    companyName: 'Acme Pvt Ltd',
    compliance: 'GST',
    particular: 'GSTR-3B Filing',
    authority: 'GST',
    frequency: 'monthly',
    dueDate: '2026-12-20',
    filedOn: null,
    periodLabel: null,
    fyLabel: null,
    rawStatus: 'upcoming',
    obligationId: 'gst-gstr-3b',
    windowFrom: null,
    windowTo: null,
    ...over,
  };
}

describe('summariseServiceLines', () => {
  const now = new Date('2026-12-12T06:00:00Z');
  const rows = [
    row({ id: 'a', dueDate: '2026-12-01' }), // overdue
    row({ id: 'b', dueDate: '2026-12-18' }), // due soon
    row({ id: 'c', dueDate: '2026-11-20', filedOn: '2026-11-19' }), // filed
    row({ id: 'd', engagementId: 'e2', authority: 'IT', compliance: 'Income Tax', particular: 'TDS Payment', obligationId: 'it-tds-payment', dueDate: '2027-03-07' }),
  ];

  it('counts each line in menu order, with clients and compliances', () => {
    const s = summariseServiceLines(rows, now);
    expect(s.map((x) => x.line.id)).toEqual(SERVICE_LINES.map((l) => l.id));
    const gst = s.find((x) => x.line.id === 'gst')!;
    expect([gst.total, gst.overdue, gst.dueSoon, gst.filed, gst.upcoming, gst.clients, gst.compliances]).toEqual([3, 1, 1, 1, 0, 1, 1]);
    const tds = s.find((x) => x.line.id === 'tds')!;
    expect([tds.total, tds.upcoming, tds.clients]).toEqual([1, 1, 1]);
    expect(s.find((x) => x.line.id === 'fema')!.total).toBe(0);
  });

  it('filters rows to one line, or keeps all', () => {
    expect(rowsInServiceLine(rows, 'tds').map((r) => r.id)).toEqual(['d']);
    expect(rowsInServiceLine(rows, null)).toHaveLength(4);
  });

  it('reads the line from the address and builds the link', () => {
    expect(isServiceLineId('gst')).toBe(true);
    expect(isServiceLineId('vat')).toBe(false);
    expect(isServiceLineId(null)).toBe(false);
    expect(serviceLineHref('/app/admin/compliances', 'roc')).toBe('/app/admin/compliances/obligations?line=roc');
  });
});
