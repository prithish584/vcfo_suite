import { parseCsv } from '@/lib/board-meetings/library-csv';
import {
  BULK_COLUMNS,
  BULK_COLUMN_LABEL,
  REQUIRED_COLUMNS,
  TEMPLATE_COLUMNS,
  type BulkColumn,
  type BulkCsvRead,
  type BulkRawRow,
} from './types';

/**
 * Reads the onboarding CSV (client onboarding M5). Columns are matched by their header names first,
 * in any order and with common spellings ("Client email", "Email", "Date of incorporation"). A file
 * whose first line names no known column is read in the template's column order, and that first
 * line is data. The CSV itself is parsed by the RFC 4180 reader the agenda library already uses.
 */

/** The most data rows one file may hold. The firm has about 1,000 client folders. */
export const MAX_BULK_ROWS = 2000;

/** Header spellings each column accepts, compared without case, spaces or punctuation. */
const HEADER_ALIASES: Record<BulkColumn, readonly string[]> = {
  folder: ['folder', 'clientfolder', 'sharepointfolder', 'foldername', 'sharepoint'],
  company: ['company', 'companyname', 'client', 'clientname', 'legalname', 'entity', 'entityname'],
  clientEmail: ['clientemail', 'email', 'emailid', 'clientemailid', 'contactemail', 'clientcontact', 'clientcontactemail'],
  startPhase: ['startphase', 'start', 'startpoint', 'phase', 'startat', 'startsat'],
  trackFrom: ['trackfrom', 'trackingfrom', 'trackcompliancesfrom', 'trackcompliancefrom', 'compliancefrom', 'compliancesfrom', 'compliancestart'],
  incorporationDate: ['incorporationdate', 'dateofincorporation', 'incorporatedon', 'doi', 'incdate', 'incorporated'],
  cin: ['cin', 'cinno', 'cinnumber', 'corporateidentificationnumber'],
  lead: ['lead', 'leads', 'projectlead', 'projectleads'],
  manager: ['manager', 'managers', 'projectmanager', 'projectmanagers'],
  parentCompany: ['parent', 'parentcompany', 'parententity', 'holdingcompany'],
  registeredAddress: ['registeredaddress', 'address', 'registeredofficeaddress', 'officeaddress'],
};

const headerKey = (cell: string) => cell.toLowerCase().replace(/[^a-z0-9]/g, '');

const ALIAS_TO_COLUMN: ReadonlyMap<string, BulkColumn> = new Map(
  BULK_COLUMNS.flatMap((column) => HEADER_ALIASES[column].map((alias) => [alias, column] as const)),
);

/** The column a header cell names, or null when it names none. */
export function columnForHeader(cell: string): BulkColumn | null {
  return ALIAS_TO_COLUMN.get(headerKey(cell)) ?? null;
}

function emptyValues(): Record<BulkColumn, string> {
  return Object.fromEntries(BULK_COLUMNS.map((c) => [c, ''])) as Record<BulkColumn, string>;
}

export function readOnboardingCsv(text: string): BulkCsvRead {
  const grid = parseCsv(text);
  const [first, ...rest] = grid;
  if (!first) return { rows: [], headerMode: 'names', missing: [...REQUIRED_COLUMNS], ignored: [] };

  const index = new Map<BulkColumn, number>();
  const ignored: string[] = [];
  first.forEach((cell, i) => {
    const column = columnForHeader(cell);
    if (column && !index.has(column)) index.set(column, i);
    else if (cell.trim()) ignored.push(cell.trim());
  });

  // A first line that names no column is data: read every line in the template's order.
  const byPosition = index.size === 0;
  const body = byPosition ? grid : rest;
  // The template's nine columns come first, then the two optional ones, in `BULK_COLUMNS` order.
  const positions: Array<[BulkColumn, number]> = byPosition ? BULK_COLUMNS.map((column, i) => [column, i]) : [...index.entries()];

  const rows: BulkRawRow[] = body.map((cells, i) => {
    const values = emptyValues();
    for (const [column, at] of positions) values[column] = (cells[at] ?? '').trim();
    return { rowNumber: i + (byPosition ? 1 : 2), values };
  });

  return {
    rows,
    headerMode: byPosition ? 'positions' : 'names',
    missing: byPosition ? [] : REQUIRED_COLUMNS.filter((c) => !index.has(c)),
    ignored: byPosition ? [] : ignored,
  };
}

/** One CSV cell, quoted when it holds a comma, a quote or a line break. */
function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * The template a person downloads: the header row and one example row. The example names no real
 * client; its contact is a firm plus address, as the client messages gate expects while it is off.
 */
export function onboardingCsvTemplate(): string {
  const header = TEMPLATE_COLUMNS.map((c) => BULK_COLUMN_LABEL[c]);
  const example = [
    'Example Client (Example Client Private Limited)',
    'Example Client Private Limited',
    'name+example@sbcllp.in',
    'Compliances',
    'Apr 2026',
    '01-04-2020',
    '',
    'lead@sbcllp.in',
    'manager@sbcllp.in',
  ];
  return `${[header, example].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
