/**
 * Which state-wise filings belong to a state and which to a branch.
 *
 *  - State level: one copy per state. GST returns are filed per GSTIN, and a GSTIN is per state.
 *    Professional tax and the labour welfare fund are paid per state.
 *  - Branch level: one copy per place of work. Every establishment keeps its own registers and
 *    shows its own holiday list.
 *  - Everything else stays with the company: one PAN, so one income tax return, one TDS account,
 *    one PF and ESI code (ESI sub-codes are phase 2), and one set of MCA forms.
 *
 * The head office's state and the head office itself file through the company's own Scope tab,
 * as they always have, so they never get a second copy.
 */
export const STATE_LEVEL_OBLIGATIONS = ['gst-gstr-1', 'gst-gstr-3b', 'gst-gstr-9', 'gst-gstr-9c', 'pt-monthly', 'pt-annual', 'lwf-annual'] as const;
export const BRANCH_LEVEL_OBLIGATIONS = ['labour-registers', 'labour-holiday-list'] as const;

export const GST_OBLIGATIONS = ['gst-gstr-1', 'gst-gstr-3b', 'gst-gstr-9', 'gst-gstr-9c'] as const;
export const PT_OBLIGATIONS = ['pt-monthly', 'pt-annual'] as const;
export const LWF_OBLIGATIONS = ['lwf-annual'] as const;

const STATE_SET = new Set<string>(STATE_LEVEL_OBLIGATIONS);
const BRANCH_SET = new Set<string>(BRANCH_LEVEL_OBLIGATIONS);

/** 'state', 'branch' or 'company': where one copy of the filing is owed. */
export function obligationLevel(obligationId: string): 'state' | 'branch' | 'company' {
  if (STATE_SET.has(obligationId)) return 'state';
  if (BRANCH_SET.has(obligationId)) return 'branch';
  return 'company';
}

/** Short names for the filings that a state or a branch can owe, for the Branches tab. */
export const BRANCH_FILING_LABEL: Record<string, string> = {
  'gst-gstr-1': 'GSTR-1',
  'gst-gstr-3b': 'GSTR-3B',
  'gst-gstr-9': 'GSTR-9 annual return',
  'gst-gstr-9c': 'GSTR-9C reconciliation',
  'pt-monthly': 'Professional tax return',
  'pt-annual': 'Professional tax annual return',
  'lwf-annual': 'Labour welfare fund',
  'labour-registers': 'Labour registers',
  'labour-holiday-list': 'Holiday list',
};
