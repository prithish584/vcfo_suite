import { answerBlockSchema, type AnswerBlock, type AnswerBlockType } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import type { AskLinkBase } from '@/lib/ask/resolve-href';
import { overdueAndDueSoon, pendingApprovals, waitingOnClient, type StaffData } from '@/lib/ask/tools/staff';
import { numberArg } from '@/lib/ask/tools/types';
import { AGENT_RUNS_TOOL, agentRunBlocksFromTool } from './from-agent-runs';
import { APPROVALS_INBOX_TOOL, approvalsBlockFromInbox, inboxItemsOf } from './from-approvals';
import { blocksFromConnectorDocsResult, CONNECTOR_DOC_TEMPLATES } from './from-connectors-docs';
import { CONNECTOR_FINANCE_TEMPLATES, connectorFinanceBlock } from './from-connectors-finance';
import { blocksFromOpsToolResult, OPS_TOOL_TEMPLATES } from './from-connectors-ops';
import { outlookBlocksFromToolResult, OUTLOOK_TOOL_TEMPLATES } from './from-connectors-outlook';
import { blockTypesForShell } from './hydrate';
import { approvalsBlock, budgetsTable, checklistBlock, deadlinesBlock, projectBrief, projectOverdueDeadlines, pulseKpis, recordsBlock, rowsOfTool, sourcesBlock } from './rows';

/** The firm, area and My Day read tools, drawn from the rows in `rows.ts`. */
const CORE_TOOL_TEMPLATES: Readonly<Record<string, AnswerBlockType>> = {
  listOverdueAndDueSoon: 'deadlines',
  getUpcomingCompliances: 'deadlines',
  listBoardMeetings: 'deadlines',
  listPendingApprovals: 'approvals',
  getFirmPulse: 'kpis',
  getProjectSummary: 'clientBrief',
  listDocumentRequests: 'checklist',
  getPhaseProgress: 'checklist',
  listWaitingOnClient: 'records',
  listMySteps: 'records',
  listStuck: 'records',
  listTasks: 'records',
  getMyDay: 'records',
  listLabourRegisters: 'records',
  listBudgets: 'table',
  listVaultDocuments: 'sources',
  // Phase 4: the one approval inbox and the agent runs, each drawn by its own builder.
  [APPROVALS_INBOX_TOOL]: 'approvals',
  [AGENT_RUNS_TOOL]: 'agentRun',
};

/** The connector read tools (`src/lib/ask/tools/connectors/`): staff only, each family drawn by its own file. */
const CONNECTOR_TEMPLATES: Readonly<Record<string, AnswerBlockType>> = {
  ...CONNECTOR_FINANCE_TEMPLATES,
  ...OPS_TOOL_TEMPLATES,
  ...OUTLOOK_TOOL_TEMPLATES,
  ...CONNECTOR_DOC_TEMPLATES,
};

/**
 * The no-model path. The result of a read tool becomes answer blocks with no model call: the tool
 * returned the rows, and this table says which template draws them.
 */
export const TOOL_TEMPLATES: Readonly<Record<string, AnswerBlockType>> = { ...CORE_TOOL_TEMPLATES, ...CONNECTOR_TEMPLATES };

/** The blocks of one connector tool result, from the builder of its family. Staff only. */
function connectorBlocks(toolName: string, input: Record<string, unknown>, result: unknown, shell: AskShell, linkBase?: AskLinkBase): AnswerBlock[] | null {
  if (shell === 'client') return null;
  if (toolName in CONNECTOR_FINANCE_TEMPLATES) {
    const block = connectorFinanceBlock(toolName, result);
    return block ? [block] : null;
  }
  if (toolName in OPS_TOOL_TEMPLATES) return blocksFromOpsToolResult(toolName, input, result, shell);
  if (toolName in OUTLOOK_TOOL_TEMPLATES) return outlookBlocksFromToolResult(toolName, result, shell, linkBase);
  return blocksFromConnectorDocsResult(toolName, result, shell, linkBase);
}

function build(type: AnswerBlockType, toolName: string, input: Record<string, unknown>, result: unknown, shell: AskShell, linkBase?: AskLinkBase): AnswerBlock | null {
  const ctx = { shell, linkBase };
  if (type === 'kpis') return pulseKpis(result);
  if (type === 'clientBrief') return projectBrief(result, ctx);
  if (type === 'table') return budgetsTable(result);
  if (toolName === APPROVALS_INBOX_TOOL) return approvalsBlockFromInbox(inboxItemsOf(result), shell);
  const list = rowsOfTool({ name: toolName, input, result }, ctx);
  if (!list || list.rows.length === 0) return null;
  switch (type) {
    case 'records':
      return recordsBlock(list.rows, list.title, list.total);
    case 'deadlines':
      return deadlinesBlock(list.rows, list.title, list.total);
    case 'approvals':
      return approvalsBlock(list.rows);
    case 'checklist':
      return checklistBlock(list.rows, list.title, list.total);
    case 'sources':
      return sourcesBlock(list.rows);
    default:
      return null;
  }
}

/**
 * The blocks for one tool result, or null when the tool has no template, the shell may not receive
 * it, the tool returned an error, or there is nothing to draw.
 */
export function blocksFromToolResult(
  toolName: string,
  input: Record<string, unknown>,
  result: unknown,
  shell: AskShell,
  linkBase?: AskLinkBase,
): AnswerBlock[] | null {
  const type = TOOL_TEMPLATES[toolName];
  if (!type || !blockTypesForShell(shell).includes(type)) return null;
  if (toolName in CONNECTOR_TEMPLATES) return connectorBlocks(toolName, input, result, shell, linkBase);
  // Several runs may be open; each is its own block, drawn from the run's own view.
  if (toolName === AGENT_RUNS_TOOL) {
    const runs = agentRunBlocksFromTool(result, shell);
    return runs.length > 0 ? runs : null;
  }
  const block = build(type, toolName, input, result, shell, linkBase);
  const checked = block ? answerBlockSchema.safeParse(block) : null;
  if (!checked?.success) return null;
  // A project's brief has room for a few open items; its overdue filings get their own card, by name.
  if (toolName === 'getProjectSummary') {
    const overdue = answerBlockSchema.safeParse(projectOverdueDeadlines(result, { shell, linkBase }));
    if (overdue.success) return [checked.data, overdue.data];
  }
  return [checked.data];
}

/** Rows a card can show. The model is handed five; a card has room for twelve. */
const CARD_ROWS = 12;

/**
 * The three firm lists with enough rows for a card. The tool gives the model the count and the
 * top five rows; the card is drawn by code, so it reads the same list a little further. Null for
 * any other tool, whose own result is used as it is.
 */
export function wideToolResult(toolName: string, data: StaffData, input: Record<string, unknown>): { count: number; top: unknown[] } | null {
  const rows =
    toolName === 'listWaitingOnClient'
      ? waitingOnClient(data)
      : toolName === 'listOverdueAndDueSoon'
        ? overdueAndDueSoon(data, numberArg(input, 'days', 7, 30))
        : toolName === 'listPendingApprovals'
          ? pendingApprovals(data)
          : null;
  return rows ? { count: rows.length, top: rows.slice(0, CARD_ROWS) } : null;
}
