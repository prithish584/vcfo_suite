import 'server-only';

import { getMeeting, listMeetings, meetingHref, type MeetingDto, type MeetingListRow } from '@/db/repositories/board-meetings';
import { KIND_LABEL, TYPE_LABEL } from '@/lib/board-meetings/model';
import { todayIst } from '@/lib/receivables/dates';
import type { StaffAreaContext } from '../staff-areas';
import { numberArg, type AskTool } from '../types';

/**
 * BOARD MEETING READ TOOLS (Phase 3 of docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md).
 *
 * `listBoardMeetings` in `staff-areas.ts` already lists the open meetings with their stage. These
 * tools add what that list does not say: one meeting in full (agenda, notice, replies, minutes and
 * resolutions), the minutes that are still due, and the resolutions still waiting for signatures.
 *
 * Every read goes through the board-meetings repository with the caller's AuthContext, so the
 * scope is `assertEngagementAccess`: a firm-wide admin every company, a manager owned or
 * co-managed ones, a lead assigned ones. Developers are refused by the repository. A refusal
 * answers `not_available`. Results carry no DIN, CIN, email address or file key.
 */

const MODEL_ROWS = 8;
/** One meeting read per pending resolution list is a full DTO; the chat reads no more than this. */
const MAX_DETAIL_READS = 8;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function guarded<T>(read: () => Promise<T>): Promise<T | { error: 'not_available' }> {
  try {
    return await read();
  } catch (error) {
    console.warn('[ask-vcfo] board read refused', error);
    return { error: 'not_available' };
  }
}

/** Keeps a meeting when no company was asked for, or when it is that company (name or project id). */
function companyFilter(input: Record<string, unknown>): (m: Pick<MeetingListRow, 'engagementId' | 'companyName'>) => boolean {
  const raw = typeof input.company === 'string' ? input.company.trim().toLowerCase() : '';
  if (!raw) return () => true;
  return (m) => m.engagementId.toLowerCase() === raw || m.companyName.toLowerCase().includes(raw);
}

/** "Quarterly board meeting 2" or "Annual general meeting 1". */
const label = (m: Pick<MeetingListRow, 'kind' | 'meetingType' | 'meetingNo'>) =>
  `${(m.kind === 'board' ? TYPE_LABEL[m.meetingType] : KIND_LABEL[m.kind]) ?? 'Meeting'} ${m.meetingNo}`.trim();

/**
 * The meeting a person means by "the board meeting of X": the next one not cancelled, else the
 * latest one that is not finished, else the latest one.
 */
export function pickMeeting(rows: readonly MeetingListRow[], today: string): MeetingListRow | null {
  const live = rows.filter((r) => r.status !== 'cancelled');
  const upcoming = live.filter((r) => r.meetingDate >= today).sort((a, b) => a.meetingDate.localeCompare(b.meetingDate));
  if (upcoming[0]) return upcoming[0];
  const byLatest = (list: MeetingListRow[]) => [...list].sort((a, b) => b.meetingDate.localeCompare(a.meetingDate));
  return byLatest(live.filter((r) => r.word !== 'Done'))[0] ?? byLatest([...rows])[0] ?? null;
}

type Progress = 'done' | 'now' | 'next';

