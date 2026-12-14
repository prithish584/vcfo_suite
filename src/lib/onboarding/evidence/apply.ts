import { EVIDENCE_MAX_COPY_BYTES, type EvidenceClassification, type EvidenceFacts, type EvidenceKind, type EvidenceOutcome, type EvidenceRoute } from './types';

/**
 * EVIDENCE APPLY RULES — the pure decisions of the evidence step (plan M4, "Apply"). The
 * repository (`src/db/repositories/compliance-evidence.ts`) does the reads and writes; this file
 * only says what they should be:
 *   - what the crawl records for one file (`crawlOutcomeOf`): proposed, unmapped, skipped for a
 *     working or a month before the track-from month, or too large to copy (over 15 MB);
 *   - which file gives a filing its filed date (`chooseFiledDate`). A payment (TDS, PF, PT, NPS,
 *     advance tax) is filed on the day its challan was paid. A return is filed on the day its
 *     acknowledgement or receipt says; a challan's payment date is never a return's filed date;
 *   - which reference and amount the filing details get (`detailsFromEvidence`). Only empty
 *     fields are filled, so nothing a person typed is overwritten;
 *   - whether a SharePoint address may be kept on a proof (`webUrlWithoutIdentity`). An address
 *     that holds a PAN, TAN or Aadhaar number is not stored; the drive and item ids still are.
 * Nothing here reads the database or the network.
 */

/** Files larger than this are listed with a reason and never copied (the proof store's own limit too). */
export const EVIDENCE_COPY_LIMIT_BYTES = EVIDENCE_MAX_COPY_BYTES;

export interface CrawlOutcome {
  outcome: Extract<EvidenceOutcome, 'proposed' | 'unmapped' | 'skipped' | 'too_large' | 'held'>;
  message: string;
  /**
   * True when the file goes only outside the calendar (the vault or the labour registers), so it
   * is applied on its own and not with a filing. The listing stores no period key for it.
   */
  routeOnly?: boolean;
}

const MB = 1024 * 1024;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "April 2026" from "2026-04". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-');
  return `${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

/** One sentence per copy outside the calendar, for the review and the result. */
export function routePlanText(routes: readonly EvidenceRoute[]): string {
  return routes
    .map((r) =>
      r.to === 'vault'
        ? `File in the documents vault under ${r.category}, for staff only.`
        : r.month
          ? `File as the paysheet of ${monthLabel(r.month)} in the labour registers.`
          : 'No month was found in the folder or file name, so it cannot go to the labour registers.',
    )
    .join(' ');
}

/** True when the file would be attached to a calendar filing. */
function takesFiling(c: Pick<EvidenceClassification, 'kind' | 'copy' | 'obligationId' | 'periodKey' | 'beforeTrackFrom'>): boolean {
  return c.copy && c.kind !== 'working' && Boolean(c.obligationId && c.periodKey) && !c.beforeTrackFrom;
}

/** "15.2 MB", for the messages. */
export function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(1)} MB`;
}

/**
 * What the crawl records for one file, before the review. A working is listed and never copied; a
 * file the rules cannot place is unmapped; a monthly filing before the track-from month has no
 * calendar row; a file over 15 MB is listed with its size and never copied.
 */
export function crawlOutcomeOf(c: Pick<EvidenceClassification, 'kind' | 'copy' | 'obligationId' | 'periodKey' | 'beforeTrackFrom' | 'notes' | 'routes'>, size: number): CrawlOutcome {
  const notes = c.notes.filter(Boolean);
  const routes = c.routes ?? [];
  if (routes.length) {
    // The payroll import: a copy in the vault or the labour registers, with or without a filing.
    const routeOnly = !takesFiling(c);
    if (size > EVIDENCE_COPY_LIMIT_BYTES) {
      return { outcome: 'too_large', message: `The file is ${megabytes(size)}, over the 15 MB limit, so it is not copied.`, routeOnly };
    }
    if (routes.some((r) => r.to === 'registers' && !r.month)) return { outcome: 'held', message: routePlanText(routes), routeOnly };
    if (routeOnly) return { outcome: 'proposed', message: [routePlanText(routes), ...notes].join(' '), routeOnly };
    return { outcome: 'proposed', message: [...notes, `Also: ${routePlanText(routes)}`].join(' ') };
  }
  if (!c.copy || c.kind === 'working') return { outcome: 'skipped', message: 'A working: it is listed for the review and not copied into the app.' };
  if (!c.obligationId || !c.periodKey) {
    return { outcome: 'unmapped', message: notes.join(' ') || 'No rule says which filing and period this file is for.' };
  }
  if (c.beforeTrackFrom) return { outcome: 'skipped', message: 'The month is before the track-from month, so the calendar has no filing for it.' };
  if (size > EVIDENCE_COPY_LIMIT_BYTES) {
    return {
      outcome: 'too_large',
      message: `The file is ${megabytes(size)}, over the 15 MB limit, so it is not copied. Attach a smaller copy by hand if it is needed.`,
    };
  }
  return { outcome: 'proposed', message: notes.join(' ') };
}

