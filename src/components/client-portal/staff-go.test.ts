import { describe, expect, it } from 'vitest';
import { staffRecordTarget } from './staff-go';

const RECORD = '/app/admin/projects/bonterra';

describe('staffRecordTarget', () => {
  it('opens the matching tab of the record, never a client portal route', () => {
    expect(staffRecordTarget('compliances', RECORD)).toBe(`${RECORD}?tab=calendar`);
    expect(staffRecordTarget('/app/client/compliances/calendar?date=2026-10-31', RECORD)).toBe(`${RECORD}?tab=calendar`);
    expect(staffRecordTarget('filings', RECORD)).toBe(`${RECORD}?tab=filings`);
    expect(staffRecordTarget('obligations', RECORD)).toBe(`${RECORD}?tab=compliances`);
    expect(staffRecordTarget('registrations', RECORD)).toBe(`${RECORD}?tab=registrations`);
    expect(staffRecordTarget('documents', RECORD)).toBe(`${RECORD}?tab=documents`);
    expect(staffRecordTarget('team', RECORD)).toBe(`${RECORD}?tab=team`);
  });

  it('opens a task or a filing in place on the Compliances tab', () => {
    expect(staffRecordTarget('/app/client/compliances/obligations/tasks/t1', RECORD)).toBe(`${RECORD}?tab=compliances&task=t1`);
    expect(staffRecordTarget('/app/client/compliances/obligations/gst-3b/i1', RECORD)).toBe(`${RECORD}?tab=compliances&item=gst-3b~i1`);
    expect(staffRecordTarget('/app/client/compliances/obligations/meetings/m1', RECORD)).toBe(`${RECORD}?tab=compliances&meeting=m1`);
    expect(staffRecordTarget('/app/client/registrations/acme~reg-4', RECORD)).toBe(`${RECORD}?tab=registrations&item=acme~reg-4`);
  });

  it('falls back to the record itself for a page with no tab', () => {
    expect(staffRecordTarget('home', RECORD)).toBe(RECORD);
    expect(staffRecordTarget('/somewhere/else', RECORD)).toBe(RECORD);
  });

  it('falls back to the record itself when a segment is broken percent-encoding', () => {
    expect(() => staffRecordTarget('/app/client/compliances/obligations/tasks/%E0%A4', RECORD)).not.toThrow();
    expect(staffRecordTarget('/app/client/compliances/obligations/tasks/%E0%A4', RECORD)).toBe(RECORD);
    expect(staffRecordTarget('/app/client/registrations/%', RECORD)).toBe(RECORD);
  });
});
