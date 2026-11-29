import type { AnswerBlockType } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import { personaOf, type Template } from './define';
import { approvalsTemplate, checklistTemplate, clientBriefTemplate, deadlinesTemplate, recordsTemplate } from './from-records';
import { agentRunTemplate, decisionTemplate, draftTemplate, kpisTemplate, ledgerTemplate, sourcesTemplate, tableTemplate, textTemplate } from './written';

/** Every answer template, in the order the model reads them: the record templates first. */
export const TEMPLATES: readonly Template[] = [
  recordsTemplate,
  approvalsTemplate,
  deadlinesTemplate,
  checklistTemplate,
  clientBriefTemplate,
  kpisTemplate,
  tableTemplate,
  ledgerTemplate,
  decisionTemplate,
  agentRunTemplate,
  draftTemplate,
  sourcesTemplate,
  textTemplate,
] as readonly Template[];

const BY_ID = new Map<string, Template>(TEMPLATES.map((t) => [t.id, t]));

export function getTemplate(id: string): Template | undefined {
  return BY_ID.get(id);
}

export function templatesForShell(shell: AskShell): Template[] {
  const persona = personaOf(shell);
  return TEMPLATES.filter((t) => t.shells.includes(persona));
}

export function templateIdsForShell(shell: AskShell): AnswerBlockType[] {
  return templatesForShell(shell).map((t) => t.id);
}

/**
 * The template list the model reads, one line each. It depends only on the shell, so it sits in
 * the cached part of the system prompt.
 */
export function templatePrompt(shell: AskShell): string {
  return [
    'Answer blocks (optional `blocks`, at most 4). A block is {"t": template, "s"?: string, "i"?: [strings]}. Code draws the card from it, so send short flat strings only.',
    ...templatesForShell(shell).map((t) => `- ${t.id}: ${t.description} ${t.format}.`),
    'A row id is the engagementId of a tool row, or "engagementId:stepId" when the row has a stepId, copied exactly as the tool returned it. A tool name alone (for example "listTasks") stands for every row that tool returned.',
    'Prefer a block over prose for lists, numbers, steps and checklists. For a list of records send ids only; code fills in the title, status, date and link.',
    'Never repeat in line what a block shows: line gives the count or the conclusion. Never write links, HTML or markdown in a block.',
  ].join('\n');
}
