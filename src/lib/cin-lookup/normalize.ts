import { parseIndianDate, str } from '@/lib/lookup/fields';
import type { CompanyDirector, NormalizedCompanyData } from './types';

/**
 * What the provider writes for "nothing here". FalconeBiz's own samples fill the fields it does
 * not hold with "AS-PER-THE-RECORDS", which is a placeholder, not a value.
 */
function cell(v: unknown): string {
  const s = str(v).trim();
  if (s === '-' || s === '--' || /^n\/?a$/i.test(s) || /^as[-\s]per[-\s]the[-\s]records$/i.test(s)) return '';
  return s;
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/**
 * A DIN is eight digits; MCA data sometimes drops the leading zero. Anything with a letter in it
 * (a PAN for a secretary or a manager) is not a DIN and reads as empty.
 */
function dinOf(v: unknown): string {
  const raw = cell(v).replace(/\s+/g, '');
  return /^\d{1,8}$/.test(raw) ? raw.padStart(8, '0') : '';
}

/** Amounts keep their digits only: "1,00,000.00" and 100000 both become "100000". */
function amountOf(v: unknown): string {
  const s = cell(v).replace(/,/g, '');
  if (!s) return '';
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? String(Math.round(n)) : '';
}

/**
 * One director. A signatory without an eight-digit DIN is a company secretary or a manager, not a
 * director, so it is left out: the list feeds the board-meeting pickers.
 */
function normalizeDirector(item: unknown): CompanyDirector | null {
  const row = obj(item);
  const name = cell(row.director_name ?? row.name ?? row.signatory_name ?? '');
  const din = dinOf(row.din ?? '');
  if (!name || !/^\d{8}$/.test(din)) return null;
  return {
    din,
    name,
    designation: cell(row.designation ?? row.desig ?? ''),
    appointmentDate: parseIndianDate(cell(row.appointment_date ?? row.date_of_appointment ?? row.appointment ?? '')),
  };
}

/**
 * Turn a FalconeBiz `company_details` answer into {@link NormalizedCompanyData}. Their master-data
 * page puts `contact_details`, `filings` and `directors` beside `company_details`; their One API
 * page puts them inside it. Both are read, and every field through a few spellings, because
 * neither shape is contractual.
 */
export function normalizeCompanyResponse(raw: Record<string, unknown>, requestedCin: string): NormalizedCompanyData {
  const root = obj(raw.data ?? raw.result ?? raw);
  const company = obj(root.company_details ?? root.companyDetails ?? root);
  const contact = { ...obj(company.contact_details), ...obj(root.contact_details) };
  const filings = { ...obj(company.filings), ...obj(root.filings) };
  const directorList = [root.directors, company.directors, root.signatories, company.signatories].find(Array.isArray) as
    | unknown[]
    | undefined;

  const seen = new Set<string>();
  const directors = (directorList ?? [])
    .map(normalizeDirector)
    .filter((d): d is CompanyDirector => d !== null)
    .filter((d) => {
      if (seen.has(d.din)) return false;
      seen.add(d.din);
      return true;
    });

  return {
    cin: (cell(company.cin ?? root.cin) || requestedCin).toUpperCase(),
    name: cell(company.company_name ?? company.companyName ?? company.name ?? ''),
    status: cell(company.statusname ?? company.company_status ?? company.status ?? ''),
    roc: cell(company.roc ?? company.roc_code ?? ''),
    category: cell(company.category ?? ''),
    subCategory: cell(company.subcategory ?? company.sub_category ?? ''),
    companyClass: cell(company.class ?? company.company_class ?? ''),
    listed: cell(company.list_status ?? company.listed ?? ''),
    incorporationDate: parseIndianDate(cell(company.incorporation_date ?? company.date_of_incorporation ?? '')),
    authorisedCapital: amountOf(company.auth_capital ?? company.authorised_capital ?? company.authorized_capital),
    paidUpCapital: amountOf(company.paid_capital ?? company.paid_up_capital ?? company.paidup_capital),
    address: cell(contact.address ?? company.address ?? company.registered_address ?? ''),
    pincode: cell(company.pincode ?? contact.pincode ?? ''),
    state: cell(company.state ?? ''),
    email: cell(contact.email ?? company.email ?? '').toLowerCase(),
    activity: cell(company.activity ?? ''),
    lastAgmDate: parseIndianDate(cell(filings.last_agm ?? company.last_agm ?? '')),
    lastBalanceSheetDate: parseIndianDate(cell(filings.last_bal_sheet ?? company.last_bal_sheet ?? '')),
    directors,
  };
}

/** Does this answer hold a company at all? An unknown CIN can come back as an empty record. */
export function hasCompanyRecord(data: NormalizedCompanyData): boolean {
  return Boolean(data.name);
}
