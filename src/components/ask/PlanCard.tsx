'use client';

import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FilterSelect } from '@/components/ui/native-select';
import { Tag } from '@/components/ui/spectrum-chip';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { decidePlanRun, type PlanStepInput } from '@/hooks/ask/ask-api';
import { useAskOptional } from './ask-context';

/**
 * The plan card under an Ask VCFO answer (ask-general SPEC, Changes 4; modelled on Claude Code plan
 * mode, DECISIONS #4). A goal line, the numbered steps tagged Read or Write, and one main button,
 * Run. Edit turns the steps into fields; "Run edited plan" sends them back to the agent. Cancel
 * stops the run. Nothing changes on Run itself: every change the plan makes still comes as a card.
 *
 * After Run the chat polls the run again (`resumeRun`), so its cards and closing answer appear in
 * the thread. Staff only (the thread shows it outside the client shell).
 */

const KIND_OPTIONS = [
  { value: 'read', label: 'Read' },
  { value: 'write', label: 'Write' },
];

type Phase = 'open' | 'running' | 'cancelled';

export interface PlanCardProps {
  runId: string;
  plan: { goal: string; steps: PlanStepInput[] };
}

export function PlanCard({ runId, plan }: PlanCardProps) {
  const ask = useAskOptional();
  const [phase, setPhase] = useState<Phase>('open');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<PlanStepInput[]>(plan.steps);
  const [error, setError] = useState<string | null>(null);
  const stepsId = useId();
  const runWhyId = useId();
  const writes = (editing ? steps : plan.steps).filter((s) => s.kind === 'write').length;

  const decide = async (body: Parameters<typeof decidePlanRun>[1]) => {
    setBusy(true);
    setError(null);
    try {
      const result = await decidePlanRun(runId, body);
      setPhase(result.status === 'cancelled' ? 'cancelled' : 'running');
      if (result.status === 'running') ask?.resumeRun(runId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send your decision on the plan.');
    } finally {
      setBusy(false);
    }
  };

  const edited = steps.map((s) => ({ ...s, text: s.text.trim() })).filter((s) => s.text.length > 0);
  // Why Run edited plan is off: every step was cleared or removed.
  const runBlocker = firstBlocker([{ when: edited.length === 0, reason: 'Write at least one step', to: stepsId }]);
  const setStep = (index: number, patch: Partial<PlanStepInput>) => setSteps((all) => all.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  return (
    <section aria-label="Plan" className="mt-2 grid gap-2 rounded-lg border border-line bg-surface-raised px-3 py-2.5 text-[12.5px]">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[11.5px] font-medium text-ink-muted">Plan</span>
        <span className="min-w-0 break-words font-medium text-ink">{plan.goal}</span>
      </div>

      {editing && phase === 'open' ? (
        <ol id={stepsId} className="grid gap-1.5" aria-label="Edit the steps">
          {steps.map((step, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="w-5 flex-none text-right font-mono text-[12px] tabular-nums text-ink-muted">{i + 1}.</span>
              <Input aria-label={`Step ${i + 1}`} value={step.text} maxLength={300} onChange={(e) => setStep(i, { text: e.target.value })} className="h-control-sm min-w-0 flex-1 text-[13px]" />
              <FilterSelect aria-label={`Step ${i + 1} kind`} options={KIND_OPTIONS} value={step.kind} onChange={(e) => setStep(i, { kind: e.target.value as PlanStepInput['kind'] })} />
              <Button type="button" size="iconSm" variant="quiet" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps((all) => all.filter((_, j) => j !== i))}>
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
      ) : (
        <ol className="grid gap-1" aria-label="Steps">
          {plan.steps.map((step, i) => (
            <li key={i} className="flex items-baseline gap-2">
              <span className="w-5 flex-none text-right font-mono text-[12px] tabular-nums text-ink-muted">{i + 1}.</span>
              <span className="min-w-0 flex-1 break-words text-ink">{step.text}</span>
              <Tag tone={step.kind === 'write' ? 'warn' : 'idle'} className="flex-none">
                {step.kind === 'write' ? 'Write' : 'Read'}
              </Tag>
            </li>
          ))}
        </ol>
      )}

      {phase === 'running' ? (
        <p className="text-ink-2" role="status">
          Running the plan. Each change comes to you as a card first.
        </p>
      ) : phase === 'cancelled' ? (
        <p className="text-ink-2" role="status">
          Cancelled. Nothing was changed.
        </p>
      ) : (
        <>
          <p className="text-ink-muted">
            {writes === 0 ? 'Nothing here changes data.' : `${writes} ${writes === 1 ? 'step changes' : 'steps change'} data; each change comes to you as a card first.`}
          </p>
          {error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {editing ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(runBlocker) || busy}
                  aria-describedby={runBlocker ? runWhyId : undefined}
                  onClick={() => void decide({ action: 'edit', plan: { goal: plan.goal, steps: edited } })}
                >
                  Run edited plan
                </Button>
                <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => setEditing(false)}>
                  Back
                </Button>
                <SubmitBlockNote id={runWhyId} blocker={runBlocker} />
              </>
            ) : (
              <>
                <Button type="button" size="sm" disabled={busy} onClick={() => void decide({ action: 'run' })}>
                  Run
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setSteps(plan.steps);
                    setEditing(true);
                  }}
                >
                  Edit
                </Button>
                <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => void decide({ action: 'cancel' })}>
                  Cancel
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
