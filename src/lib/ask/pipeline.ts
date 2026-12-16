import 'server-only';

import { z } from 'zod';
import type { AuthContext } from '@/auth/guards';
import {
  ANSWER_DEPTHS,
  ASK_SHELLS,
  type AnswerEnvelope,
  type AnswerLink,
  type AskShell,
  type ProjectSnapshot,
  type Visual,
} from '@/data/ask/schema';
import {
  createAskConversation,
  getAskConversationWithMessages,
} from '@/db/repositories/ask-conversations';
import { appendAskMessage } from '@/db/repositories/ask-messages';
import { findRecentAskDropRun } from '@/db/repositories/ask-runs';
import { findSavedAnswer, saveAnswer, type SavedAnswerKey } from '@/db/repositories/ask-saved-answers';
import { systemRecordAskUsage, systemTodayTokenTotal } from '@/db/repositories/ask-usage';
import { firmDisplayName } from '@/lib/shell/brand';
import { assertAskRole, AskForbiddenError, shellAllowedForRole } from '@/lib/ask/access';
import { capabilityAnswer, isCapabilityQuestion, staffCapabilityText } from '@/lib/ask/capabilities';
import { askBudgets, askConfig, askFeatures, askFlags } from '@/lib/ask/config';
import { contextAnswer } from '@/lib/ask/context-answer';
import { sanitizeLinks, type DestinationScope } from '@/lib/ask/destinations';
import { gateActiveCatalog } from '@/lib/checklist/checklist-step-gate';
import { generateAnswer, SNAPSHOT_SOURCE_ID } from '@/lib/ask/generate';
import { currentKnowledgeVersion } from '@/lib/ask/knowledge-version';
import { expectsData, runGuard, type GuardResult } from '@/lib/ask/guard';
import { localMatch, metricByName } from '@/lib/ask/local-match';
import { metricsForRole } from '@/lib/ask/metrics/match';
import { askClientDataEnabled, CLIENT_DATA_OFF_NOTE, knownPeopleFromState } from '@/lib/ask/client-data';
import { createAskMasker, maskIdentityNumbers, type KnownPerson } from '@/lib/ask/mask';
import { maskingProvider } from '@/lib/ask/masked-provider';
import type { AskPath } from '@/lib/ask/paths';
import { addLlmUsage, getAskProvider, NO_LLM_USAGE } from '@/lib/ask/provider';
import { meterProvider, type MeteredProvider } from '@/lib/ask/provider/meter';
import { isStandingQuestion, questionKey } from '@/lib/ask/question-key';
import { checkAskRateLimit } from '@/lib/ask/rate-limit';
import {
  greetingAnswer,
  limitAnswer,
  offTopicAnswer,
  REFUSAL_COPY,
  uncertainAnswer,
  unavailableAnswer,
} from '@/lib/ask/refusals';
import { retrieveSources } from '@/lib/ask/retrieve';
import { maySaveAnswer } from '@/lib/ask/saved-answer';
import { loadProjectSnapshot } from '@/lib/ask/snapshot';
import { getSuggestion, resolveSuggestion, staffToolCard } from '@/lib/ask/suggestions';
import { shortlistTopics } from '@/lib/ask/topic-match';
import { CLIENT_TOOLS, type ClientToolContext } from '@/lib/ask/tools/client';
import { chatScope } from '@/lib/auth';
import { loadStaffData } from '@/lib/ask/tools/staff-data';
import { STAFF_TOOLS, type StaffData } from '@/lib/ask/tools/staff';
import { STAFF_AREA_TOOLS } from '@/lib/ask/tools/staff-areas';
import { MY_DAY_TOOLS } from '@/lib/ask/tools/my-day';
import { connectorTool, connectorTools } from '@/lib/ask/tools/connectors';
import {
  applicabilityFromSnapshot,
  getTopic,
  isReviewed,
  resolveTopicForViewer,
  topicToAnswer,
} from '@/lib/ask/topics';
import { validateAnswer, withoutVisual } from '@/lib/ask/validate';
import { isPickHandOver, pickAndPrepare } from '@/lib/ask/do/pick-action';
import { asksToSeeValuesFirst, cardIsFresh, isFillRequest, modeFromText, scopeFromText } from '@/lib/ask/fill/intent';
import { startFetchThenFill, type FetchThenFillStart } from '@/lib/ask/fill/after-fetch';
import { gstIntent } from '@/lib/ask/gst/intent';
import { gstWorkAnswer, type GstWorkAnswer } from '@/lib/ask/gst/answer';
import { evidenceIntent } from '@/lib/ask/evidence/intent';
import { evidenceWorkAnswer } from '@/lib/ask/evidence/answer';
import { FillRefused, fillStartedLine, startFill } from '@/lib/ask/fill/run';
import { findOpenFillCardDetails } from '@/db/repositories/ask-changesets';
import { listEngagements } from '@/db/repositories/engagements';
import { companiesNamed } from '@/lib/ask/data-router/lock';
import { dropContextLine, dropProgressAnswer, isDropProgressQuestion } from '@/lib/ask/drop/progress';
import { memoryCommandAnswer, recallLikedExamples, recallMemories, rememberAnswer } from '@/lib/ask/memory/chat';
import { withExamples } from '@/lib/ask/memory/examples';
import { memoryCommandFrom, teachingFrom } from '@/lib/ask/memory/memory';
import { queueConversationSummary, summaryDue } from '@/lib/ask/memory/summary';
import { handleDoWork, isDataMessage, pageContext, pendingDoRun, STORED_USER_TEXT_MAX, type DoEvent } from '@/lib/ask/do/entry';
import { runInlineAgent } from '@/lib/ask/agent/inline';
import { startAgentRun } from '@/lib/ask/agent/run';
import { isOpenMultiStep } from '@/lib/ask/agent/route';
import type { AnswerBlock } from '@/data/ask/blocks';
import { myDayBase } from '@/lib/my-day/gather';
import type { ToolResultRecord } from '@/lib/ask/templates/define';
import { blocksFromToolResult, wideToolResult } from '@/lib/ask/templates/from-tools';
import { hydrateBlocks } from '@/lib/ask/templates/hydrate';
import { answerLocalTemplate, matchLocalTemplate } from '@/lib/ask/templates/local';
import { connectHintFrom, withConnectHint } from '@/lib/connections/connect-hint';
import { fetchDiagramEnabled, fetchTrailFrom } from '@/lib/ask/fetch-trail';

