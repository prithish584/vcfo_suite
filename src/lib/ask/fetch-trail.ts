/**
 * THE FETCH DIAGRAM (owner, 16 Dec 2026: "whenever there is data being fetched from SharePoint or
 * Outlook or anywhere ... show the diagram, how the data is being pulled"). Each read an answer
 * made becomes one step: where it read (the source), what it did (searched, read, listed, checked),
 * how much came back ("3 files") and where in that source ("WebPT folder"). The chat draws the
 * steps as lines from each source's logo into Ask VCFO (`src/components/ask/visuals/FetchDiagram.tsx`).
 *
 * Pure and client-safe. Set by code only, never by the model: the answer path builds it from the
 * turn's tool results, the agent loop records it step by step (live while the run works).
 * It carries counts and names of places only, never file text, mail subjects or search words.
 */

export const FETCH_SOURCES = ['sharepoint', 'outlook', 'zoho', 'tally', 'gstzen', 'web', 'app'] as const;
export type FetchSource = (typeof FETCH_SOURCES)[number];

export const FETCH_ACTIONS = ['searched', 'read', 'listed', 'checked'] as const;
export type FetchAction = (typeof FETCH_ACTIONS)[number];

export const FETCH_STATUSES = ['reading', 'done', 'failed'] as const;
export type FetchStatus = (typeof FETCH_STATUSES)[number];

export interface FetchStep {
  source: FetchSource;
  action: FetchAction;
  /** How much came back ("3 files"); null while reading, after a failure or when the result has no count. */
  what?: string | null;
  /** Where in the source ("WebPT", "Your mailbox"); null when the source has one place only. */
  place?: string | null;
  status: FetchStatus;
  /** One short line on a failed read ("Not connected"). */
  note?: string | null;
}

export interface FetchTrail {
  steps: FetchStep[];
  /** True once the answer is written; a live trail animates until then. */
  done?: boolean;
}

/** The most steps kept on one answer; older ones drop off the front. */
export const FETCH_STEPS_MAX = 20;

export const FETCH_SOURCE_LABEL: Record<FetchSource, string> = {
  sharepoint: 'SharePoint',
  outlook: 'Outlook',
  zoho: 'Zoho',
  tally: 'Tally',
  gstzen: 'GSTZen',
  web: 'Web search',
  app: 'VCFO Suite',
};

/** Tools that read nothing (arithmetic, memory, the plan and the answer itself): no step. */
const NOT_A_FETCH = new Set(['calculate', 'render_answer', 'show_plan', 'searchMemory', 'proposeMemory']);

/** The source a tool reads, or null when the call is not a fetch. Unknown read tools read the app's own data. */
export function fetchSourceOf(toolName: string): FetchSource | null {
  if (!toolName || NOT_A_FETCH.has(toolName) || /memory/i.test(toolName)) return null;
  if (/sharepoint|clientfolder|clientfile/i.test(toolName)) return 'sharepoint';
  if (/mymail|mycalendar|outlook/i.test(toolName)) return 'outlook';
  if (/zoho/i.test(toolName)) return 'zoho';
  if (/tally/i.test(toolName)) return 'tally';
  if (/gst(?!in$)|gstzen|checkgstin/i.test(toolName)) return 'gstzen';
  if (/websearch|web_search/i.test(toolName)) return 'web';
  return 'app';
}

function actionOf(toolName: string): FetchAction {
  if (/^search|find/i.test(toolName)) return 'searched';
  if (/^read/i.test(toolName)) return 'read';
  if (/^check/i.test(toolName)) return 'checked';
  if (/^get/i.test(toolName) && !/s$/i.test(toolName.replace(/^get/i, ''))) return 'read';
  return 'listed';
}

/** What one item of a tool's result is called, singular and plural. */
const NOUNS: ReadonlyArray<[RegExp, string, string]> = [
  [/readClientFile/i, 'file', 'files'],
  [/clientfolders/i, 'folder', 'folders'],
  [/clientfolder/i, 'file', 'files'],
  [/findClient/i, 'match', 'matches'],
  [/mail/i, 'mail', 'mails'],
  [/calendar/i, 'event', 'events'],
  [/invoice/i, 'invoice', 'invoices'],
  [/contact/i, 'contact', 'contacts'],
  [/ledger/i, 'ledger', 'ledgers'],
  [/voucher/i, 'voucher', 'vouchers'],
  [/receipt/i, 'receipt', 'receipts'],
  [/notice/i, 'notice', 'notices'],
  [/returnstatus/i, 'return', 'returns'],
  [/gstin/i, 'GSTIN', 'GSTINs'],
  [/websearch/i, 'result', 'results'],
  [/resolution/i, 'resolution', 'resolutions'],
  [/minute/i, 'meeting', 'meetings'],
  [/filing|compliance|obligation|deadline|due/i, 'filing', 'filings'],
  [/task/i, 'task', 'tasks'],
  [/client|engagement|project/i, 'client', 'clients'],
  [/people|person|staff/i, 'person', 'people'],
  [/document|doc/i, 'document', 'documents'],
];

function nounFor(toolName: string, n: number): string {
  for (const [pattern, one, many] of NOUNS) if (pattern.test(toolName)) return n === 1 ? one : many;
  return n === 1 ? 'record' : 'records';
}

/** The number of items a result holds: its `count`, `total` or its first list. Null when it has none. */
export function countOf(result: unknown): number | null {
  if (Array.isArray(result)) return result.length;
  if (!result || typeof result !== 'object') return null;
  const r = result as Record<string, unknown>;
  for (const key of ['count', 'total']) {
    const v = r[key];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
  }
  for (const v of Object.values(r)) if (Array.isArray(v)) return v.length;
  return null;
}

