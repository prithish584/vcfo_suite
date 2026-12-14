import { properNameCase } from '@/lib/names/name-casing';
import { longDate, noticeDate, noticeTime } from './dates';
import type { AgendaItem, MeetingMode, MeetingType } from './model';
import { quorumNeeded } from './rules';

/**
 * MINUTES DRAFT — the first draft of the minutes of a board meeting, built from what VCFO Suite
 * already holds: the agenda as it went out, the directors' replies (who attended and who asked
 * for leave), the chairperson (the notice's signatory) and the meeting's date, time and place.
 * The lead downloads it as a Word file on the client's letterhead, finishes the square-bracket
 * fields and the wording of each resolution, and uploads the final copy on the MoM tab as before.
 *
 * Pure: no React and no db, so the route and the tests share it.
 */

export interface MinutesInput {
  companyName: string;
  meetingNo: string;
  meetingType: MeetingType;
  meetingDate: string;
  meetingTime: string;
  secondZone: { label: string; time: string } | null;
  mode: MeetingMode;
  venue: string;
  /** The agenda as it went out (fixed items in place). */
  agenda: AgendaItem[];
  /** The directors on record, for the designation and DIN. */
  directors: Array<{ id: string; name: string; din: string | null; designation: string }>;
  /** One row per invited director: 'yes' attended, 'no' asked for leave, null not known. */
  replies: Array<{ directorId: string; name: string; din: string | null; reply: 'yes' | 'no' | null }>;
  /** The notice's signatory, who usually chairs; null when none was picked. */
  chairDirectorId: string | null;
}

export interface MinutesPerson {
  name: string;
  line: string;
  confirm: boolean;
}

export interface MinutesItem {
  n: string;
  heading: string;
  subs: Array<{ n: string; text: string }>;
  /** Plain paragraphs of the record. */
  record: string[];
  /** The resolution paragraphs, when the item needs a resolution. */
  resolution: string[];
}

export interface MinutesDoc {
  title: string;
  meta: Array<[string, string]>;
  present: MinutesPerson[];
  absent: MinutesPerson[];
  items: MinutesItem[];
  closing: string;
  signature: string[];
}

/** Library items whose minutes have a set wording. */
const CHAIR = 'BM-001';
const QUORUM = 'BM-002';
const LEAVE = 'BM-003';
const ATTENDANCE = 'BM-010';
const OTHER_BUSINESS = 'BM-011';

/** The enabling clause most board resolutions carry. */
export const ENABLING_CLAUSE =
  'RESOLVED FURTHER THAT any Director of the Company be and is hereby authorised to sign and file the necessary forms and documents and to do all such acts, deeds and things as may be necessary to give effect to this resolution.';

function timeLine(input: Pick<MinutesInput, 'meetingTime' | 'secondZone'>): string {
  const ist = `${noticeTime(input.meetingTime)} IST`;
  return input.secondZone ? `${ist} / ${noticeTime(input.secondZone.time)} ${input.secondZone.label}` : ist;
}

function placeOf(input: Pick<MinutesInput, 'mode' | 'venue'>): { phrase: string; meta: string } {
  const venue = input.venue?.trim() || '[registered office address]';
  if (input.mode === 'in_person') return { phrase: `at ${venue}`, meta: venue };
  if (input.mode === 'hybrid') return { phrase: `at ${venue} and through Video Conferencing ("VC")`, meta: `${venue} and through Video Conferencing ("VC")` };
  return {
    phrase: `through Video Conferencing ("VC"), deemed to be held at the Registered Office of the Company at ${venue}`,
    meta: 'Through Video Conferencing ("VC") / Other Audio-Visual Means ("OAVM"), deemed to be held at the Registered Office of the Company.',
  };
}

