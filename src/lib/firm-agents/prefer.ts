import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { systemFilingInstanceId } from '@/db/repositories/gst-returns';
import { assertEngagementAccess } from '@/db/repositories/engagements';
import type { GstForm } from '@/lib/gstzen/types';
import { agentCodeFor, FIRM_AGENT_LABEL, type FirmAgentCode } from './config';
import { startFirmAgentRun } from './runs';
import { consoleTargetOf, fallbackNote, mayFallBack, readGstAgentSource, subjectOf } from './source';

/**
 * The console first, the built-in agent as fallback (`source.ts`). Null when the switch is off or
 * the task has no console agent: the caller then runs exactly as before.
 */
export type ConsoleTry =
  | { started: true; sessionId: string; code: FirmAgentCode; label: string }
  | { started: false; fallBack: true; note: string }
  | { started: false; fallBack: false; error: string };

export interface ConsoleTryInput {
  engagementId: string;
  taskId: string;
  form: GstForm | null;
  period: string | null;
}

export interface ConsoleTryDeps {
  source: () => 'console' | 'builtin';
  findFiling: (ctx: AuthContext, engagementId: string, form: GstForm, period: string) => Promise<string | null>;
  start: typeof startFirmAgentRun;
}

async function findFiling(ctx: AuthContext, engagementId: string, form: GstForm, period: string): Promise<string | null> {
  const access = await assertEngagementAccess(ctx, engagementId);
  if (access.ok === false) return null;
  return systemFilingInstanceId({ engagementId: access.dbId, form, period });
}

const defaults: ConsoleTryDeps = { source: () => readGstAgentSource(), findFiling, start: startFirmAgentRun };

export async function tryConsoleAgent(ctx: AuthContext, input: ConsoleTryInput, deps: ConsoleTryDeps = defaults): Promise<ConsoleTry | null> {
  if (deps.source() !== 'console') return null;
  const target = consoleTargetOf(input.taskId);
  if (!target) return null;

  let instanceId: string | null = null;
  if (target.kind === 'obligation') {
    instanceId = input.form && input.period ? await deps.findFiling(ctx, input.engagementId, input.form, input.period) : null;
    if (!instanceId) return { started: false, fallBack: true, note: fallbackNote('no_filing') };
  }
  const subject = subjectOf(target, instanceId);
  const code = subject ? agentCodeFor(subject) : null;
  if (!subject || !code) return { started: false, fallBack: true, note: fallbackNote('no_agent_for_subject') };

  const out = await deps.start(ctx, input.engagementId, subject);
  if (out.ok === false) {
    if (mayFallBack(out.error)) return { started: false, fallBack: true, note: fallbackNote(out.error) };
    return { started: false, fallBack: false, error: out.message ?? 'The console GST agent could not start.' };
  }
  return { started: true, sessionId: out.value.sessionId, code, label: FIRM_AGENT_LABEL[code] };
}
