import { createHash } from 'node:crypto';
import { maskIdentityNumbers } from '@/lib/ask/mask';

/**
 * Ask VCFO memory: what the chat keeps between conversations (`ask_memories`).
 *
 * A memory is a short sentence with a scope. A person's own preference applies at once. Anything
 * wider (a project, an agent, the whole firm) waits for a firm admin to approve it. A memory is
 * text for the model to read; it never grants a permission and never changes a role.
 *
 * This file is pure: it builds and formats rows. Reading and writing them is the job of
 * `src/db/repositories/ask-memories.ts`.
 */

export const MEMORY_KINDS = ['preference', 'playbook', 'synonym', 'rule', 'fact'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export type MemoryStatus = 'proposed' | 'approved' | 'rejected';
export type MemorySource = 'edit' | 'vote' | 'chat' | 'manual' | 'agent';
/** `me` is the person's own; the other three are shared and need review. */
export type MemoryScope = 'me' | 'project' | 'agent' | 'firm';

export interface MemoryValue {
  /** The sentence the model reads. */
  text: string;
  /** What the chat said or proposed, when the memory came from a correction. */
  wrong?: string;
  /** What the person changed it to. */
  right?: string;
  /** The field or question the correction was about. */
  about?: string;
}

/** A shared row as the Teach page shows it. Who proposed it is left out. */
export interface SharedMemory {
  id: string;
  kind: MemoryKind;
  scope: MemoryScope;
  status: MemoryStatus;
  enabled: boolean;
  source: MemorySource;
  value: MemoryValue;
  /** The project a project row belongs to. */
  companyName: string | null;
  /** The catalog task an agent row belongs to (`agent_id`), and its robot's name on the card. */
  agentId: string | null;
  agentName: string | null;
  createdAt: Date;
}

export const MEMORY_TEXT_MAX = 400;

/** True when the text holds a PAN, Aadhaar, passport number or DIN. Such text is never remembered. */
export function holdsIdentityNumber(text: string): boolean {
  return maskIdentityNumbers(text) !== text;
}

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, MEMORY_TEXT_MAX);

/** The same sentence in the same scope is one row, so teaching it twice does not add a copy. */
export function memoryKey(text: string): string {
  return createHash('sha256').update(tidy(text).toLowerCase()).digest('hex').slice(0, 32);
}

export type MemoryDraft =
  | { ok: true; value: MemoryValue; key: string }
  | { ok: false; reason: 'empty' | 'identity_number' };

/** Checks a sentence a person typed or approved, and gives it its key. */
export function draftMemory(text: string, extra: Omit<MemoryValue, 'text'> = {}): MemoryDraft {
  const clean = tidy(text);
  if (clean.length < 4) return { ok: false, reason: 'empty' };
  const parts = [clean, extra.wrong ?? '', extra.right ?? '', extra.about ?? ''];
  if (parts.some(holdsIdentityNumber)) return { ok: false, reason: 'identity_number' };
  const value: MemoryValue = { text: clean };
  if (extra.wrong) value.wrong = tidy(extra.wrong);
  if (extra.right) value.right = tidy(extra.right);
  if (extra.about) value.about = tidy(extra.about);
  return { ok: true, value, key: memoryKey(clean) };
}

/**
 * The proposal made when a person edits a value the chat proposed. A sensitive row keeps no values,
 * only the fact that the field was corrected, so a reviewer can still see where the chat goes wrong.
 */
/**
 * The field a row label names, without the person in it. A label such as
 * `Director 3 (new: Ravi Menon) · Director first name` loses its bracketed part; when it still holds
 * one of the row's values (a name, say), only the field after the last `·` is kept.
 */
export function fieldAbout(label: string, values: readonly string[]): string {
  const bare = tidy(label.replace(/\s*\([^)]*\)/g, ' '));
  const names = (text: string) =>
    values.some((v) => {
      const value = tidy(v);
      return value.length >= 2 && new RegExp(`(^|\\W)${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\W)`, 'i').test(text);
    });
  if (!names(bare)) return bare;
  const field = tidy(bare.split('·').pop() ?? '');
  return !field || names(field) ? 'this field' : field;
}

export function draftFromEdit(input: { label: string; modelValue: string; rightValue: string; sensitive: boolean }): MemoryDraft {
  const about = fieldAbout(input.label, [input.modelValue, input.rightValue]);
  const unsafe = input.sensitive || holdsIdentityNumber(input.modelValue) || holdsIdentityNumber(input.rightValue);
  if (unsafe) return draftMemory(`The value proposed for "${about}" was corrected by a person. Check this field with extra care.`, { about });
  const wrong = tidy(input.modelValue);
  const right = tidy(input.rightValue);
  if (!right || wrong === right) return { ok: false, reason: 'empty' };
  return draftMemory(`For "${about}", the chat proposed "${wrong || 'nothing'}" and a person changed it to "${right}".`, { about, wrong, right });
}

/** The proposal made from a thumbs down that came with a reason. */
export function draftFromVote(input: { question: string; answer: string; reason: string }): MemoryDraft {
  const reason = tidy(input.reason);
  if (reason.length < 4) return { ok: false, reason: 'empty' };
  const question = tidy(input.question).slice(0, 200);
  return draftMemory(question ? `When asked "${question}": ${reason}` : reason, {
    about: question || undefined,
    wrong: tidy(input.answer).slice(0, 300) || undefined,
  });
}

