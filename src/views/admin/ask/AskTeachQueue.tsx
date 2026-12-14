'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SEO } from '@/components/SEO';
import { PageTransition } from '@/components/shell/PageTransition';
import { CardHeadTile } from '@/components/common/CardHeadTile';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Chip, Tag } from '@/components/ui/spectrum-chip';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { Textarea } from '@/components/ui/textarea';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { sep } from '@/lib/date-format';
import type { MemoryStatus, SharedMemory } from '@/lib/ask/memory/memory';
import { AskFeedbackReview } from './AskFeedbackReview';

type Row = Omit<SharedMemory, 'createdAt'> & { createdAt: string };
type Agent = { id: string; name: string };
type Listing = { rows: Row[]; agents: Agent[] };
type Decision = { id: string; decision: 'approve' | 'reject'; text?: string; scope?: 'keep' | 'firm'; question?: string; expect?: string; avoid?: string };

const SOURCE_LABEL: Record<Row['source'], string> = {
  edit: 'From an edited value',
  vote: 'From a thumbs down',
  chat: 'Taught in chat',
  manual: 'Added by hand',
  agent: 'Proposed by an agent',
};

type TabKey = MemoryStatus | 'down' | 'up';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'proposed', label: 'To review' },
  { key: 'down', label: 'Thumbs down' },
  { key: 'up', label: 'Thumbs up' },
  { key: 'approved', label: 'Rules in use' },
  { key: 'rejected', label: 'Turned down' },
];

const isVoteTab = (key: TabKey): key is 'down' | 'up' => key === 'down' || key === 'up';

const day = (iso: string): string => sep(new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }));

const scopeLabel = (row: Row): string => (row.scope === 'project' ? (row.companyName ?? 'One project') : row.scope === 'agent' ? (row.agentName ?? 'One agent') : 'Whole firm');

/** Where a project or agent row applies, for the "whole firm" choice. */
const narrowLabel = (row: Row): string => (row.scope === 'project' ? (row.companyName ?? 'this project') : `the ${row.agentName ?? 'agent'}`);

type AddRule = { agentId: string; text: string };