/**
 * Ask VCFO request pipeline (§2, §6). Cheapest path first:
 *   suggestion → deterministic · context → reviewed content · free text →
 *   saved answer → kill switch and budget → router → (refusal | reviewed topic | retrieval +
 *   tools + generation). Every answer is persisted with its path and usage; the
 *   model never sees data outside the caller's scope because every tool reads
 *   through scoped repositories.
 *
 * Every model call goes through one masker per turn (`maskingProvider`): emails, phones, bank
 * accounts, pincodes in addresses, identity numbers and the engagement's known people become
 * placeholders on the way out and are restored in the answer (docs/specs/ask-vcfo/PRIVACY.md).
 * `ASK_CLIENT_DATA_ENABLED=false` keeps engagement data out of prompts altogether.
 */

/** Long pastes are for the data router, which clients do not have yet. */
const CLIENT_MESSAGE_MAX = 2000;

export const chatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  shell: z.enum(ASK_SHELLS),
  engagementId: z.string().trim().min(1).optional(),
  message: z.string().trim().min(1).max(20_000).optional(),
  /** Files already uploaded to `/api/ask/attachments`. */
  attachmentIds: z.array(z.string().uuid()).max(5).optional(),
  /** Where the person is, for "this client". The page's own engagement is still checked by scope. */
  page: z.object({ path: z.string().max(300), engagementId: z.string().max(80).optional() }).optional(),
  suggestionId: z.string().trim().min(1).max(80).optional(),
  context: z
    .object({
      kind: z.enum(['step', 'field', 'compliance', 'document']),
      ref: z.string().trim().min(1).max(120),
      label: z.string().trim().min(1).max(200),
    })
    .optional(),
  depth: z.enum(ANSWER_DEPTHS).optional(),
  language: z.string().trim().min(2).max(35).optional(),
  /** The person's "Fill into app" mode chip, used when this message starts a fill. */
  fillMode: z.enum(['manual', 'auto']).optional(),
  fillChip: z.enum(['manual', 'auto']).optional(),
}).refine((body) => body.shell !== 'client' || (body.message?.length ?? 0) <= CLIENT_MESSAGE_MAX, { path: ['message'] });
export type ChatRequest = z.infer<typeof chatRequestSchema>;

const STATUS_LABELS = {
  project: 'Checking your project…',
  sources: 'Finding sources…',
  writing: 'Writing…',
} as const;

export type AskEvent =
  | { type: 'status'; label: (typeof STATUS_LABELS)[keyof typeof STATUS_LABELS] }
  | DoEvent
  | { type: 'answer'; conversationId: string; messageId: string; answer: AnswerEnvelope }
  | { type: 'error'; code: 'rate_limited' | 'unavailable' | 'forbidden'; message: string };

type Emit = (event: AskEvent) => void;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Client persona: client role, or super admin previewing one engagement. */
function personaFor(shell: AskShell): 'client' | 'staff' {
  return shell === 'client' ? 'client' : 'staff';
}

function ensureAskLead(answer: AnswerEnvelope, shell: AskShell): AnswerEnvelope {
  if (shell !== 'client' || answer.actions.includes('askLead')) return answer;
  return { ...answer, actions: [...answer.actions, 'askLead'] };
}

