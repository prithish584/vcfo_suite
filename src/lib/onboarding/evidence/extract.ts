import type { ChallanCin, EvidenceFacts } from './types';

/**
 * EVIDENCE EXTRACT — the numbers a proof file carries, read from its text (plan M4).
 *
 * The text comes from `pdfText` (`src/lib/ask/ingest/pdf-text.ts`), which runs locally and costs
 * nothing; a scanned PDF gives almost no text and so no facts. Everything else here is pure:
 * text in, facts out. It reads:
 *   - the challan identification number (CIN) of an income-tax challan: the 7-digit BSR code, the
 *     deposit date and the 5-digit challan serial, from labelled fields or from a 20-digit number labelled CIN;
 *   - the deposit or payment date and the amount paid;
 *   - the filing date of a return, from its acknowledgement or receipt;
 *   - a GST acknowledgement reference number (ARN), such as "AA360526012345X";
 *   - a TRACES token or provisional receipt number of a TDS or TCS return (15 digits);
 *   - an EPFO TRRN of a PF challan (13 digits).
 * A field is set only when the text holds it clearly; nothing is guessed.
 */

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const pad = (n: number) => String(n).padStart(2, '0');

/** An ISO date from a day, month and year, or null when that day does not exist. */
function isoDate(day: number, month: number, year: number): string | null {
  if (year < 100) year += 2000;
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * A date as Indian documents write it, day first: "07-May-2026", "7 May 2026", "07/05/2026",
 * "07.05.26", "07-MAY-26", or an ISO "2026-05-07". Returns an ISO date or null.
 */
export function parseDocumentDate(text: string): string | null {
  const t = text.trim();
  let m = /^(20\d{2})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return isoDate(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[\s\-/.]*([a-z]{3,9})[\s\-/.,]*(\d{2}|\d{4})(?!\d)/i.exec(t);
  if (m) {
    const month = MONTHS[m[2]!.toLowerCase().slice(0, m[2]!.toLowerCase().startsWith('sept') ? 4 : 3)];
    return month ? isoDate(Number(m[1]), month, Number(m[3])) : null;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?!\d)/.exec(t);
  if (m) return isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

/** A date written somewhere in a short piece of text. */
const DATE_IN_TEXT =
  /(20\d{2}-\d{1,2}-\d{1,2}|\d{1,2}[\s\-/.]*(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s\-/.,]*(?:\d{4}|\d{2})(?!\d)|\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})(?!\d))/i;

/** The value written after a label: on the same line after ":" or "-", or on the next line. */
function afterLabel(text: string, label: RegExp, value: RegExp): string | null {
  const re = new RegExp(`(?:${label.source})\\s*(?:[:\\-–.]|no\\.?|number)?\\s*[:\\-–]?\\s*(${value.source})`, 'gi');
  const m = re.exec(text);
  return m?.[m.length - 1] ?? null;
}

/** Collapses runs of spaces and tabs so labels and values written apart still meet. */
function tidy(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
}

const DEPOSIT_DATE_LABEL = /(?:date\s+of\s+(?:deposit|payment|tender)|deposit\s+date|tender\s+date|payment\s+date|paid\s+on|challan\s+date)/;

/** The date the tax was deposited or paid. */
export function extractDepositDate(text: string): string | null {
  const t = tidy(text);
  const raw = afterLabel(t, DEPOSIT_DATE_LABEL, DATE_IN_TEXT);
  return raw ? parseDocumentDate(raw) : null;
}

const FILED_DATE_LABEL =
  /(?:date\s+of\s+(?:filing|submission|acceptance|acknowledge?ment)|filing\s+date|filed\s+on|submission\s+date|submitted\s+on|acknowledge?ment\s+date|arn\s+date)/;

/**
 * The date a return was filed. A labelled filing date wins ("Date of filing", "Filed on",
 * "Date of submission"). A receipt or acknowledgement that has only a bare "Date :" line at the
 * start of a line, as a TDS provisional receipt does, gives that date. Any other text gives none.
 */
export function extractFiledDate(text: string): string | null {
  const t = tidy(text);
  const raw = afterLabel(t, FILED_DATE_LABEL, DATE_IN_TEXT);
  if (raw) return parseDocumentDate(raw);
  if (!/provisional\s+receipt|acknowledge?ment/i.test(t)) return null;
  const line = /^\s*date\s*[:\-–]\s*(.+)$/im.exec(t);
  const found = line ? DATE_IN_TEXT.exec(line[1]!) : null;
  return found ? parseDocumentDate(found[1]!) : null;
}

/** The 7-digit BSR code of the bank branch. */
function extractBsr(text: string): string | null {
  return afterLabel(text, /bsr\s*code/, /\d{7}(?!\d)/);
}

/** The 5-digit challan serial number. */
function extractSerial(text: string): string | null {
  const raw = afterLabel(text, /challan\s*(?:serial|sl\.?|sr\.?)?\s*(?:no\.?|number)/, /\d{1,5}(?!\d)/);
  return raw ? raw.padStart(5, '0') : null;
}

/**
 * The challan identification number of an income-tax challan. Labelled fields (BSR code, date of
 * deposit, challan serial) win; otherwise a 20-digit number labelled CIN is split into its parts.
 * An unlabelled long number is never read as a CIN, because bank reference numbers look the same.
 */
export function extractChallanCin(text: string): ChallanCin | null {
  const t = tidy(text);
  const bsr = extractBsr(t);
  const date = extractDepositDate(t);
  const serial = extractSerial(t);
  if (bsr && date && serial) {
    return { bsrCode: bsr, depositDate: date, serial, cin: `${bsr}${date.slice(8, 10)}${date.slice(5, 7)}${date.slice(0, 4)}${serial}` };
  }
  const labelled = afterLabel(t, /\bcin\b/, /\d{20}(?!\d)/);
  if (!labelled) return null;
  const m = /^(\d{7})(\d{2})(\d{2})(20\d{2})(\d{5})$/.exec(labelled);
  if (!m) return null;
  const depositDate = isoDate(Number(m[2]), Number(m[3]), Number(m[4]));
  if (!depositDate) return null;
  return { bsrCode: m[1]!, depositDate, serial: m[5]!, cin: labelled };
}

/** "1,23,456.50" or "123456" → "123456.50" / "123456.00"; null for anything else. */
export function normaliseAmount(raw: string): string | null {
  const cleaned = raw.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ''] = cleaned.split('.');
  const value = `${String(Number(whole))}.${fraction.padEnd(2, '0')}`;
  return Number(value) > 0 ? value : null;
}

