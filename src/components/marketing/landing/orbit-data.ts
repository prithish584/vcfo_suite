// The sample year behind the compliance orbit on the public landing (src/components/marketing/landing/
// ComplianceOrbit.tsx). Ported from the "compliance year in orbit" prototype.
//
// This is an illustration of one sample company's financial year, written as marketing copy, not client
// data: a software subsidiary with foreign capital, so it carries the FEMA and STPI reporting as well as
// the usual GST, income-tax, MCA and payroll calendar. Three rows carry a status of their own ("st") so the
// orbit always has one overdue filing, one that waits on the client and one due within the week; every other
// row takes its status from its date against ORBIT_META.asAt below.
//
// The orbit's own derivations (which ring a row sits on, which form it is, how often it recurs) live in
// orbit-model.ts.

export type Act = "GST" | "IT" | "TP" | "MCA" | "FEMA" | "STPI/SEZ" | "LABOUR";

/** A status a row states for itself, overriding the one its date would give it. */
export type FixedStatus = "over" | "due" | "you";

export type Row = {
  /** Due date, ISO. */
  d: string;
  /** The body of law it answers to. */
  act: Act;
  /** What falls due. */
  t: string;
  st?: FixedStatus;
  /** What it costs if it slips, where this row differs from its flow. */
  pen?: string;
  /** What the client has to hand over before the firm can file it. */
  needs?: string;
};

/** Who touches a filing, in order: the step's owner, what they do, an optional note and an optional state. */
export type FlowStep = [owner: string, text: string, note?: string, state?: string];

export type Flow = {
  /** Matched against a row's title to decide which flow explains it. */
  pattern: string;
  flags?: string;
  what: string;
  steps?: FlowStep[];
  docs?: string[];
  pen?: string;
};

/** The sample company, and the day the orbit is drawn as at. Fixed, so the page reads the same for everyone. */
export const ORBIT_META = {
  entity: "Northwind Technologies India",
  asAt: "2026-10-16",
  fyStart: "2026-04-01",
  fyEnd: "2027-04-01",
  fyLabel: "2026–27",
} as const;

