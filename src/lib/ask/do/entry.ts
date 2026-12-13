import 'server-only';

import { randomUUID } from 'node:crypto';
import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope, AskShell } from '@/data/ask/schema';
import { getOwnAskAttachments, createAskAttachment, updateOwnAskAttachment, type AskAttachmentRow } from '@/db/repositories/ask-attachments';
import { appendAskChangesetRows, createAskChangeset } from '@/db/repositories/ask-changesets';
import { listManagerIdsForEngagement } from '@/db/repositories/engagement-managers-membership';
import { checklistStateFromRow, getEngagementBySlug, getEngagementById, listEngagements } from '@/db/repositories/engagements';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { appendAskRunStep, createAskRun, findWaitingAskRun, lockAskRun } from '@/db/repositories/ask-runs';
import { checklist } from '@/data/checklist';
import { getSubjectInputs } from '@/db/repositories/compliance-inputs';
import { GST_STEP_ID } from '@/lib/registrations/gst-tracker';
import { changesetHash } from '@/lib/ask/changeset/hash';
import type { ChangesetRowDraft, JsonValue } from '@/lib/ask/changeset/types';
import { askBudgets, askConfig, askFlags } from '@/lib/ask/config';
import { catalogSynonyms } from '@/lib/ask/data-router/candidates';
import { companiesNamed, documentMatches, lockEngagement } from '@/lib/ask/data-router/lock';
import { placeValues, type SourceRead } from '@/lib/ask/data-router/place';
import { planRows } from '@/lib/ask/data-router/plan';
import { instructionOf, looksLikeData, readFile, readPaste, ReadRefused } from '@/lib/ask/data-router/read';
import type { ReadResult } from '@/lib/ask/data-router/types';
import { normalizeLabel } from '@/lib/ask/field-catalog/rules';
import { knownPeopleFromState } from '@/lib/ask/client-data';
import { parseDropReply } from '@/lib/ask/drop/classify';
import { maskIdentityNumbers, namesFromLabelledText, type KnownPerson } from '@/lib/ask/mask';
import { limitAnswer } from '@/lib/ask/refusals';
import { createRunContext, RUN_OVER_BUDGET_COPY, type DoEvent, type DoWorkResult, type RunContext } from './run-context';
import { getObjectBuffer, putObject } from '@/storage/s3';

/**
 * The Do engine's way in. Phase 4 has one fixed workflow, the data router: read a file or a paste,
 * find the place for each value, run the screen's rules, and put a review card in the chat. It is
 * not an agent loop. Each step is code except the two small-model calls, which return strict schemas
 * and can touch nothing. A question the workflow cannot settle is asked in the chat and held in a
 * run row, so the next message can finish it.
 */

export type { DoEvent, DoWorkResult };

export interface DoWorkRequest {
  shell: AskShell;
  attachmentIds?: string[];
  page?: { path: string; engagementId?: string };
}

type EngagementOption = { id: string; slug: string | null; companyName: string };

interface PendingState {
  attachmentIds: string[];
  instruction: string;
  options: EngagementOption[];
  /** The project a document seems not to belong to, waiting for a yes. */
  mismatch: { engagementId: string; company: string } | null;
}

const CARD_DAYS = 7;
/** The lines the card lists under "I could not place this"; the answer schema allows this many. */
const UNPLACED_SHOWN = 10;
/** A run about GST registration: a value whose checklist step is not open yet goes to the GST step's copy. */
const GST_RUN = /\bgst\b/i;
const MIN_SYNONYM_LENGTH = 4;
export const STORED_USER_TEXT_MAX = 1_000;

const line = (text: string, extra: Partial<AnswerEnvelope> = {}): AnswerEnvelope => ({
  line: text.slice(0, 1200),
  citations: [],
  actions: [],
  origin: 'work',
  depth: 'normal',
  ...extra,
});

/** "Fill this in", "add these details", "update Acme from the below" and the like. */
const FILL_INSTRUCTION = /\b(?:fill|file|add|enter|put|update|record|use)\b[^.\n]{0,40}?\b(?:in|this|these|it|them|details|below|following|from)\b/i;

/** Characters of text beyond the instruction itself that make a message a paste, not a command. */
const FILL_PASTE_MIN = 60;

/**
 * A one-line request that says where the data is: "fill the compliance filings from the Statutory
 * Payments & Filings folder", "update Acme from SharePoint", "add the details from the tracker". The
 * values are in that source, not in the message, so the message is a command and never a paste.
 */