/** Payments are filed when the money is paid; every other filing when its return is filed. */
const PAYMENT_OBLIGATION = /(^|-)payment$|^it-advance-tax-q\d$|^pt-monthly$|^payroll-nps$/;

export function isPaymentObligation(obligationId: string): boolean {
  return PAYMENT_OBLIGATION.test(obligationId);
}

/** One file as the apply rules read it. */
export interface EvidenceDateFile {
  id: string;
  name: string;
  kind: EvidenceKind;
  facts: EvidenceFacts;
}

export interface FiledDateChoice {
  /** The ISO date the filing is marked filed on. */
  date: string;
  /** The file the date came from. */
  fileId: string;
  fileName: string;
  /** Sentences for the review: other dates the files gave, or dates that were not used. */
  notes: string[];
}

const RANK_FOR_RETURN: Record<EvidenceKind, number> = { acknowledgement: 0, return: 1, other: 2, challan: 3, working: 9 };
const RANK_FOR_PAYMENT: Record<EvidenceKind, number> = { challan: 0, acknowledgement: 1, other: 2, return: 3, working: 9 };

/** The date one file gives for its filing, or null. A return never takes a challan's payment date. */
export function dateOfFile(obligationId: string, file: Pick<EvidenceDateFile, 'facts'>): string | null {
  if (isPaymentObligation(obligationId)) return file.facts.depositDate ?? file.facts.filedDate ?? null;
  return file.facts.filedDate ?? null;
}

const pretty = (iso: string) => {
  const [y, m, d] = iso.split('-');
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1] ?? m;
  return `${Number(d)} ${month} ${y}`;
};

/** "7 May 2026", as the messages write dates. */
export function showIsoDay(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? pretty(iso) : iso;
}

/**
 * The filed date the evidence gives one filing, or null when no file gives one. The file kind
 * that best proves the filing wins (the challan for a payment, the acknowledgement for a return).
 * Among files of that kind, a payment takes the latest date (the last challan completes it) and a
 * return the earliest (a later one is a revision). A date in the future or before the period
 * starts is not used, and a note says so.
 */
export function chooseFiledDate(
  obligationId: string,
  files: readonly EvidenceDateFile[],
  options: { today: string; periodStart?: string | null },
): FiledDateChoice | null {
  const payment = isPaymentObligation(obligationId);
  const rank = payment ? RANK_FOR_PAYMENT : RANK_FOR_RETURN;
  const notes: string[] = [];
  const usable: Array<{ file: EvidenceDateFile; date: string }> = [];
  for (const file of files) {
    const date = dateOfFile(obligationId, file);
    if (!date) continue;
    if (date > options.today) {
      notes.push(`${file.name} gives ${showIsoDay(date)}, a day in the future, so it is not used.`);
      continue;
    }
    if (options.periodStart && date < options.periodStart) {
      notes.push(`${file.name} gives ${showIsoDay(date)}, before the period starts, so it is not used. Check that the file is filed in the right folder.`);
      continue;
    }
    usable.push({ file, date });
  }
  if (!usable.length) return null;
  usable.sort((a, b) => {
    const byKind = rank[a.file.kind] - rank[b.file.kind];
    if (byKind) return byKind;
    return payment ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
  });
  const best = usable[0]!;
  const others = [...new Set(usable.filter((u) => u.date !== best.date).map((u) => u.date))];
  if (others.length) notes.push(`Other files give ${others.map(showIsoDay).join(', ')}.`);
  return { date: best.date, fileId: best.file.id, fileName: best.file.name, notes };
}

