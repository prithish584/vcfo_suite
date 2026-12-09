/**
 * OBLIGATION TEXTS — the "About", "Why it applies" and "If filed late" lines on the
 * obligation records (G-04), keyed by `compliance_obligations.id`.
 *
 * One entry per row the register seeds (`src/lib/compliance/obligations-seed.ts`); the
 * test beside this file fails when a seeded obligation has no text. The texts describe the
 * law in plain sentences: what the filing is, who must file it, and what the law charges
 * when it is late. Where a figure depends on facts the register does not hold (turnover,
 * the amount involved, the officer in default), the text describes the consequence
 * without a number. Section numbers are left out on purpose, because the Income-tax Act,
 * 2025 renumbered the 1961 Act from 1 April 2026 while the rates stayed the same.
 *
 * Pure data: no imports from the database or the UI.
 */

export interface ObligationText {
  /** What the filing or payment is. */
  about: string;
  /** Who must file it, and when the duty starts. */
  whyItApplies: string;
  /** The late fee, interest or penalty the law sets. */
  ifLate: string;
}

const ADVANCE_TAX: Omit<ObligationText, 'about'> = {
  whyItApplies:
    'Every company, LLP, firm and person whose tax for the year, after TDS, is estimated at Rs 10,000 or more pays advance tax. A resident individual who has no business income and is 60 or older does not have to pay it.',
  ifLate:
    'Interest of 1% a month is charged on each instalment that falls short, and a further 1% a month runs from 1 April on the tax still unpaid if less than 90% of the year’s tax was paid by 31 March.',
};

const TDS_RETURN: Omit<ObligationText, 'about'> = {
  whyItApplies:
    'Every business with a TAN that deducted tax at source in the quarter files the quarterly statement: Form 24Q for salaries, 26Q for other payments to residents and 27Q for payments to non-residents.',
  ifLate:
    'A late fee of Rs 200 a day runs until the statement is filed, capped at the tax deducted. A penalty of Rs 10,000 to Rs 1,00,000 can also be levied when the statement is more than a year late or wrong.',
};

const DIRECTOR_KYC: Pick<ObligationText, 'ifLate'> = {
  ifLate:
    'The MCA marks the DIN as deactivated, and the person cannot sign or file as a director or partner until the KYC is filed with a fee of Rs 5,000.',
};

const MSME_1: Omit<ObligationText, 'about'> = {
  whyItApplies:
    'Every company that owes money to a micro or small enterprise for more than 45 days from acceptance of the goods or services files this return, with the amount due and the reason for the delay.',
  ifLate:
    'The MCA charges an additional fee for each day of delay, and the company and its officers in default can be fined under the Companies Act.',
};

