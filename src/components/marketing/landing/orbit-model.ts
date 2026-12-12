// What the compliance orbit knows about its own data: which ring a filing sits on, which statutory
// instrument it is, who it is filed with, how often it comes round in the year, and how it gets made.
// Everything here is a pure derivation of orbit-data.ts, so it can be read and tested on its own.

import { FALLBACK, FLOWS, ORBIT_META, ROWS, type Act, type Flow, type Row } from "./orbit-data";

/** The five rings, innermost first. Income tax is closest to the company, FEMA furthest out. */
export type LawKey = "IT" | "PAY" | "GST" | "MCA" | "FEMA";

export type Status = "over" | "you" | "due" | "soon" | "filed";

/** One point of light: every filing of one area of law that falls due on one date. */
export type Group = {
  law: LawKey;
  d: string;
  items: Row[];
  /** The row the dot speaks for: the most pressing of the day. */
  lead: Row;
  st: Status;
};

/** Which ring an area of law draws on. Transfer pricing rides with income tax, STPI with FEMA. */
const RING_OF_ACT: Record<Act, LawKey> = {
  IT: "IT",
  TP: "IT",
  LABOUR: "PAY",
  GST: "GST",
  MCA: "MCA",
  FEMA: "FEMA",
  "STPI/SEZ": "FEMA",
};

/** The rings in drawing order, with the short tag printed on each. */
export const RINGS: { key: LawKey; tag: string; name: string }[] = [
  { key: "IT", tag: "INCOME TAX", name: "Income tax and TP" },
  { key: "PAY", tag: "PAYROLL", name: "Payroll: PF, ESI, PT" },
  { key: "GST", tag: "GST", name: "GST" },
  { key: "MCA", tag: "MCA", name: "Companies Act" },
  { key: "FEMA", tag: "FEMA · RBI", name: "FEMA, RBI and STPI" },
];

export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_NAME = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const DAY = 86_400_000;

/** Dates are read as UTC midnight, so the same day is the same number everywhere. */
export const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export const AS_AT = at(ORBIT_META.asAt);
export const FY_START = at(ORBIT_META.fyStart);
export const FY_END = at(ORBIT_META.fyEnd);

