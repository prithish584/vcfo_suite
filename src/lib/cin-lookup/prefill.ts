import type { CompanyType, EntityLegalForm, OwnershipType } from '@/data/engagements';
import { inferIndianState } from '@/lib/incorporation/countries';
import type { Stage } from '@/lib/projects/stage';
import type { NormalizedCompanyData } from './types';

/** MCA's sub-category for a company whose parent is incorporated abroad. */
const FOREIGN_SUBSIDIARY = /subsidiary\s+of\s+(a\s+)?foreign/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The New project form fields a CIN lookup fills. Field names match `CreateProjectState`. */
export interface CompanyFormFacts {
  cin: string;
  companyName?: string;
  subsidiaryLegalName?: string;
  subsidiaryRegisteredAddress?: string;
  incorporationDate?: string;
  stage?: Stage;
  entityLegalForm?: EntityLegalForm;
  ownershipType?: OwnershipType;
  companyType?: CompanyType;
  clientEmail?: string;
}

/** The registered office in one line, with the pincode added when MCA kept it apart. */
export function registeredAddressOf(data: NormalizedCompanyData): string {
  const address = data.address.trim();
  if (!data.pincode || address.includes(data.pincode)) return address;
  return address ? `${address} - ${data.pincode}` : '';
}

/**
 * What the New project form takes from an MCA record. A company with a CIN already exists, so a
 * form still on Incorporation moves to Compliance; a later start the person chose is kept. The
 * parent is only known to be foreign when MCA says so; otherwise the ownership is left as chosen.
 * The client email is filled from MCA's registered email (owner decision, 11 Dec 2026).
 */
export function companyToFormFacts(data: NormalizedCompanyData, current: { stage: Stage }): CompanyFormFacts {
  const facts: CompanyFormFacts = { cin: data.cin, entityLegalForm: 'company' };
  if (data.name) {
    facts.companyName = data.name;
    facts.subsidiaryLegalName = data.name;
  }
  const address = registeredAddressOf(data);
  if (address) facts.subsidiaryRegisteredAddress = address;
  if (/^\d{4}-\d{2}-\d{2}$/.test(data.incorporationDate)) facts.incorporationDate = data.incorporationDate;
  if (current.stage === 'Pre-Incorporation') facts.stage = 'Operational Readiness';
  if (FOREIGN_SUBSIDIARY.test(data.subCategory)) {
    facts.ownershipType = 'subsidiary';
    facts.companyType = 'foreign';
  }
  if (EMAIL.test(data.email)) facts.clientEmail = data.email;
  return facts;
}

/** 100000 → "1,00,000", the way the checklist's capital fields are written. */
function indianFigures(digits: string): string {
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n.toLocaleString('en-IN') : '';
}

export interface CompanyChecklistFacts {
  /** Step pre-1, the capital structure. */
  capital: { authorisedShareCapital?: string; paidUpShareCapital?: string };
  /** Step pre-14, the registered office. */
  registeredOffice: { registeredOfficeCompleteAddress?: string; registeredOfficeState?: string };
}

/** The checklist answers an MCA record fills when a project for an existing company is created. */
export function companyToChecklistFacts(data: NormalizedCompanyData): CompanyChecklistFacts {
  const address = registeredAddressOf(data);
  const state = inferIndianState(data.state) || inferIndianState(address);
  const authorised = data.authorisedCapital ? indianFigures(data.authorisedCapital) : '';
  const paidUp = data.paidUpCapital ? indianFigures(data.paidUpCapital) : '';
  return {
    capital: {
      ...(authorised ? { authorisedShareCapital: authorised } : {}),
      ...(paidUp ? { paidUpShareCapital: paidUp } : {}),
    },
    registeredOffice: {
      ...(address ? { registeredOfficeCompleteAddress: address } : {}),
      ...(state ? { registeredOfficeState: state } : {}),
    },
  };
}