/** Every statutory date the sample company owes in FY 2026–27. */
export const ROWS: Row[] = [
  { d: "2026-04-01", act: "GST", t: "Filing of LUT (before export of services/goods)" },
  { d: "2026-04-01", act: "MCA", t: "Form MBP-1 & Form DIR-8" },
  { d: "2026-04-07", act: "FEMA", t: "ECB-2 monthly & quarterly return (Jan–Mar ’26)" },
  { d: "2026-04-07", act: "IT", t: "TCS challan (Mar ’26)" },
  { d: "2026-04-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-04-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-04-10", act: "STPI/SEZ", t: "STPI-SERF, STPI-QPR, SEZ-SERF" },
  { d: "2026-04-11", act: "GST", t: "GSTR-1" },
  { d: "2026-04-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-04-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-04-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-04-30", act: "IT", t: "TDS challan (Mar ’26); Form 121 (Jan–Mar ’26)" },
  { d: "2026-04-30", act: "LABOUR", t: "PT payment — annual (FY 2026-27)" },
  { d: "2026-04-30", act: "MCA", t: "Form MSME-1 (Oct ’25 – Mar ’26)" },
  { d: "2026-05-07", act: "FEMA", t: "ECB-2 monthly return" },
  { d: "2026-05-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2026-05-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-05-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-05-10", act: "STPI/SEZ", t: "STPI-SERF, SEZ-SERF" },
  { d: "2026-05-11", act: "GST", t: "GSTR-1" },
  { d: "2026-05-15", act: "IT", t: "TCS return (Jan–Mar ’26)" },
  { d: "2026-05-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-05-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-05-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-05-31", act: "IT", t: "TDS returns Q4 FY 2025-26; SFT Form 61A (FY 2025-26)" },
  { d: "2026-06-07", act: "FEMA", t: "ECB-2 monthly return" },
  { d: "2026-06-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2026-06-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-06-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-06-10", act: "STPI/SEZ", t: "STPI-SERF, SEZ-SERF" },
  { d: "2026-06-11", act: "GST", t: "GSTR-1" },
  { d: "2026-06-15", act: "IT", t: "Advance tax Q1; Form 16 (FY 25-26) & Form 16A (Jan–Mar ’26)" },
  { d: "2026-06-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-06-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-06-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-06-30", act: "IT", t: "Form 141 challan-cum-statement (May ’26)" },
  { d: "2026-06-30", act: "MCA", t: "Form DPT-3" },
  { d: "2026-06-30", act: "STPI/SEZ", t: "STPI – APR (FY 2025-26)" },
  { d: "2026-07-07", act: "FEMA", t: "ECB-2 monthly & quarterly return (Apr–Jun ’26)" },
  { d: "2026-07-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2026-07-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-07-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-07-10", act: "STPI/SEZ", t: "STPI-SERF, STPI-QPR, SEZ-SERF" },
  { d: "2026-07-11", act: "GST", t: "GSTR-1" },
  { d: "2026-07-15", act: "FEMA", t: "Form FLA return (unaudited financials)" },
  { d: "2026-07-15", act: "IT", t: "Form 121 (Apr–Jun ’26); TCS return Q1" },
  { d: "2026-07-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-07-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-07-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-07-30", act: "IT", t: "Form 141 challan-cum-statement (Jun ’26)" },
  { d: "2026-08-07", act: "FEMA", t: "ECB-2 monthly return" },
  { d: "2026-08-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2026-08-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-08-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-08-10", act: "STPI/SEZ", t: "STPI-SERF, SEZ-SERF" },
  { d: "2026-08-11", act: "GST", t: "GSTR-1" },
  { d: "2026-08-15", act: "IT", t: "Form 16A — Q1" },
  { d: "2026-08-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-08-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-08-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-08-30", act: "IT", t: "Form 141 challan-cum-statement (Jul ’26)" },
  { d: "2026-08-31", act: "IT", t: "ITR-3 & ITR-4 for FY 2025-26 (non-audit cases)" },
  { d: "2026-09-07", act: "FEMA", t: "ECB-2 monthly return" },
  { d: "2026-09-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2026-09-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-09-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-09-10", act: "STPI/SEZ", t: "STPI-SERF, SEZ-SERF" },
  { d: "2026-09-11", act: "GST", t: "GSTR-1" },
  { d: "2026-09-15", act: "IT", t: "Advance tax Q2" },
  { d: "2026-09-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-09-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-09-29", act: "MCA", t: "Form AOC-4 — annual accounts (OPC)" },
  { d: "2026-09-30", act: "FEMA", t: "Annual Activity Certificate; FLA return (audited)" },
  { d: "2026-09-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-09-30", act: "IT", t: "Tax audit report (non-TP cases)" },
  { d: "2026-09-30", act: "IT", t: "Form 141 challan-cum-statement (Aug ’26)" },
  { d: "2026-09-30", act: "MCA", t: "Form DIR-3 KYC; AGM" },
  { d: "2026-10-01", act: "FEMA", t: "FC-GPR — allotment of 1 Sep (₹2.50 cr to Northwind Inc.)", st: "over", pen: "RBI Late Submission Fee ₹7,500, rises monthly", needs: "FIRC + AD-bank KYC from your HDFC branch" },
  { d: "2026-10-07", act: "FEMA", t: "ECB-2 monthly & quarterly return (Jul–Sep ’26)" },
  { d: "2026-10-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2026-10-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-10-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-10-10", act: "STPI/SEZ", t: "STPI-SERF, STPI-QPR, SEZ-SERF" },
  { d: "2026-10-11", act: "GST", t: "GSTR-1" },
  { d: "2026-10-15", act: "IT", t: "TCS return Q2; Form 121 Q2" },
  { d: "2026-10-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-10-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-10-29", act: "MCA", t: "Form AOC-4" },
  { d: "2026-10-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-10-30", act: "IT", t: "Form 27D Q2; Form 141 challan-cum-statement (Sep ’26)" },
  { d: "2026-10-30", act: "MCA", t: "MSME-1 (Apr–Sep ’26)" },
  { d: "2026-10-31", act: "GST", t: "Last date to claim ITC for FY 2025-26" },
  { d: "2026-10-31", act: "IT", t: "TDS return Q2; ITR (non-TP cases); tax audit (TP cases)" },
  { d: "2026-10-31", act: "IT", t: "Form 29B (non-TP); Form 56F; 10CCB/10DA; Form 67" },
  { d: "2026-10-31", act: "MCA", t: "SH-1 share certificates issued & stamped", st: "due", pen: "Fine on company & officers if late" },
  { d: "2026-10-31", act: "TP", t: "TP study report; Form 3CEB, 3CEAB, 3CEAC" },
  { d: "2026-11-07", act: "FEMA", t: "ECB-2 monthly return" },
  { d: "2026-11-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2026-11-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-11-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-11-10", act: "STPI/SEZ", t: "STPI-SERF, SEZ-SERF" },
  { d: "2026-11-11", act: "GST", t: "GSTR-1" },
  { d: "2026-11-15", act: "IT", t: "Form 16A — Q2" },
  { d: "2026-11-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-11-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-11-29", act: "MCA", t: "Form MGT-7 — annual return" },
  { d: "2026-11-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-11-30", act: "IT", t: "ITR (TP cases); Form 10-ID / 10-IC" },
  { d: "2026-11-30", act: "IT", t: "Form 3CEAA, 3CEFA; Form 67 (TP cases)" },
  { d: "2026-11-30", act: "IT", t: "Form 141 challan-cum-statement (Oct ’26)" },
  { d: "2026-11-30", act: "LABOUR", t: "Renewal of labour registration" },
  { d: "2026-12-07", act: "FEMA", t: "ECB-2 monthly return" },
  { d: "2026-12-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2026-12-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2026-12-09", act: "MCA", t: "INC-20A — commencement of business", st: "you", pen: "₹50,000 + ₹1,000/day on directors", needs: "One bank statement showing the ₹2.50 cr landed" },
  { d: "2026-12-10", act: "LABOUR", t: "PT payment" },
  { d: "2026-12-10", act: "STPI/SEZ", t: "STPI-SERF, SEZ-SERF" },
  { d: "2026-12-11", act: "GST", t: "GSTR-1" },
  { d: "2026-12-15", act: "IT", t: "Advance tax Q3" },
  { d: "2026-12-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2026-12-20", act: "GST", t: "GSTR-3B" },
  { d: "2026-12-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2026-12-30", act: "IT", t: "Form 141 challan-cum-statement (Nov ’26)" },
  { d: "2026-12-31", act: "FEMA", t: "Annual Performance Report (Form APR)" },
  { d: "2026-12-31", act: "GST", t: "GSTR-9 & GSTR-9C (FY 2025-26)" },
  { d: "2026-12-31", act: "IT", t: "Revised / belated ITR for AY 2026-27" },
  { d: "2026-12-31", act: "IT", t: "Form 3CEAD — CbC report" },
  { d: "2026-12-31", act: "MCA", t: "AGM for newly incorporated companies" },
  { d: "2027-01-07", act: "FEMA", t: "ECB-2 monthly & quarterly return (Oct–Dec ’26)" },
  { d: "2027-01-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2027-01-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2027-01-10", act: "LABOUR", t: "PT payment" },
  { d: "2027-01-10", act: "STPI/SEZ", t: "STPI-SERF, STPI-QPR, SEZ-SERF" },
  { d: "2027-01-11", act: "GST", t: "GSTR-1" },
  { d: "2027-01-15", act: "IT", t: "TCS return Q3; Form 121 Q3" },
  { d: "2027-01-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2027-01-20", act: "GST", t: "GSTR-3B" },
  { d: "2027-01-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2027-01-30", act: "IT", t: "Form 27D Q3; Form 141 challan-cum-statement (Dec ’26)" },
  { d: "2027-01-31", act: "IT", t: "TDS return Q3" },
  { d: "2027-01-31", act: "TP", t: "Form 3CEAC" },
  { d: "2027-02-07", act: "FEMA", t: "ECB-2 monthly return" },
  { d: "2027-02-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2027-02-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2027-02-10", act: "LABOUR", t: "PT payment" },
  { d: "2027-02-10", act: "STPI/SEZ", t: "STPI-SERF, SEZ-SERF" },
  { d: "2027-02-11", act: "GST", t: "GSTR-1" },
  { d: "2027-02-15", act: "IT", t: "Form 121 — Q3" },
  { d: "2027-02-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2027-02-20", act: "GST", t: "GSTR-3B" },
  { d: "2027-02-28", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2027-03-02", act: "IT", t: "Form 141 challan-cum-statement (Jan ’27)" },
  { d: "2027-03-07", act: "FEMA", t: "ECB-2 monthly return" },
  { d: "2027-03-07", act: "IT", t: "TDS/TCS challan" },
  { d: "2027-03-07", act: "STPI/SEZ", t: "STPI – MPR" },
  { d: "2027-03-10", act: "LABOUR", t: "PT payment" },
  { d: "2027-03-10", act: "STPI/SEZ", t: "STPI-SERF, SEZ-SERF" },
  { d: "2027-03-11", act: "GST", t: "GSTR-1" },
  { d: "2027-03-15", act: "IT", t: "Advance tax Q4" },
  { d: "2027-03-15", act: "LABOUR", t: "Payment of PF and ESI" },
  { d: "2027-03-20", act: "GST", t: "GSTR-3B" },
  { d: "2027-03-30", act: "FEMA", t: "STPI/SEZ — Softex filing" },
  { d: "2027-03-30", act: "IT", t: "Form 141 challan-cum-statement (Feb ’27)" },
  { d: "2027-03-31", act: "GST", t: "GSTR-9 & GSTR-9C (if pending)" },
  { d: "2027-03-31", act: "IT", t: "Updated ITR u/s 139(8A) for AY 2024-25" },
  { d: "2027-03-31", act: "IT", t: "Transfer pricing documentation; updated return (ITR-U)" },
];

/** How each filing actually gets made. The first pattern that matches a row's title wins. */
export const FLOWS: Flow[] = [
  {
    pattern: "FC-GPR|FCGPR",
    flags: "i",
    what: "When your parent company sends share capital to India, the RBI must be told within 30 days of allotting the shares. FC-GPR is that report — it records Northwind Inc. as the lawful foreign owner of the new shares.",
    steps: [
      ["YOU", "₹2.50 cr arrived from Northwind Inc. and shares were allotted (done 1 Sep)", "", "done"],
      ["BANK", "Your HDFC branch issues the FIRC and its KYC report on the remitter", "The bank has had the request since 22 Sep", "stuck"],
      ["YOU", "You upload those two papers here"],
      ["SBC", "SBC files Form FC-GPR on the RBI's FIRMS portal with your entity login"],
      ["GOVT", "RBI takes it on record and the allotment is regularised"],
    ],
    docs: [
      "FIRC (foreign inward remittance certificate)",
      "AD-bank KYC on Northwind Inc.",
      "Board resolution & valuation report (already with SBC)",
    ],
    pen: "Late Submission Fee ₹7,500 already accrued — it steps up every further month. Left unresolved it becomes a FEMA contravention needing compounding.",
  },
  {
    pattern: "INC-20A|Commencement",
    flags: "i",
    what: "A new company must declare to the MCA that its shareholders have actually paid in the capital before it may start business. INC-20A is that one-time declaration, due within 180 days of incorporation.",
    steps: [
      ["YOU", "Download one bank statement showing the ₹2.50 cr subscription money landing"],
      ["SBC", "SBC prepares the INC-20A declaration and attaches the statement"],
      ["SBC", "A director signs digitally (DSC already issued)"],
      ["GOVT", "Filed on MCA V3; commencement of business is recorded on your master data"],
    ],
    docs: [
      "Bank statement showing the subscription credit",
    ],
    pen: "Missed: ₹50,000 on the company + ₹1,000/day on every director, and the ROC may strike the company off.",
  },
  {
    pattern: "SH-1|Share Certificates",
    flags: "i",
    what: "Every shareholder must physically receive share certificates within 60 days of allotment. SH-1 is the certificate itself — printed, stamp-duty paid, signed by two directors.",
    steps: [
      ["SBC", "Arjun drafted the certificates from the cap table (done 12 Oct)", "", "done"],
      ["SBC", "Priya (manager) reviews and approves", "", "now"],
      ["YOU", "You give the final sign-off in the portal"],
      ["SBC", "Stamp duty paid to Telangana; certificates issued and scanned to your vault"],
    ],
    docs: [
      "Cap table (checked)",
      "Board resolution of allotment",
    ],
    pen: "Fine on the company and every officer in default if issued late.",
  },
  {
    pattern: "GSTR-3B",
    flags: "i",
    what: "The monthly GST summary: total sales, total input credit, and the tax you actually pay. Filing it late stops your buyers' credit and runs a daily meter.",
    steps: [
      ["SBC", "Pulls September's sales and purchase data from your books"],
      ["SBC", "Computes tax payable after input credit; pays via challan"],
      ["SBC", "Files GSTR-3B on the GSTN portal with your GST login"],
      ["GOVT", "GSTN acknowledges; the acknowledgement lands in your vault"],
    ],
    pen: "₹50/day late fee + 18% p.a. interest on unpaid tax.",
  },
  {
    pattern: "GSTR-1",
    flags: "i",
    what: "The monthly invoice-wise list of everything you sold, reported to the GST network so your customers get their input credit.",
    steps: [
      ["SBC", "Pulls every sales invoice of the month from your books"],
      ["SBC", "Files GSTR-1 on GSTN by the 11th"],
      ["GOVT", "Your customers see the credit in their GSTR-2B"],
    ],
    pen: "₹50/day late fee; unhappy customers whose credit is blocked.",
  },
  {
    pattern: "GSTR-9",
    flags: "i",
    what: "The annual GST return — a reconciliation of the whole year's monthly filings against your audited books.",
    steps: [
      ["SBC", "Reconciles twelve months of GSTR-1/3B against the ledgers"],
      ["SBC", "Files GSTR-9 (and 9C if turnover requires) on GSTN"],
      ["GOVT", "Year closed on the GST record"],
    ],
    pen: "₹200/day, capped by turnover.",
  },
  {
    pattern: "ITC for FY",
    flags: "i",
    what: "GSTN's own hard deadline: the last day to claim any input tax credit still missing for FY 2025-26. After this date unclaimed credit is lost for good.",
    steps: [
      ["SBC", "Final sweep of purchase invoices against GSTR-2B"],
      ["SBC", "Claims the gap in the October GSTR-3B"],
    ],
    pen: "No penalty — but unclaimed credit becomes a permanent cost.",
  },
  {
    pattern: "LUT",
    flags: "i",
    what: "The Letter of Undertaking lets you export software with zero GST instead of paying and reclaiming. Renewed every financial year.",
    steps: [
      ["SBC", "Files RFD-11 on GSTN before the new FY's first export invoice"],
      ["GOVT", "LUT acknowledged; exports stay zero-rated"],
    ],
    pen: "If lapsed, IGST becomes payable on every export until renewed.",
  },
  {
    pattern: "TDS\\/TCS challan|TDS challan",
    flags: "i",
    what: "The tax your company withheld from vendor and salary payments last month must reach the government by the 7th.",
    steps: [
      ["SBC", "Computes TDS deducted across payroll and vendor payments"],
      ["SBC", "Deposits via challan 281 on the income-tax portal"],
      ["GOVT", "Credit reflects against your TAN in Traces"],
    ],
    pen: "1.5% per month interest from the date of deduction.",
  },
  {
    pattern: "TDS return",
    flags: "i",
    what: "The quarterly statement that tells the tax department who you deducted tax from, so each vendor and employee gets their credit.",
    steps: [
      ["SBC", "Compiles deductee-wise detail (24Q salaries, 26Q vendors)"],
      ["SBC", "Files on Traces; corrections if any PAN mismatches"],
      ["GOVT", "Form 16A certificates generate for your vendors"],
    ],
    pen: "₹200/day late fee (s.234E), capped at the TDS amount.",
  },
  {
    pattern: "TCS return",
    flags: "i",
    what: "The quarterly statement of tax collected at source, with Form 121 alongside.",
    steps: [
      ["SBC", "Compiles collectee-wise detail from your books"],
      ["SBC", "Files on the income-tax portal"],
      ["GOVT", "Credit reflects to the parties"],
    ],
    pen: "₹200/day late fee.",
  },
  {
    pattern: "Advance tax",
    flags: "i",
    what: "Companies pay income tax in four instalments through the year, on estimated profit — not in one go at year-end.",
    steps: [
      ["SBC", "Re-estimates the year's profit from your management accounts"],
      ["YOU", "You confirm the estimate (one click or a short call)"],
      ["SBC", "Pays the instalment via challan"],
      ["GOVT", "Credit sits against your PAN"],
    ],
    pen: "Interest u/s 234B/234C on any shortfall.",
  },
  {
    pattern: "PF and ESI|PF & ESI",
    flags: "i",
    what: "Last month's employee provident-fund and state-insurance contributions, deposited by the 15th.",
    steps: [
      ["SBC", "Runs the ECR from September payroll"],
      ["SBC", "Pays EPFO and ESIC portals"],
      ["GOVT", "Members' passbooks update"],
    ],
    pen: "Interest 12% p.a. + damages up to 25%.",
  },
  {
    pattern: "PT payment|Professional tax",
    flags: "i",
    what: "Telangana's small monthly professional tax on salaries.",
    steps: [
      ["SBC", "Computes from payroll and pays the CTD portal"],
    ],
    pen: "Interest and a modest penalty.",
  },
  {
    pattern: "Softex",
    flags: "i",
    what: "Every software export invoice must be declared to STPI within 30 days — this is how the RBI knows your export income is real.",
    steps: [
      ["SBC", "Collects the month's export invoices"],
      ["SBC", "Files Softex forms on the STPI portal"],
      ["GOVT", "STPI certifies; the certification supports your FIRC reconciliation"],
    ],
    pen: "Uncertified exports can block FEMA closure of the invoices.",
  },
  {
    pattern: "MPR",
    flags: "i",
    what: "STPI's Monthly Progress Report — a short return of your export performance.",
    steps: [
      ["SBC", "Compiles exports/forex data"],
      ["SBC", "Files MPR on STPI"],
      ["GOVT", "Taken on record"],
    ],
    pen: "Registration can be flagged non-compliant.",
  },
  {
    pattern: "SERF|QPR",
    flags: "i",
    what: "STPI service/quarterly reports that keep your Non-STPI registration in good standing.",
    steps: [
      ["SBC", "Prepares from the export register"],
      ["SBC", "Files on STPI"],
      ["GOVT", "Acknowledged"],
    ],
  },
  {
    pattern: "ECB-2",
    flags: "i",
    what: "Monthly RBI return on external commercial borrowings — applicable while any parent loan is outstanding.",
    steps: [
      ["SBC", "Confirms loan balances with you"],
      ["SBC", "Files ECB-2 through the AD bank"],
      ["GOVT", "RBI records"],
    ],
    pen: "FEMA late-submission fee.",
  },
  {
    pattern: "FLA",
    flags: "i",
    what: "The RBI's annual census of foreign liabilities and assets — every foreign-owned company files it by 15 July.",
    steps: [
      ["SBC", "Prepares from your (un)audited financials"],
      ["SBC", "Files on the RBI FLAIR portal"],
      ["GOVT", "RBI acknowledges"],
    ],
    pen: "Late Submission Fee; a FEMA contravention if ignored.",
  },
  {
    pattern: "AOC-4",
    flags: "i",
    what: "Your audited financial statements, filed with the MCA within 30 days of the AGM so the public record shows your accounts.",
    steps: [
      ["SBC", "Finalises accounts with the auditor"],
      ["YOU", "Board adopts accounts; AGM held"],
      ["SBC", "Files AOC-4 with director DSC"],
      ["GOVT", "Public record updated"],
    ],
    pen: "₹100/day, no upper cap.",
  },
  {
    pattern: "MGT-7",
    flags: "i",
    what: "The annual return — shareholding, directors, meetings — filed within 60 days of the AGM.",
    steps: [
      ["SBC", "Prepares from registers it maintains for you"],
      ["SBC", "Files MGT-7 on MCA"],
      ["GOVT", "Public record updated"],
    ],
    pen: "₹100/day, no upper cap.",
  },
  {
    pattern: "DIR-3",
    flags: "i",
    what: "Every director must re-verify their KYC with the MCA once a year.",
    steps: [
      ["YOU", "Directors confirm mobile/email OTPs"],
      ["SBC", "Files DIR-3 KYC per DIN"],
      ["GOVT", "DINs stay active"],
    ],
    pen: "₹5,000 per DIN to reactivate.",
  },
  {
    pattern: "MSME-1",
    flags: "i",
    what: "A half-yearly disclosure of any payments to MSME vendors outstanding beyond 45 days.",
    steps: [
      ["SBC", "Scans creditors ageing for MSME vendors"],
      ["SBC", "Files MSME-1 on MCA"],
      ["GOVT", "On record"],
    ],
    pen: "Up to ₹25,000.",
  },
  {
    pattern: "DPT-3",
    flags: "i",
    what: "Annual return of deposits and loan-like receipts — tells the MCA your parent advances aren't public deposits.",
    steps: [
      ["SBC", "Classifies year-end balances"],
      ["SBC", "Files DPT-3"],
      ["GOVT", "On record"],
    ],
    pen: "Up to ₹5,000 + ₹500/day.",
  },
  {
    pattern: "Form 16A",
    flags: "i",
    what: "Quarterly TDS certificates for everyone you deducted tax from — generated after the TDS return.",
    steps: [
      ["SBC", "Generates from Traces"],
      ["SBC", "Distributes to vendors/employees"],
    ],
  },
  {
    pattern: "ITR|tax audit|TP study|3CE|29B|Form 56F|10CCB",
    flags: "i",
    what: "The year-end income-tax set: audited accounts, the tax-audit report, the transfer-pricing study for parent-company transactions, and the return itself.",
    steps: [
      ["SBC", "Auditor completes tax audit (3CA/3CD) on SBC-prepared accounts"],
      ["SBC", "TP study benchmarks your parent-company pricing; Form 3CEB certified"],
      ["YOU", "You approve the computation"],
      ["SBC", "Files ITR-6 and the forms"],
      ["GOVT", "Processed; refund or demand follows"],
    ],
    pen: "₹5,000 late ITR fee; ₹1,00,000 for a missed 3CEB; audit lapse 0.5% of turnover.",
  },
  {
    pattern: "Form 141|Form 121|Form 27D|challan-cum-statement",
    flags: "i",
    what: "A periodic income-tax statement SBC files from your books as part of the TDS/TCS machinery.",
    steps: [
      ["SBC", "Prepares from the ledgers"],
      ["SBC", "Files on the income-tax portal"],
      ["GOVT", "Acknowledged into your vault"],
    ],
  },
  {
    pattern: "Board meeting|AGM",
    flags: "i",
    what: "A statutory meeting of the board or shareholders — the Companies Act caps the gap between them.",
    steps: [
      ["SBC", "Drafts notice and agenda"],
      ["YOU", "Directors meet (video is fine)"],
      ["SBC", "Minutes drafted, signed, entered in the minute book"],
    ],
  },
];

/** When no flow matches, say which authority the area of law answers to rather than invent a form. */
export const FALLBACK: Record<string, string> = {
  GST: "A GST-law filing SBC prepares from your books and files on GSTN.",
  IT: "An Income-tax-law filing SBC prepares from your books and files on the e-filing portal.",
  MCA: "A Companies-Act filing SBC prepares and files on MCA V3 with director DSC.",
  FEMA: "An RBI/FEMA report SBC files through FIRMS or your AD bank.",
  "STPI/SEZ": "An export-reporting return SBC files on the STPI portal.",
  LABOUR: "A labour-law remittance or return SBC files from payroll.",
  TP: "A transfer-pricing document for your parent-company transactions.",
};