/** "I'm not certain" with a source under it reads as a contradiction, so an uncertain line cites nothing. */
const UNCERTAIN_LINE = /\b(?:not (?:certain|sure)|(?:don't|do not|doesn't|does not) cover|no source covers|can't find|cannot find)\b/i;

function withoutUncertainCitations(answer: AnswerEnvelope): AnswerEnvelope {
  return UNCERTAIN_LINE.test(answer.line) && answer.citations.length > 0 ? { ...answer, citations: [] } : answer;
}

/** Follow-up chips only for topics written for this reader: a lead does not need "What is SPICe+ Part A?". */
function relatedForShell(answer: AnswerEnvelope, shell: AskShell): AnswerEnvelope {
  if (!answer.related || answer.related.length === 0) return answer;
  const audience = personaFor(shell);
  const related = answer.related.filter((slug) => {
    const topic = getTopic(slug);
    return topic && (topic.audience === 'both' || topic.audience === audience);
  });
  return related.length === answer.related.length ? answer : { ...answer, related: related.length > 0 ? related : undefined };
}

/** A short question about the chat itself; a long one that only contains the words is a real question. */
const CAPABILITY_MAX_WORDS = 14;

/** Client answers never offer staff actions, staff answers never client ones. */
function actionsForShell(answer: AnswerEnvelope, shell: AskShell, preview: boolean): AnswerEnvelope {
  const clientOnly = new Set(['save', 'askLead', 'openStep']);
  const staffOnly = new Set(['openProject', 'draftReminder']);
  const actions = answer.actions.filter((a) =>
    shell === 'client' ? !staffOnly.has(a) && !(preview && (a === 'save' || a === 'askLead')) : !clientOnly.has(a),
  );
  return { ...answer, actions: [...new Set(actions)] };
}

export async function runAskChat(ctx: AuthContext, request: ChatRequest, emit: Emit): Promise<void> {
  assertAskRole(ctx);
  const { shell } = request;
  if (!shellAllowedForRole(ctx.role, shell)) throw new AskForbiddenError('Shell not allowed');
  const preview = shell === 'client' && ctx.role === 'super_admin';
  const config = askConfig();
  const now = new Date();

  // ---- Project snapshot (client persona) ----
  let snapshot: ProjectSnapshot | null = null;
  let clientTools: ClientToolContext | null = null;
  let engagementId: string | null = null;
  let people: KnownPerson[] = [];
  if (shell === 'client') {
    if (!request.engagementId) {
      emit({ type: 'error', code: 'forbidden', message: 'Choose a project first.' });
      return;
    }
    emit({ type: 'status', label: STATUS_LABELS.project });
    const loaded = await loadProjectSnapshot(ctx, request.engagementId, now);
    if (!loaded) {
      emit({ type: 'error', code: 'forbidden', message: 'That project is not available.' });
      return;
    }
    snapshot = loaded.snapshot;
    engagementId = loaded.engagementDbId;
    clientTools = { snapshot, state: loaded.state, filings: loaded.filings, now };
    people = knownPeopleFromState(loaded.state, ctx.role === 'client' && ctx.name?.trim() ? [{ name: ctx.name, kind: 'CLIENT' }] : []);
  }
  const clientData = askClientDataEnabled();
  // Staff on a project page: that project's line for the router and its people for the masker.
  let onScreenRead: ReturnType<typeof pageContext> | null = null;
  const onScreen = () => (onScreenRead ??= shell === 'client' ? Promise.resolve(null) : pageContext(ctx, request.page));

  // ---- Conversation (owner-only; a mismatched id starts a new one) ----
  let conversationId: string | null = null;
  let history: Array<{ sender: 'user' | 'assistant'; text: string }> = [];
  let summary: string | null = null;
  if (request.conversationId) {
    const existing = await getAskConversationWithMessages(ctx, request.conversationId);
    if (
      existing &&
      existing.conversation.shell === shell &&
      (existing.conversation.engagementId ?? null) === engagementId
    ) {
      conversationId = existing.conversation.id;
      history = existing.messages.map((m) => ({ sender: m.sender as 'user' | 'assistant', text: m.text }));
      summary = existing.conversation.summary;
    }
  }
  if (!conversationId) {
    const created = await createAskConversation(ctx, { shell, engagementId: engagementId ?? request.engagementId });
    if (!created) {
      emit({ type: 'error', code: 'forbidden', message: 'That project is not available.' });
      return;
    }
    conversationId = created.id;
  }

  const suggestion = request.suggestionId ? getSuggestion(request.suggestionId) : null;
  const typed = request.message ? maskIdentityNumbers(request.message) : undefined;
  const attachmentIds = request.attachmentIds ?? [];
  const userText =
    typed?.slice(0, STORED_USER_TEXT_MAX) ??
    suggestion?.label ??
    (attachmentIds.length > 0 ? `Attached ${attachmentIds.length} file${attachmentIds.length === 1 ? '' : 's'}` : null) ??
    (request.context ? `What's this: ${request.context.label}?` : null);
  if (!userText) {
    emit({ type: 'error', code: 'unavailable', message: 'Ask a question or pick a suggestion.' });
    return;
  }
  await appendAskMessage(ctx, conversationId, { sender: 'user', text: userText });

  let staffData: StaffData | null = null;
  // Staff read firm-wide in chat (chatScope, loop/DECISIONS.md #8); a client never reaches this read.
  const loadStaff = async () => (staffData ??= await loadStaffData(chatScope(ctx), now));

  const linkScope = async (links: readonly AnswerLink[]): Promise<DestinationScope> => {
    if (shell === 'client') {
      const gates = gateActiveCatalog(clientTools?.state ?? {}, 'client');
      const locked = new Set(Object.entries(gates).filter(([, g]) => g.kind === 'locked').map(([id]) => id));
      return { shell, lockedStepIds: locked };
    }
    // A list link names no project, so a plain metric answer skips this read.
    if (!links.some((link) => 'engagementId' in link.dest)) return { shell };
    const data = await loadStaff();
    return {
      shell,
      engagementKeys: new Set(data.engagements.flatMap((e) => [e.engagement.slug || e.engagement.id, e.engagement.id])),
    };
  };

  let metered: MeteredProvider | null = null;

  const finish = async (
    answer: AnswerEnvelope,
    extra: {
      path: AskPath | null;
      guard?: GuardResult | null;
      retrievedChunkIds?: string[];
      toolCalls?: Array<{ name: string; args: unknown }>;
      memoryIds?: string[];
      startedAt?: number;
      /** This turn's read tool calls and what they returned, for the fetch diagram (staff only). */
      fetchRecords?: ReadonlyArray<{ name: string; input?: unknown; result: unknown }>;
    },
  ) => {
    let final = relatedForShell(withoutUncertainCitations(actionsForShell(answer, shell, preview)), shell);
    // The fetch diagram is drawn by code from the turn's own reads; a model never sets it.
    const trail = shell !== 'client' && extra.fetchRecords && fetchDiagramEnabled(process.env) ? fetchTrailFrom(extra.fetchRecords) : null;
    if (trail) final = { ...final, fetches: trail };
    // Every link, templated or model-written, is scope-checked here (§7.7).
    if (final.links && final.links.length > 0) {
      const links = sanitizeLinks(final.links, await linkScope(final.links));
      final = links.length > 0 ? { ...final, links } : { ...final, links: undefined };
    }
    const spend = metered?.spend() ?? [];
    const usage = spend.reduce((sum, s) => addLlmUsage(sum, s.usage), NO_LLM_USAGE);
    const model = metered?.lastModel() ?? null;
    const row = await appendAskMessage(ctx, conversationId!, {
      sender: 'assistant',
      text: final.line,
      answer: final,
      origin: final.origin,
      guard: extra.guard ?? null,
      retrievedChunkIds: (extra.retrievedChunkIds ?? []).filter((id) => UUID_RE.test(id)),
      toolCalls: extra.toolCalls ?? [],
      memoryIds: extra.memoryIds ?? [],
      model,
      inputTokens: model ? usage.inputTokens : null,
      outputTokens: model ? usage.outputTokens : null,
      cacheReadTokens: model ? usage.cacheReadTokens : null,
      cacheWriteTokens: model ? usage.cacheWriteTokens : null,
      path: extra.path,
      latencyMs: extra.startedAt ? Date.now() - extra.startedAt : null,
    });
    if (extra.path && spend.length > 0) {
      // The roll-up never holds up an answer the person has already paid for.
      await systemRecordAskUsage(extra.path, spend, now).catch((error) => console.error('[ask-vcfo] usage not recorded', error));
    }
    emit({ type: 'answer', conversationId: conversationId!, messageId: row?.id ?? '', answer: final });
    return { messageId: row?.id ?? null, answer: final };
  };

  const flags = askFlags();
  // The data router's own way in: a file, a labelled paste, or the answer to its last question.
  // The raw message goes there because code reads the values from it; it is stored only in masked
  // form, and every model call inside the Do path goes through the same masker as the answer path,
  // so what is written back into the app comes from this original, never from model output alone.
  const pending = shell === 'client' ? null : await pendingDoRun(ctx, conversationId, request.message, now);
  const doWork = async (extra: { guard?: GuardResult; startedAt?: number } = {}) => {
    const page = await onScreen();
    const result = await handleDoWork(ctx, request, request.message ?? '', emit, { conversationId, now, pending, people: [...people, ...(page?.people ?? [])] });
    if (!result) return false;
    metered = result.metered ?? metered;
    await finish(result.answer, { path: 'fixed_workflow', ...extra });
    return true;
  };

  // "Remember that ...", "always ...", "never ...": the person is teaching the chat. Code reads it,
  // so it costs no model call. A personal preference applies at once; a rule for a project or the
  // firm goes to the firm admins to review. The raw message is checked, so an identity number is
  // refused and not saved in a masked form.
  const teaching = request.message && !suggestion && attachmentIds.length === 0 ? teachingFrom(request.message) : null;
  if (teaching) {
    const projectId = engagementId ?? (await onScreen())?.engagementId ?? null;
    await finish(await rememberAnswer(ctx, teaching, projectId), { path: 'memory_local' });
    return;
  }
  const memoryCommand = request.message && !suggestion && attachmentIds.length === 0 ? memoryCommandFrom(request.message) : null;
  if (memoryCommand) {
    await finish(await memoryCommandAnswer(ctx, memoryCommand), { path: 'memory_local' });
    return;
  }

  // "Register Kestrel for GST": the GST application's readiness from the tool, then the SharePoint
  // papers, the client, or the portal (src/lib/ask/gst). Code only, no model call. Staff only; ahead
  // of the fill branch so "fill Kestrel on the GST portal" opens the portal flow, not a card fill.
  const gst =
    shell !== 'client' && ctx.role !== 'client' && typed && !request.context && attachmentIds.length === 0 && !pending && !flags.killedPaths.has('fixed_workflow')
      ? gstIntent(typed)
      : null;
  if (gst) {
    let out: GstWorkAnswer;
    try {
      out = await gstWorkAnswer(ctx, gst, { conversationId, pagePath: request.page?.path });
    } catch (error) {
      console.error('[ask-vcfo] GST registration answer failed', error);
      out = { line: 'I could not check the GST registration just now. Nothing was changed.' };
    }
    await finish(
      {
        line: out.line,
        citations: [],
        actions: [],
        origin: 'work',
        depth: 'normal',
        ...(out.gst ? { gst: out.gst } : {}),
        ...(out.runId ? { runId: out.runId } : {}),
        ...(out.target
          ? { links: [{ dest: { to: 'projectStep' as const, engagementId: out.target.engagementId, stepId: out.target.stepId }, label: 'Open GST registration' }] }
          : {}),
      },
      { path: 'fixed_workflow' },
    );
    return;
  }

  // "For WebPT India, fill the compliance filings from June to November 2026 from the Statutory
  // Payments & Filings folder": the onboarding evidence crawl for that client and those months, then
  // a review card of the filings it matched (src/lib/ask/evidence). Code only, staff only. Ahead of
  // the fill shortcut and the data router, which read such a request as a paste and listed the
  // request itself as a value it could not place (production, 13 Dec 2026).
  const evidence =
    shell !== 'client' && ctx.role !== 'client' && typed && !request.context && attachmentIds.length === 0 && !pending && !flags.killedPaths.has('fixed_workflow')
      ? evidenceIntent(typed, now)
      : null;
  if (evidence) {
    const answer = await evidenceWorkAnswer(ctx, { message: typed!, range: evidence, conversationId, pagePath: request.page?.path, now }).catch((error) => {
      console.error('[ask-vcfo] evidence answer failed', error);
      return { line: 'I could not read the evidence folder just now. Nothing was read or filed.', citations: [], actions: [], origin: 'work', depth: 'normal' } as AnswerEnvelope;
    });
    await finish(answer, { path: 'fixed_workflow' });
    return;
  }

  // "Fill it into the app": the newest open card in this conversation goes into the steps, page by
  // page (Manual) or in the background (Auto). Staff only; the card's own rules decide what is saved.
  // "Fill Bonterra into the app" with files attached reads those files in the same fetch as the
  // client's SharePoint folder and documents in the app (PLAN M4); with no client named, the files
  // take the paste-and-file path below as before.
  if (shell !== 'client' && ctx.role !== 'client' && typed && !request.context && attachmentIds.length > 0 && !pending && !flags.killedPaths.has('fixed_workflow') && isFillRequest(typed)) {
    const typedMode = modeFromText(typed);
    const mode = typedMode ?? request.fillMode ?? 'manual';
    const chip = typedMode ?? request.fillChip ?? mode;
    const fetched = await startFetchThenFill(ctx, { message: typed, conversationId, pagePath: request.page?.path, mode, chip, scope: scopeFromText(typed), attachmentIds }).catch((error) => {
      console.error('[ask-vcfo] fetch with files before fill failed', error);
      return null;
    });
    if (fetched?.runId) {
      await finish({ line: fetched.line, citations: [], actions: [], origin: 'work', depth: 'normal', runId: fetched.runId }, { path: 'fixed_workflow' });
      return;
    }
  }
  // With the agent loop on, a fill request whose client cannot be found, or that finds no card and
  // nothing to fetch, leaves this block (`break fillShortcut`) and goes on to the agent below instead
  // of ending on a dead-end line (ask-general SPEC, Changes 1).
  const agentFallback = flags.agentLoop && clientData;
  fillShortcut: if (
    shell !== 'client' &&
    ctx.role !== 'client' &&
    typed &&
    !request.context &&
    attachmentIds.length === 0 &&
    !pending &&
    !flags.killedPaths.has('fixed_workflow') &&
    isFillRequest(typed)
  ) {
    const typedMode = modeFromText(typed);
    // Every fill runs in the browser, typed in front of the person (owner, 4 Dec 2026): the server
    // run is always Manual, and "Fill all" (or a typed "automatically") is the chip's word, which
    // the player follows by saving each page itself. No background fill starts from chat any more.
    const mode = 'manual' as const;
    const chip = typedMode ?? request.fillChip ?? mode;
    // "name application", "phase 2", "step 3": only those steps run; the card keeps the rest.
    const scope = scopeFromText(typed);
    const work = (line: string, fill?: { runId: string; mode: 'manual' | 'auto'; chip?: 'manual' | 'auto' }, dropRunId?: string): AnswerEnvelope => ({
      line,
      citations: [],
      actions: [],
      origin: 'work',
      depth: 'normal',
      // `fill` only, not `runId`: an answer's bare runId is read as a background drop to poll.
      ...(fill ? { fill } : {}),
      ...(dropRunId ? { runId: dropRunId } : {}),
    });
    // Every fill reads every source first (the fill-everything build): the client's SharePoint
    // folder with its sub-folders, the documents in the app and the person's attached files. Only a
    // recent card in this chat for the same client is filled as it is, because it already holds
    // that read (`cardIsFresh`).
    const card = await findOpenFillCardDetails(ctx, conversationId, now);
    const named = card ? companiesNamed(typed, (await listEngagements(ctx)).map((e) => ({ id: e.id, slug: e.slug ?? null, companyName: e.companyName }))).map((e) => e.id) : [];
    const cardId = card && cardIsFresh(card, { now, namedEngagementIds: named }) ? card.id : null;
    if (!cardId) {
      // No card yet, or an old one: the client's folder is read first and the drop starts the fill
      // on its card when it is ready (src/lib/ask/fill/after-fetch.ts).
      const fetched = await startFetchThenFill(ctx, { message: typed, conversationId, pagePath: request.page?.path, mode, chip, scope, implied: true, agentFallback }).catch((error) => {
        console.error('[ask-vcfo] fetch before fill failed', error);
        return { line: 'I could not start the fetch. Nothing was read or filled.' } as FetchThenFillStart;
      });
      if (fetched?.handOver || (agentFallback && !fetched && !card)) break fillShortcut;
      if (fetched?.runId || (fetched && !card)) {
        await finish(work(fetched.line, undefined, fetched.runId), { path: 'fixed_workflow' });
        return;
      }
      if (!card) {
        await finish(work('There is no open card in this chat to fill. Open the client\'s project or name the client, or paste the details first, then ask me to fill it.'), { path: 'fixed_workflow' });
        return;
      }
    }
    const fillCardId = cardId ?? card!.id;
    // "Show me the values card first": the card is shown here and nothing is filled until the person
    // presses Fill now on it. The answer carries the card, so it is visible even when the read that
    // made it never posted its own message.
    if (asksToSeeValuesFirst(typed)) {
      await finish(
        { ...work('Here is the card with the values I found. Nothing is filled yet: check the values, then press Fill now on the card.'), changesetId: fillCardId },
        { path: 'fixed_workflow' },
      );
      return;
    }
    try {
      const started = await startFill(ctx, { changesetId: fillCardId, mode, chip, conversationId, scope, everything: true });
      // The chip goes with the answer, so the browser runs "Fill all" when the message asked for Auto,
      // whatever the composer's switch says.
      await finish(work(fillStartedLine(started, scope), { runId: started.runId, mode: started.mode, ...(started.chip ? { chip: started.chip } : {}) }), { path: 'fixed_workflow' });
    } catch (error) {
      if (!(error instanceof FillRefused)) console.error('[ask-vcfo] fill from chat failed', error);
      await finish(work(error instanceof FillRefused ? error.message : 'I could not start the fill. Nothing was saved.'), { path: 'fixed_workflow' });
    }
    return;
  }
  if (shell !== 'client' && (attachmentIds.length > 0 || pending || (request.message && isDataMessage(request.message)))) {
    if (await doWork()) return;
  }

  const stopIfKilled = async (path: AskPath, extra: { guard?: GuardResult; startedAt?: number } = {}): Promise<boolean> => {
    if (!flags.killedPaths.has(path)) return false;
    await finish(limitAnswer(shell, 'pathStopped'), { path, ...extra });
    return true;
  };

  // The drop (an upload or a SharePoint fetch) this conversation started, read once and only when
  // needed. Drops are staff work, so the client shell never looks; the repository scopes the read to
  // the run's own person.
  let recentDropRead: ReturnType<typeof findRecentAskDropRun> | null = null;
  const recentDrop = () =>
    (recentDropRead ??= shell === 'client'
      ? Promise.resolve(null)
      : findRecentAskDropRun(ctx, conversationId!, now).catch((error) => {
          console.warn('[ask-vcfo] recent drop lookup failed', error);
          return null;
        }));

  // ---- 0. "Show me the progress" while a drop works: answered from the run, no model ----
  if (typed && !request.context && isDropProgressQuestion(typed)) {
    const run = await recentDrop();
    if (run) {
      if (await stopIfKilled('fixed_workflow')) return;
      await finish(dropProgressAnswer(run, { role: ctx.role }), { path: 'fixed_workflow' });
      return;
    }
  }

  // ---- 1. Suggestion click: deterministic, no model (T1) ----
  if (request.suggestionId && !request.message) {
    if (await stopIfKilled('suggestion')) return;
    const answer = await resolveSuggestion(request.suggestionId, {
      shell,
      snapshot,
      depth: request.depth,
      loadStaff,
      clientState: clientTools?.state,
    });
    await finish(answer ?? unavailableAnswer(shell), { path: 'suggestion' });
    return;
  }

  // ---- 2. "What's this?" on reviewed content (F1) ----
  if (request.context && !request.message) {
    if (await stopIfKilled('context')) return;
    if (request.context.kind === 'document' && !(shell === 'client' && askFeatures().C2)) {
      await finish(unavailableAnswer(shell), { path: 'context' });
      return;
    }
    const answer = contextAnswer(request.context, { snapshot, clientTools, features: askFeatures() });
    if (answer) {
      await finish(answer, { path: 'context' });
      return;
    }
  }

  // ---- 3. Free text the code can answer alone: no model, so no budget or rate limit applies ----
  const metricRole = shell === 'client' ? 'client' : ctx.role;
  const metricEnv = { ctx, shell, engagementId, now };
  const topicContext = { depth: request.depth, snapshot };
  if (typed && typed.split(/\s+/).length <= CAPABILITY_MAX_WORDS && isCapabilityQuestion(typed)) {
    if (await stopIfKilled('greeting_local')) return;
    await finish(await capabilityAnswer(ctx.role, shell), { path: 'greeting_local' });
    return;
  }
  // ---- 3a. A list question that is one read tool: code calls it and a template draws the rows ----
  // It runs before the metric match, so a list a metric also counts ("waiting on the client") gets
  // its rows drawn as a block.
  // No model call, so no budget or rate limit applies. Staff only; every tool reads through the
  // caller's scoped repositories, exactly as it does when the model calls it.
  const blockLinkBase = shell === 'client' ? undefined : myDayBase(ctx.role);
  const runStaffTool = async (name: string, input: Record<string, unknown>): Promise<unknown> => {
    const data = await loadStaff();
    const firm = STAFF_TOOLS[name];
    if (firm) return wideToolResult(name, data, input) ?? firm.run(data, input);
    const area = STAFF_AREA_TOOLS[name] ?? MY_DAY_TOOLS[name] ?? connectorTool(name);
    return area ? area.run({ ctx: chatScope(ctx), data }, input) : null;
  };
  const listQuestion = shell !== 'client' && ctx.role !== 'client' && typed && !request.context && attachmentIds.length === 0 ? matchLocalTemplate(typed) : null;
  if (listQuestion) {
    if (await stopIfKilled('template_local')) return;
    const fetchRecords: Array<{ name: string; input: Record<string, unknown>; result: unknown }> = [];
    const answer = await answerLocalTemplate(
      listQuestion,
      async (name, input) => {
        const result = await runStaffTool(name, input);
        fetchRecords.push({ name, input, result });
        return result;
      },
      { shell, linkBase: blockLinkBase },
    );
    if (answer) {
      await finish(answer, { path: 'template_local', toolCalls: [{ name: listQuestion.tool, args: listQuestion.input }], fetchRecords });
      return;
    }
  }

  if (typed) {
    const local = await localMatch(typed, { env: metricEnv, role: metricRole, ...topicContext });
    if (local) {
      if (await stopIfKilled(local.path)) return;
      await finish(local.answer, { path: local.path });
      return;
    }
  }

  const applicability = applicabilityFromSnapshot(snapshot);
  const audience = personaFor(shell);

  // What the chat was taught. Project notes are engagement data, so client data off leaves them out.
  const memoryProject = clientData ? (engagementId ?? (await onScreen())?.engagementId ?? null) : null;
  const memory = await recallMemories(ctx, memoryProject);

  // ---- 4. A standing question asked before, in the same words, on the same knowledge ----
  // An answer shaped by a person's own notes or a project's is not shared, so it skips this path.
  let savedKey: SavedAnswerKey | null = null;
  if (typed && !request.context && history.length === 0 && !memory.turn && isStandingQuestion(typed) && !flags.killedPaths.has('saved_answer')) {
    try {
      // A client's answer can depend on the company's form, so each kind of company has its own.
      const kind = applicability ? `${applicability.legalForm}:${applicability.residency}|` : '';
      savedKey = {
        questionKey: `${kind}${questionKey(typed)}`,
        audience,
        language: request.language ?? 'en',
        depth: request.depth ?? 'normal',
        // A newly approved firm rule changes the mark, so an answer saved before it is not reused.
        knowledgeVersion: `${await currentKnowledgeVersion(now)}${memory.firmVersion ? `+m${memory.firmVersion}` : ''}`,
      };
      const saved = await findSavedAnswer(ctx, savedKey);
      if (saved) {
        await finish(saved, { path: 'saved_answer' });
        return;
      }
    } catch (error) {
      console.warn('[ask-vcfo] saved answer lookup failed; answering in full', error);
    }
  }

  // ---- 5. Free text: budget → router → metric, topic or generation ----
  const budgets = askBudgets();
  if ((await systemTodayTokenTotal(now)) >= budgets.dailyTokens) {
    await finish(limitAnswer(shell, 'budgetReached'), { path: null });
    return;
  }
  const message = typed ?? `What is ${request.context?.label ?? 'this'}?`;
  const limit = await checkAskRateLimit(ctx, config.rateLimit, now);
  if (!limit.ok) {
    emit({ type: 'error', code: 'rate_limited', message: REFUSAL_COPY.rateLimited });
    return;
  }

  const configured = await getAskProvider();
  if (!configured) {
    await finish(unavailableAnswer(shell), { path: null });
    return;
  }
  // One masker per turn, fed the history in order, so a value keeps its placeholder across turns.
  const page = await onScreen();
  const masker = createAskMasker({ people: [...people, ...(page?.people ?? [])] });
  for (const m of history) masker.mask(m.text);
  const provider = meterProvider(maskingProvider(configured, masker));
  metered = provider;
  // With client data off, the model sees only the question: no history, page, snapshot or tools.
  const modelHistory = clientData ? history : [];

  const startedAt = Date.now();
  let guard: GuardResult;
  // The record on screen helps the router and the action picker; with client data off it is left out.
  const onScreenLine = clientData ? (page?.line ?? null) : null;
  try {
    // A follow-up rarely names its subject, so the previous question helps to pick the topics.
    const lastAsked = modelHistory.findLast((m) => m.sender === 'user')?.text ?? '';
    const topics = shortlistTopics(`${message} ${lastAsked}`, audience).map((t) => ({ slug: t.slug, question: t.question }));
    const metrics = metricsForRole(metricRole).map((m) => m.name);
    const routed = onScreenLine ? `${message}\n\n(${onScreenLine})` : message;
    guard = (await runGuard(provider, { model: config.models.guard, shell, message: routed, history: modelHistory, topics, metrics })).result;
  } catch (error) {
    console.error('[ask-vcfo] guard failed', error);
    await finish(unavailableAnswer(shell), { path: null });
    return;
  }

  // The agent loop (src/lib/ask/agent), off unless ASK_AGENT_LOOP_ENABLED=true. Staff only, with client
  // data on; the run itself happens in the ask-run job, and this answer carries its id for the progress poll.
  const handToAgent = async (routed: GuardResult, at: number): Promise<boolean> => {
    if (!flags.agentLoop || shell === 'client' || !clientData || !typed || attachmentIds.length > 0) return false;
    const started = await startAgentRun(ctx, {
      conversationId,
      message: typed,
      engagementId: engagementId ?? page?.engagementId ?? null,
      onScreen: onScreenLine,
    }).catch((error) => {
      console.error('[ask-agent] start failed', error);
      return null;
    });
    if (!started) return false;
    await finish(started, { path: 'agent_run', guard: routed, startedAt: at });
    return true;
  };

  // Agent first for staff (ask-general SPEC, Changes 1): with the agent loop on, every staff message
  // that reached the router goes to the inline agent, which answers in the chat stream or hands over
  // to the ask-run job before a write. That covers the old refusals (off topic, "no decisions",
  // "can't do from chat") and the "I'm not certain" line. An unsafe message is still refused, and a
  // client never reaches the agent. When the agent cannot start, the paths below answer as before.
  if (flags.agentLoop && shell !== 'client' && ctx.role !== 'client' && clientData && typed && attachmentIds.length === 0 && guard.intent !== 'unsafe') {
    const answer = await runInlineAgent(
      ctx,
      { conversationId, message: typed, engagementId: engagementId ?? page?.engagementId ?? null, onScreen: onScreenLine },
      emit,
    ).catch((error) => {
      console.error('[ask-agent] inline run failed', error);
      return null;
    });
    if (answer) {
      await finish(answer, { path: 'agent_run', guard, startedAt });
      return;
    }
  }

  if (guard.intent === 'off_topic' || guard.intent === 'unsafe') {
    await finish(offTopicAnswer(shell), { path: 'router_refusal', guard, startedAt });
    return;
  }
  if (guard.intent === 'greeting') {
    await finish(greetingAnswer(shell), { path: 'router_refusal', guard, startedAt });
    return;
  }
  if (guard.intent === 'capabilities') {
    await finish(await capabilityAnswer(ctx.role, shell), { path: 'router_refusal', guard, startedAt });
    return;
  }
  if (guard.intent === 'do_work') {
    if (shell !== 'client' && typed && attachmentIds.length === 0 && clientData) {
      // A plain request ("remind Trial about the NOC") goes to the registered actions first; a
      // request to fill answers falls through to the data router below. The picker uses the same
      // masked provider; with client data off it is skipped, as every model step of the Do path is.
      const prepared = await pickAndPrepare({
        ctx,
        message: typed,
        pagePath: request.page?.path,
        onScreen: onScreenLine,
        conversationId,
        provider,
        model: config.models.extract,
        now,
        agentFallback: flags.agentLoop,
      }).catch((error) => {
        console.error('[ask-vcfo] action pick failed', error);
        return null;
      });
      // The client could not be settled: the agent finds or asks about it; the old line is the fallback.
      if (isPickHandOver(prepared)) {
        if (await handToAgent(guard, startedAt)) return;
        await finish({ line: prepared.line, citations: [], actions: [], origin: 'work', depth: 'normal' }, { path: 'fixed_workflow', guard, startedAt });
        return;
      }
      if (prepared) {
        await finish(prepared, { path: 'fixed_workflow', guard, startedAt });
        return;
      }
    }
    if (shell !== 'client' && (await doWork({ guard, startedAt }))) return;
    // Neither cheap path settled it: with ASK_AGENT_LOOP_ENABLED on, the agent loop takes it.
    if (await handToAgent(guard, startedAt)) return;
    // Staff get the list of what does work, not a bare "can't".
    const refusal = shell === 'client' ? limitAnswer(shell, 'doWork') : await capabilityAnswer(ctx.role, shell, REFUSAL_COPY.doWorkStaff);
    await finish(refusal, { path: 'router_refusal', guard, startedAt });
    return;
  }

  if (guard.intent === 'fact' && guard.metric) {
    const answer = await metricByName(guard.metric, guard.company, guard.rewrittenQuery, metricEnv);
    if (answer) {
      if (await stopIfKilled('router_metric', { guard, startedAt })) return;
      await finish(answer, { path: 'router_metric', guard, startedAt });
      return;
    }
  }

  // An open question in several steps goes to the agent loop when it is on; everything else stays here.
  if (typed && isOpenMultiStep(guard.intent, typed) && (await handToAgent(guard, startedAt))) return;

  const decision = guard.intent === 'decision_request';
  const topic = guard.topicSlug ? resolveTopicForViewer(guard.topicSlug, applicability, audience) : null;
  if (topic && isReviewed(topic)) {
    if (await stopIfKilled('router_topic', { guard, startedAt })) return;
    let answer = topicToAnswer(topic, { depth: request.depth, shell, snapshot });
    if (decision) {
      answer = ensureAskLead(
        { ...answer, line: `${shell === 'client' ? REFUSAL_COPY.decision : REFUSAL_COPY.decisionStaff} ${answer.line}` },
        shell,
      );
    }
    await finish(answer, { path: 'router_topic', guard, startedAt });
    return;
  }

  const wantsData = expectsData(guard.intent);
  const expectedPath: AskPath = wantsData ? 'tool_answer' : 'document_answer';
  if (await stopIfKilled(expectedPath, { guard, startedAt })) return;

  emit({ type: 'status', label: STATUS_LABELS.sources });
  const sources = await retrieveSources(ctx, {
    // The embedding call leaves the app too, so it gets the masked words.
    query: masker.mask(guard.rewrittenQuery),
    persona: audience,
    topK: config.retrievalTopK,
    applicability,
    includeCards: wantsData && clientData,
    engagementId: clientData ? engagementId : null,
  });
  // Dates in a document or a record are checked against that source. A topic's rule is a duration.
  const datedSources = sources.filter((s) => s.kind !== 'topic').map((s) => s.text);

  let toolCard: Visual | undefined;
  // The card for the last staff tool the model called, drawn by code from that tool's own rows.
  let toolBlocks: AnswerBlock[] | undefined;
  const noteToolBlocks = (name: string, input: Record<string, unknown>, result: unknown) => {
    const blocks = blocksFromToolResult(name, input, result, shell, blockLinkBase);
    if (blocks && blocks.length > 0) toolBlocks = blocks;
  };
  const allTools =
    shell === 'client'
      ? Object.values(CLIENT_TOOLS).map((t) => ({
          definition: t.definition,
          run: (input: Record<string, unknown>) => t.run(clientTools!, input),
        }))
      : Object.values(STAFF_TOOLS).map((t) => ({
          definition: t.definition,
          run: async (input: Record<string, unknown>) => {
            const data = await loadStaff();
            toolCard = staffToolCard(t.definition.name, data, input) ?? toolCard;
            const result = await t.run(data, input);
            noteToolBlocks(t.definition.name, input, wideToolResult(t.definition.name, data, input) ?? result);
            return result;
          },
        })).concat(
          // The connector reads (Zoho, Tally, receivables, board, SharePoint, GSTZen, Outlook) come last,
          // in a fixed order, so the tool list stays the same between calls and its cache holds.
          [...Object.values(STAFF_AREA_TOOLS), ...Object.values(MY_DAY_TOOLS), ...connectorTools()].map((t) => ({
            definition: t.definition,
            run: async (input: Record<string, unknown>) => {
              const result = await t.run({ ctx: chatScope(ctx), data: await loadStaff() }, input);
              noteToolBlocks(t.definition.name, input, result);
              return result;
            },
          })),
        );
  // With client data off the model gets no tools and no snapshot.
  const tools = flags.killedPaths.has('tool_answer') || !clientData ? [] : allTools;
  const modelSnapshot = clientData ? snapshot : null;

  const allowedCitationIds = new Set<string>([
    ...sources.map((s) => s.id),
    ...sources
      .filter((s) => s.kind === 'topic')
      .flatMap((s) => resolveTopicForViewer(s.id, applicability, audience)?.citations.map((c) => c.id) ?? []),
    ...tools.map((t) => t.definition.name),
    ...(modelSnapshot ? [SNAPSHOT_SOURCE_ID] : []),
  ]);

  // A drop in this conversation goes into the model's context, so a free answer never says that
  // nothing was fetched. Its folder and client names are engagement data, so client data off leaves it out.
  const staffCapabilities = async () => {
    const text = await staffCapabilityText(ctx.role);
    const run = clientData ? await recentDrop() : null;
    return run ? `${text} ${dropContextLine(run)}` : text;
  };
  emit({ type: 'status', label: STATUS_LABELS.writing });
  const depth = request.depth ?? 'normal';
  // The model's compact blocks are filled from this turn's tool results before the answer is
  // checked, so the stored answer holds finished blocks and the date check reads what will be shown.
  const enrich = (raw: unknown, toolResults: readonly ToolResultRecord[] = []) => {
    if (!raw || typeof raw !== 'object') return raw;
    const { blocks: compact, ...input } = raw as Record<string, unknown>;
    const blocks = compact === undefined ? [] : hydrateBlocks(compact, { shell, toolResults, linkBase: blockLinkBase });
    return { ...input, ...(blocks.length > 0 ? { blocks } : {}), origin: 'generated', depth };
  };
  // Blocks from the model win; otherwise the tool's own card. Either replaces the older table visual.
  const withToolCard = (base: AnswerEnvelope): AnswerEnvelope => {
    const blocks = base.blocks && base.blocks.length > 0 ? base.blocks : toolBlocks;
    if (blocks && blocks.length > 0) return { ...base, blocks };
    return toolCard ? { ...base, visual: toolCard } : base;
  };
  let output: Awaited<ReturnType<typeof generateAnswer>>;
  try {
    output = await generateAnswer({
      provider,
      model: wantsData ? config.models.answer : config.models.document,
      effort: config.answerEffort,
      maxTotalTokens: budgets.answerMaxTokens,
      shell,
      firmName: firmDisplayName(),
      snapshot: modelSnapshot,
      sources,
      history: modelHistory,
      message: guard.rewrittenQuery,
      language: request.language ?? guard.language,
      depth,
      decision,
      tools,
      capabilities: shell === 'client' ? undefined : await staffCapabilities(),
      // Staff answers also see liked answers to similar questions. A liked answer can hold client data, so client data off leaves them out.
      memory: shell !== 'client' && clientData ? withExamples(memory, await recallLikedExamples(ctx, memoryProject, message)) : memory,
      summary: clientData ? summary : null,
      validate: (raw, toolResultTexts, toolResults) => {
        const vctx = { shell, allowedCitationIds, toolResultTexts: [...toolResultTexts, ...datedSources] };
        const shaped = enrich(raw, toolResults);
        const full = validateAnswer(shaped, vctx);
        if (full.ok === true) return full;
        // An invalid visual alone renders as text only (§3.3), without a retry.
        const textOnly = validateAnswer(withoutVisual(shaped), vctx);
        return textOnly.ok === true ? textOnly : full;
      },
    });
  } catch (error) {
    console.error('[ask-vcfo] generation failed', error);
    await finish(unavailableAnswer(shell), { path: expectedPath, guard, startedAt });
    return;
  }

  let answer: AnswerEnvelope;
  const result = output.result;
  if (result.ok === true) {
    answer = withToolCard(result.answer);
  } else if ('overBudget' in result) {
    answer = limitAnswer(shell, 'runTooLong');
  } else if ('textOnly' in result && result.textOnly) {
    // T3: no render_answer call — the text becomes a plain answer, still checked.
    const fallback = validateAnswer(
      { line: result.textOnly.slice(0, 1200), citations: [], actions: [], origin: 'generated', depth },
      { shell, allowedCitationIds, toolResultTexts: [...output.toolResultTexts, ...datedSources] },
    );
    answer = fallback.ok === true ? withToolCard(fallback.answer) : uncertainAnswer(shell);
  } else {
    // An invalid visual degrades to text; anything else to the safe fallback.
    const errors = 'errors' in result ? result.errors : [];
    console.warn('[ask-vcfo] answer rejected', errors);
    answer = uncertainAnswer(shell);
  }
  if (decision) {
    answer = ensureAskLead(
      { ...answer, line: `${shell === 'client' ? REFUSAL_COPY.decision : REFUSAL_COPY.decisionStaff} ${answer.line}` },
      shell,
    );
  }
  if (!clientData && answer.origin === 'generated') answer = { ...answer, line: `${CLIENT_DATA_OFF_NOTE} ${answer.line}` };
  answer = withConnectHint(answer, shell === 'client' ? undefined : connectHintFrom(output.toolResults));
  const path: AskPath = output.toolCalls.length > 0 ? 'tool_answer' : 'document_answer';
  const done = await finish(answer, {
    path,
    guard,
    startedAt,
    retrievedChunkIds: sources.filter((s) => s.kind === 'chunk').map((s) => s.id),
    toolCalls: output.toolCalls,
    memoryIds: memory.ids,
    fetchRecords: output.toolResults,
  });
  // The user turn and this answer are stored now, so the count includes them.
  if (clientData && summaryDue(history.length + 2)) queueConversationSummary(conversationId);
  if (
    savedKey &&
    clientData &&
    result.ok === true &&
    !wantsData &&
    !decision &&
    !preview &&
    maySaveAnswer({ answer: done.answer, path, sources, namedCompany: Boolean(guard.company), companyName: snapshot?.companyName ?? null })
  ) {
    await saveAnswer(ctx, savedKey, done.answer, done.messageId).catch((error) => console.warn('[ask-vcfo] answer not saved', error));
  }
}
