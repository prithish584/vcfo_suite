import { getItem } from '@/data/checklist';
import { companyFactsFromState } from '@/lib/board-meetings/company-facts';
import { getClientResponseFields } from '@/lib/checklist/checklist-responses';
import { isRepeatField, repeatEntries, type RepeatEntry } from '@/lib/checklist/checklist-repeat';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';

/**
 * What the share documents are filled from (owner, 14 Dec 2026): company facts, the subscriber
 * list (or the parent as sole subscriber), the FC-GPR answers and the share transfers. Pure, so
 * the steps can show the same facts the Word drafts use.
 */
type State = Record<string, ChecklistItemStateSlice | undefined>;

/** Steps that carry Word drafts of share documents (owner, 14 Dec 2026). */
export const SHARE_DOCS_STEP_IDS = ['post-5', 'post-7', 'post-12'] as const;

export interface ShareHolder {
  name: string;
  address: string | null;
  shares: number | null;
  amount: string | null;
  foreign: boolean;
}

export interface ShareTransfer {
  kind: string;
  transferor: string | null;
  transferorAddress: string | null;
  transferee: string | null;
  transfereeAddress: string | null;
  shares: string | null;
  distinctiveFrom: string | null;
  distinctiveTo: string | null;
  folio: string | null;
  consideration: string | null;
  executionDate: string | null;
  stampDuty: string | null;
}

export interface ShareFacts {
  companyName: string | null;
  cin: string | null;
  registeredOffice: string | null;
  incorporationDate: string | null;
  nominalValue: number | null;
  holders: ShareHolder[];
  foreignInvestor: { name: string | null; address: string | null; registration: string | null };
  allotmentDate: string | null;
  fircNumber: string | null;
  remittanceDate: string | null;
  remittanceAmount: string | null;
  adBank: string | null;
  transfers: ShareTransfer[];
}

export interface ShareProjectFields {
  companyName?: string | null;
  incorporationDate?: string | null;
  parentEntityName?: string | null;
  parentEntityAddress?: string | null;
  parentEntityRegistrationNumber?: string | null;
}

const clean = (v: string | null | undefined) => {
  const t = (v ?? '').trim();
  return t ? t : null;
};

const num = (v: string | null | undefined) => {
  const n = Number((v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

function responses(state: State, itemId: string): Record<string, string> {
  return (state[itemId]?.responses ?? {}) as Record<string, string>;
}

function entries(state: State, itemId: string, groupId: string): RepeatEntry[] {
  const item = getItem(itemId);
  const field = item ? getClientResponseFields(item).find((f) => f.id === groupId) : undefined;
  return field && isRepeatField(field) ? repeatEntries(responses(state, itemId), field) : [];
}

export function shareFactsFromState(state: State, project: ShareProjectFields): ShareFacts {
  const company = companyFactsFromState(state);
  const pre1 = responses(state, 'pre-1');
  const pre12 = responses(state, 'pre-12');
  const post7 = responses(state, 'post-7');
  const nominalValue = num(pre1.nominalValuePerEquityShare);

  let holders: ShareHolder[] = entries(state, 'pre-16', 'subscribers')
    .map((e) => ({
      name: clean(e.values.name) ?? '',
      address: clean(e.values.address),
      shares: num(e.values.shares),
      amount: clean(e.values.shareValue),
      foreign: e.values.bodyCorporateOrigin === 'foreign',
    }))
    .filter((h) => h.name);
  const parentName = clean(project.parentEntityName);
  if (!holders.length && parentName) {
    const paidUp = num(pre1.paidUpShareCapital);
    holders = [
      {
        name: parentName,
        address: clean(project.parentEntityAddress),
        shares: paidUp && nominalValue ? Math.round(paidUp / nominalValue) : null,
        amount: clean(pre1.paidUpShareCapital),
        foreign: true,
      },
    ];
  }

  const foreign = holders.find((h) => h.foreign);
  const transfers = entries(state, 'post-12', 'transfers').map((e) => ({
    kind: e.values.kind ?? '',
    transferor: clean(e.values.transferor),
    transferorAddress: clean(e.values.transferorAddress),
    transferee: clean(e.values.transferee),
    transfereeAddress: clean(e.values.transfereeAddress),
    shares: clean(e.values.shares),
    distinctiveFrom: clean(e.values.distinctiveFrom),
    distinctiveTo: clean(e.values.distinctiveTo),
    folio: clean(e.values.folio),
    consideration: clean(e.values.consideration),
    executionDate: clean(e.values.executionDate),
    stampDuty: clean(e.values.stampDuty),
  }));

  return {
    companyName: clean(company.legalName) ?? clean(project.companyName),
    cin: clean(company.cin),
    registeredOffice: clean(company.registeredOffice),
    incorporationDate: clean(pre12.dateOfIncorporation) ?? clean(project.incorporationDate?.slice(0, 10)),
    nominalValue,
    holders,
    foreignInvestor: {
      name: foreign?.name ?? parentName,
      address: foreign?.address ?? clean(project.parentEntityAddress),
      registration: clean(project.parentEntityRegistrationNumber),
    },
    allotmentDate: clean(post7.fcgprAllotmentDate) ?? clean(pre12.dateOfIncorporation) ?? clean(project.incorporationDate?.slice(0, 10)),
    fircNumber: clean(post7.fcgprFircNumber),
    remittanceDate: clean(post7.fcgprRemittanceDate),
    remittanceAmount: clean(post7.fcgprRemittanceAmount),
    adBank: clean(post7.fcgprAdBankName),
    transfers,
  };
}

