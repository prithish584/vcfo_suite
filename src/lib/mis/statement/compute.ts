import {
  ledgerKey,
  paise,
  type HeadTotal,
  type LedgerMap,
  type LineRow,
  type OhAllocation,
  type ReportHead,
  type ServiceLine,
  type Statement,
  type TbLine,
} from '../model';

/**
 * MIS — the month's P&L, service-line EBITDA and EBITDA-to-profit bridge from a mapped trial
 * balance. Pure. The arithmetic is the pilot client's MIS workbook's, formula for formula:
 *
 *   revenue (line)        = −Σ month amount of Revenue heads on the line
 *   direct costs (line)   =  Σ month amount of Direct Cost heads on the line
 *   direct OH (line)      =  Σ month amount of Overhead heads on the line
 *   corporate OH pool     =  Σ month amount of Overhead heads on an overhead pool (or on no line)
 *   allocated OH (line)   =  pool × the line's allocation %
 *   EBITDA (line)         =  revenue − direct − direct OH − allocated OH
 *   unallocated OH        =  pool − Σ allocated OH
 *   EBITDA (company)      =  Σ line EBITDA − unallocated OH
 *   PBT                   =  EBITDA + other income − depreciation − interest   (other income = −Σ)
 *   PAT                   =  PBT − tax
 *   cash & bank           =  Σ closing balance (Dr+) of Cash & Bank heads
 *
 * Revenue or a cost mapped to an overhead pool still counts in the company totals; the checks
 * report it so the mapping can be fixed.
 */

export type StatementInput = {
  lines: TbLine[];
  heads: ReportHead[];
  serviceLines: ServiceLine[];
  ledgerMap: LedgerMap;
  ohAllocation: OhAllocation;
};

const NEGATED = new Set(['revenue', 'other_income']);

export function computeStatement(input: StatementInput): Statement {
  const headById = new Map(input.heads.map((h) => [h.id, h]));
  const amountByHead = new Map<string, number>();
  const closingByHead = new Map<string, number>();
  const unmapped: Statement['unmapped'] = [];

  for (const tb of input.lines) {
    const headId = input.ledgerMap[ledgerKey(tb.ledger)];
    const head = headId ? headById.get(headId) : undefined;
    if (!head) {
      unmapped.push({ ledger: tb.ledger, monthAmount: tb.monthAmount, closingSigned: tb.closingSigned });
      continue;
    }
    amountByHead.set(head.id, (amountByHead.get(head.id) ?? 0) + tb.monthAmount);
    closingByHead.set(head.id, (closingByHead.get(head.id) ?? 0) + tb.closingSigned);
  }

  const heads: HeadTotal[] = [...input.heads]
    .sort((a, b) => a.sort - b.sort)
    .map((h) => {
      const raw = h.type === 'cash' ? (closingByHead.get(h.id) ?? 0) : (amountByHead.get(h.id) ?? 0);
      return {
        headId: h.id,
        name: h.name,
        type: h.type,
        serviceLineId: h.serviceLineId,
        amount: paise(NEGATED.has(h.type) ? -raw : raw),
      };
    });

  return statementFromHeads(heads, input.serviceLines, input.ohAllocation, unmapped);
}

/**
 * The statement from the report heads' totals alone (the second half of `computeStatement`). The
 * month close (`src/lib/mis/close.ts`) uses it to rebuild a closed month after an approved late
 * entry changes some heads, without the trial balance behind them.
 */
export function statementFromHeads(heads: HeadTotal[], serviceLines: ServiceLine[], ohAllocation: OhAllocation, unmapped: Statement['unmapped'] = []): Statement {
  const input = { serviceLines, ohAllocation };
  const lineById = new Map(serviceLines.map((l) => [l.id, l]));
  const sumType = (type: string, pred: (h: HeadTotal) => boolean = () => true) =>
    heads.filter((h) => h.type === type && pred(h)).reduce((s, h) => s + h.amount, 0);
  const onPool = (h: HeadTotal) => {
    const line = h.serviceLineId ? lineById.get(h.serviceLineId) : undefined;
    return !line || line.kind === 'overhead_pool';
  };

  const corporateOverheads = sumType('overhead', onPool);
  const revenueLines = [...input.serviceLines].filter((l) => l.kind === 'line').sort((a, b) => a.sort - b.sort);

  const lines: LineRow[] = revenueLines.map((l) => {
    const on = (h: HeadTotal) => h.serviceLineId === l.id;
    const revenue = sumType('revenue', on);
    const direct = sumType('direct', on);
    const directOverheads = sumType('overhead', on);
    const allocatedOverheads = corporateOverheads * (input.ohAllocation[l.id] ?? 0);
    const ebitda = revenue - direct - directOverheads - allocatedOverheads;
    return {
      serviceLineId: l.id,
      code: l.code,
      name: l.name,
      revenue: paise(revenue),
      direct: paise(direct),
      directOverheads: paise(directOverheads),
      allocatedOverheads: paise(allocatedOverheads),
      ebitda: paise(ebitda),
      ebitdaPct: revenue ? ebitda / revenue : null,
    };
  });

  const allocated = lines.reduce((s, l) => s + l.allocatedOverheads, 0);
  const unallocatedOverheads = corporateOverheads - allocated;

  const revenue = sumType('revenue');
  const direct = sumType('direct');
  const directOverheads = sumType('overhead') - corporateOverheads;
  const ebitda = revenue - direct - directOverheads - corporateOverheads;
  const otherIncome = sumType('other_income');
  const depreciation = sumType('depreciation');
  const interest = sumType('interest');
  const tax = sumType('tax');
  const pbt = ebitda + otherIncome - depreciation - interest;

  return {
    revenue: paise(revenue),
    direct: paise(direct),
    grossContribution: paise(revenue - direct),
    directOverheads: paise(directOverheads),
    corporateOverheads: paise(corporateOverheads),
    unallocatedOverheads: paise(unallocatedOverheads),
    ebitda: paise(ebitda),
    ebitdaPct: revenue ? ebitda / revenue : null,
    otherIncome: paise(otherIncome),
    depreciation: paise(depreciation),
    interest: paise(interest),
    pbt: paise(pbt),
    tax: paise(tax),
    pat: paise(pbt - tax),
    cashClosing: paise(sumType('cash')),
    heads,
    lines,
    unmapped,
  };
}
