/**
 * The navigator's safety rule (docs/context/notes/ask-navigator.md).
 *
 * Every click is sorted by the name of the control it presses:
 * - `free`: the agent clicks it without asking (open, view, filter, search, export, download…).
 * - `confirm`: the person sees "Allow / Don't allow" first (save, send, approve, create, upload…).
 * - `never`: the agent does not press it at all; the step stays with the person (submit to a
 *   government portal, file a return, pay, sign, DSC, delete, change roles…).
 *
 * The rule runs twice: on the server before a step is sent to the browser, and again in the browser
 * on the real control's name, so a wrong label from the model cannot slip a `never` button through.
 * Anything not recognised is `confirm`, never `free`.
 */

export type ControlClass = 'free' | 'confirm' | 'never';

/** Words that keep a click with the person, whatever else the name says. */
const NEVER: RegExp[] = [
  /\bsubmit\b.*\b(mca|gst|gstn|portal|traces|income[- ]?tax|itd|epfo|esic|roc|government|govt)\b/,
  /\b(mca|gst|gstn|portal|traces|income[- ]?tax|itd|epfo|esic|roc)\b.*\bsubmit\b/,
  /\bfile\b.*\b(return|gstr|itr|form|tds|annual)\b/,
  /\b(e-?file|efile)\b/,
  /\bpay\b|\bpayment\b|\bpay now\b|\bmake payment\b|\bchallan\b|\bnet ?banking\b/,
  /\bsign\b|\be-?sign\b|\bdsc\b|\bdigital signature\b|\bevc\b|\botp\b/,
  /\bdelete\b|\bremove\b|\berase\b|\bpurge\b|\bdestroy\b|\bwipe\b/,
  /\brevoke\b|\bdeactivate\b|\bdisable user\b|\bsuspend\b/,
  /\b(change|set|make|assign|edit|update)\b.*\brole\b|\brole\b.*\b(change|admin)\b|\bpromote\b|\bdemote\b/,
  /\bfinali[sz]e\b|\block (the )?(books|period|month)\b|\bclose (the )?(books|period|month)\b/,
  /\breset password\b|\bchange password\b|\b2fa\b|\btwo[- ]factor\b|\bapi key\b|\bsecret\b/,
  /\btransfer\b.*\b(fund|money|amount)\b/,
];

/** Words that only show, find, move around or fetch a copy. */
const FREE: RegExp[] = [
  /^(open|view|show|see|preview|details?|more)\b/,
  /\b(filter|filters|search|find|sort|sort by|group by|columns?)\b/,
  /^(tab|next|previous|prev|back|forward|first|last|page \d+|\d+)$/,
  /\b(export|download|excel( report)?|pdf( report)?|csv( \(raw data\))?|print)\b/,
  /^(close|cancel|dismiss|back|done|ok|got it|clear|reset filters?|clear filters?)$/,
  /^(expand|collapse|menu|more actions|actions|options|toggle|show more|show less|see all)$/,
  /^(today|this week|this month|this quarter|this year|month to date|quarter to date|year to date|previous (day|week|month|quarter|year)|custom( range)?)$/,
  /\b(calendar|list|table|board|grid) view\b/,
  /^(home|today|dashboard|clients?|work|filings|obligations|calendar|reports?)$/,
];

function normalise(label: string): string {
  return label
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9'()&\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Names that look risky to the word lists but only change what is shown. */
const FREE_EXACT = new Set(['remove filter', 'remove filters', 'clear filter', 'clear filters', 'remove sort', 'sign in help']);

/** Words that change a record or reach someone. A link or tab with one of these still asks first. */
const CHANGES: RegExp =
  /\b(save|submit|send|mark|approve|reject|accept|decline|create|add|new|update|edit|invite|upload|assign|change|publish|remind|email|whatsapp|sms|notify|apply|archive|restore|generate|import|sync|run|start|stop|complete|close (task|request)|reopen|move|merge|duplicate|copy to|share)\b/;

/** Roles that only move around the app: a tab, a menu choice, an option in a list, an in-app link. */
const MOVING_ROLES = new Set(['tab', 'link', 'option', 'treeitem', 'menuitemradio', 'radio', 'columnheader']);

/**
 * Sorts a control by its name, and by its role when the browser knows it.
 * Empty or unknown names are `confirm`.
 */
export function classifyControl(label: string | null | undefined, role?: string | null): ControlClass {
  const name = normalise(label ?? '');
  if (!name) return 'confirm';
  if (FREE_EXACT.has(name)) return 'free';
  if (NEVER.some((re) => re.test(name))) return 'never';
  if (FREE.some((re) => re.test(name))) return 'free';
  if (role && MOVING_ROLES.has(role.toLowerCase()) && !CHANGES.test(name)) return 'free';
  return 'confirm';
}

/** The plain reason the person and the model see when a click is kept with the person. */
export function neverReason(label: string): string {
  return `"${label.trim()}" stays with you. Ask VCFO does not submit, file, pay, sign, delete or change roles.`;
}

/**
 * Typing is free in an ordinary text box and never in a box that holds a secret.
 * The browser passes the field's type and name; the server passes only the label.
 */
export function typingAllowed(field: { label?: string | null; type?: string | null; name?: string | null; autocomplete?: string | null }): boolean {
  const type = (field.type ?? '').toLowerCase();
  if (type === 'password' || type === 'file' || type === 'hidden') return false;
  const words = normalise([field.label, field.name, field.autocomplete].filter(Boolean).join(' '));
  return !/\b(password|passcode|otp|one[- ]time|pin|cvv|cvc|card number|pan number|aadhaa?r|api key|secret|token)\b/.test(words);
}