const sentence = (t: string) => (/[.?!]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

/** "A, B and C" */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** An agenda item that only takes note of something needs no resolution. */
function isNoting(text: string): boolean {
  return /^to\s+(take\s+note|note|review|discuss|ascertain|confirm the presence)/i.test(text.trim());
}

/**
 * The first line of the resolution, worded from the agenda item where it says what is approved
 * ("To consider and approve the opening of a bank account" gives "RESOLVED THAT the Board hereby
 * approves the opening of a bank account."). Any other item gets a field for the lead to fill.
 */
const THIRD_PERSON: Record<string, string> = {
  approve: 'approves',
  adopt: 'adopts',
  ratify: 'ratifies',
  authorise: 'authorises',
  authorize: 'authorises',
  appoint: 'appoints',
  accept: 'accepts',
};

export function resolutionLine(agendaText: string): string {
  const t = agendaText.trim().replace(/\.\s*$/, '');
  const m = t.match(/^to\s+(?:consider\s+and\s+(?:if\s+thought\s+fit,?\s+)?)?(approve|adopt|ratify|authorise|authorize|appoint|accept)\s+(.+)$/i);
  if (m) {
    const third = THIRD_PERSON[m[1]!.toLowerCase()] ?? `${m[1]!.toLowerCase()}s`;
    return `RESOLVED THAT the Board hereby ${third} ${m[2]}.`;
  }
  return `RESOLVED THAT [wording of the resolution on: ${t}].`;
}

export function buildMinutes(raw: MinutesInput): MinutesDoc {
  const companyName = properNameCase(raw.companyName);
  const dirById = new Map(raw.directors.map((d) => [d.id, d]));
  const person = (r: MinutesInput['replies'][number], confirm: boolean): MinutesPerson => {
    const d = dirById.get(r.directorId);
    const name = properNameCase(d?.name ?? r.name);
    const din = d?.din ?? r.din;
    const role = d?.designation?.trim() || 'Director';
    return { name, line: `${name}, ${role}${din ? ` (DIN: ${din})` : ''}${confirm ? ' [confirm attendance]' : ''}`, confirm };
  };
  const present = [
    ...raw.replies.filter((r) => r.reply === 'yes').map((r) => person(r, false)),
    ...raw.replies.filter((r) => r.reply === null).map((r) => person(r, true)),
  ];
  const absent = raw.replies.filter((r) => r.reply === 'no').map((r) => person(r, false));
  const unknown = present.some((p) => p.confirm);

  const chairReply = raw.replies.find((r) => r.directorId === raw.chairDirectorId && r.reply !== 'no');
  const chair = chairReply ? person(chairReply, false).name : present[0]?.name ?? '[name of the Chairperson]';

  const needed = quorumNeeded(raw.replies.length);
  const sure = present.filter((p) => !p.confirm).length;
  const place = placeOf(raw);
  const first = raw.meetingType === 'first';

  const items: MinutesItem[] = raw.agenda.map((a, i) => {
    const n = String(i + 1);
    const heading = sentence(a.text);
    const subs = a.subs.map((s, j) => ({ n: `${n}.${j + 1}`, text: s.trim() }));
    const item = (record: string[], resolution: string[] = []): MinutesItem => ({ n, heading, subs, record, resolution });
    switch (a.libraryId) {
      case CHAIR:
        return item([
          first
            ? `The Directors present unanimously elected ${chair} as the Chairperson of the Meeting. ${chair} took the Chair.`
            : `${chair} took the Chair and presided over the Meeting.`,
        ]);
      case QUORUM:
        return item([
          sure >= needed
            ? `The Chairperson ascertained that the requisite quorum of ${needed} Directors was present throughout the Meeting and called the Meeting to order.`
            : `The Chairperson ascertained that the requisite quorum of ${needed} Directors was present throughout the Meeting and called the Meeting to order. [Check: ${sure} of the Directors are recorded as present.]`,
        ]);
      case LEAVE:
        return item([
          absent.length
            ? `Leave of absence was granted to ${joinNames(absent.map((p) => p.name))}, who had requested it.`
            : unknown
              ? 'Leave of absence was granted to [names of the Directors who did not attend, or delete this line].'
              : 'All the Directors were present, so no leave of absence was required.',
        ]);
      case ATTENDANCE:
        return item(['The Board took note of the attendance and the mode of participation of the Directors, as recorded above.']);
      case OTHER_BUSINESS:
        return item(['No other business was taken up.']);
      default:
        if (isNoting(a.text)) return item(['The Board took note of the same.']);
        return item(
          ['The Board discussed the matter. On a motion duly made and seconded, the following resolution was passed unanimously:'],
          [resolutionLine(a.text), ENABLING_CLAUSE],
        );
    }
  });

  return {
    title: `MINUTES OF THE ${first ? 'FIRST ' : ''}MEETING OF THE BOARD OF DIRECTORS OF ${companyName.toUpperCase()} HELD ON ${noticeDate(raw.meetingDate).toUpperCase()} AT ${timeLine(raw)} ${place.phrase.toUpperCase()}`,
    meta: [
      ['MEETING NO:', raw.meetingNo],
      ['DATE & TIME:', `${longDate(raw.meetingDate)} at ${timeLine(raw)}`],
      ['VENUE/MODE:', place.meta],
    ],
    present,
    absent,
    items,
    closing: 'There being no other business, the Meeting concluded at [time] with a vote of thanks to the Chair.',
    signature: ['Chairperson', chair, 'Date of signing: [date]', 'Place: [place]'],
  };
}

/** Plain text of the whole draft, for tests. */
export function minutesText(doc: MinutesDoc): string {
  return [
    doc.title,
    ...doc.meta.map(([k, v]) => `${k} ${v}`),
    'PRESENT:',
    ...doc.present.map((p, i) => `${i + 1}. ${p.line}`),
    'LEAVE OF ABSENCE:',
    ...(doc.absent.length ? doc.absent.map((p, i) => `${i + 1}. ${p.line}`) : ['None']),
    ...doc.items.flatMap((it) => [`${it.n}. ${it.heading}`, ...it.subs.map((s) => `${s.n} ${s.text}`), ...it.record, ...it.resolution]),
    doc.closing,
    ...doc.signature,
  ].join('\n');
}
