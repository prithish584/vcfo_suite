'use client';

import type { ComponentType } from 'react';
import { answerBlockSchema, type AnswerBlock, type AnswerBlockType, type BlockOf } from '@/data/ask/blocks';
import { AgentRunBlock } from './AgentRunBlock';
import { ApprovalsBlock } from './ApprovalsBlock';
import { ChecklistBlock } from './ChecklistBlock';
import { ClientBriefBlock } from './ClientBriefBlock';
import { DeadlinesBlock } from './DeadlinesBlock';
import { DecisionBlock } from './DecisionBlock';
import { DraftBlock } from './DraftBlock';
import { KpisBlock } from './KpisBlock';
import { LedgerBlock } from './LedgerBlock';
import { RecordsBlock } from './RecordsBlock';
import { SourcesBlock } from './SourcesBlock';
import { TableBlock } from './TableBlock';
import { TextBlock } from './TextBlock';

/** The one component of each block type. A new type in the contract fails the typecheck here. */
export const BLOCK_COMPONENTS: { [T in AnswerBlockType]: ComponentType<{ block: BlockOf<T> }> } = {
  text: TextBlock,
  kpis: KpisBlock,
  records: RecordsBlock,
  table: TableBlock,
  decision: DecisionBlock,
  checklist: ChecklistBlock,
  deadlines: DeadlinesBlock,
  clientBrief: ClientBriefBlock,
  ledger: LedgerBlock,
  agentRun: AgentRunBlock,
  approvals: ApprovalsBlock,
  draft: DraftBlock,
  sources: SourcesBlock,
};

/**
 * Parse, then dispatch. Each item is checked against the contract on its own; one that does not
 * fit is skipped without a message, so a bad block never breaks the rest of the answer. An answer
 * without blocks renders nothing.
 */
export function BlockRenderer({ blocks }: { blocks: unknown }) {
  if (!Array.isArray(blocks)) return null;
  const valid: AnswerBlock[] = [];
  for (const item of blocks) {
    const parsed = answerBlockSchema.safeParse(item);
    if (parsed.success) valid.push(parsed.data);
  }
  if (valid.length === 0) return null;
  return (
    <div className="grid min-w-0 gap-3" data-blocks>
      {valid.map((block, i) => {
        const Component = BLOCK_COMPONENTS[block.type] as ComponentType<{ block: AnswerBlock }>;
        return (
          <div key={`${i}-${block.type}`} className="min-w-0" data-block={block.type}>
            <Component block={block} />
          </div>
        );
      })}
    </div>
  );
}
