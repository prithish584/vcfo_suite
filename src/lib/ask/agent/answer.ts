import 'server-only';

import type { AnswerBlock } from '@/data/ask/blocks';
import type { AnswerEnvelope, AskShell } from '@/data/ask/schema';
import { renderAnswerTool } from '@/lib/ask/generate';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import type { LlmMessage } from '@/lib/ask/provider';
import type { ToolResultRecord } from '@/lib/ask/templates/define';
import { blocksFromToolResult } from '@/lib/ask/templates/from-tools';
import { hydrateBlocks } from '@/lib/ask/templates/hydrate';
import type { AskLinkBase } from '@/lib/ask/resolve-href';
import { validateAnswer, withoutVisual } from '@/lib/ask/validate';
import { connectHintFrom, withConnectHint } from '@/lib/connections/connect-hint';
import type { AgentAnswerTool, AgentOutcome } from './types';

/**
 * The agent's closing answer goes through the same checks as the answer path: the model calls
 * `render_answer`, its compact blocks are filled from this run's own read tool results
 * (`hydrateBlocks`), and `validateAnswer` checks the schema, the citations (only read tools the run
 * was given), every date (only dates in this run's tool results) and every step id. A plain-text
 * close gets the same date and step check. When the model drew no blocks, the last read tool result
 * that has a template becomes the card, as `withToolCard` does on the answer path.
 *
 * The run spans several Inngest steps, so the tool results are read back from the loop's saved
 * messages rather than kept in memory.
 */

export interface AgentAnswerDeps {
  /** The names of the read tools the run was given: the only ids an answer may cite. */
  readToolNames: readonly string[];
  /** The person's staff shell (`defaultShellForRole`): which blocks and visuals the answer may carry. */
  shell: AskShell;
  linkBase?: AskLinkBase;
}

/** Every successful read tool call in the run, with its parsed result. A result cut for length keeps its text only. */
export function runToolResults(messages: readonly LlmMessage[], readToolNames: readonly string[]): { records: ToolResultRecord[]; texts: string[] } {
  const reads = new Set(readToolNames);
  const calls = new Map<string, { name: string; input: Record<string, unknown> }>();
  const records: ToolResultRecord[] = [];
  const texts: string[] = [];
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type === 'tool_use' && reads.has(block.name)) {
        calls.set(block.id, { name: block.name, input: (block.input ?? {}) as Record<string, unknown> });
      } else if (block.type === 'tool_result' && !block.is_error && typeof block.content === 'string') {
        const call = calls.get(block.tool_use_id);
        if (!call) continue;
        texts.push(block.content);
        try {
          records.push({ ...call, result: JSON.parse(block.content) });
        } catch {
          // Cut by the loop's length limit: its dates still count, but no block is drawn from it.
        }
      }
    }
  }
  return { records, texts };
}

const toolCard = (records: readonly ToolResultRecord[], shell: AskShell, linkBase?: AskLinkBase): AnswerBlock[] | undefined => {
  for (const record of [...records].reverse()) {
    const blocks = blocksFromToolResult(record.name, record.input, record.result, shell, linkBase);
    if (blocks && blocks.length > 0) return blocks;
  }
  return undefined;
};

const masked = (answer: AnswerEnvelope): AnswerEnvelope => ({
  ...answer,
  line: maskIdentityNumbers(answer.line).slice(0, 1200),
  ...(answer.why ? { why: maskIdentityNumbers(answer.why) } : {}),
});

function check(raw: unknown, messages: readonly LlmMessage[], deps: AgentAnswerDeps) {
  const { records, texts } = runToolResults(messages, deps.readToolNames);
  const vctx = { shell: deps.shell, allowedCitationIds: new Set(deps.readToolNames), toolResultTexts: texts };
  const shaped = (() => {
    if (!raw || typeof raw !== 'object') return raw;
    const { blocks: compact, ...rest } = raw as Record<string, unknown>;
    const blocks = compact === undefined ? [] : hydrateBlocks(compact, { shell: deps.shell, toolResults: records, linkBase: deps.linkBase });
    return { ...rest, ...(blocks.length > 0 ? { blocks } : {}), origin: 'work', depth: 'normal' };
  })();
  let verdict = validateAnswer(shaped, vctx);
  if (verdict.ok === false) {
    // An invalid visual alone renders as text only, as on the answer path.
    const textOnly = validateAnswer(withoutVisual(shaped), vctx);
    if (textOnly.ok === false) return verdict;
    verdict = textOnly;
  }
  const card = verdict.answer.blocks?.length ? undefined : toolCard(records, deps.shell, deps.linkBase);
  const answer = withConnectHint(card ? { ...verdict.answer, blocks: card } : verdict.answer, connectHintFrom(records));
  return { ok: true as const, answer: masked(answer) };
}

/** The closing tool the loop is given. */
export function agentAnswerTool(deps: AgentAnswerDeps): AgentAnswerTool {
  return { definition: renderAnswerTool(deps.shell), check: (raw, messages) => check(raw, messages, deps) };
}

/** Said when the closing text names a date or step the run's records do not hold. */
export const UNCHECKED_CLOSE_COPY = 'I have finished. I could not check my summary against the records, so I left it out; the cards above show what I prepared.';

/**
 * The answer the run saves for a `done` outcome: the checked `render_answer` envelope, or the plain
 * text after the same checks, or a safe line when the text fails them.
 */
export function closingAnswer(outcome: Extract<AgentOutcome, { kind: 'done' }>, messages: readonly LlmMessage[], deps: AgentAnswerDeps): AnswerEnvelope {
  if (outcome.answer) return outcome.answer;
  const text = outcome.text.trim() || 'I have finished.';
  const verdict = check({ line: text.slice(0, 1200), citations: [], actions: [] }, messages, deps);
  if (verdict.ok === true) return verdict.answer;
  console.warn('[ask-agent] closing text rejected', verdict.errors);
  return { line: UNCHECKED_CLOSE_COPY, citations: [], actions: [], origin: 'work', depth: 'normal' };
}