/** Where one meeting stands, step by step, for a checklist card. */
export function meetingProgress(m: MeetingDto): Array<{ step: string; state: Progress; note?: string }> {
  const s = m.status;
  const after = (states: readonly string[]) => states.includes(s);
  const mom = m.documents.find((d) => d.kind === 'mom');
  const resolutions = m.documents.filter((d) => d.kind === 'resolution');
  const noticeSent = Boolean(m.sentAt) || after(['sent', 'held']);
  const steps: Array<{ step: string; state: Progress; note?: string }> = [
    { step: 'Notice drafted', state: s === 'draft' ? 'now' : 'done', note: s === 'draft' ? `Send by ${m.dates.noticeSend}` : undefined },
    {
      step: 'Notice approved',
      state: after(['approved', 'sent', 'held']) || noticeSent ? 'done' : s === 'pending_approval' ? 'now' : 'next',
      note: m.reviewNote && s === 'draft' ? `Sent back: ${m.reviewNote}` : undefined,
    },
    {
      step: 'Notice sent',
      state: noticeSent ? 'done' : s === 'approved' ? 'now' : 'next',
      note: m.noticeOn ? `On ${m.noticeOn}${m.shortNotice ? ', short notice' : ''}` : undefined,
    },
    { step: 'Meeting held', state: s === 'held' ? 'done' : noticeSent ? 'now' : 'next', note: `${m.meetingDate} ${m.meetingTime}`.trim() },
    {
      step: 'Minutes signed',
      state: mom?.status === 'locked' ? 'done' : s === 'held' ? 'now' : 'next',
      note: mom ? `Minutes ${mom.status === 'draft' ? 'uploaded, not sent' : mom.status === 'sent' ? 'with the directors' : 'signed'}` : `Due ${m.dates.momDue}`,
    },
  ];
  if (resolutions.length > 0) {
    const locked = resolutions.filter((d) => d.status === 'locked').length;
    steps.push({ step: 'Resolutions signed', state: locked === resolutions.length ? 'done' : s === 'held' ? 'now' : 'next', note: `${locked} of ${resolutions.length} signed` });
  }
  return steps;
}

/** The model's view of one meeting: no DIN, CIN, address or file names. */
export function meetingForModel(m: MeetingDto, role: string) {
  const replies = { yes: 0, no: 0, waiting: 0 };
  for (const r of m.replies) replies[r.reply ?? 'waiting'] += 1;
  return {
    id: m.id,
    engagementId: m.engagementId,
    company: m.company.name,
    meeting: label(m),
    kind: m.kindLabel,
    date: m.meetingDate,
    time: m.meetingTime,
    status: m.statusLabel,
    agenda: m.agenda.map((a) => (a.subs.length ? `${a.text} (${a.subs.join('; ')})` : a.text)),
    carriedFromLastMeeting: m.carried,
    notice: {
      sendBy: m.dates.noticeSend,
      submittedAt: m.submittedAt,
      approvedAt: m.approvedAt,
      sentOn: m.noticeOn,
      shortNotice: m.shortNotice,
      sentBack: m.reviewNote,
    },
    quorum: { state: m.quorum.state, attending: m.quorum.attending, needed: m.quorum.needed },
    replies,
    minutes: (() => {
      const mom = m.documents.find((d) => d.kind === 'mom');
      return { due: m.dates.momDue, state: mom?.status ?? 'not uploaded' };
    })(),
    resolutions: m.documents
      .filter((d) => d.kind === 'resolution')
      .map((d) => ({ title: d.title, status: d.status, signed: d.signers.filter((x) => x.state === 'signed').length, signers: d.signers.length })),
    progress: meetingProgress(m),
    lead: m.lead?.name ?? null,
    manager: m.manager?.name ?? null,
    href: meetingHref(role, m.id),
  };
}

const COMPANY_PROP = { company: { type: 'string', description: 'Optional: a client company name or project id to narrow to' } };

