/**
 * Shapes of the SharePoint evidence scan (plan M4). A client's proof files live under
 * `<client>/<client> - VCFO/Statutory Payments & Filings/<type>/<n. FY 2026-27>/<n.Month>/…`.
 * `crawl.ts` lists them (metadata only), `classify.ts` says which filing and period each one is
 * for and what kind of paper it is, and `extract.ts` reads challan and acknowledgement numbers
 * out of a PDF's text. The apply step (a repository) matches the result to the calendar and
 * attaches the proofs after a manager approves.
 *
 * Everything here is pure apart from the injected folder lister. The strings match migration
 * 0081_client_onboarding (`compliance_evidence_files.kind`, `extracted` and `outcome`).
 */

/** What kind of paper a file is. Workings are listed but never copied into the app. */
export type EvidenceKind = 'challan' | 'acknowledgement' | 'return' | 'working' | 'other';

export const EVIDENCE_KINDS: readonly EvidenceKind[] = ['challan', 'acknowledgement', 'return', 'working', 'other'];

/**
 * What happened to one file, as stored in `compliance_evidence_files.outcome`. The payroll import
 * adds three: `to_vault` (filed in the documents vault), `to_registers` (filed as a month's
 * paysheet in the labour registers) and `held` (a paysheet that could not be placed, with why).
 */
export type EvidenceOutcome =
  | 'proposed'
  | 'attached'
  | 'filed_date_set'
  | 'conflict'
  | 'skipped'
  | 'unmapped'
  | 'too_large'
  | 'to_vault'
  | 'to_registers'
  | 'held'
  | 'error';

/**
 * A copy outside the filing calendar (the payroll import). Both are for staff only.
 *   vault      the documents vault, under `category`;
 *   registers  the labour registers' paysheet for `month` ("2026-04"), null when no month was found.
 */
export type EvidenceRoute = { to: 'vault'; category: string } | { to: 'registers'; month: string | null };

/** Files above this size are listed with a reason and not copied (plan M4, "Apply"). */
export const EVIDENCE_MAX_COPY_BYTES = 15 * 1024 * 1024;

/** The folder that holds a client's statutory proofs, stored as the project's evidence root. */
export interface EvidenceRoot {
  driveId: string;
  itemId: string;
  /** The folder's own name, normally "Statutory Payments & Filings". */
  name: string;
  /** The path from the client folder down, for example "Webpt (…)/WebPT - VCFO/Statutory Payments & Filings". */
  path: string;
  webUrl: string | null;
}

/** One file the crawl found, with the metadata `compliance_evidence_files` keeps. */
export interface EvidenceFile {
  driveId: string;
  itemId: string;
  /** The path below the evidence root, with forward slashes: "GST/GSTR 3B/5. FY 2026-27/1.April/x.pdf". */
  path: string;
  name: string;
  size: number;
  /** When the file last changed in SharePoint (ISO), or null when Graph did not say. */
  lastModified: string | null;
  /** The content tag (or the entity tag when Graph gives none), to see later whether the bytes changed. */
  cTag: string | null;
  /** The file's address in SharePoint, for the person to open it there. */
  webUrl: string | null;
}

/** Why the crawl left a folder or a file out. */
export type EvidenceSkipReason =
  /** A financial-year, quarter or month folder that ends before the track-from month. */
  | 'before_track_from'
  /** A file that sits in no financial-year or month folder and whose name gives no period either. */
  | 'undated'
  /** A month folder with no year that sits in no financial-year folder. */
  | 'month_without_year'
  /** A OneNote notebook, a link or a system file such as Thumbs.db. */
  | 'not_a_file'
  | 'too_deep'
  /** The crawl reached its file or folder limit. */
  | 'limit';

export interface EvidenceSkip {
  path: string;
  type: 'folder' | 'file';
  reason: EvidenceSkipReason;
}

export interface EvidenceCrawlResult {
  files: EvidenceFile[];
  /** The folders and files left out, at most `EVIDENCE_SKIP_LIST_MAX` of them; `skippedCount` has them all. */
  skipped: EvidenceSkip[];
  skippedCount: number;
  /** How many folders were listed. */
  folders: number;
  /** True when a limit stopped the crawl before every folder was listed. */
  truncated: boolean;
}

/** The skipped list keeps this many entries so a large client folder cannot make it huge. */
export const EVIDENCE_SKIP_LIST_MAX = 500;

/** Lists the children of one folder. The crawl backs it with Graph; tests pass a fake. */
export type FolderLister = (itemId: string) => Promise<EvidenceListItem[]>;

/** The fields of a Graph drive item the crawl reads (a subset of `DriveItem` in `src/lib/sharepoint/graph.ts`). */
export interface EvidenceListItem {
  id: string;
  name: string;
  size?: number;
  folder?: { childCount?: number };
  file?: { mimeType?: string };
  package?: { type?: string };
  cTag?: string;
  eTag?: string;
  lastModifiedDateTime?: string;
  webUrl?: string;
}

/** How one file maps onto the calendar, before it is matched to a real filing row. */
export interface EvidenceClassification {
  /** The rule of `src/data/evidence-folder-map.ts` that decided the filing, or null when none did. */
  family: string | null;
  /** The catalogue obligation, or null when the file is not for a calendar filing. */
  obligationId: string | null;
  /** The period key of `src/lib/compliance/period-key.ts`, or null when the period is unknown. */
  periodKey: string | null;
  /** The first and last day of the period, when the filing has one. */
  periodStart: string | null;
  periodEnd: string | null;
  kind: EvidenceKind;
  /** False for workings: they are listed for the review and never copied into the app. */
  copy: boolean;
  /**
   * True when a monthly filing's month is before the track-from month, so the calendar has no row
   * for it. Other filings are kept by their due date, which only the matched calendar row knows.
   */
  beforeTrackFrom: boolean;
  /** Plain sentences for the review screen: why something is unknown, or what to check. */
  notes: string[];
  /** Copies outside the calendar; empty for most files. Optional so older callers need not set it. */
  routes?: EvidenceRoute[];
}

/** A challan identification number of an income-tax challan: BSR code, deposit date and serial. */
export interface ChallanCin {
  bsrCode: string;
  /** The deposit date as an ISO date. */
  depositDate: string;
  serial: string;
  /** The three parts written together (BSR code, DDMMYYYY, 5-digit serial), as TDS statements quote them. */
  cin: string;
}

/** What `extract.ts` read from a proof's text. Every field is optional; only what was found is set. */
export interface EvidenceFacts {
  challanCin?: ChallanCin;
  /** The date the tax was deposited or paid, as an ISO date. */
  depositDate?: string;
  /** The date a return was filed, as its acknowledgement or receipt gives it, as an ISO date. */
  filedDate?: string;
  /** The amount paid, in rupees, as a plain decimal string such as "12345.00". */
  amount?: string;
  /** A GST acknowledgement reference number (ARN). */
  arn?: string;
  /** The TRACES token or provisional receipt number of a TDS or TCS return. */
  tracesToken?: string;
  /** The EPFO temporary return reference number (TRRN) of a PF challan. */
  trrn?: string;
}
