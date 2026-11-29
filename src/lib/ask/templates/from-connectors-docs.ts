import { answerBlockSchema, type AnswerBlock, type AnswerBlockType, type BlockOf } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import type { AskLinkBase } from '@/lib/ask/resolve-href';
import { clip, compactObject } from './define';
import { blockTypesForShell } from './hydrate';
import { displayDay, recordsBlock, rowsOfTool, sourcesBlock, type ToolRow } from './rows';

/**
 * The no-model path for the SharePoint and GSTZen read tools (`src/lib/ask/tools/connectors/`).
 * The same contract as `from-tools.ts`: a tool result becomes one answer block with no model call.
 * Folder search draws `sources`, the GST return status a `table`, and GST notices `records`.
 * A SharePoint link is not an in-app address, so a source carries no `href`; the model has the
 * link in the tool result and may say it.
 */
export const CONNECTOR_DOC_TEMPLATES: Readonly<Record<string, AnswerBlockType>> = {
  searchClientFolder: 'sources',
  getGstReturnStatus: 'table',
  listGstNotices: 'records',
};

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');
const words = (value: unknown): string | undefined => {
  const raw = text(value).replace(/[-_]+/g, ' ');
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : undefined;
};

/** Files from `searchClientFolder`, as source rows. */
export function folderSources(result: unknown): BlockOf<'sources'> | null {
  if (!isObject(result) || 'error' in result || !Array.isArray(result.files)) return null;
  const rows: ToolRow[] = result.files.filter(isObject).map((file, i) => {
    const name = text(file.name);
    const ext = name.includes('.') ? name.split('.').pop()!.toUpperCase().slice(0, 8) : '';
    return { keys: [`searchClientFolder#${i + 1}`], title: name, kind: ext ? `SharePoint ${ext}` : 'SharePoint' };
  });
  return sourcesBlock(rows.filter((r) => r.title));
}

const cell = (value: unknown) => clip(value, 120) ?? '—';

/** `getGstReturnStatus` as a table: the agent's return runs, or the calendar's GST filings when it has none. */
export function gstStatusTable(result: unknown): BlockOf<'table'> | null {
  if (!isObject(result) || 'error' in result) return null;
  const company = text(result.company);
  const returns = Array.isArray(result.returns) ? result.returns.filter(isObject) : [];
  if (returns.length > 0) {
    return compactObject({
      type: 'table' as const,
      title: clip(company ? `GST returns: ${company}` : 'GST returns', 80),
      columns: ['Return', 'Period', 'Status', 'ARN', 'Filed on'],
      rows: returns.slice(0, 20).map((r) => [cell(r.form), cell(r.period), cell(words(r.status)), cell(r.arn), cell(displayDay(r.filedOn))]),
    });
  }
  const filings = Array.isArray(result.filings) ? result.filings.filter(isObject) : [];
  if (filings.length === 0) return null;
  return compactObject({
    type: 'table' as const,
    title: clip(company ? `GST filings: ${company}` : 'GST filings', 80),
    columns: ['Filing', 'Period', 'Due', 'Status'],
    rows: filings.slice(0, 20).map((f) => [cell(f.item), cell(f.period), cell(displayDay(f.dueDate)), cell(words(f.status))]),
  });
}

/** `listGstNotices` as records, from the GST notice rows in `rows.ts` (so a model block can name them too). */
export function gstNoticeRecords(result: unknown, shell: AskShell, linkBase?: AskLinkBase): BlockOf<'records'> | null {
  if (!isObject(result) || 'error' in result) return null;
  const list = rowsOfTool({ name: 'listGstNotices', input: {}, result }, { shell, linkBase });
  return list ? recordsBlock(list.rows, list.title, list.total) : null;
}

/**
 * The block for one SharePoint or GSTZen tool result, or null when the tool has no template here,
 * the shell may not receive it, the tool refused, or there is nothing to draw.
 */
export function blocksFromConnectorDocsResult(toolName: string, result: unknown, shell: AskShell, linkBase?: AskLinkBase): AnswerBlock[] | null {
  const type = CONNECTOR_DOC_TEMPLATES[toolName];
  if (!type || !blockTypesForShell(shell).includes(type)) return null;
  const block =
    toolName === 'searchClientFolder'
      ? folderSources(result)
      : toolName === 'getGstReturnStatus'
        ? gstStatusTable(result)
        : toolName === 'listGstNotices'
          ? gstNoticeRecords(result, shell, linkBase)
          : null;
  const checked = block ? answerBlockSchema.safeParse(block) : null;
  return checked?.success ? [checked.data] : null;
}