const NAMES_A_SOURCE =
  /\bfrom\s+(?:the\s+|our\s+|their\s+|its\s+|his\s+|her\s+|my\s+|this\s+|that\s+)?(?:[\w&'’.-]+\s+){0,6}?(?:folders?|share\s?point|one\s?drive|drive|tracker|sheets?|workbook|files?|attachments?|e-?mails?|mails?|portal|documents?|docs|papers|library|vault)\b/i;

export function namesASource(message: string): boolean {
  const text = message.trim();
  return !/\r?\n/.test(text) && NAMES_A_SOURCE.test(text);
}

/** A read value whose text is itself a fill request: it is the person's instruction, never a value. */
export function isRequestText(text: string): boolean {
  return FILL_INSTRUCTION.test(text) && namesASource(text);
}

/**
 * Loose prose (an email, meeting notes) pasted with a "fill this in" kind of instruction. The
 * instruction alone ("fill this in for Acme") is not a paste: there must be text beyond it to read,
 * and a one-line request that names where the data is (`namesASource`) has nothing to read either.
 * A question is never a paste.
 */
function isPasteWithFill(message: string): boolean {
  if (message.trim().endsWith('?')) return false;
  if (namesASource(message)) return false;
  const found = FILL_INSTRUCTION.exec(message);
  if (!found) return false;
  const rest = `${message.slice(0, found.index)} ${message.slice(found.index + found[0].length)}`.replace(/\s+/g, ' ').trim();
  return rest.length >= FILL_PASTE_MIN;
}

/** A message worth a look by the router: a labelled line, a long paste, or prose given with a fill instruction. */
export function isDataMessage(message: string): boolean {
  return message.length > 2000 || looksLikeData(message) || isPasteWithFill(message);
}

/** A message the router sent as work, which still has to name a fact or a number to be data. */
function mayHoldValues(message: string): boolean {
  if (/\d/.test(message) || isPasteWithFill(message)) return true;
  const text = ` ${normalizeLabel(message)} `;
  for (const synonym of catalogSynonyms()) {
    if (synonym.length >= MIN_SYNONYM_LENGTH && text.includes(` ${synonym} `)) return true;
  }
  return false;
}

const CANCEL = /^\s*(?:no|nope|cancel|stop|leave it|never ?mind|don'?t)\b/i;
const CONFIRM = /^\s*(?:yes|yep|yeah|ok|okay|sure|confirm|go ahead|file it|correct|right)\b/i;

/** The open question this message answers, if it answers one; otherwise the normal chat runs. */
export async function pendingDoRun(ctx: AuthContext, conversationId: string | null, message: string | undefined, now: Date) {
  if (!conversationId || !message) return null;
  const run = await findWaitingAskRun(ctx, conversationId, now);
  if (!run) return null;
  const state = run.state as unknown as PendingState;
  // A drop's "Where should these go?" question keeps its own state and is answered in `drop/reply.ts`.
  if (run.workflow === 'drop') {
    const waiting = ((run.state as { unplaced?: unknown[] } | null)?.unplaced ?? []).length;
    const engagements = (await listEngagements(ctx)).map((e) => ({ id: e.id, slug: e.slug, companyName: e.companyName }));
    return parseDropReply(message, waiting, engagements) ? { run, state, drop: true as const } : null;
  }
  const named = companiesNamed(message, state.options);
  if (CANCEL.test(message) || CONFIRM.test(message) || named.length > 0) return { run, state, drop: false as const };
  return null;
}

/** The record on screen, so "this client" means something to the router and its people can be masked. */
export async function pageContext(ctx: AuthContext, page: DoWorkRequest['page']): Promise<{ line: string; people: KnownPerson[]; engagementId: string } | null> {
  const match = page?.path ? /\/(?:projects|engagements|clients)\/([^/?#]+)(?:\/step\/([^/?#]+))?/.exec(page.path) : null;
  if (!match) return null;
  const key = decodeURIComponent(match[1]!);
  const row = (await getEngagementBySlug(ctx, key)) ?? (/^[0-9a-f-]{36}$/i.test(key) ? await getEngagementById(ctx, key) : null);
  if (!row) return null;
  const stepKey = match[2] ? decodeURIComponent(match[2]) : null;
  const step = stepKey ? checklist.find((item) => item.slug === stepKey || item.id === stepKey) : undefined;
  return {
    line: `The person is looking at ${row.companyName}${step ? `, step "${step.title}"` : ''}.`,
    people: knownPeopleFromState(checklistStateFromRow(row)),
    engagementId: row.id,
  };
}

export async function handleDoWork(
  ctx: AuthContext,
  request: DoWorkRequest,
  message: string,
  emit: (event: DoEvent) => void,
  context: {
    conversationId: string | null;
    now: Date;
    pending: Awaited<ReturnType<typeof pendingDoRun>>;
    /** People the engagement on screen already names, for the masker. */
    people?: readonly KnownPerson[];
  },
): Promise<DoWorkResult | null> {
  const { shell } = request;
  if (shell === 'client') return { answer: limitAnswer(shell, 'doWork'), metered: null };
  const flags = askFlags();
  if (flags.killedPaths.has('fixed_workflow') || flags.killedTiers.has('T2')) return { answer: limitAnswer(shell, 'pathStopped'), metered: null };
  const { conversationId, now, pending } = context;
  const attachmentIds = request.attachmentIds ?? [];
  if (pending?.drop) {
    const { answerDropReply } = await import('@/lib/ask/drop/reply');
    return answerDropReply(ctx, pending.run, message, { now, emit });
  }

  // Prose the router sent here that names no fact goes back to the plain line, at no cost.
  if (!pending && attachmentIds.length === 0 && !isDataMessage(message) && !mayHoldValues(message)) return null;
  // A one-line request that names where the data is ("fill the filings from the Statutory Payments &
  // Filings folder") holds no values: its month and year are the request's, not a fact to file. It
  // goes back to the chat, which routes it to the work it names.
  if (!pending && attachmentIds.length === 0 && namesASource(message) && !looksLikeData(message)) return null;

  const budgets = askBudgets();
  const run = pending?.run ?? (await createAskRun(ctx, { conversationId, workflow: 'data_router', goal: instructionOf(message) || (attachmentIds.length > 0 ? `${attachmentIds.length} attached file(s)` : 'Pasted details'), budgetTokens: budgets.runMaxTokens }));
  const runId = run.id;
  emit({ type: 'run', runId, status: 'running' });
  // The provider, the budgets and the close live in run-context, shared with the drop job. The raw
  // message stays on the server: code reads the values from it, and every model call goes through
  // the masker seeded here, so a value written back into the app always comes from this original text.
  const people = [...(context.people ?? []), ...namesFromLabelledText(message)];
  const runCtx = createRunContext({ ctx, run, now, emit, people });
  const { deps, progress } = runCtx;
  const close = (status: string, state?: PendingState, error?: string) =>
    runCtx.close(status, { ...(state ? { state: state as unknown as JsonValue } : {}), ...(error ? { error } : {}) });
  const finish = (answer: AnswerEnvelope, status = 'done', state?: PendingState, error?: string): Promise<DoWorkResult> =>
    runCtx.finish(answer, status, { ...(state ? { state: state as unknown as JsonValue } : {}), ...(error ? { error } : {}) });

  if (pending && CANCEL.test(message)) return finish(line('All right, I have left this as it is. Nothing was saved.'), 'cancelled');

  const engagements: EngagementOption[] = (await listEngagements(ctx)).map((e) => ({ id: e.id, slug: e.slug, companyName: e.companyName }));
  const instruction = pending ? pending.state.instruction : instructionOf(message);

  // The sources: files as given, and a paste kept as a file only if the run has to wait.
  const sourceIds = pending ? pending.state.attachmentIds : attachmentIds;
  const paste = !pending && message.trim() && attachmentIds.length === 0 ? message : null;
  const keepPaste = async (): Promise<string[]> => {
    if (!paste) return sourceIds;
    const s3Key = `ask/attachments/${ctx.userId}/${randomUUID()}/paste.txt`;
    await putObject(s3Key, paste, 'text/plain; charset=utf-8');
    const row = await createAskAttachment(ctx, { kind: 'paste', fileName: 'paste.txt', contentType: 'text/plain', sizeBytes: Buffer.byteLength(paste), s3Key, conversationId });
    return [row.id];
  };
  const askBack = async (text: string, state: Omit<PendingState, 'attachmentIds' | 'instruction'>) =>
    finish(line(text), 'waiting_reply', { attachmentIds: await keepPaste(), instruction, ...state });

  // Which client. A reply to a question names it, or confirms the one asked about.
  const replied = pending
    ? (companiesNamed(message, pending.state.options)[0] ?? (pending.state.mismatch && CONFIRM.test(message) ? engagements.find((e) => e.id === pending.state.mismatch!.engagementId) : undefined))
    : undefined;
  if (pending && !replied) return askBack('Please tell me which project this is for.', pending.state);
  const firstLock = replied
    ? ({ kind: 'locked', engagement: replied } as const)
    : lockEngagement({ message: instruction, pagePath: request.page?.path, engagements });
  if (firstLock.kind === 'choose') {
    const names = firstLock.options.map((o) => o.companyName);
    return askBack(`More than one project matches: ${names.join(' and ')}. Which one is this for?`, { options: firstLock.options, mismatch: null });
  }
  if (firstLock.kind === 'unknown' && firstLock.mentioned) {
    return finish(line(`I cannot find ${maskIdentityNumbers(firstLock.mentioned)} among your projects, so nothing was read.`));
  }

  // Read every source. A refused file is reported; the others still count.
  const rows: AskAttachmentRow[] = await getOwnAskAttachments(ctx, sourceIds);
  if (sourceIds.length > 0 && rows.length !== sourceIds.length) return finish(line('One of those files is not available. Please attach it again.'), 'failed');
  progress(rows.length > 0 || paste ? 'Reading…' : 'Checking…');
  const reads: SourceRead[] = [];
  const refusals: string[] = [];
  const readOne = async (attachment: AskAttachmentRow | null, read: () => Promise<ReadResult>) => {
    try {
      const raw = await read();
      // The person's own request is never a value: a line of a paste that asks to fill from a source
      // is dropped before placing, so it is neither filed nor listed as a line that could not be placed.
      const result = attachment && attachment.kind !== 'paste' ? raw : { ...raw, values: raw.values.filter((v) => !isRequestText(`${v.label}: ${v.value}`)) };
      reads.push({ result, attachment });
      if (attachment) await updateOwnAskAttachment(ctx, attachment.id, { status: 'read', docType: result.docType, sensitive: result.sensitive, runId });
      await appendAskRunStep(ctx, runId, { kind: result.usedModel ? 'model' : 'tool', name: 'read', label: 'Reading', output: { docType: result.docType, values: result.values.length } });
    } catch (error) {
      const known = error instanceof ReadRefused;
      if (!known) console.error('[ask-vcfo] read failed', maskIdentityNumbers(error instanceof Error ? (error.stack ?? error.message) : String(error)));
      const text = known ? error.message : 'This file could not be read. Please type the details in instead.';
      refusals.push(text);
      if (attachment) await updateOwnAskAttachment(ctx, attachment.id, { status: 'failed', error: text, runId });
    }
  };
  if (paste) await readOne(null, () => readPaste(paste, deps));
  for (const attachment of rows) {
    // Past the run's budget no file is read; the ones left are named in the answer.
    if (runCtx.overBudget()) {
      refusals.push(`${RUN_OVER_BUDGET_COPY} Not read: ${attachment.fileName}.`);
      continue;
    }
    const bytes = attachment.s3Key ? await getObjectBuffer(attachment.s3Key) : null;
    await readOne(attachment, async () => {
      if (!bytes) throw new ReadRefused('That file is no longer available. Please attach it again.');
      return attachment.kind === 'paste' ? readPaste(bytes.toString('utf8'), deps) : readFile({ fileName: attachment.fileName, data: bytes }, deps);
    });
  }
  if (reads.length === 0) return finish(line(refusals[0] ?? 'I found nothing to read.'), 'failed', undefined, 'read refused');
  if (reads.every((r) => r.result.values.length === 0)) {
    if (paste && !isDataMessage(paste)) {
      await close('done');
      return null;
    }
    return finish(line('I could not find any details to file in this. Nothing was saved.'));
  }

  // With no client yet, the document may name one. A document naming another client is a question.
  const docCompanies = [...new Set(reads.flatMap((r) => (r.result.company ? [r.result.company] : [])))];
  let locked = firstLock.kind === 'locked' ? firstLock.engagement : null;
  if (!locked) {
    const named = [...new Map(docCompanies.flatMap((name) => companiesNamed(name, engagements)).map((e) => [e.id, e])).values()];
    if (named.length === 1) locked = named[0]!;
    else {
      const text = named.length > 1 ? `More than one project matches: ${named.map((o) => o.companyName).join(' and ')}. Which one is this for?` : 'Which project is this for?';
      return askBack(text, { options: named.length > 1 ? named : engagements, mismatch: null });
    }
  }
  await lockAskRun(ctx, runId, locked.id);
  const row = await getEngagementById(ctx, locked.id);
  if (!row) return finish(line('That project is not available.'), 'failed');
  const state = checklistStateFromRow(row);
  const confirmed = Boolean(replied);
  const knownNames = [row.companyName, state['pre-1']?.responses?.proposedName1, state['pre-1']?.responses?.proposedName2, row.parentEntityName].filter((n): n is string => Boolean(n?.trim()));
  const stranger = confirmed ? null : docCompanies.find((name) => !documentMatches(name, knownNames));
  if (stranger) {
    return askBack(`This document names ${maskIdentityNumbers(stranger)}, not ${row.companyName}. Should I file it for ${row.companyName}? Say "Yes, file it for ${row.companyName}", or name the right project.`, {
      options: engagements,
      mismatch: { engagementId: row.id, company: stranger },
    });
  }

  const card = await prepareClientCard(ctx, runCtx, { row, state, reads, instruction, conversationId, now });
  const questions = [...new Set(refusals), ...card.questions];
  const askMore = questions.length > 0 ? ` ${[...new Set(questions)].slice(0, 5).join(' ')}` : '';
  const unplaced = card.unplaced.slice(0, UNPLACED_SHOWN);
  const unplacedNote = unplaced.length > 0 ? ` I could not place ${unplaced.length === 1 ? 'one line' : `${unplaced.length} lines`}; ${unplaced.length === 1 ? 'it is' : 'they are'} listed under the card.` : '';
  const withUnplaced = unplaced.length > 0 ? { unplaced } : {};
  if (card.kind === 'nothing') {
    const nothing = card.placed > 0 ? `Everything here is already saved for ${row.companyName}.` : `I found nothing to save for ${row.companyName}.`;
    return finish(line(`${nothing}${unplacedNote}${askMore}`, withUnplaced));
  }
  if (card.kind === 'unavailable') return finish(line('That project is not available.'), 'failed');
  const { count, held, managerRows, changesetId } = card;
  const heldNote = held > 0 ? ` ${held} ${held === 1 ? 'is' : 'are'} held, with the reason on the row.` : '';
  const managerNote = managerRows > 0
    ? ` ${managerRows} ${managerRows === 1 ? 'value needs' : 'values need'} your manager's approval as well; I have told them.`
    : '';
  return finish(
    line(`I prepared ${count} value${count === 1 ? '' : 's'} for ${row.companyName}. Nothing is saved until you accept.${heldNote}${managerNote}${unplacedNote}${askMore}`, { changesetId, ...withUnplaced }),
    'waiting_approval',
  );
}

/** `unplaced`: lines read as a label and a value that fit no field, masked, for the card's "I could not place this". */
export type PreparedCard =
  | { kind: 'card'; changesetId: string; count: number; held: number; /** Rows that wait for a manager the lead cannot stand in for; 0 for a manager or admin. */ managerRows: number; placed: number; questions: string[]; unplaced: string[] }
  | { kind: 'nothing'; placed: number; questions: string[]; unplaced: string[] }
  | { kind: 'unavailable'; questions: string[]; unplaced: string[] };

/**
 * One client's review card from what was read: find the place for each value, run the screen's rules,
 * store the changeset, and tell the managers when a row needs one. The chat's data router and the
 * drop's assembly share it, so a card is built the same way whichever path read the files.
 */
export async function prepareClientCard(
  ctx: AuthContext,
  runCtx: Pick<RunContext, 'runId' | 'provider' | 'progress'>,
  input: {
    row: NonNullable<Awaited<ReturnType<typeof getEngagementById>>>;
    state: ReturnType<typeof checklistStateFromRow>;
    reads: readonly SourceRead[];
    instruction: string;
    conversationId: string | null;
    now: Date;
    /** Drop only: file rows (labour, compliance, vault, checklist uploads) to put on the same card. */
    fileRows?: readonly ChangesetRowDraft[];
    /** Drop only: which read files may become a director's identity copy row. Defaults to all. */
    copyFor?: (attachmentId: string) => boolean;
    /** Drop only: the card's title from its rows, in place of "Details for <client>". */
    title?: (rows: ReadonlyArray<Pick<ChangesetRowDraft, 'action'>>) => string;
    /** Drop only: the client's open card to add the rows to; a new card is made when it is closed. */
    appendTo?: string | null;
  },
): Promise<PreparedCard> {
  const { row, state, reads, instruction, conversationId, now } = input;
  const { runId, provider, progress } = runCtx;
  // Find the place for each value: code first, then one small-model call for the rest.
  progress('Finding the right fields…');
  const { placed, questions: placeQuestions, unplaced, files, chooseCalls } = await placeValues(reads, { instruction, provider, model: askConfig().models.extract });
  if (chooseCalls > 0) await appendAskRunStep(ctx, runId, { kind: 'model', name: 'choose', output: { asked: chooseCalls, chosen: placed.length } });
  const questions = [...placeQuestions];

  progress('Checking the rules…');
  const copyFiles = input.copyFor ? files.filter((f) => input.copyFor!(f.attachmentId)) : files;
  // The GST step's fields, so REG-01 values no checklist step holds, and copies of values on finished
  // steps, can be rows too. Read as this person, so the scope rule is the GST page's.
  // A GST step that cannot be read leaves only its rows out; the checklist rows still come.
  const gstStep = await getSubjectInputs(ctx, { engagementId: row.id, kind: 'registration', key: GST_STEP_ID }).catch((error: unknown) => {
    console.warn('[ask-vcfo] GST step fields not read', error instanceof Error ? error.message : error);
    return null;
  });
  const registration = gstStep
    ? { key: GST_STEP_ID, client: Object.fromEntries(gstStep.client.map((f) => [f.key, f.value])), sbc: Object.fromEntries(gstStep.sbc.map((f) => [f.key, f.value])) }
    : undefined;
  const gst = GST_RUN.test(instruction);
  const plan = planRows({ role: ctx.role, engagementId: row.id, companyName: row.companyName, engagement: row, state, placed, files: copyFiles, instruction, registration, gst });
  questions.push(...plan.questions);
  if (input.fileRows?.length) plan.draft.rows.push(...input.fileRows);
  if (input.title) plan.draft.title = input.title(plan.draft.rows);

  if (plan.draft.rows.length === 0) return { kind: 'nothing', placed: placed.length, questions, unplaced };
  const appended = input.appendTo ? await appendAskChangesetRows(ctx, input.appendTo, plan.draft.rows, now, { title: input.title }) : false;
  const contentHash = changesetHash(plan.draft.rows.map((r) => ({ action: r.action, target: r.target, newValue: r.newValue })));
  const changesetId = appended
    ? input.appendTo!
    : await createAskChangeset(ctx, {
        draft: plan.draft,
        contentHash,
        conversationId,
        runId,
        expiresAt: new Date(now.getTime() + CARD_DAYS * 86_400_000),
      });
  if (!changesetId) return { kind: 'unavailable', questions, unplaced };
  await appendAskRunStep(ctx, runId, { kind: 'approval', name: 'changeset', status: 'waiting', changesetId, output: { rows: plan.draft.rows.length } });

  const managerRows = plan.draft.rows.filter((r) => r.target.needsManager === true);
  const waitsForManager = managerRows.length > 0 && ctx.role !== 'manager' && ctx.role !== 'admin' && ctx.role !== 'super_admin';
  if (waitsForManager) {
    const managers = await listManagerIdsForEngagement(row.id);
    await createNotificationsForUsers(
      managers.map((userId) => ({
        userId,
        kind: 'checklist.review' as const,
        title: `${row.companyName}: values to approve`,
        body: `${ctx.name} prepared ${managerRows.length} value${managerRows.length === 1 ? '' : 's'} for you to approve.`,
        engagementId: row.id,
        companyName: row.companyName,
        href: `/app/manager/ask?changeset=${changesetId}`,
      })),
    ).catch((error) => console.warn('[ask-vcfo] manager notice failed', error));
  }
  return {
    kind: 'card',
    changesetId,
    count: plan.draft.rows.length,
    held: plan.draft.rows.filter((r) => r.heldReason).length,
    managerRows: waitsForManager ? managerRows.length : 0,
    placed: placed.length,
    questions,
    unplaced,
  };
}