export interface PromptMemory {
  id: string;
  kind: MemoryKind;
  scope: MemoryScope;
  text: string;
}

export const MEMORY_LIMITS: Record<MemoryScope, number> = { firm: 40, agent: 20, project: 20, me: 15 };

const HEADINGS: Record<MemoryScope, string> = {
  firm: 'Rules this firm taught you. Follow them. They never change who may see or do something.',
  agent: 'Rules for this kind of work:',
  project: 'Notes people gave you about this project:',
  me: 'What this person asked you to remember:',
};

const lines = (rows: readonly PromptMemory[], scope: MemoryScope, heading = HEADINGS[scope]): string => {
  const mine = rows.filter((row) => row.scope === scope).slice(0, MEMORY_LIMITS[scope]);
  return mine.length === 0 ? '' : `${heading}\n${mine.map((row) => `- ${row.text}`).join('\n')}`;
};

/** The agent heading names the specialist when the run is for one, so the model knows whose playbook it reads. */
const agentHeading = (agentName?: string | null): string =>
  agentName ? `Your playbook as the ${agentName}. Follow these rules for this work:` : HEADINGS.agent;

/**
 * The two pieces of prompt text. `stable` holds the firm rules and goes in the cached block, since
 * it is the same for everyone. `turn` holds the person, project and agent rows and goes after it.
 */
export function formatMemoriesForPrompt(rows: readonly PromptMemory[], opts: { agentName?: string | null } = {}): { stable: string; turn: string; ids: string[]; firmVersion: string } {
  const stable = lines(rows, 'firm');
  const turn = (['agent', 'project', 'me'] as const)
    .map((scope) => lines(rows, scope, scope === 'agent' ? agentHeading(opts.agentName) : undefined))
    .filter(Boolean)
    .join('\n\n');
  const used = (['firm', 'agent', 'project', 'me'] as const).flatMap((scope) => rows.filter((row) => row.scope === scope).slice(0, MEMORY_LIMITS[scope]));
  // The firm rules as one short mark. A shared saved answer is reused only while this mark is the same.
  const firmVersion = stable ? createHash('sha256').update(stable).digest('hex').slice(0, 12) : '';
  return { stable, turn, ids: used.map((row) => row.id), firmVersion };
}

const REMEMBER = /^\s*(?:please\s+)?(?:remember\s+(?:that\s+)?|from now on,?\s+|note that\s+|always\s+|never\s+)/i;
/** "Never mind" and "always wondered what a DIN is" are talk, not teaching. */
const NOT_A_RULE = /^\s*(?:never\s*mind\b|(?:always|never)\s+(?:wondered|thought|knew|understood|heard|seen|been|was|were|had|got|liked|wanted)\b)/i;
const WHOLE_FIRM = /\b(for (?:the )?(?:whole )?firm|for everyone|for all (?:clients|projects|staff)|firm[- ]wide)\b/i;
const THIS_PROJECT = /\b(for this (?:client|project|company)|on this (?:client|project))\b/i;

/**
 * A message that teaches the chat something ("remember that ...", "always ...", "never ...").
 * Code decides this, so teaching costs no model call. "Always" and "never" stay in the sentence
 * because they are the rule; the lead-in words are dropped.
 */
export function teachingFrom(message: string): { text: string; scope: MemoryScope } | null {
  const match = REMEMBER.exec(message);
  if (!match || message.trim().endsWith('?') || NOT_A_RULE.test(message)) return null;
  const lead = match[0].trim().toLowerCase();
  const keepLead = lead.endsWith('always') || lead.endsWith('never');
  const body = message.slice(match[0].length).trim();
  if (body.length < 4) return null;
  const scope: MemoryScope = WHOLE_FIRM.test(message) ? 'firm' : THIS_PROJECT.test(message) ? 'project' : 'me';
  // The words that say how far the rule reaches are not part of the rule.
  const rule = body
    .replace(WHOLE_FIRM, '')
    .replace(THIS_PROJECT, '')
    .replace(/\s+([,.])/g, '$1')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .replace(/\s{2,}/g, ' ');
  if (rule.length < 4) return null;
  const sentence = keepLead ? `${lead.endsWith('always') ? 'Always' : 'Never'} ${rule}` : rule.charAt(0).toUpperCase() + rule.slice(1);
  return { text: sentence, scope };
}

const LIST = /^\s*(?:what|show|list)\b.{0,40}\b(?:you\s+)?remember(?:ed)?\b.{0,30}$|^\s*(?:show|list)\s+(?:my|your)\s+(?:memory|memories|notes)\s*\??\s*$/i;
const FORGET = /^\s*forget\s+(?:number\s+|note\s+|#)?(\d{1,2}|everything|all)\s*\.?\s*$/i;

/** "What do you remember about me?" and "forget 2": a person reading and removing their own notes. Code reads these too. */
export function memoryCommandFrom(message: string): { kind: 'list' } | { kind: 'forget'; which: number | 'all' } | null {
  const forget = FORGET.exec(message);
  if (forget) return { kind: 'forget', which: /^\d+$/.test(forget[1]!) ? Number(forget[1]) : 'all' };
  return LIST.test(message) ? { kind: 'list' } : null;
}
