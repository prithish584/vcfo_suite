import 'server-only';

import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { deleteMyMemory, listMemoriesForPrompt, listMyMemories, proposeMemory } from '@/db/repositories/ask-memories';
import { listLikedForPrompt } from '@/db/repositories/ask-feedback';
import { formatExamples, likedExamplesEnabled, pickExamples } from './examples';
import { draftMemory, formatMemoriesForPrompt, type MemoryScope } from './memory';
import { isSpecialistId, specialistName } from './specialist';

/** The two ways memory meets the chat: a person teaches it something, and an answer reads it back. */

const reply = (line: string): AnswerEnvelope => ({ line, citations: [], actions: [], origin: 'deterministic', depth: 'normal' });

const SCOPE_WORDS: Record<Exclude<MemoryScope, 'me'>, string> = { firm: 'the whole firm', project: 'this project', agent: 'this kind of work' };

/** Saves what the person asked the chat to remember and says plainly what happened to it. */
export async function rememberAnswer(ctx: AuthContext, teaching: { text: string; scope: MemoryScope }, projectId: string | null): Promise<AnswerEnvelope> {
  const draft = draftMemory(teaching.text);
  if (draft.ok === false) {
    return reply(
      draft.reason === 'identity_number'
        ? 'I do not keep identity numbers such as a PAN, Aadhaar or DIN in memory. Nothing was saved.'
        : 'Tell me what to remember in a full sentence, for example "Remember that I want dates as 5 Dec 2026".',
    );
  }
  // A client keeps personal preferences only, and a project note needs a project to belong to.
  const scope: MemoryScope = ctx.role === 'client' || (teaching.scope === 'project' && !projectId) ? 'me' : teaching.scope;
  try {
    const saved = await proposeMemory(ctx, {
      kind: scope === 'me' ? 'preference' : 'rule',
      scope,
      key: draft.key,
      value: draft.value,
      source: 'chat',
      engagementId: scope === 'project' ? projectId : null,
    });
    if (!saved) return reply('I could not save that. Nothing was changed.');
    if (saved.status === 'rejected') return reply('A firm admin has already turned that rule down, so I will not follow it.');
    // A project note with no project open is kept for the person, and the reply says so.
    if (scope === 'me' && teaching.scope === 'project' && ctx.role !== 'client') {
      return reply(`No project is open, so I kept this as a note for you: "${draft.value.text}". Open the project and say it again to save it for the project.`);
    }
    if (scope === 'me') return reply(`I will remember this for you: "${draft.value.text}"`);
    return saved.status === 'approved'
      ? reply(`That rule is already approved for ${SCOPE_WORDS[scope]}: "${draft.value.text}"`)
      : reply(`I sent this to the firm admins to review. Once one of them approves it, I will follow it for ${SCOPE_WORDS[scope]}: "${draft.value.text}"`);
  } catch (error) {
    console.error('[ask-memory] remember failed', error instanceof Error ? error.message : error);
    return reply('I could not save that. Nothing was changed.');
  }
}

const noteText = (value: unknown): string => (value && typeof value === 'object' && 'text' in value ? String((value as { text: unknown }).text) : '');

/** The person's own notes, numbered oldest first so "forget 2" means the same note the list showed. */
async function myNotes(ctx: AuthContext): Promise<Array<{ id: string; text: string }>> {
  const rows = await listMyMemories(ctx);
  return rows
    .map((row) => ({ id: row.id, text: noteText(row.value) }))
    .filter((row) => row.text)
    .reverse();
}

/** "What do you remember about me?" and "forget 2". Only the person's own notes; firm rules are managed on the Teach page. */
export async function memoryCommandAnswer(ctx: AuthContext, command: { kind: 'list' } | { kind: 'forget'; which: number | 'all' }): Promise<AnswerEnvelope> {
  try {
    const notes = await myNotes(ctx);
    if (command.kind === 'list') {
      if (notes.length === 0) return reply('I am not keeping any notes for you. Say "remember that ..." to give me one.');
      return {
        ...reply(`I am keeping ${notes.length === 1 ? 'this note' : `these ${notes.length} notes`} for you. Say "forget 1" to remove one.`),
        // A one-item list is not a list; the steps visual needs two.
        ...(notes.length >= 2 ? { visual: { type: 'steps' as const, items: notes.slice(0, 12).map((note) => ({ label: note.text.slice(0, 160) })) } } : { line: `I am keeping this note for you: "${notes[0]!.text}". Say "forget 1" to remove it.` }),
      };
    }
    const targets = command.which === 'all' ? notes : notes.slice(command.which - 1, command.which);
    if (targets.length === 0) return reply(notes.length === 0 ? 'There is nothing to forget.' : `There is no note ${command.which}. Ask "what do you remember?" to see the list.`);
    for (const note of targets) await deleteMyMemory(ctx, note.id);
    return reply(targets.length === 1 ? `Forgotten: "${targets[0]!.text}"` : `Forgotten. All ${targets.length} notes are removed.`);
  } catch (error) {
    console.error('[ask-memory] command failed', error instanceof Error ? error.message : error);
    return reply('I could not read your notes just now. Nothing was changed.');
  }
}

/**
 * The memory text for a prompt. A failure to read memory never stops an answer. `agentId` is the
 * catalog task a run works as (its specialist): that task's playbook is read too, and no other's.
 */
export async function recallMemories(ctx: AuthContext, engagementId: string | null, agentId?: string | null): Promise<ReturnType<typeof formatMemoriesForPrompt>> {
  try {
    const specialist = isSpecialistId(agentId) ? agentId : null;
    const rows = await listMemoriesForPrompt(ctx, specialist ? { engagementId, agentId: specialist } : { engagementId });
    return formatMemoriesForPrompt(rows, { agentName: specialistName(specialist) });
  } catch (error) {
    console.error('[ask-memory] recall failed', error instanceof Error ? error.message : error);
    return formatMemoriesForPrompt([]);
  }
}

/**
 * Answers staff liked for questions like this one, as prompt text (empty when none fit). A client
 * gets none. A failure to read them never stops an answer. `ASK_LIKED_EXAMPLES=off` turns this off.
 */
export async function recallLikedExamples(ctx: AuthContext, engagementId: string | null, question: string): Promise<string> {
  if (ctx.role === 'client' || !question.trim() || !likedExamplesEnabled()) return '';
  try {
    return formatExamples(pickExamples(question, await listLikedForPrompt(ctx, engagementId)));
  } catch (error) {
    console.error('[ask-memory] liked examples failed', error instanceof Error ? error.message : error);
    return '';
  }
}
