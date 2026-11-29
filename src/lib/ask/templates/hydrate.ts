import { answerBlockSchema, CLIENT_BLOCK_TYPES, MAX_ANSWER_BLOCKS, STAFF_BLOCK_TYPES, type AnswerBlock, type AnswerBlockType } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import { compactBlockSchema, personaOf, type TemplateContext } from './define';
import { getTemplate } from './registry';

/** The block types this shell may receive. A staff-only template never reaches a client answer. */
export function blockTypesForShell(shell: AskShell): readonly AnswerBlockType[] {
  return shell === 'client' ? CLIENT_BLOCK_TYPES : STAFF_BLOCK_TYPES;
}

/**
 * Turns the model's compact blocks into the blocks an answer stores. Anything that does not fit is
 * dropped and never fails the answer: an unknown template, one this shell may not receive, slots
 * of the wrong shape, ids no tool returned, or a result that breaks the block contract.
 */
export function hydrateBlocks(compact: unknown, ctx: TemplateContext): AnswerBlock[] {
  if (!Array.isArray(compact)) return [];
  const allowed = blockTypesForShell(ctx.shell);
  const persona = personaOf(ctx.shell);
  const out: AnswerBlock[] = [];
  for (const raw of compact) {
    if (out.length >= MAX_ANSWER_BLOCKS) break;
    const shape = compactBlockSchema.safeParse(raw);
    if (!shape.success) continue;
    const template = getTemplate(shape.data.t);
    if (!template || !allowed.includes(template.id) || !template.shells.includes(persona)) continue;
    const slots = template.slots.safeParse(shape.data);
    if (!slots.success) continue;
    let block: AnswerBlock | null;
    try {
      block = template.hydrate(slots.data, ctx);
    } catch (error) {
      console.warn('[ask-vcfo] template failed', template.id, error);
      continue;
    }
    const checked = block ? answerBlockSchema.safeParse(block) : null;
    if (checked?.success) out.push(checked.data);
  }
  return out;
}
