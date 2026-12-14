'use client';

import { useId, useMemo, useState } from 'react';
import { CircleCheck, CircleDashed, Clock, Download, MonitorSmartphone, Send, Undo2 } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SkeletonRows } from '@/components/ui/empty-state';
import { toastSaved } from '@/components/ui/toast-saved';
import { focusFill } from '@/lib/submit-block';
import { useInputsAction } from '@/components/compliances/use-compliance-records';
import { AskClientDialog } from '@/views/compliances/AskClientDialog';
import { usePortalNeeds, type PortalNeedsSubject } from '@/views/compliances/use-portal-needs';
import { askFirst, buildNeedLists, lastAsked, needCount, withClient, type NeedRow, type NeedRowState } from '@/lib/compliance/record-needs';
import { isIdentifier, plainDate } from '@/lib/compliance/spectrum-status';
import { errorMessage, toastError } from '@/lib/toast-errors';
import { cn } from '@/lib/utils';

const focusOnMount = (el: HTMLInputElement | null) => el?.focus();

async function downloadRequestFile(fileId: string) {
  const res = await fetch(`/api/work/request-files/${encodeURIComponent(fileId)}`, { cache: 'no-store' });
  const body = (await res.json().catch(() => ({}))) as { url?: string };
  if (!res.ok || !body.url) throw new Error('Could not open the file');
  window.open(body.url, '_blank', 'noopener');
}

const WORD: Record<NeedRowState, string> = { have: 'Have', review: 'To review', asked: 'Asked', 'sent-back': 'Returned', missing: 'Missing' };
const WORD_CLASS: Record<NeedRowState, string> = {
  have: 'bg-positive-soft text-positive',
  review: 'bg-info-soft text-info',
  asked: 'bg-waiting-soft text-waiting',
  'sent-back': 'bg-warning-soft text-warning',
  missing: 'bg-danger-soft text-danger',
};

function StateIcon({ state }: { state: NeedRowState }) {
  const cls = 'mt-0.5 h-4 w-4 flex-none';
  if (state === 'have') return <CircleCheck aria-hidden className={cn(cls, 'text-positive')} strokeWidth={1.75} />;
  if (state === 'review') return <Clock aria-hidden className={cn(cls, 'text-info')} strokeWidth={1.75} />;
  if (state === 'asked' || state === 'sent-back') return <Send aria-hidden className={cn(cls, 'text-waiting')} strokeWidth={1.75} />;
  return <CircleDashed aria-hidden className={cn(cls, 'text-danger')} strokeWidth={1.75} />;
}

/**
 * WHAT IS NEEDED — the first card of a registration or a compliance period (owner redesign,
 * Dec 2026). One list of the documents and the details the work needs, each Have, To review,
 * Asked, Returned or Missing, with Accept and Return on an upload to review. The card ends with
 * the one "Ask client" button, which opens the pop-up (`AskClientDialog`); no row has its own Ask.
 *
 * Data: `/api/compliance-inputs` (documents, needs, the client's details) and the portal rules in
 * `portal-needs.ts`, merged without repeats in `record-needs.ts`.
 */
