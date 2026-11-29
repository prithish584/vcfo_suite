/**
 * Ask VCFO answer blocks: the fixed templates an answer is drawn from.
 *
 * An answer is a line plus a short list of blocks. Each block is one predefined template with its
 * own React component (src/components/ask/visuals/blocks/). The model never writes layout or HTML:
 * it names a template and sends short slots, and code fills the block from tool results
 * (src/lib/ask/templates/). This file is the contract between the two: the shape of a block as it
 * is stored on an answer and handed to its component.
 *
 * Text limits are part of the template. They keep every card the same size and stop a long model
 * reply from breaking a layout.
 */
import { z } from 'zod';

const short = (max: number) => z.string().trim().min(1).max(max);
/** Colour carries meaning only: done or good, needs attention, late or wrong, in progress, neutral. */
export const BLOCK_TONES = ['ok', 'warn', 'bad', 'prog', 'idle'] as const;
const tone = z.enum(BLOCK_TONES);
const stepState = z.enum(['done', 'now', 'next', 'missing']);
/** An in-app link, already scope-checked on the server. Never an outside address. */
const href = z.string().trim().max(300).regex(/^\/app\//);

export const textBlockSchema = z.object({ type: z.literal('text'), text: short(600) });

export const kpisBlockSchema = z.object({
  type: z.literal('kpis'),
  items: z.array(z.object({ label: short(40), value: short(24), tone: tone.optional(), sub: short(60).optional() })).min(1).max(6),
});

/** Projects, tasks, filings or invoices. Each card is drawn from the record a tool returned, by id. */
export const recordsBlockSchema = z.object({
  type: z.literal('records'),
  title: short(80).optional(),
  items: z
    .array(z.object({ id: short(80), title: short(120), sub: short(160).optional(), status: short(32).optional(), tone: tone.optional(), due: short(40).optional(), href: href.optional() }))
    .min(1)
    .max(12),
  /** How many records matched in all, when only the first few are shown. */
  total: z.number().int().min(0).optional(),
});

export const tableBlockSchema = z.object({
  type: z.literal('table'),
  title: short(80).optional(),
  columns: z.array(short(40)).min(2).max(6),
  rows: z.array(z.array(z.string().trim().max(120)).min(2).max(6)).min(1).max(20),
  /** A closing row, such as the sum of an amount column. */
  totalRow: z.array(z.string().trim().max(120)).min(2).max(6).optional(),
  /** Zero-based columns that hold numbers; they are right-aligned in tabular figures. */
  numeric: z.array(z.number().int().min(0).max(5)).max(6).optional(),
});

/** A call the firm or the client has to make. The chat explains; it does not decide. */
export const decisionBlockSchema = z.object({
  type: z.literal('decision'),
  title: short(120),
  points: z.array(short(200)).min(1).max(5),
});

export const checklistBlockSchema = z.object({
  type: z.literal('checklist'),
  title: short(80).optional(),
  items: z.array(z.object({ label: short(140), state: stepState, file: short(120).optional(), note: short(120).optional() })).min(1).max(20),
});

export const deadlinesBlockSchema = z.object({
  type: z.literal('deadlines'),
  title: short(80).optional(),
  items: z.array(z.object({ label: short(120), date: short(40), tone: tone.optional(), sub: short(120).optional(), href: href.optional() })).min(1).max(12),
});

export const clientBriefBlockSchema = z.object({
  type: z.literal('clientBrief'),
  company: short(160),
  status: short(40),
  tone: tone.optional(),
  next: short(200).optional(),
  facts: z.array(z.object({ label: short(40), value: short(120) })).max(8),
  open: z.array(short(160)).max(6),
  href: href.optional(),
});

/** Amounts from the books (Zoho, Tally, receivables). Amounts arrive formatted; the model never does arithmetic. */
export const ledgerBlockSchema = z.object({
  type: z.literal('ledger'),
  title: short(80).optional(),
  rows: z.array(z.object({ label: short(120), amount: short(32), sub: short(80).optional(), tone: tone.optional() })).min(1).max(15),
  total: z.object({ label: short(40), amount: short(32) }).optional(),
  /** Ageing or period buckets, drawn as bars. `value` is the number behind the formatted amount. */
  buckets: z.array(z.object({ label: short(24), amount: short(32), value: z.number().min(0) })).min(2).max(8).optional(),
});

export const agentRunBlockSchema = z.object({
  type: z.literal('agentRun'),
  agent: short(80),
  company: short(160).optional(),
  status: short(32),
  tone: tone.optional(),
  /** 0 to 1. */
  progress: z.number().min(0).max(1).optional(),
  waitingFor: short(160).optional(),
  steps: z.array(z.object({ label: short(100), state: stepState })).max(10),
  href: href.optional(),
  /**
   * A real run (`<kind>:<uuid>`, src/lib/agent-runs/contract.ts), set only when code drew the block
   * from the run itself. With it the block shows `controls` as buttons; the server checks the run's
   * scope and status again at every press. A block the model wrote never carries one.
   */
  runId: z.string().regex(/^(session|extension|gst|ask):[0-9a-f-]{36}$/i).optional(),
  controls: z.array(z.enum(['pause', 'resume', 'cancel'])).max(3).optional(),
});

export const approvalsBlockSchema = z.object({
  type: z.literal('approvals'),
  items: z.array(z.object({ id: short(80), kind: short(32), title: short(140), sub: short(160).optional(), href: href.optional() })).min(1).max(12),
});

export const draftBlockSchema = z.object({
  type: z.literal('draft'),
  channel: z.enum(['email', 'whatsapp']),
  to: short(160).optional(),
  subject: short(200).optional(),
  body: short(2000),
  /** Where the person opens the draft to edit and send it. The chat never sends. */
  href: href.optional(),
});

export const sourcesBlockSchema = z.object({
  type: z.literal('sources'),
  items: z.array(z.object({ name: short(160), kind: short(24).optional(), page: short(24).optional(), href: href.optional() })).min(1).max(10),
});

export const answerBlockSchema = z.discriminatedUnion('type', [
  textBlockSchema,
  kpisBlockSchema,
  recordsBlockSchema,
  tableBlockSchema,
  decisionBlockSchema,
  checklistBlockSchema,
  deadlinesBlockSchema,
  clientBriefBlockSchema,
  ledgerBlockSchema,
  agentRunBlockSchema,
  approvalsBlockSchema,
  draftBlockSchema,
  sourcesBlockSchema,
]);

export type AnswerBlock = z.infer<typeof answerBlockSchema>;
export type AnswerBlockType = AnswerBlock['type'];
export type BlockTone = (typeof BLOCK_TONES)[number];
export type BlockOf<T extends AnswerBlockType> = Extract<AnswerBlock, { type: T }>;

export const MAX_ANSWER_BLOCKS = 4;

/** Templates a client may receive. Staff-only templates never reach a client answer. */
export const CLIENT_BLOCK_TYPES: readonly AnswerBlockType[] = ['text', 'kpis', 'table', 'decision', 'checklist', 'deadlines', 'sources'];
export const STAFF_BLOCK_TYPES: readonly AnswerBlockType[] = [
  'text',
  'kpis',
  'records',
  'table',
  'decision',
  'checklist',
  'deadlines',
  'clientBrief',
  'ledger',
  'agentRun',
  'approvals',
  'draft',
  'sources',
];
