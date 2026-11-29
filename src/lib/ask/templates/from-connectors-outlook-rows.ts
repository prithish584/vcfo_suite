import type { BlockTone } from '@/data/ask/blocks';
import { displayDay, type TemplateContext } from './define';
import type { ToolRow } from './rows';

/**
 * The row adapters of the Outlook connector tools (`src/lib/ask/tools/connectors/outlook.ts`).
 * They sit apart from `from-connectors-outlook.ts`, which draws the cards with `rows.ts`, so that
 * `rows.ts` can spread these into its own table without an import cycle: this file imports only
 * `define.ts` and a type.
 */

type Raw = Record<string, unknown>;
type LinkContext = Pick<TemplateContext, 'shell' | 'linkBase'>;
type AdapterRow = Omit<ToolRow, 'keys'> & { keys?: string[] };
type Adapter = (result: unknown, ctx: LinkContext) => { title: string; rows: AdapterRow[]; total: number } | null;

const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** The `{ count, top }` the tools return; a refusal (`{ error }`) has no rows. */
function listOf(result: unknown): { rows: Raw[]; total: number } | null {
  if (!isObject(result) || 'error' in result || !Array.isArray(result.top)) return null;
  const rows = result.top.filter(isObject);
  return { rows, total: typeof result.count === 'number' ? result.count : rows.length };
}

const searchMyMail: Adapter = (result) => {
  const list = listOf(result);
  if (!list) return null;
  const rows = list.rows.flatMap((row): AdapterRow[] => {
    const title = text(row.subject);
    return title ? [{ keys: [text(row.id)].filter(Boolean), title, sub: text(row.from) || undefined, date: displayDay(row.date), tone: 'idle' }] : [];
  });
  return { title: 'Mail', rows, total: list.total };
};

const listMyCalendar: Adapter = (result) => {
  const list = listOf(result);
  if (!list) return null;
  const rows = list.rows.flatMap((row): AdapterRow[] => {
    const title = text(row.subject);
    const date = displayDay(row.date);
    if (!title || !date) return [];
    const start = text(row.start);
    const end = text(row.end);
    const when = row.allDay === true ? 'All day' : start ? (end ? `${start} to ${end}` : start) : undefined;
    const where = text(row.location) || (row.online === true ? 'Online' : undefined);
    const tone: BlockTone = row.cancelled === true ? 'idle' : 'prog';
    return [
      {
        keys: [text(row.id)].filter(Boolean),
        title,
        sub: [when, where].filter(Boolean).join(' · ') || undefined,
        status: row.cancelled === true ? 'Cancelled' : undefined,
        date,
        tone,
      },
    ];
  });
  return { title: 'My calendar', rows, total: list.total };
};

/**
 * Row adapters in the shape `rows.ts` uses, so `rowsOfTool` and `findRows` (the model naming
 * rows by id) read these results too. Spread into `ADAPTERS` in `rows.ts`.
 */
export const OUTLOOK_ROW_ADAPTERS: Readonly<Record<string, Adapter>> = { searchMyMail, listMyCalendar };
