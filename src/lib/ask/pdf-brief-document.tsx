import type { AnswerEnvelope, Visual } from '@/data/ask/schema';
import type { BriefBlock } from '@/lib/doc-kit/pdf';
import { BriefDoc } from '@/lib/doc-kit/pdf';
import { visualText } from '@/lib/ask/visual-text';
import { BRIEF_DISCLAIMER, type BriefItem } from './pdf-brief-types';

/** The branded brief document (F3), on the SBC document kit: one heading per saved explanation, then its answer, visual, reason and sources. */

const STAGE_STATE = { done: 'Done', here: 'You are here', next: 'Next' } as const;

export function badgeText(answer: AnswerEnvelope, firmName: string): string {
  if (answer.draft) return 'Not yet reviewed · check with your lead';
  if (answer.origin === 'reviewed' || answer.origin === 'deterministic') return `Reviewed by ${firmName}`;
  return 'AI answer · check with your lead';
}

/** A visual as brief blocks: stages and facts become key-value boxes, steps a list, anything else its plain text. */
export function visualBlocks(visual: Visual): BriefBlock[] {
  switch (visual.type) {
    case 'flow':
      return [{ type: 'keyValue', items: visual.stages.map((s) => ({ label: s.label, value: [STAGE_STATE[s.state], s.sub].filter(Boolean).join(' · ') })) }];
    case 'keyFacts':
      return [{ type: 'keyValue', items: visual.facts.map((f) => ({ label: f.k, value: String(f.v) })) }];
    case 'metrics':
    case 'bars':
      return [{ type: 'keyValue', items: visual.items.map((i) => ({ label: i.k, value: String(i.v) })) }];
    case 'steps':
      return [{ type: 'bullets', items: visual.items.map((s) => `${s.label}${s.form ? ` (${s.form})` : ''}`) }];
    default:
      return [{ type: 'paragraph', text: visualText(visual) }];
  }
}

export function briefBlocks(items: readonly BriefItem[], firmName: string): BriefBlock[] {
  const blocks = items.flatMap<BriefBlock>(({ title, answer }) => [
    { type: 'heading', text: title },
    { type: 'paragraph', text: `${badgeText(answer, firmName)}\n${answer.line}` },
    ...(answer.visual ? visualBlocks(answer.visual) : []),
    ...(answer.why ? ([{ type: 'keyValue', items: [{ label: 'Why it matters to you', value: answer.why }] }] as BriefBlock[]) : []),
    ...(answer.citations.length > 0 ? ([{ type: 'paragraph', text: `Sources: ${answer.citations.map((c) => c.label).join(' · ')}` }] as BriefBlock[]) : []),
  ]);
  return [...blocks, { type: 'paragraph', text: BRIEF_DISCLAIMER }];
}

export function Brief({ items, companyName, firmName, date }: { items: BriefItem[]; companyName: string; firmName: string; date: string }) {
  return <BriefDoc meta={{ title: 'Brief', client: companyName, period: { label: date } }} blocks={briefBlocks(items, firmName)} />;
}