const DEFAULT_PLACE: Partial<Record<FetchSource, string>> = { outlook: 'Your mailbox' };

function short(text: string, max = 40): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** The place in the source: the client a read was about, or the source's own default. Never search words. */
function placeOf(source: FetchSource, toolName: string, input: Record<string, unknown>, result: unknown): string | null {
  if (source === 'outlook') return /calendar/i.test(toolName) ? 'Your calendar' : 'Your mailbox';
  const r = (result && typeof result === 'object' ? result : {}) as Record<string, unknown>;
  for (const value of [r.company, r.folder, r.organisation, input.company, input.client]) {
    if (typeof value === 'string' && value.trim()) return short(value);
  }
  if (source === 'sharepoint' && /folders/i.test(toolName)) return 'Clients';
  return DEFAULT_PLACE[source] ?? null;
}

/** "Not connected" and the other short lines a failed read shows on hover. */
function failureNote(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const { error, connect } = result as { error?: unknown; connect?: unknown };
  if (typeof error !== 'string') return null;
  if (typeof connect === 'string' || /not_connected|reconnect|no_token|not_set_up|not_configured/i.test(error)) return 'Not connected';
  if (/no_match|no_file|not_found/i.test(error)) return 'Nothing found';
  if (/not_available|unavailable|timeout/i.test(error)) return 'Did not answer';
  if (/unreadable|no_text|too_large/i.test(error)) return 'Could not read it';
  return 'Could not read';
}

/** A step for a call that has just started (live trail). Null when the call is not a fetch. */
export function startedStep(toolName: string, input: Record<string, unknown> = {}): FetchStep | null {
  const source = fetchSourceOf(toolName);
  if (!source) return null;
  return { source, action: actionOf(toolName), what: null, place: placeOf(source, toolName, input, null), status: 'reading', note: null };
}

/** The step for a finished call. `result` may be the tool's object or its JSON text (the agent loop's form). */
export function fetchStepOf(call: { name: string; input?: Record<string, unknown>; result: unknown; isError?: boolean }): FetchStep | null {
  const source = fetchSourceOf(call.name);
  if (!source) return null;
  let result = call.result;
  if (typeof result === 'string') {
    try {
      result = JSON.parse(result);
    } catch {
      result = null;
    }
  }
  const input = call.input ?? {};
  // findClient looks in the app and in SharePoint; it counts as SharePoint once a folder matched.
  const matches = (result as { matches?: Array<{ source?: unknown }> } | null)?.matches;
  const fromFolders = call.name === 'findClient' && Array.isArray(matches) && matches.some((m) => m?.source === 'sharepoint');
  const from: FetchSource = fromFolders ? 'sharepoint' : source;
  const note = call.isError ? 'Could not read' : failureNote(result);
  const n = note ? null : /^readClientFile$/.test(call.name) ? 1 : countOf(result);
  return {
    source: from,
    action: actionOf(call.name),
    what: n === null ? null : `${n} ${nounFor(call.name, n)}`,
    place: placeOf(from, call.name, input, result),
    status: note ? 'failed' : 'done',
    note,
  };
}

/** The trail of a finished answer from its tool results, in call order. Null when nothing was fetched. */
export function fetchTrailFrom(records: ReadonlyArray<{ name: string; input?: unknown; result: unknown; isError?: boolean }>): FetchTrail | null {
  const steps: FetchStep[] = [];
  for (const record of records) {
    const step = fetchStepOf({
      name: record.name,
      input: record.input && typeof record.input === 'object' ? (record.input as Record<string, unknown>) : {},
      result: record.result,
      isError: record.isError,
    });
    if (step) steps.push(step);
  }
  return steps.length > 0 ? { steps: steps.slice(-FETCH_STEPS_MAX), done: true } : null;
}

/** A trail with `steps` added at the end, kept to the last `FETCH_STEPS_MAX`. */
export function withSteps(trail: FetchTrail | undefined, steps: readonly FetchStep[]): FetchTrail {
  const next = [...(trail?.steps ?? []), ...steps].slice(-FETCH_STEPS_MAX);
  return trail?.done ? { steps: next, done: true } : { steps: next };
}

/** The trail closed: reads still marked reading count as done, and the diagram stops animating. */
export function closeTrail(trail: FetchTrail): FetchTrail {
  return { steps: trail.steps.map((s) => (s.status === 'reading' ? { ...s, status: 'done' as const } : s)), done: true };
}

/** The diagram is on unless `ASK_FETCH_DIAGRAM=off`. */
export function fetchDiagramEnabled(env: Record<string, string | undefined>): boolean {
  return (env.ASK_FETCH_DIAGRAM ?? '').trim().toLowerCase() !== 'off';
}

/** The trail kept in an agent run's state, or null on an older row. */
export function fetchTrailOfState(state: unknown): FetchTrail | null {
  const trail = (state as { agent?: { fetches?: FetchTrail } } | null)?.agent?.fetches;
  if (!trail || !Array.isArray(trail.steps) || trail.steps.length === 0) return null;
  return trail;
}

/** One sentence for screen readers: "Read from SharePoint (3 files, WebPT) and Outlook (5 mails)." */
export function fetchTrailText(trail: FetchTrail): string {
  const parts = trail.steps.map((s) => {
    const bits = [s.status === 'failed' ? (s.note ?? 'could not read') : s.what, s.place].filter(Boolean);
    return `${FETCH_SOURCE_LABEL[s.source]}${bits.length ? ` (${bits.join(', ')})` : ''}`;
  });
  return `${trail.done ? 'Read from' : 'Reading from'} ${parts.join('; ')}.`;
}
