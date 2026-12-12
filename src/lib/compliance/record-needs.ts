import type { PortalNeed, PortalNeedSpec } from '@/lib/compliance/portal-needs';

/**
 * WHAT IS NEEDED — the one list on a registration or a compliance period (owner redesign,
 * Dec 2026: "show the documents it needs, what is there, what is missing, and one Ask client
 * button at the end").
 *
 * It merges three reads the page already has into one list with no repeats:
 *  - the documents asked on this subject (`/api/compliance-inputs` docs, with their status),
 *  - what the government portal needs (`portal-needs.ts`: values, papers and portal steps),
 *  - the needs not asked yet (`/api/compliance-inputs` needs).
 * Pure and client-safe; the card and the Ask client pop-up share it.
 */

export type NeedRowState = 'have' | 'review' | 'asked' | 'sent-back' | 'missing';

export interface NeedRow {
  key: string;
  label: string;
  state: NeedRowState;
  required: boolean;
  /** The value or file name in hand. */
  value?: string;
  /** Where the value came from, or what is open, in words. */
  sub?: string;
  /** The document request behind the row, when one exists (Accept, Return, download). */
  requestId?: string;
  fileId?: string;
  /** When the client was asked (ISO), for asked and sent-back rows. */
  askedOn?: string;
}

export interface NeedLists {
  documents: NeedRow[];
  details: NeedRow[];
  /** What only a person does on the portal: sign in, OTP, DSC, submit. */
  portalSteps: string[];
}

export interface NeedDoc {
  id: string;
  label: string;
  status: 'Asked' | 'To review' | 'Accepted' | 'Sent back';
  askedOn: string;
  note?: string | null;
  files: ReadonlyArray<{ id: string; name: string; uploadedAt: string }>;
}

const DOC_STATE: Record<NeedDoc['status'], NeedRowState> = { Accepted: 'have', 'To review': 'review', Asked: 'asked', 'Sent back': 'sent-back' };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function buildNeedLists(input: {
  docs: readonly NeedDoc[];
  /** Documents the subject needs that nobody asked for yet. */
  notAsked: readonly string[];
  /** The portal needs, resolved, with the specs they came from (same order). */
  specs: readonly PortalNeedSpec[];
  needs: readonly PortalNeed[];
}): NeedLists {
  const documents: NeedRow[] = input.docs.map((d) => {
    const file = d.files[0];
    return {
      key: `doc-${d.id}`,
      label: d.label,
      state: DOC_STATE[d.status],
      required: true,
      value: d.status === 'Accepted' || d.status === 'To review' ? file?.name : undefined,
      sub: d.status === 'Sent back' ? (d.note ? `Returned · ${d.note}` : 'Returned to the client') : undefined,
      requestId: d.id,
      fileId: d.status !== 'Sent back' ? file?.id : undefined,
      askedOn: d.askedOn,
    };
  });
  const labels = new Set(input.docs.map((d) => norm(d.label)));
  const covered = (label: string, match?: RegExp) =>
    labels.has(norm(label)) || (match ? input.docs.some((d) => match.test(d.label)) : false);

  const details: NeedRow[] = [];
  const portalSteps: string[] = [];
  input.specs.forEach((spec, i) => {
    const need = input.needs[i];
    if (!need) return;
    if (need.kind === 'portal') {
      portalSteps.push(need.label);
      return;
    }
    if (need.kind === 'document') {
      if (covered(need.label, spec.docMatch)) return;
      labels.add(norm(need.label));
      documents.push({ key: `need-${need.key}`, label: need.label, state: 'missing', required: need.required, sub: 'Not asked yet' });
      return;
    }
    details.push({
      key: `value-${need.key}`,
      label: need.label,
      state: need.state === 'have' ? 'have' : 'missing',
      required: need.required,
      value: need.value,
      sub: need.state === 'have' ? (need.from ? `From ${need.from}` : undefined) : need.todo,
    });
  });
  for (const label of input.notAsked) {
    if (covered(label)) continue;
    labels.add(norm(label));
    documents.push({ key: `ask-${norm(label)}`, label, state: 'missing', required: true, sub: 'Not asked yet' });
  }
  return { documents, details, portalSteps };
}

/** "3 of 5": rows in hand (have) against every required row. */
export function needCount(lists: NeedLists): { have: number; total: number } {
  const rows = [...lists.documents, ...lists.details].filter((r) => r.required || r.state === 'have');
  return { have: rows.filter((r) => r.state === 'have').length, total: rows.length };
}

/** What the Ask client pop-up ticks first: documents nobody asked for yet. */
export function askFirst(lists: NeedLists): string[] {
  return lists.documents.filter((r) => r.state === 'missing').map((r) => r.label);
}

/** Documents already with the client: asked, or returned for a new copy. */
export function withClient(lists: NeedLists): NeedRow[] {
  return lists.documents.filter((r) => r.state === 'asked' || r.state === 'sent-back');
}

/** The newest ask on the subject (ISO date), for "Last asked". */
export function lastAsked(docs: readonly NeedDoc[]): string | null {
  return docs.reduce<string | null>((max, d) => (d.askedOn && (!max || d.askedOn > max) ? d.askedOn : max), null);
}

/** The pop-up's first message, which staff edit before sending. */
export function askMessage(subject: string, items: readonly string[], dueLabel: string | null): string {
  const list = items.length ? `\n\n${items.map((i) => `- ${i}`).join('\n')}` : '';
  return `Hello,\n\nPlease send these for ${subject}${dueLabel ? ` by ${dueLabel}` : ''}.${list}\n\nThank you.`;
}
