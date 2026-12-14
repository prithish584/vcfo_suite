import 'server-only';

import { getActiveCatalogItems, getItem } from '@/data/checklist';
import { listDocumentRequests } from '@/db/repositories/document-requests';
import { listTasks } from '@/db/repositories/tasks';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { filingStatus } from '@/lib/compliance/filings';
import { readSheets } from './connectors/receivables';
import { routeKey, type StaffData, type StaffEngagement } from './staff';
import type { StaffAreaContext } from './staff-areas';
import { numberArg, type AskTool } from './types';

/**
 * QUERY RECORDS (docs/specs/ask-general/SPEC.md, Changes 6; loop item 3.2).
 *
 * One read tool for questions no fixed tool answers ("which clients have GST filings due this
 * week"). It reads only the entities listed in `ENTITIES`, and each one only through the scoped
 * repository its own page uses (or the staff data the chat already loaded through them), so the
 * caller's scope holds: in chat that is `chatScope`, firm-wide for staff. Filters, sorting and
 * the fields shown may name only the fields an entity lists; anything else is refused, never
 * passed on. Rows carry names, titles, statuses, dates and amounts; never identity numbers or file
 * keys. Tasks and requests carry their id, so `records.update` can name the one to change.
 */

export type Value = string | number | boolean | null;
export type Row = Record<string, Value>;

export type FieldType = 'text' | 'number' | 'date' | 'boolean';

export interface Entity {
  description: string;
  fields: Readonly<Record<string, FieldType>>;
  load(sac: StaffAreaContext, deps: QueryRecordsDeps): Promise<Row[] | { error: 'not_available' }>;
}

export interface QueryRecordsDeps {
  listTasks: typeof listTasks;
  listDocumentRequests: typeof listDocumentRequests;
  readSheets: typeof readSheets;
}

/** The real reads behind the default entities, for callers outside this file (the Firm OS link). */
export const repositoryDeps: QueryRecordsDeps = { listTasks, listDocumentRequests, readSheets };

const masked = (s: string | null | undefined) => (s ? maskIdentityNumbers(s) : null);

function companyIndex(data: StaffData) {
  const byId = new Map<string, StaffEngagement>();
  for (const e of data.engagements) {
    byId.set(e.dbId, e);
    byId.set(e.engagement.id, e);
  }
  return (engagementId: string) => {
    const e = byId.get(engagementId);
    return { company: masked(e?.engagement.companyName) ?? 'Unknown client', project: e ? routeKey(e) : null };
  };
}

async function guarded<T>(read: () => Promise<T>): Promise<T | { error: 'not_available' }> {
  try {
    return await read();
  } catch (error) {
    console.warn('[ask-vcfo] queryRecords read refused', error);
    return { error: 'not_available' };
  }
}