/** "9 Dec 2026". */
export function longDate(iso: string): string {
  const d = new Date(at(iso));
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "9 Dec", for the strip of dates in a series. */
export const shortDate = (iso: string) => longDate(iso).replace(/ \d{4}$/, "");

/** A row states its own status where the sample engagement has one; otherwise the date decides. */
export function statusOf(r: Row): Status {
  if (r.st) return r.st;
  if (at(r.d) < AS_AT) return "filed";
  if (at(r.d) - AS_AT <= 7 * DAY) return "due";
  return "soon";
}

const URGENCY: Record<Status, number> = { over: 0, you: 1, due: 2, soon: 3, filed: 4 };

/**
 * One dot per area of law per date: filings of the same area that fall due on the same day share a
 * point, and the most pressing of them is the one the dot speaks for.
 */
export const GROUPS: Group[] = (() => {
  const by = new Map<string, { law: LawKey; d: string; items: Row[] }>();
  ROWS.forEach((r) => {
    const law = RING_OF_ACT[r.act] ?? "MCA";
    const key = `${law}|${r.d}`;
    if (!by.has(key)) by.set(key, { law, d: r.d, items: [] });
    by.get(key)!.items.push(r);
  });
  return [...by.values()]
    .map((g) => {
      g.items.sort((a, b) => URGENCY[statusOf(a)] - URGENCY[statusOf(b)]);
      return { ...g, lead: g.items[0], st: statusOf(g.items[0]) } as Group;
    })
    .sort((a, b) => at(a.d) - at(b.d));
})();

/** Who a filing is made with, and where, by area of law. */
const AUTHORITY: Record<Act, [auth: string, portal: string]> = {
  GST: ["GSTN", "gst.gov.in"],
  IT: ["Income Tax Department", "incometax.gov.in"],
  TP: ["Income Tax Department", "incometax.gov.in"],
  MCA: ["Ministry of Corporate Affairs", "MCA V3"],
  FEMA: ["Reserve Bank of India", "FIRMS portal"],
  "STPI/SEZ": ["STPI / SEZ Online", "stpi.in · sezonline.in"],
  LABOUR: ["EPFO · ESIC · State", "unifiedportal · esic.in"],
};

/** The statutory instrument behind a row's title. The first pattern that matches wins. */
const FORMS: [re: RegExp, code: string, blurb: string, filedWith?: [string, string]][] = [
  [/GSTR-?1\b/i, "GSTR-1", "Statement of outward supplies: every sales invoice of the month"],
  [/GSTR-?3B/i, "GSTR-3B", "Summary return: tax on sales, net of input credit, and the payment"],
  [/GSTR-?9C/i, "GSTR-9C", "Annual reconciliation between the returns and the audited accounts"],
  [/GSTR-?9\b/i, "GSTR-9", "Annual GST return consolidating the year"],
  [/ITC-?04/i, "ITC-04", "Goods sent to a job worker and received back"],
  [/\bLUT\b|RFD-?11/i, "LUT (RFD-11)", "Letter of Undertaking: lets you export without paying IGST first", ["GSTN", "gst.gov.in"]],
  [/TDS\/TCS challan|TDS challan|TCS challan/i, "Challan ITNS-281", "Monthly deposit of the tax deducted or collected at source"],
  [/TDS returns?|26Q|24Q|27Q/i, "TDS return", "Quarterly statement of the tax deducted, filed on TRACES", ["Income Tax Department", "TRACES"]],
  [/TCS returns?|27EQ/i, "TCS return", "Quarterly statement of the tax collected at source", ["Income Tax Department", "TRACES"]],
  [/Form 16A/i, "Form 16A", "Quarterly TDS certificate issued to the people you deducted from", ["Income Tax Department", "TRACES"]],
  [/Advance tax/i, "Advance tax", "Instalment of the year’s income tax, paid as the year runs"],
  [/3CEB/i, "Form 3CEB", "Accountant’s report on transactions with related parties abroad"],
  [/tax audit|3CA|3CD/i, "Tax audit", "Auditor’s report on the accounts under the Income-tax Act"],
  [/\bITR\b/i, "Income tax return", "The company’s annual return of income"],
  [/29B/i, "Form 29B", "Report on book profits for minimum alternate tax"],
  [/56F|10CCB/i, "Export relief report", "Accountant’s report supporting an export or unit deduction"],
  [/SFT|61A/i, "Form 61A", "Statement of specified financial transactions"],
  [/PF and ESI|PF & ESI|Payment of PF/i, "PF & ESI", "Provident fund and State insurance, deducted and matched, paid for the month", ["EPFO · ESIC", "unifiedportal · esic.in"]],
  [/\bPT payment\b|Professional tax/i, "Professional tax", "State tax on employment, deducted from salaries and paid over", ["State professional tax department", "state PT portal"]],
  [/Softex/i, "Softex", "Declaration of software exported, certified by STPI", ["STPI", "stpi.in · SEZ Online"]],
  [/\bMPR\b/i, "Monthly performance report", "An STPI or SEZ unit’s monthly report of exports and employment", ["STPI / SEZ Online", "stpi.in · sezonline.in"]],
  [/\bAPR\b/i, "Annual performance report", "An STPI or SEZ unit’s yearly report of exports and employment", ["STPI / SEZ Online", "stpi.in · sezonline.in"]],
  [/SERF/i, "SERF", "Software export reporting to STPI or SEZ Online", ["STPI / SEZ Online", "stpi.in · sezonline.in"]],
  [/\bQPR\b/i, "Quarterly performance report", "An STPI unit’s quarterly report of exports and employment", ["STPI / SEZ Online", "stpi.in · sezonline.in"]],
  [/ECB-?2/i, "Form ECB-2", "Monthly return on money borrowed from abroad"],
  [/\bFLA\b/i, "FLA return", "Yearly return of foreign liabilities and assets, filed with the RBI"],
  [/FC-?GPR/i, "Form FC-GPR", "Reports shares issued to a foreign investor, within 30 days of allotment"],
  [/FC-?TRS/i, "Form FC-TRS", "Reports shares transferred between a resident and a non-resident"],
  [/MBP-?1/i, "Form MBP-1", "Each director’s disclosure of interest, at the first board meeting of the year"],
  [/DIR-?8/i, "Form DIR-8", "Each director’s declaration that they are not disqualified"],
  [/DIR-?3/i, "DIR-3 KYC", "Annual KYC of every person holding a director identification number"],
  [/AOC-?4/i, "Form AOC-4", "The audited financial statements, filed with the registrar"],
  [/MGT-?7/i, "Form MGT-7", "The annual return: shareholders, directors and changes in the year"],
  [/DPT-?3/i, "Form DPT-3", "Yearly return of deposits and money taken that is not a deposit"],
  [/MSME-?1/i, "Form MSME-1", "Half-yearly return of amounts owed to small suppliers beyond 45 days"],
  [/INC-?20A/i, "Form INC-20A", "One-time declaration that the shareholders have paid in the capital"],
  [/SH-?1|share certificate/i, "Form SH-1", "The share certificates themselves, issued and stamped"],
  [/ADT-?1/i, "Form ADT-1", "Notice to the registrar of the auditor appointed"],
  [/Board meeting|AGM/i, "Board meeting", "A meeting the Companies Act requires to be held and minuted"],
];

export type Form = {
  /** The instrument, where the title names one. */
  code: string | null;
  blurb: string | null;
  auth: string;
  portal: string;
  known: boolean;
};

export function formOf(row: Row): Form {
  const hit = FORMS.find(([re]) => re.test(row.t));
  const [auth, portal] = hit?.[3] ?? AUTHORITY[row.act] ?? AUTHORITY.MCA;
  return hit
    ? { code: hit[1], blurb: hit[2], auth, portal, known: true }
    : { code: null, blurb: null, auth, portal, known: false };
}

const seriesKey = (g: Group) => formOf(g.lead).code ?? `~${g.law}`;

/** Every date the same instrument falls due on this year, counted from the data itself. */
export const SERIES: Map<string, Group[]> = (() => {
  const m = new Map<string, Group[]>();
  GROUPS.forEach((g) => {
    const key = seriesKey(g);
    if (!m.has(key)) m.set(key, []);
    m.get(key)!.push(g);
  });
  m.forEach((v) => v.sort((a, b) => at(a.d) - at(b.d)));
  return m;
})();

export const seriesOf = (g: Group): Group[] => SERIES.get(seriesKey(g)) ?? [];

export function cadence(n: number): string {
  if (n >= 11) return "Monthly";
  if (n >= 6) return `${n} times a year`;
  if (n >= 3) return "Quarterly";
  if (n === 2) return "Twice a year";
  return "Once this year";
}

const COMPILED = FLOWS.map((f) => ({ ...f, re: new RegExp(f.pattern, f.flags ?? "") }));

/** The flow that explains a filing, or just the authority behind its area of law. */
export function flowOf(row: Row): Flow | null {
  const hit = COMPILED.find((f) => f.re.test(row.t));
  if (hit) return hit;
  const what = FALLBACK[row.act] ?? FALLBACK[RING_OF_ACT[row.act]];
  return what ? { pattern: "", what } : null;
}

/** The counts under the headline: what the year holds and where it stands as at the sample date. */
export function totals() {
  const count = (p: (r: Row) => boolean) => ROWS.filter(p).length;
  return {
    filings: ROWS.length,
    dots: GROUPS.length,
    laws: RINGS.length,
    filed: count((r) => statusOf(r) === "filed"),
    next7: count((r) => at(r.d) >= AS_AT && at(r.d) - AS_AT <= 7 * DAY),
    overdue: count((r) => statusOf(r) === "over"),
  };
}

/** How many filings each ring carries, for the filter chips. */
export function countsByLaw(): Record<LawKey, number> {
  const out = { IT: 0, PAY: 0, GST: 0, MCA: 0, FEMA: 0 } as Record<LawKey, number>;
  GROUPS.forEach((g) => {
    out[g.law] += g.items.length;
  });
  return out;
}

export const STATUS_LABEL: Record<Status, string> = {
  over: "Overdue",
  you: "Your turn",
  due: "Due this week",
  soon: "Still to come",
  filed: "Filed",
};
