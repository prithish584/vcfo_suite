'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { useApp } from '@/context/AppContext';
import { DashSection } from '@/components/dash/DashSection';
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state';
import { Switch } from '@/components/ui/switch';
import { Robot, type RobotMood } from '@/components/card-agent/Robot';
import { LeadAvatar, WorkerDot } from '@/components/agents/agent-faces';
import { workerHref } from '@/components/agents/LeadWorkersHover';
import { useAgentCounts } from '@/hooks/use-agent-counts';
import { useAgentResults, useAgentRunsList, useAgentSettingsPage, useSaveAgentSetting } from '@/hooks/use-agent-runs';
import { isFirmWideAdmin } from '@/lib/auth';
import { roleAppSegment } from '@/lib/auth-routes';
import { agentNameOf, isLeadId, type AssistAgentId, type AssistSubAgent } from '@/lib/assist-agents/catalog';
import { WORKER_STATE_LABEL, leadLine, leadTitle, leadWorkers, workerState, type AgentCounts, type WorkerState } from '@/lib/assist-agents/leads';
import { CARD_AGENT_COLOUR } from '@/lib/card-agents/card-agents';
import { AGENT_RUN_BUCKET_LABEL, currentMonth, type AgentRunItem } from '@/lib/card-agents/overview';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { AgentRunRow } from '@/views/agents/agent-run-parts';
import { ApprovalsInbox } from '@/views/agents/ApprovalsInbox';

/**
 * AGENTS (owner plan, 5 Dec 2026): one page for the agent hierarchy, for the super admin, the admin
 * and the manager. The sidebar's Agents group is the list of leads, so this page never repeats it:
 * with no lead (`/agents`) it shows a low strip (waiting on you, running now, time saved this month),
 * the "Waiting for you" inbox and the runs going now; with `?lead=<id>` it shows that lead's workers
 * only, each with its state, its last run and (for admins) its own on/off switch (`tasksOff`).
 */

const SHARED_TOOLS = 'Shared tools: Read docs · Compute · Filing pack · Calendar · Regulatory watch · Notify';
const ALWAYS_YOU = 'Always you: login · captcha · OTP · DSC/EVC · pay · submit';

const when = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function Strip({ cells }: { cells: Array<{ label: string; value: string | number }> }) {
  return (
    <div
      className="grid divide-x divide-line-soft rounded-lg border border-line bg-surface-raised"
      style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
    >
      {cells.map((c) => (
        <div key={c.label} className="min-w-0 px-4 py-3">
          <div className="text-[22px] font-medium leading-tight tabular-nums text-ink">{c.value}</div>
          <div className="truncate text-[12px] text-ink-muted">{c.label}</div>
        </div>
      ))}
    </div>
  );
}

function Landing({ counts, runs, loading, firmAdmin }: { counts: AgentCounts | null; runs: AgentRunItem[]; loading: boolean; firmAdmin: boolean }) {
  const results = useAgentResults(currentMonth(new Date()), firmAdmin);
  const running = runs.filter((r) => r.bucket === 'running');
  const saved = results.data?.results;
  return (
    <>
      <Strip
        cells={[
          { label: 'Waiting on you', value: counts ? counts.total.yourTurn : '—' },
          { label: 'Running now', value: counts ? counts.total.running : '—' },
          ...(firmAdmin ? [{ label: 'Saved this month (estimate)', value: saved ? `${saved.hoursSaved} h` : '—' }] : []),
        ]}
      />
      <ApprovalsInbox runs={runs} />
      <DashSection title="Running now" meta={loading ? undefined : running.length} flush>
        {loading ? (
          <SkeletonRows rows={2} />
        ) : running.length === 0 ? (
          <div className="p-4">
            <EmptyState title="Nothing running" />
          </div>
        ) : (
          <ul aria-label="Running now">
            {running.map((run) => (
              <AgentRunRow key={run.id} run={run} />
            ))}
          </ul>
        )}
      </DashSection>
    </>
  );
}

const MOOD: Record<WorkerState, RobotMood> = { your_turn: 'idle', running: 'working', off: 'blocked', built: 'idle', later: 'blocked' };

