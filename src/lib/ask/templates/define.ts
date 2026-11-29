import { z } from 'zod';
import { BLOCK_TONES, type AnswerBlockType, type BlockOf, type BlockTone } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import type { AskLinkBase } from '@/lib/ask/resolve-href';

/**
 * The answer template contract. The model names a template and sends short flat strings; code
 * builds the block. For a list of records the model sends ids only, and every title, status, date
 * and link is read from the record a tool returned this turn. The model never writes layout, HTML
 * or links.
 */

/** One read tool call of this turn: what was asked and the raw object the tool returned. */
export interface ToolResultRecord {
  name: string;
  input: Record<string, unknown>;
  result: unknown;
}

export interface TemplateContext {
  shell: AskShell;
  toolResults: readonly ToolResultRecord[];
  /** Where this person's project links start. Without it, and always for a client, blocks carry no links. */
  linkBase?: AskLinkBase;
}

/** The compact block the model writes: a template id, one short string and a list of short strings. */
export const compactBlockSchema = z.object({
  t: z.string().trim().min(1).max(24),
  s: z.string().trim().max(600).optional(),
  i: z.array(z.string().max(2000)).max(24).optional(),
});
export type CompactBlock = z.infer<typeof compactBlockSchema>;

export type TemplatePersona = 'client' | 'staff';

export interface Template<T extends AnswerBlockType = AnswerBlockType> {
  id: T;
  /** One line the model reads to choose this template. */
  description: string;
  /** How the model fills `s` and `i` for this template, in a few words. */
  format: string;
  shells: readonly TemplatePersona[];
  /** The compact model output this template accepts. */
  slots: z.ZodType<CompactBlock>;
  /** Null when nothing can be drawn, for example when every id is unknown. */
  hydrate(slots: CompactBlock, ctx: TemplateContext): BlockOf<T> | null;
}

/** Keeps the block type inferred from the template id at the definition site. */
export function defineTemplate<T extends AnswerBlockType>(template: Template<T>): Template<T> {
  return template;
}

export const BOTH: readonly TemplatePersona[] = ['client', 'staff'];
export const STAFF_ONLY: readonly TemplatePersona[] = ['staff'];

/** The slot schema of one template: the id is fixed, and `s` and `i` keep the shared limits. */
export function slotsFor(id: AnswerBlockType, need: { s?: boolean; i?: boolean } = {}): z.ZodType<CompactBlock> {
  return compactBlockSchema
    .extend({ t: z.literal(id) })
    .refine((block) => !need.s || Boolean(block.s), { path: ['s'], message: 's is required' })
    .refine((block) => !need.i || (block.i?.length ?? 0) > 0, { path: ['i'], message: 'i is required' }) as z.ZodType<CompactBlock>;
}

/**
 * Free text on its way into a block: identity numbers masked, white space collapsed, cut to the
 * template's limit. Undefined when nothing is left, so an optional slot is simply absent.
 */
export function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = maskIdentityNumbers(String(value)).replace(/\s+/g, ' ').trim().slice(0, max).trim();
  return text || undefined;
}

/** A longer text that keeps its line breaks, such as a draft message. */
export function clipLines(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = maskIdentityNumbers(value)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
    .trim();
  return text || undefined;
}

/** The parts of a `label|value|tone` string. A missing part is an empty string, never an error. */
export function pipeParts(item: string): string[] {
  return item.split('|').map((part) => part.trim());
}

export function toneOf(value: unknown): BlockTone | undefined {
  const word = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (BLOCK_TONES as readonly string[]).includes(word) ? (word as BlockTone) : undefined;
}

const STEP_STATES = ['done', 'now', 'next', 'missing'] as const;
export type StepState = (typeof STEP_STATES)[number];

export function stepStateOf(value: unknown): StepState | undefined {
  const word = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (STEP_STATES as readonly string[]).includes(word) ? (word as StepState) : undefined;
}

/** Drops the keys whose value is undefined, so an optional slot is absent and not `undefined`. */
export function compactObject<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function personaOf(shell: AskShell): TemplatePersona {
  return shell === 'client' ? 'client' : 'staff';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "2026-10-20" or an ISO timestamp as "20 Oct 2026". The day is read from the text, so no time
 * zone moves it. It lives here, not in `rows.ts`, so a connector's row adapters can use it without
 * importing `rows.ts`, which spreads those adapters into its own table.
 */
export function displayDay(value: unknown): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof value === 'string' ? value.trim() : '');
  if (!match) return undefined;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : undefined;
}
