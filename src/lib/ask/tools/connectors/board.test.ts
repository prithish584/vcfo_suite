import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { MeetingListRow } from '@/db/repositories/board-meetings';

const listMeetings = vi.fn();
const getMeeting = vi.fn();
vi.mock('@/db/repositories/board-meetings', () => ({
  listMeetings: (...a: unknown[]) => listMeetings(...a),
  getMeeting: (...a: unknown[]) => getMeeting(...a),
  meetingHref: (role: string, id: string) => `/app/${role === 'intern' ? 'lead' : role}/compliances/obligations/meetings/${id}`,
}));

const { BOARD_TOOLS, pickMeeting, meetingProgress } = await import('./board');

const lead: AuthContext = { userId: 'l1', email: 'l@x.test', name: 'Lead', role: 'intern', internId: 'i-1' };
const developer: AuthContext = { userId: 'd1', email: 'd@x.test', name: 'Dev', role: 'developer' as never };
const data = { engagements: [], filings: [], now: new Date('2026-11-29T04:00:00Z') };
const M1 = '11111111-1111-4111-8111-111111111111';
const M2 = '22222222-2222-4222-8222-222222222222';

function row(over: Record<string, unknown>): MeetingListRow {
  return {
    id: M1,
    engagementId: 'acme',
    companyName: 'Acme India',
    kind: 'board',
    meetingType: 'quarterly',
    meetingNo: '2',
    meetingDate: '2026-12-15',
    meetingTime: '11:00',
    status: 'draft',
    statusLabel: 'Draft',
    stage: 'Notice: draft',
    word: 'In progress',
    noticeDue: '2026-12-08',
    momDue: '2027-01-14',
    momState: 'none',
    quorum: null,
    resolutions: { locked: 0, open: 0 },
    nextBy: null,
    leadName: null,
    postInc: false,
    ...over,
  } as MeetingListRow;
}

function dto(over: Record<string, unknown> = {}) {
  return {
    id: M1,
    engagementId: 'acme',
    company: { name: 'Acme India Private Limited', cin: 'U12345KA2026PTC000001', address: 'Bengaluru' },
    kind: 'board',
    meetingType: 'quarterly',
    kindLabel: 'Board meeting',
    typeLabel: 'Quarterly board meeting',
    meetingNo: '2',
    meetingDate: '2026-12-15',
    meetingTime: '11:00',
    status: 'held',
    statusLabel: 'Held',
    agenda: [{ key: 'a', libraryId: null, text: 'Approve accounts', subs: ['FY 2025-26'] }],
    carried: [],
    submittedAt: '2026-11-01',
    approvedAt: '2026-11-02',
    sentAt: '2026-11-03T05:00:00Z',
    noticeOn: '2026-11-03',
    shortNotice: false,
    reviewNote: null,
    dates: { noticeSend: '2026-12-08', momDue: '2027-01-14' },
    quorum: { state: 'ok', attending: 2, needed: 2, open: 0 },
    replies: [
      { directorId: 'd1', name: 'A', din: '01234567', reply: 'yes', note: null, repliedAt: null },
      { directorId: 'd2', name: 'B', din: '07654321', reply: null, note: null, repliedAt: null },
    ],
    documents: [
      { id: 'mom', kind: 'mom', title: 'Minutes', status: 'sent', signers: [] },
      { id: 'r1', kind: 'resolution', title: 'Open bank account', status: 'sent', resolutionDate: '2026-12-15', signers: [{ state: 'signed' }, { state: 'sent' }] },
      { id: 'r2', kind: 'resolution', title: 'Appoint auditor', status: 'locked', resolutionDate: null, signers: [{ state: 'signed' }] },
    ],
    lead: { id: 'l1', name: 'Lead' },
    manager: null,
    ...over,
  };
}

beforeEach(() => vi.clearAllMocks());