export const ENTITIES: Readonly<Record<string, Entity>> = {
  clients: {
    description: 'One row per client company, with how many projects it has',
    fields: { company: 'text', companyType: 'text', legalForm: 'text', stage: 'text', health: 'text', incorporationDate: 'date', projects: 'number' },
    load: async ({ data }) => {
      const byClient = new Map<string, Row>();
      for (const e of data.engagements) {
        const key = e.engagement.clientId || e.engagement.companyName;
        const existing = byClient.get(key);
        if (existing) {
          existing.projects = Number(existing.projects) + 1;
          continue;
        }
        byClient.set(key, {
          company: masked(e.engagement.companyName),
          companyType: e.engagement.companyType ?? null,
          legalForm: e.engagement.entityLegalForm ?? null,
          stage: e.engagement.stage ?? null,
          health: e.engagement.health ?? null,
          incorporationDate: e.engagement.incorporationDate ?? null,
          projects: 1,
        });
      }
      return [...byClient.values()];
    },
  },
  projects: {
    description: 'One row per project (engagement)',
    fields: { project: 'text', company: 'text', companyType: 'text', stage: 'text', health: 'text', createdAt: 'date', expectedCoiOn: 'date', incorporationDate: 'date', stepsDone: 'number', stepsTotal: 'number' },
    load: async ({ data }) => {
      const catalog = getActiveCatalogItems();
      return data.engagements.map((e) => ({
        project: routeKey(e),
        company: masked(e.engagement.companyName),
        companyType: e.engagement.companyType ?? null,
        stage: e.engagement.stage ?? null,
        health: e.engagement.health ?? null,
        createdAt: e.engagement.createdAt?.slice(0, 10) ?? null,
        expectedCoiOn: e.engagement.expectedCoiOn ?? null,
        incorporationDate: e.engagement.incorporationDate ?? null,
        stepsDone: catalog.filter((i) => e.state[i.id]?.status === 'completed').length,
        stepsTotal: catalog.length,
      }));
    },
  },
  steps: {
    description: 'One row per incorporation checklist step of each project',
    fields: { project: 'text', company: 'text', stepId: 'text', step: 'text', status: 'text', reviewStatus: 'text', completedOn: 'date', assigned: 'boolean' },
    load: async ({ data }) => {
      const catalog = getActiveCatalogItems();
      return data.engagements.flatMap((e) =>
        catalog.map((item) => {
          const s = e.state[item.id];
          return {
            project: routeKey(e),
            company: masked(e.engagement.companyName),
            stepId: item.id,
            step: item.title,
            status: s?.status ?? 'not-started',
            reviewStatus: s?.reviewStatus ?? null,
            completedOn: s?.completedOn?.slice(0, 10) ?? null,
            assigned: Boolean(s?.assigneeId),
          };
        }),
      );
    },
  },
  tasks: {
    description: 'Tasks on the Work board',
    fields: { id: 'text', project: 'text', company: 'text', title: 'text', status: 'text', dueAt: 'date', assignedToMe: 'boolean', assignedBy: 'text', completedAt: 'date' },
    load: async ({ ctx, data }, deps) => {
      const read = await guarded(() => deps.listTasks(ctx));
      if ('error' in read) return read;
      const companyOf = companyIndex(data);
      return read.map((t) => ({
        id: t.id,
        ...companyOf(t.engagementId),
        title: t.title ?? getItem(t.checklistKey)?.title ?? t.checklistKey,
        status: t.status,
        dueAt: t.dueAt?.slice(0, 10) ?? null,
        assignedToMe: t.assigneeId === ctx.userId,
        assignedBy: t.assignedByName ?? null,
        completedAt: t.completedAt?.slice(0, 10) ?? null,
      }));
    },
  },
  requests: {
    description: 'Document requests sent to clients',
    fields: { id: 'text', project: 'text', company: 'text', label: 'text', status: 'text', dueAt: 'date', uploadedAt: 'date' },
    load: async ({ ctx, data }, deps) => {
      const read = await guarded(() => deps.listDocumentRequests(ctx));
      if ('error' in read) return read;
      const companyOf = companyIndex(data);
      return read.map((r) => ({
        id: r.id,
        ...companyOf(r.engagementId),
        label: r.label,
        status: r.status,
        dueAt: r.dueAt?.slice(0, 10) ?? null,
        uploadedAt: r.uploadedAt?.slice(0, 10) ?? null,
      }));
    },
  },
  compliances: {
    description: 'Filings in the compliance register (GST, Income Tax, ROC and others)',
    fields: { project: 'text', company: 'text', compliance: 'text', particular: 'text', authority: 'text', frequency: 'text', period: 'text', dueDate: 'date', filedOn: 'date', status: 'text' },
    load: async ({ data }) => {
      const companyOf = companyIndex(data);
      return data.filings.map((f) => ({
        project: companyOf(f.engagementId).project,
        company: masked(f.companyName),
        compliance: f.compliance,
        particular: f.particular,
        authority: f.authority,
        frequency: f.frequency,
        period: f.periodLabel ?? f.fyLabel ?? null,
        dueDate: f.dueDate,
        filedOn: f.filedOn,
        status: filingStatus(f, data.now),
      }));
    },
  },
  receivables: {
    description: 'Receivable invoices on the sheets the caller may see',
    fields: { client: 'text', sheet: 'text', invoiceNo: 'text', invoiceMonth: 'date', dueDate: 'date', amountInr: 'number', status: 'text', paidOn: 'date', disputed: 'boolean', promisedOn: 'date' },
    load: async ({ ctx }, deps) => {
      const sheets = await deps.readSheets(ctx, {});
      if ('error' in sheets) return sheets;
      return sheets.flatMap((s) =>
        s.invoices.map((inv) => ({
          client: masked(inv.clientName),
          sheet: s.sheetName,
          invoiceNo: inv.invoiceNo ?? null,
          invoiceMonth: inv.invoiceMonth,
          dueDate: inv.dueDate,
          amountInr: Number(inv.amountInr) || 0,
          status: inv.status,
          paidOn: inv.paidOn ?? null,
          disputed: Boolean(inv.disputed),
          promisedOn: inv.promisedOn ?? null,
        })),
      );
    },
  },
};