const AMOUNT = /(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/;
const AMOUNT_LABELS: readonly RegExp[] = [
  /total\s+amount\s+paid/,
  /amount\s+paid/,
  /total\s+(?:tax\s+)?amount(?:\s*\((?:in\s+)?(?:rs\.?|₹|inr)\))?/,
  /amount\s*\((?:in\s+)?(?:rs\.?|₹|inr)\)/,
  /grand\s+total/,
  /\btotal\b(?:\s*\((?:in\s+)?(?:rs\.?|₹|inr)\))?/,
  /amount/,
];

/** The amount paid, from the most specific label first ("Total amount paid", then "Amount"). */
export function extractAmount(text: string): string | null {
  const t = tidy(text);
  for (const label of AMOUNT_LABELS) {
    const raw = afterLabel(t, label, AMOUNT);
    const value = raw ? normaliseAmount(raw.replace(/^(?:₹|rs\.?|inr)\s*/i, '')) : null;
    if (value) return value;
  }
  return null;
}

/**
 * A GST acknowledgement reference number: "AA", the 2-digit state code, the month and year (MMYY),
 * then six to eight letters or digits ("AA360526012345X"). A labelled ARN wins over one found loose.
 */
export function extractGstArn(text: string): string | null {
  const t = tidy(text);
  const shape = /AA\d{2}(?:0[1-9]|1[0-2])\d{2}[0-9A-Z]{6,8}(?![0-9A-Z])/;
  const labelled = afterLabel(t, /\barn\b|acknowledge?ment\s+reference\s+(?:no\.?|number)/, shape);
  if (labelled) return labelled.toUpperCase();
  const loose = new RegExp(`(?<![0-9A-Z])${shape.source}`).exec(t);
  return loose ? loose[0] : null;
}

/** The 15-digit token or provisional receipt number of a TDS or TCS return filed on TRACES or the NSDL network. */
export function extractTracesToken(text: string): string | null {
  return afterLabel(tidy(text), /(?:token|provisional\s+receipt|receipt)\s*(?:no\.?|number)?/, /\d{15}(?!\d)/);
}

/** The 13-digit temporary return reference number of an EPFO challan. */
export function extractTrrn(text: string): string | null {
  return afterLabel(tidy(text), /\btrrn\b|temporary\s+return\s+reference\s+(?:no\.?|number)/, /\d{13}(?!\d)/);
}

/** Every fact the text holds. Only the fields found are set. */
export function extractEvidenceFacts(text: string): EvidenceFacts {
  const facts: EvidenceFacts = {};
  if (!text.trim()) return facts;
  const challanCin = extractChallanCin(text);
  if (challanCin) facts.challanCin = challanCin;
  const depositDate = challanCin?.depositDate ?? extractDepositDate(text);
  if (depositDate) facts.depositDate = depositDate;
  const filedDate = extractFiledDate(text);
  if (filedDate) facts.filedDate = filedDate;
  const amount = extractAmount(text);
  if (amount) facts.amount = amount;
  const arn = extractGstArn(text);
  if (arn) facts.arn = arn;
  const tracesToken = extractTracesToken(text);
  if (tracesToken) facts.tracesToken = tracesToken;
  const trrn = extractTrrn(text);
  if (trrn) facts.trrn = trrn;
  return facts;
}

/**
 * The facts of a PDF, read with the local `pdfText`. A PDF that cannot be read gives no facts, so
 * one broken file never stops a scan. `pdfText` is loaded only here, so the pure readers above can
 * be used without the PDF library.
 */
export async function extractFromPdf(bytes: Uint8Array): Promise<{ facts: EvidenceFacts; pages: number; textLength: number }> {
  try {
    const { pdfText } = await import('@/lib/ask/ingest/pdf-text');
    const { text, pages } = await pdfText(bytes);
    return { facts: extractEvidenceFacts(text), pages, textLength: text.trim().length };
  } catch {
    return { facts: {}, pages: 0, textLength: 0 };
  }
}