/** What the filing details hold now; the evidence fills a field only when it is empty. */
export interface EvidenceExistingDetails {
  acknowledgementNo: string | null;
  amountPaid: string | null;
}

export interface EvidenceDetailsPatch {
  acknowledgementNo?: string;
  amountPaid?: string;
}

/** The reference a file proves the filing with: an ARN, a TRACES token, a PF TRRN or a challan CIN. */
export function referenceOf(facts: EvidenceFacts): string | null {
  return facts.arn ?? facts.tracesToken ?? facts.trrn ?? facts.challanCin?.cin ?? null;
}

const REFERENCE_RANK = (facts: EvidenceFacts) => (facts.arn ? 0 : facts.tracesToken ? 1 : facts.trrn ? 2 : facts.challanCin ? 3 : 9);

/**
 * The reference and the amount for the filing details. The reference is the strongest one any
 * file holds (ARN, then token, then TRRN, then challan CIN). The amount is the total of the
 * distinct challans (the same challan saved twice counts once), else the first amount any other
 * file gives. A field that already holds a value is left alone.
 */
export function detailsFromEvidence(files: ReadonlyArray<Pick<EvidenceDateFile, 'kind' | 'facts'>>, existing: EvidenceExistingDetails | null): EvidenceDetailsPatch {
  const patch: EvidenceDetailsPatch = {};
  if (!existing?.acknowledgementNo?.trim()) {
    const best = [...files].filter((f) => referenceOf(f.facts)).sort((a, b) => REFERENCE_RANK(a.facts) - REFERENCE_RANK(b.facts))[0];
    const reference = best ? referenceOf(best.facts) : null;
    if (reference) patch.acknowledgementNo = reference.slice(0, 100);
  }
  if (!existing?.amountPaid) {
    const challans = new Map<string, number>();
    for (const f of files) {
      if (f.kind !== 'challan' || !f.facts.amount) continue;
      const key = f.facts.challanCin?.cin ?? f.facts.trrn ?? `${f.facts.depositDate ?? ''}|${f.facts.amount}`;
      challans.set(key, Number(f.facts.amount));
    }
    const total = [...challans.values()].reduce((sum, n) => sum + n, 0);
    const other = files.find((f) => f.facts.amount)?.facts.amount;
    const amount = total > 0 ? total : other ? Number(other) : 0;
    if (amount > 0 && Number.isFinite(amount)) patch.amountPaid = amount.toFixed(2);
  }
  return patch;
}

/** The proof kind the filing's proof list keeps (`compliance_instance_proofs.kind`). */
export function proofKindOf(kind: EvidenceKind): 'acknowledgement' | 'challan' | 'other' {
  if (kind === 'acknowledgement' || kind === 'challan') return kind;
  return 'other';
}

/** The MIME type of a proof, from its file name, for the copy kept in the app. */
export function mimeOfName(name: string): string {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  const types: Record<string, string> = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    txt: 'text/plain',
    csv: 'text/csv',
    zip: 'application/zip',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    html: 'text/html',
    htm: 'text/html',
    json: 'application/json',
  };
  return types[ext] ?? 'application/octet-stream';
}

/** True when the text of a PDF can be read, so the crawl reads the file for its numbers. */
export function isPdfName(name: string): boolean {
  return /\.pdf$/i.test(name.trim());
}

/** A PAN (and so a GSTIN, which holds one), a TAN, or a 12-digit Aadhaar number. */
const IDENTITY_NUMBER = /[A-Z]{5}[0-9]{4}[A-Z]|[A-Z]{4}[0-9]{5}[A-Z]|(?<![0-9])[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}(?![0-9])/;

/**
 * The SharePoint address of a file, or null when it holds an identity number (plan M4: the link is
 * stored only when it holds no identity number). The drive and item ids are kept either way, so
 * the file can still be found.
 */
export function webUrlWithoutIdentity(url: string | null | undefined): string | null {
  if (!url) return null;
  let text = url;
  try {
    text = decodeURIComponent(url);
  } catch {
    // A malformed address is checked as it is.
  }
  return IDENTITY_NUMBER.test(text) ? null : url;
}