const OPS = ['eq', 'ne', 'contains', 'lt', 'lte', 'gt', 'gte', 'in', 'empty', 'not_empty'] as const;
type Op = (typeof OPS)[number];

interface Filter {
  field: string;
  op: Op;
  value?: unknown;
}

export class QueryRefused extends Error {}

const norm = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : v);

function compare(a: Value, b: unknown, type: FieldType): number {
  if (type === 'number') return Number(a) - Number(b);
  return String(a ?? '').localeCompare(String(b ?? ''));
}

function matches(row: Row, f: Filter, type: FieldType): boolean {
  const value = row[f.field] ?? null;
  const empty = value === null || value === '';
  switch (f.op) {
    case 'empty':
      return empty;
    case 'not_empty':
      return !empty;
    case 'eq':
      return type === 'boolean' ? value === (f.value === true || f.value === 'true') : norm(value) === norm(type === 'number' ? Number(f.value) : f.value);
    case 'ne':
      return !matches(row, { ...f, op: 'eq' }, type);
    case 'contains':
      return !empty && String(value).toLowerCase().includes(String(f.value ?? '').toLowerCase());
    case 'in':
      return Array.isArray(f.value) && f.value.some((v) => norm(v) === norm(value));
    default:
      if (empty) return false;
      {
        const c = compare(value, f.value, type);
        return f.op === 'lt' ? c < 0 : f.op === 'lte' ? c <= 0 : f.op === 'gt' ? c > 0 : c >= 0;
      }
  }
}

function fieldOf(entity: Entity, entityName: string, field: unknown): string {
  if (typeof field !== 'string' || !Object.hasOwn(entity.fields, field)) {
    throw new QueryRefused(`"${String(field)}" is not a field of ${entityName}. Fields: ${Object.keys(entity.fields).join(', ')}.`);
  }
  return field;
}

function filtersOf(entity: Entity, entityName: string, raw: unknown): Filter[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new QueryRefused('filters must be a list.');
  return raw.slice(0, 10).map((f: Record<string, unknown>) => {
    const field = fieldOf(entity, entityName, f?.field);
    const op = (f?.op ?? 'eq') as Op;
    if (!OPS.includes(op)) throw new QueryRefused(`"${String(op)}" is not a filter. Use one of: ${OPS.join(', ')}.`);
    return { field, op, value: f.value };
  });
}

/**
 * Where a query reads and how many rows one answer may hold. The Firm OS link (`src/lib/firm-os-link/`)
 * passes more entities and a larger page; Ask VCFO keeps the defaults.
 */
export interface QueryOptions {
  entities?: Readonly<Record<string, Entity>>;
  /** The most rows one answer returns (default 100). `offset` pages past them. */
  maxLimit?: number;
}