export const BOARD_TOOLS: Record<string, AskTool<StaffAreaContext>> = {
  getBoardMeeting: {
    definition: {
      name: 'getBoardMeeting',
      description:
        "One board or general meeting in full: agenda, notice status (drafted, approved, sent, short notice), directors' replies and quorum, minutes status and each resolution with its signatures. Give a meeting id from listBoardMeetings, or a company to get its next meeting (else its latest open one).",
      input_schema: {
        type: 'object',
        properties: { meeting: { type: 'string', description: 'Optional: the meeting id' }, ...COMPANY_PROP },
        required: [],
        additionalProperties: false,
      },
    },
    run: async ({ ctx, data }, input) => {
      const id = typeof input.meeting === 'string' ? input.meeting.trim() : '';
      if (id && UUID.test(id)) {
        const read = await guarded(() => getMeeting(ctx, id));
        return 'error' in read ? read : meetingForModel(read, ctx.role);
      }
      const keep = companyFilter(input);
      const rows = await guarded(() => listMeetings(ctx));
      if ('error' in rows) return rows;
      const mine = rows.filter(keep);
      const picked = pickMeeting(mine, todayIst(data.now));
      if (!picked) return { error: 'no_match' };
      const read = await guarded(() => getMeeting(ctx, picked.id));
      return 'error' in read ? read : meetingForModel(read, ctx.role);
    },
  },
  listBoardMinutesDue: {
    definition: {
      name: 'listBoardMinutesDue',
      description: 'Meetings that were held and whose minutes are not signed yet: not uploaded, uploaded but not sent, or with the directors. Overdue ones first, with the due date.',
      input_schema: { type: 'object', properties: COMPANY_PROP, required: [], additionalProperties: false },
    },
    run: async ({ ctx, data }, input) => {
      const keep = companyFilter(input);
      const read = await guarded(() => listMeetings(ctx));
      if ('error' in read) return read;
      const today = todayIst(data.now);
      const MOM_WORD = { none: 'Not uploaded', draft: 'Uploaded, not sent', sent: 'With the directors', locked: 'Signed' } as const;
      const rows = read
        .filter((m) => m.status === 'held' && m.momState !== 'locked' && keep(m))
        .sort((a, b) => a.momDue.localeCompare(b.momDue))
        .map((m) => ({
          id: m.id,
          engagementId: m.engagementId,
          company: m.companyName,
          meeting: label(m),
          date: m.meetingDate,
          momDue: m.momDue,
          minutes: MOM_WORD[m.momState],
          overdue: today > m.momDue,
          href: meetingHref(ctx.role, m.id),
        }));
      return { count: rows.length, top: rows.slice(0, MODEL_ROWS) };
    },
  },
  listBoardResolutionsPending: {
    definition: {
      name: 'listBoardResolutionsPending',
      description: 'Board resolutions that are not signed yet, per meeting: the resolution title, its status (draft, sent for signature) and how many directors have signed.',
      input_schema: {
        type: 'object',
        properties: { ...COMPANY_PROP, limit: { type: 'number', description: 'How many resolutions, default 8, max 20' } },
        required: [],
        additionalProperties: false,
      },
    },
    run: async ({ ctx }, input) => {
      const keep = companyFilter(input);
      const read = await guarded(() => listMeetings(ctx));
      if ('error' in read) return read;
      const withOpen = read
        .filter((m) => m.status !== 'cancelled' && m.resolutions.open > 0 && keep(m))
        .sort((a, b) => b.meetingDate.localeCompare(a.meetingDate));
      const details = await guarded(() => Promise.all(withOpen.slice(0, MAX_DETAIL_READS).map((m) => getMeeting(ctx, m.id))));
      if ('error' in details) return details;
      const rows = details.flatMap((m) =>
        m.documents
          .filter((d) => d.kind === 'resolution' && d.status !== 'locked')
          .map((d) => ({
            id: d.id,
            engagementId: m.engagementId,
            company: m.company.name,
            meeting: label(m),
            date: d.resolutionDate ?? m.meetingDate,
            title: d.title,
            status: d.status === 'sent' ? 'Sent for signature' : 'Draft',
            signed: `${d.signers.filter((x) => x.state === 'signed').length} of ${d.signers.length}`,
            href: meetingHref(ctx.role, m.id),
          })),
      );
      const total = withOpen.reduce((s, m) => s + m.resolutions.open, 0);
      return { count: Math.max(total, rows.length), top: rows.slice(0, numberArg(input, 'limit', MODEL_ROWS, 20)) };
    },
  },
};