function WorkerCard({
  task,
  base,
  state,
  last,
  canEdit,
  off,
  busy,
  onToggle,
}: {
  task: AssistSubAgent;
  base: string;
  state: WorkerState;
  last: AgentRunItem | undefined;
  canEdit: boolean;
  off: boolean;
  busy: boolean;
  onToggle: (on: boolean) => void;
}) {
  const name = agentNameOf(task);
  return (
    <li className="flex min-w-0 items-center gap-3 rounded-lg border border-line bg-surface-raised px-3 py-2.5">
      <Robot color={CARD_AGENT_COLOUR[task.agent]} agentId={task.id} size={36} mood={MOOD[state]} />
      <span className="min-w-0 flex-1">
        <Link href={workerHref(base, task.id)} className="block truncate text-[13.5px] font-medium text-ink hover:underline focus-visible:underline focus-visible:outline-none">
          {name}
        </Link>
        <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-muted">
          <WorkerDot state={state} />
          <span className="truncate">
            {task.form} · {last ? `${when(last.startedAt)} ${AGENT_RUN_BUCKET_LABEL[last.bucket].toLowerCase()}` : WORKER_STATE_LABEL[state]}
          </span>
        </span>
      </span>
      {canEdit ? <Switch aria-label={`${name} on`} checked={!off} disabled={busy} onCheckedChange={onToggle} /> : null}
    </li>
  );
}

function LeadView({ lead, base, counts, canEdit, tasksOff }: { lead: AssistAgentId; base: string; counts: AgentCounts | null; canEdit: boolean; tasksOff: string[] }) {
  const list = useAgentRunsList({ state: 'all', period: 'month', agent: null, search: '' });
  const save = useSaveAgentSetting();
  const workers = leadWorkers(lead);
  const lastByTask = useMemo(() => {
    const out = new Map<string, AgentRunItem>();
    for (const run of list.data?.runs ?? []) {
      const seen = out.get(run.taskId);
      if (!seen || run.startedAt > seen.startedAt) out.set(run.taskId, run);
    }
    return out;
  }, [list.data]);

  const toggle = (taskId: string, on: boolean) => {
    const next = on ? tasksOff.filter((id) => id !== taskId) : [...new Set([...tasksOff, taskId])];
    save.mutate(
      { key: 'tasksOff', value: next },
      {
        onSuccess: () => toastSuccess(on ? 'Worker on' : 'Worker off'),
        onError: (err) => toastError('Could not save', err.message),
      },
    );
  };

  return (
    <>
      <div className="flex min-w-0 items-center gap-3">
        <LeadAvatar lead={lead} size={36} />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium text-ink">{leadTitle(lead)}</span>
          <span className="block truncate text-[12.5px] text-ink-muted">
            {workers.length} workers · {counts ? leadLine(counts.byLead[lead]) : '…'}
          </span>
        </span>
      </div>
      <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3" aria-label={`${leadTitle(lead)} workers`}>
        {workers.map((task) => {
          const off = tasksOff.includes(task.id);
          return (
            <WorkerCard
              key={task.id}
              task={task}
              base={base}
              state={workerState(task, counts, off)}
              last={lastByTask.get(task.id)}
              canEdit={canEdit}
              off={off}
              busy={save.isPending}
              onToggle={(on) => toggle(task.id, on)}
            />
          );
        })}
      </ul>
    </>
  );
}

export default function AgentsPage() {
  const { user } = useApp();
  const params = useSearchParams();
  const raw = params?.get('lead') ?? '';
  const lead = isLeadId(raw) ? raw : null;
  const firmAdmin = isFirmWideAdmin(user?.role);
  const base = `/app/${roleAppSegment(user?.role)}`;
  const { counts, runs, isLoading } = useAgentCounts();
  const settings = useAgentSettingsPage();
  const tasksOff = settings.data?.settings.tasksOff ?? [];
  const canEdit = Boolean(settings.data?.canEdit);

  return (
    <div className="grid min-w-0 gap-4">
      {lead ? (
        <LeadView key={lead} lead={lead} base={base} counts={counts} canEdit={canEdit} tasksOff={tasksOff} />
      ) : (
        <Landing counts={counts} runs={runs} loading={isLoading} firmAdmin={firmAdmin} />
      )}
      <p className="text-[12px] text-ink-muted">
        {SHARED_TOOLS}
        <br />
        {ALWAYS_YOU}
      </p>
    </div>
  );
}