/** Runs one query; exported for tests. Throws QueryRefused for an unknown entity, field or filter. */
export async function queryRecords(sac: StaffAreaContext, input: Record<string, unknown>, deps: QueryRecordsDeps = repositoryDeps, options: QueryOptions = {}) {
  const entities = options.entities ?? ENTITIES;
  const entityName = typeof input.entity === 'string' ? input.entity : '';
  if (!Object.hasOwn(entities, entityName)) {
    throw new QueryRefused(`I cannot query "${entityName || '(none)'}". Entities: ${Object.keys(entities).join(', ')}.`);
  }
  const entity = entities[entityName]!;
  const filters = filtersOf(entity, entityName, input.filters);
  const sortBy = input.sortBy === undefined ? null : fieldOf(entity, entityName, input.sortBy);
  const countBy = input.countBy === undefined ? null : fieldOf(entity, entityName, input.countBy);
  const fields = Array.isArray(input.fields) && input.fields.length ? input.fields.map((f) => fieldOf(entity, entityName, f)) : null;

  const loaded = await entity.load(sac, deps);
  if ('error' in loaded) return { entity: entityName, ...loaded };
  let rows = loaded.filter((row) => filters.every((f) => matches(row, f, entity.fields[f.field]!)));
  if (sortBy) {
    const dir = input.descending === true ? -1 : 1;
    const type = entity.fields[sortBy]!;
    rows = [...rows].sort((a, b) => {
      // Empty values sort last whichever way.
      if (a[sortBy] == null) return 1;
      if (b[sortBy] == null) return -1;
      return dir * compare(a[sortBy]!, b[sortBy], type);
    });
  }
  const result: Record<string, unknown> = { entity: entityName, count: rows.length };
  if (countBy) {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(String(row[countBy] ?? '(none)'), (counts.get(String(row[countBy] ?? '(none)')) ?? 0) + 1);
    result.countBy = Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50));
  }
  if (entity.fields.amountInr && rows.length) result.totalInr = Math.round(rows.reduce((s, r) => s + Number(r.amountInr ?? 0), 0) * 100) / 100;
  const limit = numberArg(input, 'limit', 25, options.maxLimit ?? 100);
  const offset = Math.max(0, Math.floor(Number(input.offset) || 0));
  result.rows = rows.slice(offset, offset + limit).map((row) => (fields ? Object.fromEntries(fields.map((f) => [f, row[f] ?? null])) : row));
  if (offset) result.offset = offset;
  if (rows.length > offset + limit) result.more = rows.length - offset - limit;
  return result;
}

/** One line per entity: its name, what a row is, and its fields. For a tool description. */
export function entityLines(entities: Readonly<Record<string, Entity>>): string {
  return Object.entries(entities)
    .map(([name, e]) => `${name} (${e.description}): ${Object.keys(e.fields).join(', ')}`)
    .join('. ');
}

const ENTITY_LINES = entityLines(ENTITIES);

export function createQueryRecordsTool(deps: QueryRecordsDeps = repositoryDeps): AskTool<StaffAreaContext> {
  return {
    definition: {
      name: 'queryRecords',
      description: `Filter, sort and count the firm's records when no other tool fits, for example "which clients have GST filings due this week" (entity compliances, filters compliance contains GST, dueDate gte and lte the week's dates, countBy company). Dates are YYYY-MM-DD. Entities and their fields: ${ENTITY_LINES}. Only these fields may be filtered, sorted, counted or shown. Read only.`,
      input_schema: {
        type: 'object',
        properties: {
          entity: { type: 'string', enum: Object.keys(ENTITIES) },
          filters: {
            type: 'array',
            description: 'All must match',
            items: {
              type: 'object',
              properties: {
                field: { type: 'string' },
                op: { type: 'string', enum: [...OPS] },
                value: { description: 'A text, number, boolean or date; a list for "in"' },
              },
              required: ['field', 'op'],
            },
          },
          sortBy: { type: 'string' },
          descending: { type: 'boolean' },
          countBy: { type: 'string', description: 'A field to count rows by, for example company' },
          fields: { type: 'array', items: { type: 'string' }, description: 'Only these fields in each row' },
          limit: { type: 'number', description: 'Rows to return, default 25, max 100' },
        },
        required: ['entity'],
        additionalProperties: false,
      },
    },
    run: async (sac, input) => {
      if (sac.ctx.role === 'client') return { error: 'not_available', message: 'Querying records is not available here.' };
      try {
        return await queryRecords(sac, input, deps);
      } catch (error) {
        if (error instanceof QueryRefused) return { error: 'refused', message: error.message };
        throw error;
      }
    },
  };
}

export const QUERY_RECORDS_TOOLS: Readonly<Record<string, AskTool<StaffAreaContext>>> = { queryRecords: createQueryRecordsTool() };