async function send(body: Decision | { id: string; enabled: boolean } | AddRule): Promise<void> {
  const res = await fetch('/api/ask/admin/memories', { method: 'agentId' in body ? 'POST' : 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not save');
}

/** One proposal. The reviewer rewrites it as a general rule, picks how far it applies, and gives the question that must now be answered right. */
function ProposalRow({ row, busy, onDecide }: { row: Row; busy: boolean; onDecide: (decision: Decision) => void }) {
  const [text, setText] = useState(row.value.text);
  const [firm, setFirm] = useState(row.scope === 'firm');
  const narrow = row.scope === 'project' || row.scope === 'agent';
  const [question, setQuestion] = useState(row.source === 'vote' ? (row.value.about ?? '') : '');
  const [expect, setExpect] = useState('');
  const fieldId = useId();
  const blocker = firstBlocker([{ when: text.trim().length < 4, reason: 'Write a rule of 4+ characters', to: `${fieldId}-rule` }]);
  return (
    <li className="grid gap-2.5 border-t border-line-soft px-4 py-3.5 first:border-t-0 md:px-5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Tag>{SOURCE_LABEL[row.source]}</Tag>
        {/* Not a plain string: Tag turns a string that starts like an area ("GSTR-3B Agent") into an area pill and drops the name. */}
        <Tag>
          <span>{scopeLabel(row)}</span>
        </Tag>
        <span className="text-[12.5px] tabular-nums text-ink-muted">{day(row.createdAt)}</span>
      </div>
      {(row.value.wrong || row.value.right) && (
        <dl className="grid gap-1 text-[13px] sm:grid-cols-[96px_1fr]">
          {row.value.about && (
            <>
              <dt className="text-ink-muted">About</dt>
              <dd className="text-ink">{row.value.about}</dd>
            </>
          )}
          {row.value.wrong && (
            <>
              <dt className="text-ink-muted">The chat said</dt>
              <dd className="text-ink-2">{row.value.wrong}</dd>
            </>
          )}
          {row.value.right && (
            <>
              <dt className="text-ink-muted">Changed to</dt>
              <dd className="font-medium text-ink">{row.value.right}</dd>
            </>
          )}
        </dl>
      )}
      <label htmlFor={`${fieldId}-rule`} className="grid gap-1 text-[12.5px] text-ink-muted">
        The rule the chat will follow
        <Textarea id={`${fieldId}-rule`} value={text} onChange={(event) => setText(event.target.value)} maxLength={400} className="min-h-[64px] text-[14px] text-ink" />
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
        {narrow && (
          <label className="mr-auto flex items-center gap-2 text-[13px] text-ink-2">
            <input type="checkbox" checked={firm} onChange={(event) => setFirm(event.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            Use for the whole firm, not only {narrowLabel(row)}
          </label>
        )}
        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => onDecide({ id: row.id, decision: 'reject' })} className={narrow ? '' : 'ml-auto'}>
          Turn down
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={Boolean(blocker) || busy}
          aria-describedby={blocker ? `${fieldId}-why` : undefined}
          onClick={() =>
            onDecide({
              id: row.id,
              decision: 'approve',
              text: text.trim() === row.value.text ? undefined : text.trim(),
              scope: firm && narrow ? 'firm' : 'keep',
              question: question.trim() || undefined,
              expect: expect.trim() || undefined,
              avoid: row.value.wrong,
            })
          }
        >
          Approve
        </Button>
      </div>
      <SubmitBlockNote id={`${fieldId}-why`} blocker={blocker} className="-mt-1 justify-end" />
    </li>
  );
}

const field = 'h-8 rounded-md border border-line bg-surface px-2 text-[13px] text-ink';

/** One agent's playbook: pick the agent to see only its rules, and add a rule to it by hand. */
function AgentPlaybookBar({ agents, agentId, busy, onPick, onAdd }: { agents: Agent[]; agentId: string; busy: boolean; onPick: (id: string) => void; onAdd: (rule: AddRule) => void }) {
  const [text, setText] = useState('');
  const fieldId = useId();
  const name = agents.find((a) => a.id === agentId)?.name;
  return (
    <div className="flex flex-wrap items-end gap-2 border-b border-line-soft px-4 py-3 md:px-5">
      <label htmlFor={`${fieldId}-agent`} className="grid gap-1 text-[12.5px] text-ink-muted">
        Agent
        <select id={`${fieldId}-agent`} className={field} value={agentId} onChange={(event) => onPick(event.target.value)}>
          <option value="">Every rule</option>
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
      </label>
      {agentId && (
        <form
          className="flex min-w-0 flex-[1_1_260px] items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onAdd({ agentId, text: text.trim() });
            setText('');
          }}
        >
          <label htmlFor={`${fieldId}-rule`} className="grid min-w-0 flex-1 gap-1 text-[12.5px] text-ink-muted">
            A new rule for the {name}
            <Input id={`${fieldId}-rule`} value={text} onChange={(event) => setText(event.target.value)} maxLength={400} className="h-8 text-[13px] text-ink" />
          </label>
          <Button type="submit" size="sm" disabled={busy || text.trim().length < 4}>
            Add rule
          </Button>
        </form>
      )}
    </div>
  );
}

/**
 * The Teach queue. A correction made anywhere in Ask VCFO arrives here as a proposal; a firm admin
 * turns it into a rule once, and the chat follows it from then on. A rule with a test question is
 * also checked by `npm run eval:taught:live`.
 */
export default function AskTeachQueue() {
  const [tab, setTab] = useState<TabKey>('proposed');
  const status: MemoryStatus = isVoteTab(tab) ? 'proposed' : tab;
  // The agent filter belongs to the "Rules in use" tab; the other tabs list every row.
  const [agentPick, setAgentPick] = useState('');
  const agentId = status === 'approved' ? agentPick : '';
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['ask', 'teach', status, agentId],
    enabled: !isVoteTab(tab),
    queryFn: async (): Promise<Listing | null> => {
      const res = await fetch(`/api/ask/admin/memories?status=${status}${agentId ? `&agent=${encodeURIComponent(agentId)}` : ''}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error('Could not load');
      const body = (await res.json()) as Partial<Listing>;
      return { rows: body.rows ?? [], agents: body.agents ?? [] };
    },
    // Picking another agent keeps the list (and the picker) on screen until the new rows arrive.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === status ? previous : undefined),
  });
  const change = useMutation({ mutationFn: send, onSuccess: () => client.invalidateQueries({ queryKey: ['ask', 'teach'] }) });
  const rows = query.data === null ? null : query.data?.rows;
  const agents = query.data?.agents ?? [];

  return (
    <PageTransition>
      <SEO title="Teach Ask VCFO" description="Review what Ask VCFO was asked to learn" path="/app/admin/ask-vcfo/teach" />
      <div className="grid gap-5">
        <h1 className="sr-only">Teach</h1>
        <section aria-labelledby="teach-title" className="surface min-w-0 overflow-hidden">
          <header className="flex min-h-[52px] flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-line-soft px-4 py-2">
            <CardHeadTile title="Inbox" />
            <h2 id="teach-title" className="text-[15px] font-medium text-ink">
              What the chat was asked to learn
            </h2>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Link href="/app/admin/ask-vcfo/gaps" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                Question gaps
              </Link>
              <Link href="/app/admin/ask-vcfo/templates" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                Templates
              </Link>
              <SpectrumTabs label="Rules and feedback" items={TABS} value={tab} onChange={(key) => setTab(key as TabKey)} />
            </div>
          </header>

          {isVoteTab(tab) && <AskFeedbackReview vote={tab} />}
          {!isVoteTab(tab) && change.isError && (
            <p role="alert" className="m-4 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
              {(change.error as Error).message}
            </p>
          )}
          {!isVoteTab(tab) && status === 'approved' && agents.length > 0 && (
            <AgentPlaybookBar agents={agents} agentId={agentId} busy={change.isPending} onPick={setAgentPick} onAdd={(rule) => change.mutate(rule)} />
          )}
          {!isVoteTab(tab) && query.isLoading && <SkeletonRows rows={3} className="p-4" />}
          {!isVoteTab(tab) && query.isError && (
            <p role="alert" className="m-4 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
              Could not load. Refresh the page.
            </p>
          )}
          {!isVoteTab(tab) && query.isSuccess && rows === null && <EmptyState title="Ask VCFO is turned off for this firm" className="m-4" />}
          {!isVoteTab(tab) && rows && rows.length === 0 && (
            <EmptyState
              title={status === 'proposed' ? 'Nothing to review' : status === 'approved' ? (agentId ? 'No rules for this agent yet' : 'No rules yet') : 'Nothing turned down'}
              className="m-4"
            />
          )}
          {!isVoteTab(tab) && rows && rows.length > 0 && status === 'proposed' && (
            <ul>
              {rows.map((row) => (
                <ProposalRow key={row.id} row={row} busy={change.isPending} onDecide={(decision) => change.mutate(decision)} />
              ))}
            </ul>
          )}
          {!isVoteTab(tab) && rows && rows.length > 0 && status !== 'proposed' && (
            <ul>
              {rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-3 border-t border-line-soft px-4 py-3 first:border-t-0 md:px-5">
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    <p className="text-[14px] text-ink">{row.value.text}</p>
                    <p className="mt-0.5 text-[12.5px] text-ink-muted">
                      {scopeLabel(row)} · {SOURCE_LABEL[row.source]} · {day(row.createdAt)}
                    </p>
                  </div>
                  {status === 'approved' && (
                    <>
                      <Chip tone={row.enabled ? 'ok' : 'idle'}>{row.enabled ? 'In use' : 'Off'}</Chip>
                      <Button type="button" variant="secondary" size="sm" disabled={change.isPending} onClick={() => change.mutate({ id: row.id, enabled: !row.enabled })}>
                        {row.enabled ? 'Switch off' : 'Switch on'}
                      </Button>
                    </>
                  )}
                  {status === 'rejected' && (
                    <Button type="button" variant="secondary" size="sm" disabled={change.isPending} onClick={() => change.mutate({ id: row.id, decision: 'approve' })}>
                      Approve after all
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PageTransition>
  );
}
