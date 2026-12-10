import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { GstAgentError } from '@/db/repositories/gst-agent-scope';
import { getEngagementGstnSession } from '@/db/repositories/gstn-sessions';
import type { assistProfileFor } from '@/lib/api/assist-profile';
import { agentNameOf, findSubAgent, taskRoute, type AssistSubAgent } from '@/lib/assist-agents/catalog';
import { buildMcaBeforeFill, type BeforeFillItem } from '@/lib/card-agents/before-fill';
import { recipeSections } from '@/lib/card-agents/levels';
import { approvedFieldsFor } from '@/lib/live-browser/approval-table';
import type { ApprovedField } from '@/lib/live-browser/contract';
import { getRecipe } from '@/lib/assist-agents/registry';
import { defaultRetPeriod, GST_FORM_LABEL, isRetPeriod, periodLabelOf, TASK_FORM, type GstForm } from '@/lib/gstzen/types';

/**
 * "BEFORE I FILL" FOR THE CHAT (Phase 4, D1). The same list the card agent shows after Start
 * (`src/lib/card-agents/before-fill.ts`), read on the server as the person, so `agents.start` can put
 * it on the chat's card before anything runs. Each task goes the way its card goes:
 *
 *   kind     task                                   the list
 *   session  a browser task with a recipe (MCA)     the VCFO Assist profile, cut to the recipe's sections
 *   gst      a GST return through the GSP API       the GSTIN, the period and the GSTN session
 *   ask      every other task (no recipe yet)       none: the chat agent prepares what it can on a card
 *
 * Every read goes through the scoped repositories, so a client outside the person's scope reads as
 * unavailable. Nothing here starts a run.
 */

export type StartKind = 'session' | 'gst' | 'ask';

export interface BeforeStart {
  task: AssistSubAgent;
  agentName: string;
  kind: StartKind;
  companyName: string;
  items: BeforeFillItem[];
  /** Required items Suite does not hold and the person cannot type on the portal: they hold the card. */
  blocking: BeforeFillItem[];
  /** Missing items only a person types on the portal; the agent leaves them and marks them (G16). */
  typeOnPortal: string[];
  /**
   * Live sessions only, G13 (LB-05): the approval table from the same profile read as the list,
   * which the card carries to the start. The broker fills without a further click only where the
   * values are still the same when it fills.
   */
  approved?: ApprovedField[];
  /** GST returns only. */
  form?: GstForm;
  period?: string;
}

export type BeforeStartResult = { ok: true; before: BeforeStart } | { ok: false; reason: string };

/** Which way a task starts from the chat. */
export function startKindOf(task: AssistSubAgent): StartKind {
  if (taskRoute(task) === 'browser' && task.recipeId) return 'session';
  if (taskRoute(task) === 'api' && TASK_FORM[task.id]) return 'gst';
  return 'ask';
}

export interface BeforeStartDeps {
  profile: typeof assistProfileFor;
  gstn: typeof getEngagementGstnSession;
}

// The profile read reaches the route helpers (and Auth.js), so it loads on first use, not with the registry.
const defaultDeps: BeforeStartDeps = {
  profile: async (auth, engagementId) => (await import('@/lib/api/assist-profile')).assistProfileFor(auth, engagementId),
  gstn: getEngagementGstnSession,
};

const UNAVAILABLE = 'This client is not available to you.';

function split(items: BeforeFillItem[]): Pick<BeforeStart, 'blocking' | 'typeOnPortal'> {
  const missing = items.filter((i) => i.status === 'missing');
  return {
    blocking: missing.filter((i) => i.required && !i.portalOnly),
    typeOnPortal: missing.filter((i) => i.portalOnly).map((i) => i.key),
  };
}

export async function beforeStart(
  auth: AuthContext,
  input: { engagementId: string; taskId: string; period?: string | null; companyName: string; today: string },
  deps: BeforeStartDeps = defaultDeps,
): Promise<BeforeStartResult> {
  const task = findSubAgent(input.taskId);
  if (!task) return { ok: false, reason: 'I do not know that agent.' };
  const kind = startKindOf(task);
  const base = { task, agentName: agentNameOf(task), kind, companyName: input.companyName };

  if (kind === 'session') {
    const read = await deps.profile(auth, input.engagementId);
    if (read.ok === false) return { ok: false, reason: read.status === 404 || read.status === 403 ? UNAVAILABLE : 'The client’s details could not be read.' };
    const items = buildMcaBeforeFill(read.result, recipeSections(task));
    const recipe = task.recipeId ? getRecipe(task.recipeId) : null;
    const approved = recipe ? approvedFieldsFor(recipe, read.result.profile as unknown as Record<string, unknown>) : [];
    return { ok: true, before: { ...base, items, ...split(items), approved } };
  }

  if (kind === 'gst') {
    const form = TASK_FORM[task.id]!;
    const period = input.period && isRetPeriod(input.period) ? input.period : defaultRetPeriod(form, input.today);
    let gstin: string | null;
    let active = false;
    let until: string | null = null;
    try {
      const s = await deps.gstn(auth, input.engagementId);
      gstin = s.gstin;
      active = s.session?.status === 'active';
      until = s.session?.expiresAt ?? null;
    } catch (error) {
      if (error instanceof GstAgentError) return { ok: false, reason: error.status === 403 && error.message.startsWith('Only') ? error.message : UNAVAILABLE };
      throw error;
    }
    const items: BeforeFillItem[] = [
      gstin
        ? { key: 'gstin', label: 'GSTIN', kind: 'value', status: 'ready', required: true, value: gstin, source: 'tool' }
        : { key: 'gstin', label: 'GSTIN', kind: 'value', status: 'missing', required: true, source: 'tool', where: 'Record it on the GST registration first' },
      { key: 'period', label: `Return period ${periodLabelOf(form, period)}`, kind: 'value', status: 'ready', required: true, value: period, source: 'tool' },
      active
        ? { key: 'gstn-session', label: `GSTN session active${until ? ` until ${until.slice(0, 10)}` : ''}`, kind: 'value', status: 'ready', required: false, source: 'portal' }
        : { key: 'gstn-session', label: 'GSTN consent', kind: 'value', status: 'confirm', required: false, source: 'client', where: 'The client gives the consent OTP when the run asks' },
    ];
    return { ok: true, before: { ...base, items, ...split(items), form, period } };
  }

  return { ok: true, before: { ...base, items: [], blocking: [], typeOnPortal: [] } };
}

/** "GSTR-3B Oct 2026", "SPICe+ Part A": what the card and the chat call the work. */
export function workLabel(before: Pick<BeforeStart, 'task' | 'form' | 'period'>): string {
  return before.form && before.period ? `${GST_FORM_LABEL[before.form]} ${periodLabelOf(before.form, before.period)}` : before.task.form;
}
