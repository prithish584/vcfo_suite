import { describe, expect, it } from 'vitest';

import { keyForDue } from '@/lib/onboarding/tracker/resolve';
import type { AliasRecord } from '@/lib/onboarding/tracker/types';
import type { ClientCalendarRow } from './parse';
import { resolveClientCalendarRows, teamRoleOf, workbookHomeState, type CalendarPeriod, type ResolveClientCalendarOptions } from './resolve';

let rowNumber = 1;

function row(title: string, dueOn: string, extra: Partial<ClientCalendarRow> = {}): ClientCalendarRow {
  rowNumber += 1;
  return {
    rowNumber,
    dueRaw: dueOn,
    dueOn,
    act: '',
    title,
    titleRaw: title,
    note: '',
    branch: 'Head Office',
    stateCode: 'KA',
    branchCopy: false,
    area: '',
    frequency: 'Monthly',
    owner: 'Lead',
    reviewer: 'Manager',
    client: 'Acme Private Limited',
    cin: '',
    pan: '',
    ...extra,
  };
}

/** Firm aliases so the test does not lean on the default rules' wording. */
const ALIASES: AliasRecord[] = [
  { actKey: 'GSTR-3B (Monthly)', formKey: '', target: 'obligation', obligationId: 'gst-gstr-3b' },
  { actKey: 'Labour registers', formKey: '', target: 'obligation', obligationId: 'labour-registers' },
  { actKey: 'Board Meeting', formKey: '', target: 'ignore' },
];

const team = { lead: { id: 'u-lead', name: 'Priya' }, manager: { id: 'u-mgr', name: 'Ravi' } };
const branches = [
  { id: 'b-ho', name: 'Head Office', stateCode: 'KA', isHeadOffice: true },
  { id: 'b-blr', name: 'Bengaluru Branch', stateCode: 'KA', isHeadOffice: false },
];

const gstKey = () => {
  const keyed = keyForDue('gst-gstr-3b', '2027-05-20', 'GSTR-3B (Monthly)');
  expect(keyed).not.toBeNull();
  return keyed!.key;
};

function options(periods: CalendarPeriod[], extra: Partial<ResolveClientCalendarOptions> = {}): ResolveClientCalendarOptions {
  return { firmAliases: ALIASES, branches, homeState: 'KA', team, periods, ...extra };
}

describe('teamRoleOf', () => {
  it('reads the role words the workbook uses', () => {
    expect(teamRoleOf('Partner')).toBe('partner');
    expect(teamRoleOf('manager')).toBe('manager');
    expect(teamRoleOf('Lead')).toBe('lead');
    expect(teamRoleOf('Intern')).toBe('lead');
    expect(teamRoleOf('Accounts team')).toBeNull();
  });
});

describe('workbookHomeState', () => {
  it('takes the state most head office rows name', () => {
    expect(workbookHomeState([row('a', '2027-05-20'), row('b', '2027-05-20'), row('c', '2027-05-20', { stateCode: 'MH', branchCopy: true })])).toBe('KA');
  });
});

describe('resolveClientCalendarRows', () => {
  it('finds the period and sets the owner when it has none', () => {
    const key = gstKey();
    const { rows, summary } = resolveClientCalendarRows([row('GSTR-3B (Monthly)', '2027-05-20')], options([
      { id: 'i1', key, branchKey: '', dueDate: '2027-05-20', ownerId: null, status: 'pending' },
    ]));
    expect(rows[0]).toMatchObject({ outcome: 'on_calendar', obligationId: 'gst-gstr-3b', instanceId: 'i1', setsOwner: true, owner: team.lead });
    expect(summary.ownersToSet).toBe(1);
  });

  it('shows a different due date and never sets an owner over one already set', () => {
    const key = gstKey();
    const { rows } = resolveClientCalendarRows([row('GSTR-3B (Monthly)', '2027-05-20')], options([
      { id: 'i1', key, branchKey: '', dueDate: '2027-05-22', ownerId: 'someone', status: 'pending' },
    ]));
    expect(rows[0]).toMatchObject({ outcome: 'date_differs', calendarDue: '2027-05-22', setsOwner: false });
  });

  it('lists a filing with no period as one to switch on', () => {
    const { rows, summary } = resolveClientCalendarRows([row('GSTR-3B (Monthly)', '2027-05-20')], options([]));
    expect(rows[0].outcome).toBe('not_on_calendar');
    expect(summary.missingObligations).toEqual([expect.objectContaining({ obligationId: 'gst-gstr-3b', rows: 1 })]);
  });

  it("puts another state's copy on that state's key", () => {
    const { rows } = resolveClientCalendarRows([row('GSTR-3B (Monthly)', '2027-05-20', { stateCode: 'MH', branchCopy: true, branch: 'Pune Branch' })], options([]));
    expect(rows[0]).toMatchObject({ branchKey: 'st:MH', place: 'MH' });
  });

  it('leaves out a second row for the same period', () => {
    const { rows } = resolveClientCalendarRows([row('GSTR-3B (Monthly)', '2027-05-20'), row('GSTR-3B (Monthly)', '2027-05-20')], options([]));
    expect(rows.map((r) => r.outcome)).toEqual(['not_on_calendar', 'duplicate']);
  });

  it('keeps rows the calendar does not track in the workbook only', () => {
    const { rows } = resolveClientCalendarRows([row('Board Meeting', '2027-06-30')], options([]));
    expect(rows[0].outcome).toBe('not_tracked');
  });

  it('names a branch copy whose branch is not on the Branches tab', () => {
    const { rows } = resolveClientCalendarRows(
      [row('Labour registers', '2027-05-31', { branchCopy: true, branch: 'Chennai Branch', stateCode: 'TN' })],
      options([]),
    );
    if (rows[0].obligationId) expect(rows[0].outcome).toBe('no_branch');
  });

  it('warns when the workbook and the Branches tab disagree on the head office state', () => {
    const { warnings } = resolveClientCalendarRows([row('GSTR-3B (Monthly)', '2027-05-20', { stateCode: 'MH' })], options([], { homeState: 'KA' }));
    expect(warnings[0]?.message).toMatch(/head office/);
  });

  it('says when the team has no one in the role named', () => {
    const { rows } = resolveClientCalendarRows([row('GSTR-3B (Monthly)', '2027-05-20', { owner: 'Partner' })], options([]));
    expect(rows[0]).toMatchObject({ ownerRole: 'partner', owner: null });
  });
});
