/**
 * Whether a chat message asks Ask VCFO to fill a client's compliance filings (filed dates, ARN, SRN,
 * challans and proofs) from the client's SharePoint evidence folder, `<client>/*- VCFO/Statutory
 * Payments & Filings`, and for which months:
 *
 *   "For WebPT India, fill the compliance filings from June to November 2026 from the Statutory
 *    Payments & Filings folder."                                   -> Jun 2026 to Nov 2026
 *   "attach the GST challans and ARNs for Acme from SharePoint"    -> every month the crawl reads
 *   "update the filed dates for Kestrel for October 2026 from the evidence folder"
 *
 * The request names a source to read. It is never a paste: before this rule the data router read
 * the request itself as a value and listed it under "I could not place this" (production, 13 Dec
 * 2026). A question about filings ("which filings are overdue?") is not a request. Pure, so the
 * pipeline and the tests read one answer; the company is matched to a project by the caller.
 */

export interface EvidenceRange {
  /** The first month, "2026-06", or null for every month the crawl reads. */
  from: string | null;
  /** The last month, "2026-11", or null for every month the crawl reads. */
  to: string | null;
}

const normal = (text: string) =>
  text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** The folder the onboarding crawl reads, by its own name. */
const EVIDENCE_FOLDER = /\bstatutory\s+payments?\s*(?:&|and|n)?\s*filings?\b/;
/** What the crawl fills: filings, their proofs and their numbers. */
const FILING_WORDS =
  /\b(?:compliance\s+filings?|filings?|returns?|challans?|proofs?|acknowledge?ments?|acks?|arns?|srns?|trrns?|filed\s+dates?|filing\s+dates?|evidence|compliances?|payments?)\b/;
/** Where the proofs are. */
const SOURCE_WORDS = /\b(?:share\s?point|folder|evidence\s+folder|drive)\b/;
/** What the person wants done with them. */
const VERB =
  /\b(?:fill|filled|populate|update|attach|record|mark|import|load|pull|fetch|get|read|take|bring|sync|match|add|apply|crawl|scan|upload|put|link)\b/;
/** A question about filings is answered by the reads, not by a crawl. */
const QUESTION = /^(?:how|what|whats|what's|why|when|where|which|who|is|are|does|do|did|has|have)\b/;

export function evidenceIntent(text: string, now: Date = new Date()): EvidenceRange | null {
  const t = normal(text);
  if (!t || t.length > 400) return null;
  if (QUESTION.test(t)) return null;
  if (!VERB.test(t)) return null;
  const named = EVIDENCE_FOLDER.test(t);
  if (!named && !(FILING_WORDS.test(t) && SOURCE_WORDS.test(t))) return null;
  return evidenceRangeFrom(text, now);
}

const MONTHS: ReadonlyArray<readonly [RegExp, number]> = [
  [/^jan(?:uary)?$/, 1],
  [/^feb(?:ruary)?$/, 2],
  [/^mar(?:ch)?$/, 3],
  [/^apr(?:il)?$/, 4],
  [/^may$/, 5],
  [/^june?$/, 6],
  [/^july?$/, 7],
  [/^aug(?:ust)?$/, 8],
  [/^sep(?:t(?:ember)?)?$/, 9],
  [/^oct(?:ober)?$/, 10],
  [/^nov(?:ember)?$/, 11],
  [/^dec(?:ember)?$/, 12],
];

const MONTH_TOKEN =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:[\s,'-]*((?:19|20)\d{2}))?/g;

function monthNumber(word: string): number | null {
  return MONTHS.find(([re]) => re.test(word))?.[1] ?? null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The months a message names: "June to November 2026", "Jun-Nov 2026", "from June 2026 to
 * November 2026", "for October 2026" or "FY 2026-27". A month with no year takes the year of the
 * other month, and the year before when it comes later in the calendar ("Nov to Feb 2027" is Nov
 * 2026 to Feb 2027). With no year at all, `now`'s year is used. No month gives null bounds.
 */
export function evidenceRangeFrom(text: string, now: Date = new Date()): EvidenceRange {
  const t = normal(text);
  const fy = /\bfy\s*(20\d{2})\s*[-/]\s*(\d{2}|20\d{2})\b/.exec(t);
  if (fy) {
    const start = Number(fy[1]);
    return { from: `${start}-04`, to: `${start + 1}-03` };
  }
  const found: Array<{ month: number; year: number | null }> = [];
  for (const m of t.matchAll(MONTH_TOKEN)) {
    const word = m[1]!;
    const year = m[2] ? Number(m[2]) : null;
    // "may" is also a verb: it counts as a month only with a year or inside a range.
    if (word === 'may' && year === null) {
      const around = t.slice(Math.max(0, (m.index ?? 0) - 6), (m.index ?? 0) + 10);
      if (!/(?:from|to|-|till|until|and)\s*may|may\s*(?:to|-|till|until|and)\b/.test(around)) continue;
    }
    const month = monthNumber(word);
    if (month) found.push({ month, year });
    if (found.length === 2) break;
  }
  if (found.length === 0) return { from: null, to: null };
  const fallbackYear = now.getUTCFullYear();
  const [first, second] = [found[0]!, found[1] ?? found[0]!];
  const endYear = second.year ?? first.year ?? fallbackYear;
  const startYear = first.year ?? (first.month > second.month ? endYear - 1 : endYear);
  let from = `${startYear}-${pad(first.month)}`;
  let to = `${endYear}-${pad(second.month)}`;
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Jun 2026" from "2026-06". */
export function monthLabel(month: string): string {
  return `${SHORT_MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** "Jun 2026 to Nov 2026", "Oct 2026", or "every month the folder holds". */
export function rangeLabel(range: EvidenceRange): string {
  if (!range.from || !range.to) return 'every month the folder holds';
  return range.from === range.to ? monthLabel(range.from) : `${monthLabel(range.from)} to ${monthLabel(range.to)}`;
}

/**
 * The message with its months and the folder's own name taken out, for finding the client: "to
 * November" and "Statutory Payments & Filings" are not company names. A leading "For" is written
 * "for", so "For Zeta Industries, fill ..." still names Zeta Industries when no project matches.
 */
export function companyText(text: string): string {
  return text
    .replace(/\bstatutory\s+payments?\s*(?:&|and|n)?\s*filings?\b/gi, ' ')
    .replace(/\bfy\s*20\d{2}\s*[-/]\s*(?:\d{2}|20\d{2})\b/gi, ' ')
    .replace(new RegExp(MONTH_TOKEN.source, 'gi'), ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/^\s*For\b/, 'for')
    .replace(/\s+/g, ' ')
    .trim();
}