export const OBLIGATION_TEXTS: Record<string, ObligationText> = {
  'it-advance-tax-q1': {
    about: 'The first instalment of advance tax for the financial year: at least 15% of the tax the business expects to owe for the year.',
    ...ADVANCE_TAX,
  },
  'it-advance-tax-q2': {
    about: 'The second instalment of advance tax: by this date at least 45% of the year’s estimated tax should have been paid.',
    ...ADVANCE_TAX,
  },
  'it-advance-tax-q3': {
    about: 'The third instalment of advance tax: by this date at least 75% of the year’s estimated tax should have been paid.',
    ...ADVANCE_TAX,
  },
  'it-advance-tax-q4': {
    about: 'The last instalment of advance tax: by this date the whole of the year’s estimated tax should have been paid.',
    ...ADVANCE_TAX,
  },
  'it-tds-payment': {
    about:
      'The tax deducted at source in a month (on salaries, rent, professional fees, contractor payments and similar) is paid to the government with a challan. Tax deducted in March may be paid until 30 April.',
    whyItApplies:
      'Every business with a TAN that deducts tax at source on a payment must pay that tax over each month.',
    ifLate:
      'Interest of 1.5% a month, or part of a month, runs from the date of deduction to the date of payment. When the tax is still unpaid on the due date of the income tax return, part or all of the expense it was deducted from is disallowed.',
  },
  'it-tds-return-q1': {
    about: 'The TDS statement for April to June: the details of every deduction made in the quarter and the challans that paid it.',
    ...TDS_RETURN,
  },
  'it-tds-return-q2': {
    about: 'The TDS statement for July to September: the details of every deduction made in the quarter and the challans that paid it.',
    ...TDS_RETURN,
  },
  'it-tds-return-q3': {
    about: 'The TDS statement for October to December: the details of every deduction made in the quarter and the challans that paid it.',
    ...TDS_RETURN,
  },
  'it-tds-return-q4': {
    about: 'The TDS statement for January to March: the details of every deduction made in the quarter and the challans that paid it.',
    ...TDS_RETURN,
  },
  'it-itr': {
    about:
      'The income tax return for the financial year: the income, the deductions and the tax paid. Companies file ITR-6; LLPs and firms file ITR-5.',
    whyItApplies:
      'Every company and LLP must file a return each year, even with a loss or no income. A firm or a person files when the income is above the exemption limit. The date is 31 July when no tax audit is needed and 31 October when the accounts are audited.',
    ifLate:
      'A late fee of up to Rs 5,000 is charged (Rs 1,000 when the total income is up to Rs 5 lakh), interest of 1% a month runs on any tax unpaid, and business losses of the year cannot be carried forward.',
  },
  'it-form-16': {
    about: 'The TDS certificate for salaries that the employer gives each employee for the financial year, generated from the TRACES portal.',
    whyItApplies: 'Every employer that deducted tax from salaries during the year issues Form 16 to each of those employees.',
    ifLate: 'A penalty of Rs 100 a day can be levied for as long as the certificate is not issued, up to the tax deducted.',
  },
  'gst-gstr-1': {
    about:
      'The monthly statement of outward supplies: every sale invoice, credit note and export of the month. A business on the quarterly (QRMP) scheme files it by the 13th after the quarter.',
    whyItApplies: 'Every business registered under GST as a regular taxpayer files GSTR-1 for each period, even when there were no sales.',
    ifLate:
      'A late fee of Rs 50 a day (Rs 20 a day for a nil return) is charged, capped by the business’s turnover. Buyers cannot take input tax credit on the invoices until the return is filed.',
  },
  'gst-gstr-3b': {
    about:
      'The monthly summary return that pays the GST due for the month after setting off input tax credit. A business on the quarterly (QRMP) scheme files it by the 22nd or 24th after the quarter.',
    whyItApplies: 'Every business registered under GST as a regular taxpayer files GSTR-3B for each period, even when no tax is due.',
    ifLate:
      'A late fee of Rs 50 a day (Rs 20 a day for a nil return) is charged, capped by turnover, and interest of 18% a year runs on the tax paid late in cash. GSTR-1 for the next period is blocked until it is filed.',
  },
  'gst-gstr-9': {
    about: 'The annual GST return: the year’s sales, purchases, tax paid and credit taken, reconciled with the monthly returns.',
    whyItApplies:
      'Every regular GST taxpayer whose turnover for the year is above Rs 2 crore files it; below that it is optional. A business above Rs 5 crore also files the reconciliation statement GSTR-9C.',
    ifLate:
      'A late fee is charged for each day of delay: Rs 50 a day up to Rs 5 crore of turnover, Rs 100 a day up to Rs 20 crore and Rs 200 a day above that, capped at a small share of the turnover in the state.',
  },
  'mca-dir3-kyc': {
    about: 'The KYC of each director with the MCA: the director’s PAN, address, mobile number and email, confirmed with an OTP.',
    ...DIRECTOR_KYC,
    whyItApplies:
      'Every person who holds a DIN on 31 March files the KYC by 30 September. A director whose details have not changed can confirm them through the web form.',
  },
  'mca-dpt-3': {
    about:
      'The return of deposits: the money the company received as deposits, and the loans and advances it received that are not deposits, outstanding on 31 March.',
    whyItApplies:
      'Every company other than a government company files it each year, including a private company whose only receipts are loans from its directors or shareholders.',
    ifLate:
      'The MCA charges an additional fee for each day of delay, and the company and its officers in default can be fined under the Companies Act.',
  },
  'mca-msme-1-apr': {
    about: 'The half-yearly return of dues to micro and small enterprises for April to September.',
    ...MSME_1,
  },
  'mca-msme-1-oct': {
    about: 'The half-yearly return of dues to micro and small enterprises for October to March.',
    ...MSME_1,
  },
  'mca-aoc-4': {
    about: 'The company’s audited financial statements for the year, with the board’s report and the auditor’s report, filed with the Registrar of Companies.',
    whyItApplies: 'Every company files its financial statements within 30 days of the annual general meeting that adopted them.',
    ifLate:
      'An additional fee of Rs 100 a day is charged until the form is filed, and the company and its officers in default can be fined under the Companies Act.',
  },
  'mca-mgt-7': {
    about:
      'The annual return: the company’s shareholders, directors, meetings and share capital as on the close of the year. Small companies and one-person companies file the shorter MGT-7A.',
    whyItApplies: 'Every company files its annual return within 60 days of the annual general meeting.',
    ifLate:
      'An additional fee of Rs 100 a day is charged until the form is filed, and the company and its officers in default can be fined under the Companies Act.',
  },
  'llp-form-11': {
    about: 'The LLP’s annual return: its partners, their contributions and any changes during the year. The law sets 30 May as the last date.',
    whyItApplies: 'Every LLP files Form 11 within 60 days of the end of the financial year, whatever its turnover.',
    ifLate: 'An additional fee of Rs 100 a day is charged until the form is filed.',
  },
  'llp-form-8': {
    about: 'The LLP’s statement of account and solvency: its accounts for the year and the designated partners’ declaration that it can pay its debts.',
    whyItApplies: 'Every LLP files Form 8 by 30 October after each financial year.',
    ifLate: 'An additional fee of Rs 100 a day is charged until the form is filed.',
  },
  'llp-partner-kyc': {
    about: 'The KYC of each designated partner with the MCA: the partner’s PAN, address, mobile number and email, confirmed with an OTP.',
    ...DIRECTOR_KYC,
    whyItApplies: 'Every designated partner who holds a DIN or DPIN on 31 March files the KYC by 30 September.',
  },
  'labour-pf-payment': {
    about:
      'The monthly electronic challan cum return (ECR) to the EPFO: the wages and the provident fund contributions of each employee for the month, paid in one go.',
    whyItApplies:
      'Every establishment registered with the EPFO, which is compulsory once it has 20 or more employees, files and pays by the 15th of the following month.',
    ifLate:
      'Interest of 12% a year runs on the contributions paid late, and the EPFO can levy damages that grow with the delay. The employer cannot claim the employees’ share as an expense when it is paid after the due date.',
  },
  'labour-esi-return': {
    about:
      'The return of ESI contributions for the contribution period (April to September, or October to March). The contributions themselves are paid each month by the 15th.',
    whyItApplies:
      'Every establishment registered with the ESIC, which is compulsory once it has 10 or more employees in most states, with employees earning up to Rs 21,000 a month.',
    ifLate:
      'Interest of 12% a year runs on contributions paid late, and the ESIC can levy damages that grow with the delay. The employer cannot claim the employees’ share as an expense when it is paid after the due date.',
  },
  'fema-fla': {
    about: 'The annual return on foreign liabilities and assets to the Reserve Bank of India, filed on the RBI’s FLAIR portal from the audited accounts, or the unaudited ones when the audit is not done.',
    whyItApplies:
      'Every Indian company or LLP that received foreign direct investment or made an overseas investment in the previous year or earlier, and still holds it, files the return by 15 July.',
    ifLate:
      'A late return is a contravention of FEMA. The RBI can levy a penalty under FEMA, or the company can settle it by compounding the contravention.',
  },

  // ---- Opt-in obligations (client onboarding M2) ----
  'it-tds-24q': {
    about: 'The quarterly TDS statement for salaries (Form 24Q): the tax deducted from each employee in the quarter and the challans that paid it. The Q4 statement also carries the salary details for the whole year.',
    ...TDS_RETURN,
  },
  'it-tds-26q': {
    about: 'The quarterly TDS statement for payments to residents other than salary (Form 26Q): rent, professional fees, contractor payments, interest and similar, with the challans that paid the tax.',
    ...TDS_RETURN,
  },
  'it-tds-27q': {
    about: 'The quarterly TDS statement for payments to non-residents (Form 27Q): the tax deducted on fees, royalties, interest and other sums paid abroad, with the challans that paid it.',
    ...TDS_RETURN,
  },
  'it-tcs-27eq': {
    about: 'The quarterly statement of tax collected at source (Form 27EQ): the tax the business collected from its buyers in the quarter and the challans that paid it.',
    whyItApplies:
      'Every business with a TAN that collected tax at source in the quarter, such as a seller of specified goods or a business above the turnover limit for TCS on sales.',
    ifLate:
      'A late fee of Rs 200 a day runs until the statement is filed, capped at the tax collected. A penalty of Rs 10,000 to Rs 1,00,000 can also be levied when the statement is more than a year late or wrong.',
  },
  'it-tds-cert-16a': {
    about: 'The quarterly TDS certificate for payments other than salary (Form 16A, Form 131 under the Income-tax Act, 2025), downloaded from TRACES and given to each payee.',
    whyItApplies: 'Every business that deducted tax from a payment other than salary in the quarter issues the certificate within 15 days of the statement’s due date.',
    ifLate: 'A penalty of Rs 100 a day can be levied for as long as the certificate is not issued, up to the tax deducted.',
  },
  'it-sft': {
    about: 'The statement of specified financial transactions (Form 61A): large cash receipts, share issues and buy-backs and other transactions the rules list, reported for the financial year.',
    whyItApplies: 'Every reporting entity that recorded a specified transaction above its limit in the year, such as a company that issued shares for Rs 10 lakh or more to one person.',
    ifLate: 'A penalty of Rs 500 a day can be levied for each day the statement is late, and Rs 1,000 a day once a notice to file it has been served.',
  },
  'it-tp-3ceaa': {
    about: 'The master file of an international group (Form 3CEAA): its structure, business, intangibles, financing and transfer pricing policies, filed by the Indian member.',
    whyItApplies: 'Every Indian constituent entity of an international group files Part A; Part B is needed when the group’s revenue and the entity’s international transactions are above the limits.',
    ifLate: 'A penalty of Rs 5,00,000 can be levied for not furnishing the master file.',
  },
  'it-tp-3ceb': {
    about: 'The accountant’s report on international and specified domestic transactions (Form 3CEB), filed before the income tax return.',
    whyItApplies: 'Every business that entered into an international transaction with an associated enterprise, or a specified domestic transaction, during the year.',
    ifLate: 'A penalty of Rs 1,00,000 can be levied for not furnishing the report, and the transfer pricing documentation can be questioned in assessment.',
  },
  'it-tax-audit': {
    about: 'The tax audit report by a chartered accountant on the books for the financial year, filed before the income tax return. Where transfer pricing applies it is due on 31 October.',
    whyItApplies: 'Every business whose turnover is above the audit limit (Rs 1 crore, or Rs 10 crore when almost all receipts and payments are digital), and every company that must file Form 3CEB.',
    ifLate: 'A penalty of 0.5% of the turnover can be levied, up to Rs 1,50,000.',
  },
  'pt-monthly': {
    about: 'The professional tax deducted from salaries in the month, paid to the state with its return. The due day and the return form depend on the state; the profile records both.',
    whyItApplies: 'Every employer registered for professional tax in a state that levies it, for each employee whose salary is above the state’s limit.',
    ifLate: 'Interest, usually 1% to 2% a month, runs on the tax paid late, and the state can add a penalty for the late return.',
  },
  'payroll-nps': {
    about: 'The employer’s and the employees’ contributions to the National Pension System for the month, remitted through the employer’s point of presence.',
    whyItApplies: 'Every employer that has registered under the corporate NPS model and offers it to its employees.',
    ifLate: 'The employee loses the market return for the days of delay, and the employer’s contribution may not be allowed as an expense when it is paid late.',
  },
  'labour-registers': {
    about: 'The monthly update of the registers the labour laws require: wages, attendance, leave, overtime, fines and advances. The labour registers module holds each register.',
    whyItApplies: 'Every establishment with employees keeps the registers its state and its type of establishment require, and shows them on an inspection.',
    ifLate: 'An inspector can fine the employer for each register that is missing or not up to date; the amount depends on the state and the law.',
  },
  'stpi-mpr': {
    about: 'The monthly progress report of an STPI unit to the Software Technology Parks of India: its exports, imports, employment and foreign exchange for the month.',
    whyItApplies: 'Every unit registered under the STPI scheme files the report each month on the STPI portal.',
    ifLate: 'STPI can hold back the unit’s Softex certification and other services, and repeated delay can put the unit’s registration at risk.',
  },
  'stpi-softex': {
    about: 'The Softex form that declares the software exported in the month, certified by STPI so the bank can close the export entries.',
    whyItApplies: 'Every exporter of software in non-physical form files the form within 30 days of the last invoice of the month.',
    ifLate: 'The export proceeds stay open with the bank, which can lead to a caution listing and a frozen bank account until the forms are filed.',
  },
  'mca-pas-6': {
    about: 'The half-yearly reconciliation of the company’s share capital (Form PAS-6): the shares held in demat and in physical form, certified by a company secretary or chartered accountant.',
    whyItApplies: 'Every unlisted public company files it within 60 days of the end of each half-year, and private companies once the rule on dematerialised shares applies to them.',
    ifLate: 'The MCA charges an additional fee for each day of delay, and the company and its officers in default can be fined under the Companies Act.',
  },
  'dgft-iec-update': {
    about: 'The annual update of the Importer-Exporter Code with the DGFT, confirming or correcting its details, even when nothing has changed.',
    whyItApplies: 'Every holder of an IEC updates it between April and June each year.',
    ifLate: 'The DGFT deactivates the IEC, so the business cannot import or export until it is updated and reactivated.',
  },
  'gst-gstr-9c': {
    about: 'The reconciliation statement (GSTR-9C) between the annual GST return and the audited accounts, self-certified and filed with GSTR-9.',
    whyItApplies: 'Every regular GST taxpayer whose aggregate turnover for the year is above Rs 5 crore files it with the annual return.',
    ifLate: 'A late fee is charged for each day of delay of the annual return, and a general penalty can be levied for not furnishing the reconciliation.',
  },
  'posh-annual': {
    about: 'The annual report of the internal committee under the POSH Act: the complaints received and disposed of in the calendar year, filed with the District Officer.',
    whyItApplies: 'Every employer with 10 or more employees that has an internal committee files the report for the calendar year.',
    ifLate: 'A fine of up to Rs 50,000 can be levied, and repeated failure can lead to a higher fine or the cancellation of the business licence.',
  },
  // From WebPT's tracker (owner answers, 9 Dec 2026).
  'it-gratuity-trust-itr': {
    about: 'The income tax return (ITR-5) of the trust that holds the employees’ gratuity fund, for the financial year that ended.',
    whyItApplies: 'A company that runs its gratuity through its own trust tracks the trust’s yearly return beside its own filings.',
    ifLate: 'A late fee under the Income-tax Act and interest on any tax due, and the trust can lose the benefit of carrying losses forward.',
  },
  'it-tp-3cefa': {
    about: 'The application (Form 3CEFA) to use the transfer pricing safe harbour rules for international transactions with group companies.',
    whyItApplies: 'An entity that opts for the safe harbour margins files the form by the due date of its income tax return.',
    ifLate: 'The safe harbour cannot be used for the year, so the transactions are tested under the normal transfer pricing rules.',
  },
  'apr-annual': {
    about: 'The APR (annual performance report) for the financial year that ended, as the firm’s master lists it.',
    whyItApplies: 'The firm’s master tracks it for entities that must report their yearly performance; it is due by 30 June.',
    ifLate: 'The authority that receives the report can treat the entity as non-compliant until it is filed, with a late submission fee.',
  },
  'pt-annual': {
    about: 'The employer’s own professional tax for the year, paid on its enrolment certificate.',
    whyItApplies: 'Every employer enrolled under the state’s professional tax law pays this once a year; the date depends on the state.',
    ifLate: 'Interest and a penalty under the state’s professional tax law.',
  },
  'labour-integrated-annual-return': {
    about: 'The integrated annual return (Form 1) that covers several labour laws in one filing for the year.',
    whyItApplies: 'Employers in states with an integrated return file it once a year instead of a separate return under each Act.',
    ifLate: 'Penalties under each labour law the return covers, and notices at an inspection.',
  },
  'labour-esi-payment': {
    about: 'The monthly employees’ state insurance contribution for the wages of the month, paid on the ESIC portal.',
    whyItApplies: 'Every employer registered with ESIC pays the employer and employee shares by the 15th of the next month.',
    ifLate: 'Interest at 12% a year and damages of up to 25% of the amount due.',
  },
  'lwf-annual': {
    about: 'The yearly labour welfare fund contribution of the employer and its employees.',
    whyItApplies: 'Employers in states with a labour welfare fund pay it once a year; the date depends on the state.',
    ifLate: 'Interest and a penalty under the state’s labour welfare fund law.',
  },
  'labour-holiday-list': {
    about: 'The yearly list of paid holidays the establishment gives, as the Shops and Establishments Act asks.',
    whyItApplies: 'Establishments under the state’s Shops and Establishments Act notify their holidays for the year.',
    ifLate: 'A fine at an inspection under the Shops and Establishments Act.',
  },
};

export function obligationText(obligationId: string): ObligationText | null {
  return OBLIGATION_TEXTS[obligationId] ?? null;
}
