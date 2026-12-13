'use client';

import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Chip, Tag } from '@/components/ui/spectrum-chip';
import { Textarea } from '@/components/ui/textarea';
import { sep } from '@/lib/date-format';

/**
 * The thumbs up and thumbs down given to Ask VCFO answers, on the Teach page. A thumbs-down answer
 * becomes a rule the chat follows (with an optional test question), or is dismissed. A liked answer
 * guides similar questions as an example until an admin stops it.
 */

export type FeedbackVote = 'up' | 'down';

type Row = {
  id: string;
  vote: FeedbackVote;
  question: string;
  answer: string;
  reason: string | null;
  audience: 'staff' | 'client';
  engagementId: string | null;
  companyName: string | null;
  reviewStatus: 'open' | 'ruled' | 'dismissed';
  memoryId: string | null;
  createdAt: string;
};

type MakeRule = { kind: 'rule'; id: string; text: string; firm: boolean; question?: string; expect?: string };
type Review = { kind: 'review'; id: string; status: 'dismissed' | 'open' };

const day = (iso: string): string => sep(new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }));

async function send(body: MakeRule | Review): Promise<void> {
  const { kind, ...rest } = body;
  const res = await fetch('/api/ask/admin/feedback', { method: kind === 'rule' ? 'POST' : 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rest) });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not save');
}

/** The question and the answer that was voted on. Long answers fold. */
function Exchange({ row }: { row: Row }) {
  const [open, setOpen] = useState(false);
  const long = row.answer.length > 280;
  return (
    <dl className="grid gap-1 text-[13px] sm:grid-cols-[96px_1fr]">
      <dt className="text-ink-muted">Asked</dt>
      <dd className="text-ink">{row.question || '—'}</dd>
      <dt className="text-ink-muted">The chat said</dt>
      <dd className="whitespace-pre-line text-ink-2">
        {long && !open ? `${row.answer.slice(0, 280).trimEnd()}…` : row.answer || '—'}
        {long && (
          <button type="button" onClick={() => setOpen((v) => !v)} className="ml-1.5 text-[12.5px] text-brand-text hover:underline">
            {open ? 'Less' : 'More'}
          </button>
        )}
      </dd>
      {row.reason && (
        <>
          <dt className="text-ink-muted">What was wrong</dt>
          <dd className="font-medium text-ink">{row.reason}</dd>
        </>
      )}
    </dl>
  );
}

function Meta({ row }: { row: Row }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Tag>{row.audience === 'client' ? 'Client' : 'Staff'}</Tag>
      <Tag>
        <span>{row.companyName ?? 'No project'}</span>
      </Tag>
      {row.memoryId && row.reviewStatus === 'open' && <Tag>Rule proposed</Tag>}
      <span className="text-[12.5px] tabular-nums text-ink-muted">{day(row.createdAt)}</span>
    </div>
  );
}