export function RecordNeedsCard({
  engagementId,
  subject,
  subjectName,
  clientName,
}: {
  engagementId: string;
  subject: PortalNeedsSubject;
  /** Named in the pop-up and its message: "GST registration", "GSTR-3B · Nov 2026". */
  subjectName: string;
  clientName: string;
}) {
  const kind = subject.kind;
  const subjectKey = subject.kind === 'obligation' ? subject.instanceId : subject.stepId;
  const { specs, needs, inputs } = usePortalNeeds(engagementId, subject);
  const act = useInputsAction();
  const [returning, setReturning] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  // Staff cannot upload a needed document here; only the client can. So a Missing pill moves to the Ask client button.
  const askId = `ask-client-${useId()}`;
  const now = useMemo(() => new Date(), []);
  const data = inputs.data;

  const lists = useMemo(
    () => buildNeedLists({ docs: data?.docs ?? [], notAsked: data?.needs ?? [], specs, needs }),
    [data, specs, needs],
  );
  const count = needCount(lists);
  const missing = useMemo(() => askFirst(lists), [lists]);
  const asked = useMemo(() => withClient(lists), [lists]);
  const last = lastAsked(data?.docs ?? []);
  const clientFields = (data?.client ?? []).filter((f) => f.value);

  const run = (body: Parameters<typeof act.mutate>[0], done: string, after?: () => void) =>
    act.mutate(body, {
      onSuccess: () => {
        after?.();
        toastSaved(done);
      },
      onError: (e) => toastError('Could not save', errorMessage(e)),
    });

  const subLine = (r: NeedRow) => {
    if (r.state === 'asked') return r.askedOn ? `Asked ${plainDate(r.askedOn.slice(0, 10), now)}` : 'Asked';
    if (r.state === 'sent-back') return r.sub ?? 'Returned to the client';
    return r.sub;
  };

  const row = (r: NeedRow) => (
    <li key={r.key} data-need={r.key} data-state={r.state} className="border-t border-line-soft first:border-t-0">
      <div className="flex items-start gap-2.5 px-4 py-2.5 text-[13.5px] md:px-5">
        <StateIcon state={r.state} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium text-ink">{r.label}</span>
            {!r.required ? <span className="text-[12px] text-ink-muted">optional</span> : null}
          </span>
          {r.value ? <span className={cn('block break-words text-[12.5px] text-ink-2', isIdentifier(r.value) && 'font-mono')}>{r.value}</span> : null}
          {subLine(r) ? (
            <span className={cn('block text-[12px]', r.state === 'missing' && r.required ? 'text-danger' : 'text-ink-muted')}>{subLine(r)}</span>
          ) : null}
        </span>
        {r.state === 'review' && r.requestId && returning !== r.requestId ? (
          <span className="flex flex-none gap-1.5">
            <Button size="sm" variant="soft" disabled={act.isPending} onClick={() => run({ action: 'accept', requestId: r.requestId! }, `${r.label} accepted`)}>
              Accept
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setReturning(r.requestId!);
                setReason('');
              }}
            >
              <Undo2 aria-hidden />
              Return
            </Button>
          </span>
        ) : null}
        {r.fileId ? (
          <Button
            size="iconSm"
            variant="ghost"
            aria-label={`Download ${r.label}`}
            onClick={() => void downloadRequestFile(r.fileId!).catch((e) => toastError('Could not open the file', errorMessage(e)))}
          >
            <Download aria-hidden />
          </Button>
        ) : null}
        {r.state === 'missing' ? (
          <button
            type="button"
            aria-label={`${r.label} is missing. Go to Ask client`}
            className={cn(
              'flex-none rounded-mark px-1.5 py-0.5 text-[12px] font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40',
              WORD_CLASS[r.state],
            )}
            onClick={(e) => {
              e.stopPropagation();
              focusFill(askId);
            }}
          >
            {WORD[r.state]}
          </button>
        ) : (
          <span className={cn('flex-none rounded-mark px-1.5 py-0.5 text-[12px] font-medium', WORD_CLASS[r.state])}>{WORD[r.state]}</span>
        )}
      </div>
      {returning && returning === r.requestId ? (
        <form
          className="flex flex-wrap items-center gap-2 border-t border-line-soft bg-surface-sunken px-4 py-2.5 md:px-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            run({ action: 'send-back', requestId: r.requestId!, reason: reason.trim() }, `Returned to ${clientName}`, () => setReturning(null));
          }}
        >
          <Input
            aria-label="Reason"
            ref={focusOnMount}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="What should the client fix? For example: stamp missing on page 2"
            className="min-w-[200px] flex-1"
          />
          <Button size="sm" type="submit" disabled={!reason.trim() || act.isPending}>
            Return
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setReturning(null)}>
            Cancel
          </Button>
        </form>
      ) : null}
    </li>
  );

  const group = (title: string, rows: NeedRow[]) =>
    rows.length ? (
      <section aria-label={title} className="border-b border-line-soft">
        <h3 className="px-4 pb-1 pt-3 text-[12px] font-medium uppercase tracking-wide text-ink-muted md:px-5">
          {title} · {rows.filter((r) => r.state === 'have').length} of {rows.length}
        </h3>
        <ul>{rows.map(row)}</ul>
      </section>
    ) : null;

  return (
    <DashSection
      title="What is needed"
      meta={inputs.isPending ? undefined : count.total ? `${count.have} of ${count.total} in hand` : undefined}
      bodyClassName="p-0"
    >
      {inputs.isPending ? (
        <div className="p-4">
          <SkeletonRows rows={4} />
        </div>
      ) : inputs.isError ? (
        <p className="px-4 py-3 text-[13px] text-ink-faint md:px-5">Could not load what is needed</p>
      ) : (
        <>
          {group('Documents', lists.documents)}
          {group('Details the portal asks for', lists.details)}
          {clientFields.length ? (
            <section aria-label="Details from the client" className="border-b border-line-soft">
              <h3 className="px-4 pb-1 pt-3 text-[12px] font-medium uppercase tracking-wide text-ink-muted md:px-5">Details from the client</h3>
              <dl className="m-0">
                {clientFields.map((f) => (
                  <div key={f.key} className="grid grid-cols-1 gap-1 px-4 py-1.5 sm:grid-cols-[190px_minmax(0,1fr)] sm:gap-3 md:px-5">
                    <dt className="text-[13px] text-ink-muted">{f.label}</dt>
                    <dd className={cn('m-0 min-w-0 text-[13.5px] font-medium text-ink', (f.mono || isIdentifier(f.value ?? '')) && 'font-mono')}>{f.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap items-center gap-3 px-4 py-2 md:px-5">
                <p className="min-w-0 flex-1 text-[12.5px] text-ink-muted">
                  {data?.confirmedBy && data.confirmedAt
                    ? `Confirmed by ${data.confirmedBy} · ${plainDate(data.confirmedAt.slice(0, 10), now)}`
                    : data?.submittedAt
                      ? `Sent by ${data.submittedBy ?? clientName} · ${plainDate(data.submittedAt.slice(0, 10), now)}`
                      : `${clientName} has not sent the details`}
                </p>
                {data?.submittedAt && !data.confirmedAt ? (
                  <Button size="sm" variant="soft" disabled={act.isPending} onClick={() => run({ action: 'confirm', engagementId, kind, key: subjectKey }, 'Details confirmed')}>
                    Confirm
                  </Button>
                ) : null}
              </div>
            </section>
          ) : null}
          {lists.portalSteps.length ? (
            <p className="flex items-start gap-2.5 border-b border-line-soft px-4 py-2.5 text-[12.5px] text-ink-muted md:px-5">
              <MonitorSmartphone aria-hidden className="mt-0.5 h-4 w-4 flex-none" strokeWidth={1.75} />
              <span>
                <b className="font-medium text-ink-2">You do on the portal: </b>
                {lists.portalSteps.join(' · ')}
              </span>
            </p>
          ) : null}
          {/* The one Ask client button of the page. */}
          <div className="flex flex-wrap items-center gap-3 bg-surface-sunken px-4 py-3 md:px-5" data-ask-bar>
            <p className="min-w-0 flex-1 text-[13px]">
              <b className="block font-medium text-ink">
                {missing.length ? `${missing.length} missing from ${clientName}` : `Nothing missing from ${clientName}`}
              </b>
              <span className="block text-[12.5px] text-ink-muted">
                {last ? `Last asked ${plainDate(last.slice(0, 10), now)}` : 'Not asked yet'}
                {asked.length ? ` · ${asked.length} with the client` : ''}
              </span>
            </p>
            <Button id={askId} onClick={() => setAsking(true)}>
              Ask client
            </Button>
          </div>
        </>
      )}
      <AskClientDialog
        open={asking}
        onOpenChange={setAsking}
        engagementId={engagementId}
        kind={kind}
        subjectKey={subjectKey}
        subjectName={subjectName}
        clientName={clientName}
        missing={missing}
        asked={asked}
      />
    </DashSection>
  );
}
