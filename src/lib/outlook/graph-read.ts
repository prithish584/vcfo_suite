import 'server-only';

import { GraphError } from '@/lib/sharepoint/graph';

/**
 * The few Microsoft Graph calls that read the signed-in person's own mail and calendar (delegated
 * Mail.Read and Calendars.Read). Read only: nothing here sends, moves, flags or marks a message as
 * read. Every path starts at `/me`, so the token can only ever reach its owner's mailbox; there is
 * no `/users/{id}` call here on purpose. The token comes from `getGraphMailAccess` in the Outlook
 * connection repository and never leaves the server.
 */

const GRAPH = 'https://graph.microsoft.com/v1.0';
const IST = 'India Standard Time';

async function getJson<T>(access: string, url: string, prefer?: string): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${access}` };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new GraphError(`graph_${res.status}`, res.status);
  return (await res.json()) as T;
}

interface GraphAddress {
  emailAddress?: { name?: string; address?: string };
}

export interface GraphMessageSummary {
  id: string;
  subject?: string | null;
  from?: GraphAddress | null;
  receivedDateTime?: string | null;
  bodyPreview?: string | null;
  webLink?: string | null;
}

export interface GraphMessage extends GraphMessageSummary {
  toRecipients?: GraphAddress[];
  ccRecipients?: GraphAddress[];
  body?: { contentType?: string; content?: string } | null;
  hasAttachments?: boolean;
}

export interface GraphAttachmentName {
  name?: string | null;
  contentType?: string | null;
  size?: number | null;
  isInline?: boolean | null;
}

export interface GraphEvent {
  id: string;
  subject?: string | null;
  start?: { dateTime?: string; timeZone?: string } | null;
  end?: { dateTime?: string; timeZone?: string } | null;
  location?: { displayName?: string } | null;
  organizer?: GraphAddress | null;
  isAllDay?: boolean | null;
  isCancelled?: boolean | null;
  isOnlineMeeting?: boolean | null;
  webLink?: string | null;
}

export interface MailSearch {
  /** Free words, for example "MGT-7 Kestrel". */
  query?: string;
  /** A sender's name or address. */
  from?: string;
  /** Calendar days, `YYYY-MM-DD`, both inclusive. */
  fromDate?: string;
  toDate?: string;
  top: number;
}

/** A KQL term cannot hold a double quote: it would end the whole `$search` string. */
const kqlSafe = (value: string) => value.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();

const dayAfter = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

const SUMMARY_FIELDS = 'id,subject,from,receivedDateTime,bodyPreview,webLink';

/**
 * Messages in the person's own mailbox. With words or a sender, Graph's `$search` (KQL) is used,
 * which also takes the date range (`received>=`), and returns the best matches first. With neither,
 * the newest messages in the range come back by date.
 */
export async function graphSearchMyMail(access: string, input: MailSearch): Promise<GraphMessageSummary[]> {
  const params = new URLSearchParams({ $top: String(input.top), $select: SUMMARY_FIELDS });
  const words = kqlSafe(input.query ?? '');
  const from = kqlSafe(input.from ?? '');
  if (words || from) {
    const terms = [
      words,
      from ? `from:${from.includes(' ') ? `(${from})` : from}` : '',
      input.fromDate ? `received>=${input.fromDate}` : '',
      input.toDate ? `received<${dayAfter(input.toDate)}` : '',
    ].filter(Boolean);
    params.set('$search', `"${terms.join(' ')}"`);
  } else {
    const filters = [
      input.fromDate ? `receivedDateTime ge ${input.fromDate}T00:00:00+05:30` : '',
      input.toDate ? `receivedDateTime lt ${dayAfter(input.toDate)}T00:00:00+05:30` : '',
    ].filter(Boolean);
    if (filters.length > 0) params.set('$filter', filters.join(' and '));
    params.set('$orderby', 'receivedDateTime desc');
  }
  const page = await getJson<{ value: GraphMessageSummary[] }>(access, `${GRAPH}/me/messages?${params.toString()}`);
  return page.value ?? [];
}

/** One message of the person's own mailbox, its body as plain text, and its attachments' names only. */
export async function graphReadMyMail(access: string, id: string): Promise<{ message: GraphMessage; attachments: GraphAttachmentName[] }> {
  const base = `${GRAPH}/me/messages/${encodeURIComponent(id)}`;
  const select = `${SUMMARY_FIELDS},toRecipients,ccRecipients,body,hasAttachments`;
  const message = await getJson<GraphMessage>(access, `${base}?$select=${select}`, 'outlook.body-content-type="text"');
  if (!message.hasAttachments) return { message, attachments: [] };
  // `$select` leaves out contentBytes, so no attachment's bytes are ever downloaded.
  const list = await getJson<{ value: GraphAttachmentName[] }>(access, `${base}/attachments?$select=name,contentType,size,isInline&$top=50`);
  return { message, attachments: list.value ?? [] };
}

/** The person's own calendar between two calendar days (both inclusive), in India time. */
export async function graphListMyCalendar(access: string, input: { fromDate: string; toDate: string; top: number }): Promise<GraphEvent[]> {
  const params = new URLSearchParams({
    // Without an offset Graph reads these as UTC; the days are Indian calendar days.
    startDateTime: `${input.fromDate}T00:00:00+05:30`,
    endDateTime: `${dayAfter(input.toDate)}T00:00:00+05:30`,
    $select: 'id,subject,start,end,location,organizer,isAllDay,isCancelled,isOnlineMeeting,webLink',
    $orderby: 'start/dateTime',
    $top: String(input.top),
  });
  const page = await getJson<{ value: GraphEvent[] }>(access, `${GRAPH}/me/calendarView?${params.toString()}`, `outlook.timezone="${IST}"`);
  return page.value ?? [];
}
