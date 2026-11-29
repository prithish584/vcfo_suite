import { agentRunBlockSchema, checklistBlockSchema, type BlockOf, type BlockTone } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import {
  AGENT_RUN_STATUSES,
  isAgentRunKind,
  parseAgentRunId,
  type AgentRunControl,
  type AgentRunStatus,
  type AgentRunView,
} from '@/lib/agent-runs/contract';
import { safeAppHref } from '@/lib/approvals';
import type { BeforeFillItem } from '@/lib/card-agents/before-fill';
import { clip, compactObject } from './define';

/**
 * The chat's `agentRun` block drawn from a real run (Phase 4, D2): the `AgentRunView` the run's own
 * repository returned (`listAgentRunViews`, `getAgentRunView`), never words the model wrote. The
 * status, progress, the gate it waits at and the controls that make sense now all come from the
 * view, and the block carries the run id so its buttons call the `agents.*` actions on that run.
 * Pure and client-safe. Staff only, like the block itself (`STAFF_BLOCK_TYPES`).
 *
 * The agent's name is drawn as plain text in a heading, never through `Tag`: `Tag` turns a string
 * that starts like a registration area ("GSTR-3B Agent") into the area pill "GST".
 */

/** The read tool whose result holds the runs: `{ count, open, top: AgentRunView[] }`. */
export const AGENT_RUNS_TOOL = 'listAgentRuns';

const TONE: Record<AgentRunStatus, BlockTone> = {
  queued: 'idle',
  running: 'prog',
  waiting_person: 'warn',
  paused: 'idle',
  done: 'ok',
  failed: 'bad',
  cancelled: 'idle',
};

/** What a run waits for at each human gate, in words. A person does every one of these. */
const GATE_WAIT: Record<string, string> = {
  LOGIN: 'you to log in on the portal and type any captcha',
  CAPTCHA: 'you to type the captcha on the portal',
  OTP: 'the OTP, typed by a person',
  DSC: 'the signatory to sign with their DSC',
  SUBMIT: 'you to check the form and press Submit on the portal',
  PAY: 'you to pay any cash due from your own bank and give the EVC',
  EVC: 'the EVC OTP from the signatory',
  CHECKS: 'the certifier to check the figures',
  CARD: 'you to decide the card in the chat',
};

const BUTTONS: ReadonlySet<AgentRunControl> = new Set(['pause', 'resume', 'cancel']);

/** The block for one run. Null when the view is not usable (no name, no status). */
export function agentRunBlockFromView(view: AgentRunView): BlockOf<'agentRun'> | null {
  const parsed = parseAgentRunId(view.id);
  const agent = clip(view.agentName, 80);
  const status = clip(view.label, 32) ?? clip(view.status, 32);
  if (!agent || !status) return null;
  const { done, total, text } = view.progress;
  const waiting = view.status === 'waiting_person' ? (view.gate ? GATE_WAIT[view.gate] : undefined) ?? clip(text, 160) : undefined;
  const controls = view.controls.filter((c): c is 'pause' | 'resume' | 'cancel' => BUTTONS.has(c));
  const block = compactObject({
    type: 'agentRun' as const,
    agent,
    company: clip(view.companyName, 160),
    status,
    tone: TONE[view.status],
    progress: total > 0 ? Math.max(0, Math.min(1, done / total)) : undefined,
    waitingFor: clip(waiting, 160),
    steps: [] as BlockOf<'agentRun'>['steps'],
    href: safeAppHref(view.href) ?? undefined,
    runId: parsed ? view.id : undefined,
    controls: parsed && controls.length > 0 ? controls : undefined,
  });
  const checked = agentRunBlockSchema.safeParse(block);
  return checked.success ? checked.data : null;
}

/** The run views in a tool result, checked field by field; anything malformed is dropped. */
export function agentRunViewsOf(result: unknown): AgentRunView[] {
  const list = Array.isArray(result) ? result : result && typeof result === 'object' && Array.isArray((result as { top?: unknown }).top) ? (result as { top: unknown[] }).top : [];
  return list.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const r = raw as Partial<AgentRunView>;
    if (typeof r.id !== 'string' || !isAgentRunKind(r.kind) || !(AGENT_RUN_STATUSES as readonly string[]).includes(String(r.status))) return [];
    if (typeof r.agentName !== 'string' || typeof r.label !== 'string') return [];
    const p = (r.progress ?? {}) as Partial<AgentRunView['progress']>;
    return [
      {
        ...(r as AgentRunView),
        companyName: typeof r.companyName === 'string' ? r.companyName : null,
        gate: typeof r.gate === 'string' ? r.gate : null,
        href: typeof r.href === 'string' ? r.href : null,
        controls: Array.isArray(r.controls) ? r.controls.filter((c): c is AgentRunControl => typeof c === 'string') : [],
        progress: { done: Number(p.done) || 0, total: Number(p.total) || 0, text: typeof p.text === 'string' ? p.text : null },
      },
    ];
  });
}

/** At most this many runs are drawn; the line gives the count and the control room lists the rest. */
export const MAX_RUN_BLOCKS = 3;

/** The blocks for a `listAgentRuns` result, newest first as the tool returned them. None for a client shell. */
export function agentRunBlocksFromTool(result: unknown, shell: AskShell, max = MAX_RUN_BLOCKS): BlockOf<'agentRun'>[] {
  if (shell === 'client') return [];
  return agentRunViewsOf(result)
    .slice(0, max)
    .flatMap((view) => {
      const block = agentRunBlockFromView(view);
      return block ? [block] : [];
    });
}

/* ------------------------------------------------------------------ Before I fill as a block */

const BEFORE_STATE: Record<BeforeFillItem['status'], 'done' | 'now' | 'missing'> = { ready: 'done', confirm: 'now', missing: 'missing' };

/**
 * The Before I fill list (`src/lib/card-agents/before-fill.ts`) as the chat's checklist block: ready
 * items are done, items to confirm are now, missing ones are missing. A missing item the person
 * types on the portal is drawn as next with that note. Values are never shown, only labels: the
 * card is a list of what the form needs, not a copy of the data. Required missing items first.
 */
export function beforeFillBlock(items: readonly BeforeFillItem[], title: string): BlockOf<'checklist'> | null {
  const rank = (i: BeforeFillItem) => (i.status === 'missing' ? (i.required && !i.portalOnly ? 0 : 1) : i.status === 'confirm' ? 2 : 3);
  const rows = [...items]
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 20)
    .flatMap((item) => {
      const label = clip(item.label, 140);
      if (!label) return [];
      const portal = item.status === 'missing' && item.portalOnly;
      const note = portal ? 'You type it on the portal' : item.status === 'missing' ? clip(item.where ?? (item.required ? 'Required' : 'Optional'), 120) : item.status === 'confirm' ? clip(item.where ?? 'Confirm with the client', 120) : undefined;
      return [compactObject({ label, state: portal ? ('next' as const) : BEFORE_STATE[item.status], note })];
    });
  if (rows.length === 0) return null;
  const checked = checklistBlockSchema.safeParse({ type: 'checklist', title: clip(title, 80), items: rows });
  return checked.success ? checked.data : null;
}