describe('getBoardMeeting', () => {
  it('reads one meeting by id with the caller context and drops DIN and CIN', async () => {
    getMeeting.mockResolvedValue(dto());
    const out = (await BOARD_TOOLS.getBoardMeeting.run({ ctx: lead, data }, { meeting: M1 })) as Record<string, unknown>;
    expect(getMeeting).toHaveBeenCalledWith(lead, M1);
    expect(out).toMatchObject({ company: 'Acme India Private Limited', meeting: 'Quarterly board meeting 2', replies: { yes: 1, no: 0, waiting: 1 }, minutes: { state: 'sent' } });
    expect(out.agenda).toEqual(['Approve accounts (FY 2025-26)']);
    expect(out.href).toBe(`/app/lead/compliances/obligations/meetings/${M1}`);
    const json = JSON.stringify(out);
    expect(json).not.toContain('01234567');
    expect(json).not.toContain('U12345KA');
  });

  it('picks the next meeting of a company when no id is given', async () => {
    listMeetings.mockResolvedValue([row({ id: M2, meetingDate: '2026-10-01', status: 'held', word: 'Done' }), row({ id: M1 })]);
    getMeeting.mockResolvedValue(dto({ status: 'draft' }));
    await BOARD_TOOLS.getBoardMeeting.run({ ctx: lead, data }, { company: 'acme' });
    expect(listMeetings).toHaveBeenCalledWith(lead);
    expect(getMeeting).toHaveBeenCalledWith(lead, M1);
  });

  it('answers no_match for a company outside the caller scope, and not_available on a refusal', async () => {
    listMeetings.mockResolvedValue([row({})]);
    expect(await BOARD_TOOLS.getBoardMeeting.run({ ctx: lead, data }, { company: 'Zeta' })).toEqual({ error: 'no_match' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    getMeeting.mockRejectedValue(new Error('not_found'));
    expect(await BOARD_TOOLS.getBoardMeeting.run({ ctx: lead, data }, { meeting: M2 })).toEqual({ error: 'not_available' });
    warn.mockRestore();
  });

  it('gives a role the repository refuses nothing', async () => {
    listMeetings.mockResolvedValue([]);
    expect(await BOARD_TOOLS.getBoardMeeting.run({ ctx: developer, data }, {})).toEqual({ error: 'no_match' });
    expect(await BOARD_TOOLS.listBoardMinutesDue.run({ ctx: developer, data }, {})).toEqual({ count: 0, top: [] });
    expect(getMeeting).not.toHaveBeenCalled();
  });
});

describe('listBoardMinutesDue', () => {
  it('lists held meetings whose minutes are not signed, overdue first', async () => {
    listMeetings.mockResolvedValue([
      row({ id: 'a', status: 'held', momState: 'draft', momDue: '2026-12-20' }),
      row({ id: 'b', status: 'held', momState: 'none', momDue: '2026-11-10' }),
      row({ id: 'c', status: 'held', momState: 'locked', momDue: '2026-11-01' }),
      row({ id: 'd', status: 'sent' }),
    ]);
    const out = (await BOARD_TOOLS.listBoardMinutesDue.run({ ctx: lead, data }, {})) as { count: number; top: Array<{ id: string; overdue: boolean; minutes: string }> };
    expect(out.count).toBe(2);
    expect(out.top.map((r) => [r.id, r.overdue, r.minutes])).toEqual([
      ['b', true, 'Not uploaded'],
      ['a', false, 'Uploaded, not sent'],
    ]);
  });
});

describe('listBoardResolutionsPending', () => {
  it('reads only meetings with open resolutions and lists the unsigned ones', async () => {
    listMeetings.mockResolvedValue([row({ id: M1, status: 'held', resolutions: { locked: 1, open: 1 } }), row({ id: M2, resolutions: { locked: 0, open: 0 } })]);
    getMeeting.mockResolvedValue(dto());
    const out = (await BOARD_TOOLS.listBoardResolutionsPending.run({ ctx: lead, data }, {})) as { count: number; top: Array<{ title: string; signed: string; status: string }> };
    expect(getMeeting).toHaveBeenCalledTimes(1);
    expect(out.count).toBe(1);
    expect(out.top).toEqual([expect.objectContaining({ title: 'Open bank account', signed: '1 of 2', status: 'Sent for signature' })]);
  });
});

describe('helpers', () => {
  it('pickMeeting falls back to the latest open meeting, then the latest', () => {
    const past = row({ id: 'p', meetingDate: '2026-10-01', status: 'held', word: 'Overdue' });
    const done = row({ id: 'q', meetingDate: '2026-11-01', status: 'held', word: 'Done' });
    expect(pickMeeting([past, done], '2026-11-29')?.id).toBe('p');
    expect(pickMeeting([done], '2026-11-29')?.id).toBe('q');
    expect(pickMeeting([], '2026-11-29')).toBeNull();
  });

  it('meetingProgress walks notice, meeting, minutes and resolutions', () => {
    const steps = meetingProgress(dto() as never);
    expect(steps.map((s) => [s.step, s.state])).toEqual([
      ['Notice drafted', 'done'],
      ['Notice approved', 'done'],
      ['Notice sent', 'done'],
      ['Meeting held', 'done'],
      ['Minutes signed', 'now'],
      ['Resolutions signed', 'now'],
    ]);
    const draft = meetingProgress(dto({ status: 'draft', sentAt: null, noticeOn: null, documents: [] }) as never);
    expect(draft.map((s) => s.state)).toEqual(['now', 'next', 'next', 'next', 'next']);
  });
});
