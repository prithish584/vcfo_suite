import 'server-only';

import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { listEngagements } from '@/db/repositories/engagements';
import { applyEvidence } from '@/lib/actions/onboarding/evidence';
import { lockEngagement } from '@/lib/ask/data-router/lock';
import { saveRequestCard } from '@/lib/ask/do/save-card';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { filingsTable } from './filings';
import { companyText, rangeLabel, type EvidenceRange } from './intent';
import { evidenceForPeriod } from './read';

/**
 * Ask VCFO's answer to "fill the compliance filings for <client> from the Statutory Payments &
 * Filings folder" (`evidenceIntent`). Code only, no model call: the client comes from the message
 * (or the page), the work is the onboarding evidence crawl (`read.ts`), and the answer is the
 * crawl's matched filings as a table with a review card (`onboarding.applyEvidence`) for an admin
 * or manager. Staff only; the pipeline never sends a client here. Nothing is written to a filing
 * until a person accepts the card.
 */

const line = (text: string, extra: Partial<AnswerEnvelope> = {}): AnswerEnvelope => ({
  line: text.slice(0, 1200),
  citations: [],
  actions: [],
  origin: 'work',
  depth: 'normal',
  ...extra,
});

export async function evidenceWorkAnswer(
  ctx: AuthContext,
  input: { message: string; range: EvidenceRange; conversationId: string | null; pagePath?: string; now: Date },
): Promise<AnswerEnvelope> {
  if (ctx.role === 'client') return line('The firm fills your compliance filings. Ask your project lead.');
  const engagements = (await listEngagements(ctx)).filter((e) => !e.deletedAt).map((e) => ({ id: e.id, slug: e.slug ?? null, companyName: e.companyName }));
  const lock = lockEngagement({ message: companyText(input.message), pagePath: input.pagePath, engagements });
  if (lock.kind === 'choose') return line(`More than one project matches: ${lock.options.map((o) => o.companyName).join(' and ')}. Say the full name of the client.`);
  if (lock.kind === 'unknown') {
    return line(
      lock.mentioned
        ? `I cannot find ${maskIdentityNumbers(lock.mentioned)} among your projects, so nothing was read.`
        : 'Which client are the filings for? Say "For <client>, fill the compliance filings from the Statutory Payments & Filings folder".',
    );
  }
  const { engagement } = lock;
  const projectLink = { links: [{ dest: { to: 'project' as const, engagementId: engagement.slug || engagement.id }, label: 'Open project' }] };
  const range = input.range;
  const label = rangeLabel(range);
  const read = await evidenceForPeriod(ctx, engagement.id, range, { now: input.now });

  if (read.kind === 'refused') return line(`${read.message} Nothing was read or filed for ${engagement.companyName}.`, projectLink);
  if (read.kind === 'running' || read.kind === 'started') return line(read.message, projectLink);

  const table = filingsTable(read.rows, range);
  const blocks = table ? { blocks: [table] } : {};
  if (read.kind === 'applied') {
    const text = read.rows.length
      ? `The proofs for ${engagement.companyName} were attached in the last hour. These are the ${read.rows.length} filings for ${label}.`
      : `The proofs for ${engagement.companyName} were attached in the last hour, with none for ${label}.`;
    return line(text, { ...blocks, ...projectLink });
  }

  // A crawled list waiting for review.
  if (read.rows.length === 0) {
    return line(`The folder read for ${engagement.companyName} found no filings for ${label}. The onboarding page lists every file it saw.`, projectLink);
  }
  const conflicts = read.rows.filter((r) => r.tone === 'bad').length;
  const conflictNote = conflicts > 0 ? ` ${conflicts} need${conflicts === 1 ? 's' : ''} a look first.` : '';
  const found = `I matched ${read.rows.length} filing${read.rows.length === 1 ? '' : 's'} for ${engagement.companyName}, ${label}, from the Statutory Payments & Filings folder.${conflictNote}`;
  if (!read.canPublish) {
    return line(`${found} A manager or admin approves the list on the onboarding page; nothing is filed until then.`, { ...blocks, ...projectLink });
  }
  const actx = { auth: ctx, engagementId: engagement.id, conversationId: input.conversationId, runId: null, now: input.now, via: 'ask' as const };
  const draft = await applyEvidence.preview(actx, { engagementId: engagement.id, runId: read.run.id, from: range.from ?? undefined, to: range.to ?? undefined });
  const held = draft?.rows[0]?.heldReason;
  if (!draft || held) return line(`${found}${held ? ` I could not put them on a card: ${held}` : ''}`, { ...blocks, ...projectLink });
  const changesetId = await saveRequestCard(ctx, draft, input.conversationId, input.now);
  if (!changesetId) return line('That project is not available.');
  return line(`${found} Review them below; nothing is filed until you accept the card.`, { ...blocks, changesetId });
}
