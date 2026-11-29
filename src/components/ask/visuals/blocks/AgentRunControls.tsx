'use client';

import { useState } from 'react';
import { agentRunBlockSchema, type BlockOf } from '@/data/ask/blocks';
import { Button } from '@/components/ui/button';

type Control = 'pause' | 'resume' | 'cancel';

const LABEL: Record<Control, string> = { pause: 'Pause', resume: 'Resume', cancel: 'Stop run' };

/**
 * The buttons of a real run on the agent run block (Phase 4, D2): the controls the run's view said
 * make sense now. Each press calls the matching `agents.*` action through
 * `POST /api/agent-runs/[id]/control`, which checks the run's scope and status again. A stop cannot
 * be undone, so it asks first and goes only on the second press. The block redraws from the run as
 * the server read it after the press.
 */
export function AgentRunControls({
  runId,
  controls,
  agent,
  onChange,
}: {
  runId: string;
  controls: readonly Control[];
  agent: string;
  onChange: (block: BlockOf<'agentRun'>) => void;
}) {
  const [busy, setBusy] = useState<Control | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function send(control: Control) {
    if (control === 'cancel' && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(control);
    setMessage(null);
    try {
      const res = await fetch(`/api/agent-runs/${encodeURIComponent(runId)}/control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(control === 'cancel' ? { control, confirm: true } : { control }),
      });
      const out = (await res.json().catch(() => null)) as { ok?: boolean; summary?: string; error?: string; block?: unknown } | null;
      setMessage(out?.ok ? (out.summary ?? null) : (out?.error ?? 'That did not work. Try again, or use the control room.'));
      const next = agentRunBlockSchema.safeParse(out?.block);
      if (next.success) onChange(next.data);
    } catch {
      setMessage('That did not reach VCFO Suite. Try again in a minute.');
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  return (
    <div className="space-y-1.5">
      {confirming ? (
        <div className="flex flex-wrap items-center justify-end gap-2" role="group" aria-label={`Stop ${agent}?`}>
          <span className="text-[13px] text-ink">Stop this run? It cannot be carried on afterwards.</span>
          <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
          <Button size="sm" variant="destructive" disabled={busy !== null} onClick={() => void send('cancel')}>
            Stop run
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          {controls.map((control) => (
            <Button key={control} size="sm" variant="secondary" disabled={busy !== null} onClick={() => void send(control)} aria-label={`${LABEL[control]} ${agent}`}>
              {busy === control ? 'Working…' : LABEL[control]}
            </Button>
          ))}
        </div>
      )}
      {message ? (
        <p className="text-right text-[12px] text-ink-muted" aria-live="polite">
          {message}
        </p>
      ) : null}
    </div>
  );
}