/** One thumbs-down answer: write the rule that fixes it, or dismiss it. */
function DownRow({ row, busy, onSend }: { row: Row; busy: boolean; onSend: (body: MakeRule | Review) => void }) {
  const [text, setText] = useState(row.reason ?? '');
  const [firm, setFirm] = useState(!row.engagementId);
  const [question, setQuestion] = useState(row.question.slice(0, 500));
  const [expect, setExpect] = useState('');
  const fieldId = useId();
  if (row.reviewStatus !== 'open') {
    return (
      <li className="grid gap-2 border-t border-line-soft px-4 py-3 first:border-t-0 md:px-5">
        <Meta row={row} />
        <Exchange row={row} />
        <div className="flex items-center gap-2">
          <Chip raw tone={row.reviewStatus === 'ruled' ? 'ok' : 'idle'}>{row.reviewStatus === 'ruled' ? 'Rule made' : 'Dismissed'}</Chip>
          {row.reviewStatus === 'dismissed' && (
            <Button type="button" variant="secondary" size="sm" className="ml-auto" disabled={busy} onClick={() => onSend({ kind: 'review', id: row.id, status: 'open' })}>
              Review again
            </Button>
          )}
        </div>
      </li>
    );
  }
  return (
    <li className="grid gap-2.5 border-t border-line-soft px-4 py-3.5 first:border-t-0 md:px-5">
      <Meta row={row} />
      <Exchange row={row} />
      <label htmlFor={`${fieldId}-rule`} className="grid gap-1 text-[12.5px] text-ink-muted">
        The rule the chat will follow
        <Textarea
          id={`${fieldId}-rule`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={400}
          placeholder="For example: Give the due date first, then the penalty."
          className="min-h-[64px] text-[14px] text-ink"
        />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label htmlFor={`${fieldId}-question`} className="grid gap-1 text-[12.5px] text-ink-muted">
          A question that tests it
          <Input id={`${fieldId}-question`} value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} className="h-8 text-[13px] text-ink" />
        </label>
        <label htmlFor={`${fieldId}-expect`} className="grid gap-1 text-[12.5px] text-ink-muted">
          What a right answer says
          <Input id={`${fieldId}-expect`} value={expect} onChange={(event) => setExpect(event.target.value)} maxLength={1000} className="h-8 text-[13px] text-ink" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {row.engagementId && (
          <label className="mr-auto flex items-center gap-2 text-[13px] text-ink-2">
            <input type="checkbox" checked={firm} onChange={(event) => setFirm(event.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            Use for the whole firm, not only {row.companyName ?? 'this project'}
          </label>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          className={row.engagementId ? '' : 'ml-auto'}
          onClick={() => onSend({ kind: 'review', id: row.id, status: 'dismissed' })}
        >
          Dismiss
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || text.trim().length < 4}
          onClick={() =>
            onSend({ kind: 'rule', id: row.id, text: text.trim(), firm, question: question.trim() || undefined, expect: expect.trim() || undefined })
          }
        >
          Make rule
        </Button>
      </div>
    </li>
  );
}

/** One liked answer. It guides similar questions until an admin stops it. */
function UpRow({ row, busy, onSend }: { row: Row; busy: boolean; onSend: (body: Review) => void }) {
  const guiding = row.audience === 'staff' && row.reviewStatus !== 'dismissed';
  return (
    <li className="grid gap-2 border-t border-line-soft px-4 py-3 first:border-t-0 md:px-5">
      <Meta row={row} />
      <Exchange row={row} />
      <div className="flex items-center gap-2">
        <Chip raw tone={guiding ? 'ok' : 'idle'}>{row.audience === 'client' ? 'Client vote, not used' : guiding ? 'Guides similar questions' : 'Stopped'}</Chip>
        {row.audience === 'staff' && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="ml-auto"
            disabled={busy}
            onClick={() => onSend({ kind: 'review', id: row.id, status: guiding ? 'dismissed' : 'open' })}
          >
            {guiding ? 'Stop using' : 'Use again'}
          </Button>
        )}
      </div>
    </li>
  );
}

export function AskFeedbackReview({ vote }: { vote: FeedbackVote }) {
  const [state, setState] = useState<'open' | 'done'>('open');
  const listState = vote === 'up' ? 'all' : state;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['ask', 'teach', 'feedback', vote, listState],
    queryFn: async (): Promise<Row[] | null> => {
      const res = await fetch(`/api/ask/admin/feedback?vote=${vote}&state=${listState}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error('Could not load');
      return ((await res.json()) as { rows?: Row[] }).rows ?? [];
    },
  });
  const change = useMutation({ mutationFn: send, onSuccess: () => client.invalidateQueries({ queryKey: ['ask', 'teach'] }) });
  const rows = query.data;

  return (
    <>
      {vote === 'down' && (
        <div className="flex items-center gap-1.5 border-b border-line-soft px-4 py-2 md:px-5">
          <ThumbsDown className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
          {(['open', 'done'] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={state === key}
              onClick={() => setState(key)}
              className={`rounded-md px-2 py-1 text-[12.5px] ${state === key ? 'bg-surface-sunken text-ink' : 'text-ink-muted hover:text-ink'}`}
            >
              {key === 'open' ? 'To look at' : 'Done'}
            </button>
          ))}
        </div>
      )}
      {vote === 'up' && (
        <div className="flex items-center gap-1.5 border-b border-line-soft px-4 py-2 text-[12.5px] text-ink-muted md:px-5">
          <ThumbsUp className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
          Staff answers with a thumbs up guide similar questions.
        </div>
      )}
      {change.isError && (
        <p role="alert" className="m-4 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
          {(change.error as Error).message}
        </p>
      )}
      {query.isLoading && <SkeletonRows rows={3} className="p-4" />}
      {query.isError && (
        <p role="alert" className="m-4 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
          Could not load. Refresh the page.
        </p>
      )}
      {query.isSuccess && rows === null && <EmptyState title="Ask VCFO is turned off for this firm" className="m-4" />}
      {rows && rows.length === 0 && <EmptyState title={vote === 'up' ? 'No liked answers yet' : state === 'open' ? 'No thumbs down to look at' : 'Nothing done yet'} className="m-4" />}
      {rows && rows.length > 0 && (
        <ul>
          {rows.map((row) =>
            vote === 'down' ? (
              <DownRow key={row.id} row={row} busy={change.isPending} onSend={(body) => change.mutate(body)} />
            ) : (
              <UpRow key={row.id} row={row} busy={change.isPending} onSend={(body) => change.mutate(body)} />
            ),
          )}
        </ul>
      )}
    </>
  );
}
