'use client';

import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, MonitorPlay } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import type { FirmAgentSubject } from '@/lib/firm-agents/config';
import type { FirmAgentStatus, FirmRunView } from '@/lib/firm-agents/runs';
import { cn } from '@/lib/utils';

/**
 * RUN ON PORTAL (Plan A, Dec 2026). The Firm OS agent for this card fills the real portal in the
 * live browser on SBC's AWS. The card starts it with the client's data, shows the live browser,
 * asks the person at each step only they may do, and saves the result. Until the firm's console API
 * key is set the button stays off and says so. Rules: src/lib/firm-agents/.
 */

const POLL_MS = 3_000;

async function readJson<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string; message?: string } & T) | null;
  if (!res.ok || !body || body.ok === false) throw new Error(body?.message ?? body?.error ?? `The request failed (${res.status})`);
  return body;
}

function subjectQuery(engagementId: string, subject: FirmAgentSubject): URLSearchParams {
  const qs = new URLSearchParams({ engagementId });
  if (subject.kind === 'registration') qs.set('stepId', subject.stepId);
  else {
    qs.set('obligationId', subject.obligationId);
    qs.set('instanceId', subject.instanceId);
  }
  return qs;
}

type Act = { action: 'allow' | 'deny'; callId: string } | { action: 'carry_on'; note?: string } | { action: 'stop' } | { action: 'save' };

