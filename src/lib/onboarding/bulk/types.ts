import type { StartPoint } from '@/lib/projects/start-point';

/**
 * BULK ONBOARDING (client onboarding M5): the shapes shared by the CSV reader, the validator, the
 * register and the routes. Everything here is plain data, so the browser and the server read the
 * same types.
 */

/** The columns the onboarding CSV carries. The first nine are the template; the last two are optional. */
export const BULK_COLUMNS = [
  'folder',
  'company',
  'clientEmail',
  'startPhase',
  'trackFrom',
  'incorporationDate',
  'cin',
  'lead',
  'manager',
  'parentCompany',
  'registeredAddress',
] as const;
export type BulkColumn = (typeof BULK_COLUMNS)[number];

/** The template's columns, in the order the template and a file without a header row use. */
export const TEMPLATE_COLUMNS: readonly BulkColumn[] = BULK_COLUMNS.slice(0, 9);

/** Columns a file must have when it has a header row. The rest may be left out. */
export const REQUIRED_COLUMNS: readonly BulkColumn[] = ['company', 'clientEmail', 'startPhase', 'lead', 'manager'];

/** The header text each column has in the template. */
export const BULK_COLUMN_LABEL: Record<BulkColumn, string> = {
  folder: 'Folder',
  company: 'Company',
  clientEmail: 'Client email',
  startPhase: 'Start phase',
  trackFrom: 'Track from',
  incorporationDate: 'Incorporation date',
  cin: 'CIN',
  lead: 'Lead',
  manager: 'Manager',
  parentCompany: 'Parent company',
  registeredAddress: 'Registered address',
};

/** One data row of the CSV, with each known column's text trimmed. */
export interface BulkRawRow {
  /** The line in the file, counting the header row as line 1, so a person can find it. */
  rowNumber: number;
  values: Record<BulkColumn, string>;
}

export interface BulkCsvRead {
  rows: BulkRawRow[];
  /** `names` when the first line was a header row; `positions` when columns were read in template order. */
  headerMode: 'names' | 'positions';
  /** Required columns the header row did not name. The file cannot be used until they are added. */
  missing: BulkColumn[];
  /** Header cells that named no known column. They are ignored. */
  ignored: string[];
}

/** A staff person a Lead or Manager cell may name, by email or by full name. */
export interface BulkPerson {
  /** For a lead, the intern scoping key the create flow takes; for a manager, the profile id. */
  id: string;
  name: string;
  email: string;
}

/** A project already in the app, so a row for the same client is not created twice. */
export interface BulkExistingProject {
  id: string;
  companyName: string;
  sharepointFolderId: string | null;
}

/** A folder under `/Clients` in SharePoint. */
export interface BulkFolder {
  id: string;
  name: string;
}

/** Everything the validator compares a row with. The server reads it fresh for each preview and chunk. */
export interface BulkLookups {
  leads: readonly BulkPerson[];
  managers: readonly BulkPerson[];
  projects: readonly BulkExistingProject[];
  /** Emails that already sign in to the app (any role), which a new client login cannot reuse. */
  takenEmails: ReadonlySet<string>;
  /** The folders under `/Clients`, or null when SharePoint could not be read as this person. */
  folders: readonly BulkFolder[] | null;
  /** Today in India time, `YYYY-MM-DD`. */
  today: string;
  /** Domains whose addresses the client messages gate lets through (`FIRM_EMAIL_DOMAINS`). */
  firmDomains: readonly string[];
  /** True when `CLIENT_MESSAGES` is on. While it is off, a client email outside the firm only warns. */
  clientMessagesOn: boolean;
}

/**
 * What one row becomes:
 *  - ready   it can be created now;
 *  - draft   it has no client email, so it stays a draft and is skipped;
 *  - exists  a project for this client or folder is already in the app, so it is skipped;
 *  - error   something must be fixed in the file first.
 */
export type BulkRowStatus = 'ready' | 'draft' | 'exists' | 'error';

/** The values a ready row creates the project with. */
export interface BulkCreateInput {
  companyName: string;
  clientEmail: string;
  startPoint: StartPoint;
  /** Null for an Incorporation start. */
  incorporationDate: string | null;
  /** The first of a month; null for an Incorporation start. */
  trackFrom: string | null;
  cin: string | null;
  leadIds: string[];
  managerIds: string[];
  /** Set when the row names a parent company: the project is a subsidiary of it. */
  parentCompany: string | null;
  registeredAddress: string | null;
  /** The SharePoint folder to link, when it was found under `/Clients`. */
  folder: BulkFolder | null;
}

export interface BulkRowPlan {
  rowNumber: number;
  /** The folder and company text as the file had them, for the preview table. */
  folderText: string;
  companyText: string;
  status: BulkRowStatus;
  /** Why the row is a draft, exists or has an error. Empty for a ready row. */
  reasons: string[];
  /** Things worth a look that do not stop the row. */
  warnings: string[];
  /** Present only for a ready row. */
  create: BulkCreateInput | null;
  /** The project a row with status `exists` matched. */
  existingProjectId: string | null;
}

export interface BulkPreview {
  headerMode: BulkCsvRead['headerMode'];
  missing: BulkColumn[];
  ignored: string[];
  rows: BulkRowPlan[];
  counts: Record<BulkRowStatus, number>;
  /** Why folders could not be checked, when SharePoint was not read. */
  sharepointNote: string | null;
}

/** What creating one row did. */
export type BulkCreateOutcome =
  | { rowNumber: number; status: 'created'; engagementId: string; slug: string | null; companyName: string; folderLinked: boolean; note: string | null }
  | { rowNumber: number; status: 'skipped'; reason: string }
  | { rowNumber: number; status: 'failed'; error: string };
