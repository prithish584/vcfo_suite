/** One current director or signatory, as the MCA company master data lists them. */
export interface CompanyDirector {
  /** Eight digits. Signatories without a DIN (a secretary, a manager) are not listed. */
  din: string;
  name: string;
  designation: string;
  /** YYYY-MM-DD when the source gave a parsable date. */
  appointmentDate: string;
}

/**
 * MCA company master data for one CIN, as the FalconeBiz `company_details` API returns it once
 * normalised. Every field is a string; an empty string means MCA gave nothing for it. Amounts
 * keep the provider's digits ("100000"); dates are YYYY-MM-DD.
 */
export interface NormalizedCompanyData {
  cin: string;
  name: string;
  /** Active, Strike Off, Under liquidation, and so on. */
  status: string;
  /** "RoC-Mumbai". */
  roc: string;
  /** "Company limited by Shares". */
  category: string;
  /** "Non-govt company", "Subsidiary of Foreign Company". */
  subCategory: string;
  /** "Private", "Public", "One Person Company". */
  companyClass: string;
  /** "Listed" or "Unlisted". */
  listed: string;
  incorporationDate: string;
  authorisedCapital: string;
  paidUpCapital: string;
  /** The registered office as MCA writes it, in one line. */
  address: string;
  pincode: string;
  state: string;
  email: string;
  /** The industrial activity as MCA describes it (not the NIC code). */
  activity: string;
  lastAgmDate: string;
  lastBalanceSheetDate: string;
  directors: CompanyDirector[];
}