export function RunOnPortalCard({ engagementId, subject }: { engagementId: string; subject: FirmAgentSubject }) {
  const qc = useQueryClient();
  const qs = subjectQuery(engagementId, subject);
  const statusKey = ['firm-agents', engagementId, qs.toString()];
  const status = useQuery({
    queryKey: statusKey,
    queryFn: async () => readJson<FirmAgentStatus>(await fetch(`/api/firm-agents?${qs}`, { cache: 'no-store' })),
    staleTime: 30_000,
  });
  const [startedId, setStartedId] = useState<string | null>(null);
  const whyId = useId();
  const sessionId = startedId ?? status.data?.latestSessionId ?? null;

  const run = useQuery({
    queryKey: ['firm-agent-run', sessionId],
    enabled: Boolean(sessionId) && Boolean(status.data?.configured),
    queryFn: async () => (await readJson<{ run: FirmRunView }>(await fetch(`/api/firm-agents/runs/${encodeURIComponent(sessionId ?? '')}`, { cache: 'no-store' }))).run,
    refetchInterval: (q) => (q.state.data?.state === 'running' ? POLL_MS : false),
  });

  const start = useMutation({
    mutationFn: async () =>
      readJson<{ sessionId: string }>(
        await fetch('/api/firm-agents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            subject.kind === 'registration'
              ? { engagementId, stepId: subject.stepId }
              : { engagementId, obligationId: subject.obligationId, instanceId: subject.instanceId },
          ),
        }),
      ),
    onSuccess: (out) => {
      setStartedId(out.sessionId);
      void qc.invalidateQueries({ queryKey: statusKey });
    },
  });

  const act = useMutation({
    mutationFn: async (body: Act) =>
      readJson<{ done: string }>(
        await fetch(`/api/firm-agents/runs/${encodeURIComponent(sessionId ?? '')}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      ),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['firm-agent-run', sessionId] }),
  });

  const s = status.data;
  // No Firm OS agent for this card yet: the card stays out of the way.
  if (!status.isPending && (!s || !s.agentCode)) return null;

  const view = run.data ?? null;
  const open = view !== null && view.state !== 'failed' && !(view.state === 'completed' && !view.yourTurn && !view.result);
  const busy = start.isPending || act.isPending;
  const error = (start.error ?? act.error ?? run.error)?.message ?? null;
  // Why Run on portal is off: the agents are not set up in this app. The server's note says why;
  // the fix is in the app's settings on the server, so there is no page to move to.
  const blocker = firstBlocker([{ when: s && !s.configured, reason: s?.note || 'The agent is not set up yet' }]);

  return (
    <DashSection title="Run on portal" meta={s?.agentCode ? `Firm OS ${s.agentCode}, ${s.agentLabel}` : undefined} loading={status.isPending} bodyClassName="p-0">
      <p className="border-b border-line-soft px-4 py-2.5 text-[12.5px] text-ink-muted">
        The Firm OS agent fills the real portal in the live browser with this client&apos;s data. You sign in, type each captcha and OTP, do the
        Aadhaar check, sign, pay and press Submit yourself.
      </p>

      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <Button
          size="sm"
          disabled={Boolean(blocker) || !s || busy || (open && view?.state === 'running')}
          onClick={() => start.mutate()}
          aria-describedby={blocker ? whyId : undefined}
        >
          <Bot aria-hidden />
          {view ? 'Run again' : 'Run on portal'}
        </Button>
        {open ? (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => act.mutate({ action: 'stop' })}>
            Stop the agent
          </Button>
        ) : null}
        <SubmitBlockNote id={whyId} blocker={blocker} />
      </div>

      {s?.configured ? <LiveView url={s.liveViewUrl} /> : null}

      {view ? (
        <section aria-label="The agent's run" className="border-t border-line-soft px-4 py-3 text-[13px]">
          <p className={cn('font-medium', view.state === 'failed' ? 'text-danger' : 'text-ink')} data-run-state={view.state}>
            {view.label}
          </p>
          {view.problem ? <p className="text-[12.5px] text-danger">{view.problem}</p> : null}

          {view.pending.map((c) => {
            // Why Allow is off: this step is the person's own, in the live browser.
            const allowBlocker = firstBlocker([{ when: !c.mayAllow, reason: 'You do this step in the live browser' }]);
            const allowWhyId = `${whyId}-allow-${c.id}`;
            return (
              <div key={c.id} className="mt-2 rounded-md border border-line-soft p-2.5" data-call={c.id}>
                <p className="text-[12.5px] text-ink">
                  The agent asks to use <span className="font-mono">{c.tool}</span>
                  {c.connector ? ` on ${c.connector}` : ''}.
                </p>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[11.5px] text-ink-muted">{c.input}</pre>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    disabled={Boolean(allowBlocker) || busy}
                    onClick={() => act.mutate({ action: 'allow', callId: c.id })}
                    aria-describedby={allowBlocker ? allowWhyId : undefined}
                  >
                    Allow
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => act.mutate({ action: 'deny', callId: c.id })}>
                    Decline
                  </Button>
                  <SubmitBlockNote id={allowWhyId} blocker={allowBlocker} />
                </div>
              </div>
            );
          })}

          {view.yourTurn ? <CarryOn busy={busy} onDone={(note) => act.mutate({ action: 'carry_on', note })} /> : null}

          {view.result ? (
            <div className="mt-2 rounded-md border border-line-soft p-2.5">
              <p className="text-[12.5px] font-medium text-ink">Result from the portal</p>
              <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[12px] text-ink">{JSON.stringify(view.result.body, null, 1)}</pre>
              <Button size="sm" className="mt-2" disabled={busy} onClick={() => act.mutate({ action: 'save' })}>
                Save to this client
              </Button>
              {act.data?.done === 'save' ? <span className="ml-2 text-[12.5px] text-positive">Saved</span> : null}
            </div>
          ) : null}

          {view.reply ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-[12.5px] text-ink-muted">What the agent said</summary>
              <p className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words text-[12.5px] text-ink">{view.reply}</p>
            </details>
          ) : null}
        </section>
      ) : null}

      {error ? <p className="border-t border-line-soft px-4 py-2 text-[12.5px] text-danger">{error}</p> : null}
    </DashSection>
  );
}

function LiveView({ url }: { url: string | null }) {
  if (!url) {
    return (
      <p className="flex items-center gap-2 border-t border-line-soft px-4 py-2.5 text-[12.5px] text-ink-muted">
        <MonitorPlay aria-hidden className="h-4 w-4" strokeWidth={1.75} />
        Add FIRM_LIVE_VIEW_URL to watch the live browser here.
      </p>
    );
  }
  return (
    <div className="border-t border-line-soft px-4 py-3">
      <div className="mb-2 flex items-center justify-between text-[12.5px] text-ink-muted">
        <span className="flex items-center gap-2">
          <MonitorPlay aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          Live browser on SBC&apos;s AWS
        </span>
        <a href={url} target="_blank" rel="noopener noreferrer" className="text-brand-text underline-offset-4 hover:underline">
          Watch in a new tab
        </a>
      </div>
      <iframe title="Live browser" src={url} className="h-[480px] w-full rounded-md border border-line-soft bg-surface-sunken" allow="clipboard-read; clipboard-write" />
    </div>
  );
}

function CarryOn({ busy, onDone }: { busy: boolean; onDone: (note?: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <div className="mt-2 rounded-md border border-line-soft p-2.5">
      <p className="text-[12.5px] text-ink">Do your step in the live browser, then let the agent carry on.</p>
      <input
        aria-label="A note for the agent (optional)"
        placeholder="A note for the agent (optional)"
        value={note}
        maxLength={1_000}
        onChange={(e) => setNote(e.target.value)}
        className="mt-2 h-control-sm w-full rounded-md border border-line-strong bg-surface-raised px-2 text-[13px]"
      />
      <Button size="sm" className="mt-2" disabled={busy} onClick={() => onDone(note.trim() || undefined)}>
        I&apos;ve done it, carry on
      </Button>
    </div>
  );
}
