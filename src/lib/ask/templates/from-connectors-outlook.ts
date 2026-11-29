import { answerBlockSchema, type AnswerBlock, type AnswerBlockType } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import type { TemplateContext } from './define';
import { blockTypesForShell } from './hydrate';
import { OUTLOOK_ROW_ADAPTERS } from './from-connectors-outlook-rows';
import { deadlinesBlock, recordsBlock, type ToolRow } from './rows';

export { OUTLOOK_ROW_ADAPTERS };

/**
 * The Outlook connector tools (`src/lib/ask/tools/connectors/outlook.ts`) drawn as cards with no
 * model call: `searchMyMail` as a `records` card, `listMyCalendar` as a `deadlines` card.
 * `readMyMail` returns one message and has no card. The row adapters are in
 * `from-connectors-outlook-rows.ts`, which `rows.ts` spreads into its own table.
 *
 * A card link must be an `/app/` path (`data/ask/blocks.ts`), so the Outlook web link stays in the
 * tool result for the model and is not drawn on the card. Subjects and senders are shown as plain
 * text; the wrapped snippet never reaches a card.
 */

export const OUTLOOK_TOOL_TEMPLATES: Readonly<Record<string, AnswerBlockType>> = {
  searchMyMail: 'records',
  listMyCalendar: 'deadlines',
};

/**
 * The card for one Outlook tool result, or null when the tool has no card, the shell may not
 * receive it, the tool refused, or there is nothing to draw. `blocksFromToolResult` calls it.
 */
export function outlookBlocksFromToolResult(toolName: string, result: unknown, shell: AskShell, linkBase?: TemplateContext['linkBase']): AnswerBlock[] | null {
  const type = OUTLOOK_TOOL_TEMPLATES[toolName];
  const adapter = OUTLOOK_ROW_ADAPTERS[toolName];
  if (!type || !adapter || shell === 'client' || !blockTypesForShell(shell).includes(type)) return null;
  const built = adapter(result, { shell, linkBase });
  if (!built || built.rows.length === 0) return null;
  const rows: ToolRow[] = built.rows.map((row, index) => ({ ...row, keys: [`${toolName}#${index + 1}`, ...(row.keys ?? [])] }));
  const block = type === 'records' ? recordsBlock(rows, built.title, built.total) : deadlinesBlock(rows, built.title, built.total);
  const checked = block ? answerBlockSchema.safeParse(block) : null;
  return checked?.success ? [checked.data] : null;
}
