'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ExternalLink, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { saveToLibrary } from '@/hooks/ask/ask-api';
import { useAskLinkBase } from '@/components/ask/use-ask-link-base';
import { getTopic } from '@/lib/ask/topics';
import { clientStepHref } from '@/lib/client/client-overview';
import { askProjectPath } from '@/lib/ask/resolve-href';
import { reminderComposeHref } from '@/lib/ask/reminder';
import { buttonVariants } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/input';
import { Tag } from '@/components/ui/spectrum-chip';
import { cn } from '@/lib/utils';
import { isAiAnswer } from '@/lib/ask/ai-review';
import { AiNotice } from './AiNotice';
import { CopyButton } from './CopyButton';
import { elementText } from './copy-text';
import { useAskOptional } from './ask-context';
import { AskReviewRequest } from './AskReviewRequest';
import { AskLinkButton } from './AskLinkButton';
import { TrustBadge } from './TrustBadge';
import { VisualRenderer } from './visuals/VisualRenderer';
import { BlockRenderer } from './visuals/blocks/BlockRenderer';

const secondary = buttonVariants({ variant: 'secondary', size: 'sm' });

const voteButton =
  'grid h-7 w-7 place-items-center rounded-mark hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/25 disabled:pointer-events-none';


/**
 * Answer card (§7.5): badge · line · visual · why · sources · actions ·
 * related. Staff cards drop the client-only rows. Spectrum look from the
 * prototype AskThread: a 1.5px card, numbered sources, and "Helpful?" votes
 * on every answer (clients through `/api/client/portal/feedback`, staff through
 * `/api/ask/feedback`, G-24).
 */
export function AskAnswerCard({
  answer,
  messageId,
  lastQuestion,
}: {
  answer: AnswerEnvelope;
  messageId: string | null;
  lastQuestion?: string;
}) {
  const ask = useAskOptional();
  const router = useRouter();
  const linkBase = useAskLinkBase();
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  const [voteId, setVoteId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reasonSent, setReasonSent] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  if (!ask) return null;
  const client = ask.shell === 'client';
  const has = (a: AnswerEnvelope['actions'][number]) => answer.actions.includes(a);
  const canSave = client && has('save') && !ask.preview && (answer.topicSlug || messageId) && ask.engagementId;
  const rowTarget = answer.target?.engagementId;
  // Go-there links replace the older open-step / open-project buttons.
  const hasLinks = Boolean(answer.links && answer.links.length > 0);

  const canVote = !ask.preview && answer.origin !== 'refusal';
  // A staff answer with blocks opens as a clean page to print or save as PDF (owner only, see the route).
  const pageHref = !client && !ask.preview && messageId && Array.isArray(answer.blocks) && answer.blocks.length > 0 ? `/ask/answer/${messageId}` : null;
  // Every model-written answer says so; a client can send it to their CA for review.
  const ai = isAiAnswer(answer);
  const canRequestReview = ai && client && !ask.preview && Boolean(ask.engagementId);
  const votedText = (): string => {
    const shown = cardRef.current ? elementText(cardRef.current) : '';
    return (shown || answer.line).slice(0, 4000);
  };
  const sendVote = (v: 'up' | 'down') => {
    if (vote) return;
    setVote(v);
    void fetch(client ? '/api/client/portal/feedback' : '/api/ask/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // The whole answer as shown (tables included), so a liked answer can later guide similar questions.
      body: JSON.stringify({ vote: v, messageId: messageId ?? undefined, question: lastQuestion, answer: votedText() }),
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ id?: string }>) : null))
      .then((saved) => setVoteId(saved?.id ?? null))
      .catch(() => undefined);
  };
  // Staff can say what was wrong. The reason goes to the firm admins as a rule to review.
  const sendReason = () => {
    if (!voteId || reason.trim().length < 4) return;
    void fetch('/api/ask/feedback', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: voteId, reason: reason.trim() }),
    })
      // The thanks line shows only once the reason is saved; on a failure the box stays so it can be sent again.
      .then((res) => setReasonSent(res.ok))
      .catch(() => undefined);
  };

  const changeDepth = (depth: 'simple' | 'detail') => {
    if (answer.topicSlug) void ask.showTopic(answer.topicSlug, depth, depth === 'simple' ? 'Simpler, please' : 'More detail, please');
    else void ask.ask({ message: depth === 'simple' ? 'Explain that more simply.' : 'Tell me more detail.', depth });
  };

  return (
    <article ref={cardRef} className="grid gap-3 rounded-md border-1.5 border-line bg-surface-raised px-3 py-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <TrustBadge answer={answer} firmName={ask.firmName} staff={!client} />
        {answer.depth !== 'normal' && <Tag>{answer.depth === 'simple' ? 'Simpler' : 'More detail'}</Tag>}
      </div>

      <p className="max-w-[60ch] text-[14px] leading-relaxed text-ink">{answer.line}</p>
      {ai && <AiNotice firmName={ask.firmName} />}

      {answer.visual && <VisualRenderer visual={answer.visual} />}
      <BlockRenderer blocks={answer.blocks} />

      {answer.why && client && (
        <div>
          <h4 className="text-[12px] font-medium text-ink-muted">Why it matters to you</h4>
          <p className="text-[13px] text-ink-2">{answer.why}</p>
        </div>
      )}

      {answer.citations.length > 0 && (
        <div>
          <h4 className="mb-1 text-[12px] font-medium text-ink-muted">Sources</h4>
          <ol className="grid gap-1">
            {answer.citations.map((c, i) => (
              <li key={c.id} className="flex min-w-0 items-center gap-2 text-[12.5px]">
                <span className="grid h-4 w-4 flex-none place-items-center rounded-[3px] bg-brand-soft text-[11px] font-medium tabular-nums text-brand-text" aria-hidden>
                  {i + 1}
                </span>
                {c.url ? (
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-w-0 items-center gap-0.5 font-medium text-brand-text underline-offset-2 hover:underline"
                  >
                    <span className="truncate">{c.label}</span>
                    <ExternalLink className="h-3 w-3 flex-none" aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                ) : (
                  <span className="truncate text-ink-2">{c.label}</span>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {answer.links && answer.links.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {answer.links.map((link, i) => (
            <AskLinkButton key={`${link.dest.to}-${i}`} link={link} />
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        <CopyButton getText={() => (cardRef.current ? elementText(cardRef.current) : answer.line)} label="Copy answer" showLabel className={secondary} />
        {canSave && (
          <button
            type="button"
            className={cn(secondary, saved && 'border-positive-mid text-positive')}
            disabled={saving || saved}
            onClick={async () => {
              setSaving(true);
              setSaveError(null);
              try {
                await saveToLibrary({
                  engagementId: ask.engagementId!,
                  ...(answer.topicSlug ? { topicSlug: answer.topicSlug, answer } : { messageId: messageId! }),
                });
                setSaved(true);
              } catch (err) {
                setSaveError((err as Error).message);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saved ? (
              <>
                <Check aria-hidden /> Saved to library
              </>
            ) : (
              'Save to library'
            )}
          </button>
        )}
        {has('simpler') && (
          <button type="button" className={secondary} onClick={() => changeDepth('simple')} disabled={ask.busy}>
            Simpler
          </button>
        )}
        {has('detail') && (
          <button type="button" className={secondary} onClick={() => changeDepth('detail')} disabled={ask.busy}>
            More detail
          </button>
        )}
        {has('expand') && answer.topicSlug && client && !ask.preview && (
          <button type="button" className={secondary} onClick={() => router.push(`/app/client/learn/${answer.topicSlug}`)}>
            Expand
          </button>
        )}
        {has('openStep') && !hasLinks && answer.target?.stepId && client && !ask.preview && (
          <Link href={clientStepHref(answer.target.stepId)} className={secondary}>
            Open step
          </Link>
        )}
        {has('askLead') && client && !ask.preview && (
          <button type="button" className={secondary} onClick={() => ask.setHandoffDraft(lastQuestion ?? '')}>
            Ask my lead
          </button>
        )}
        {canRequestReview && (
          <AskReviewRequest
            engagementId={ask.engagementId!}
            conversationId={ask.conversationId}
            messageId={messageId}
            question={lastQuestion}
            answerText={[answer.line, answer.why].filter(Boolean).join('\n')}
          />
        )}
        {has('openProject') && !hasLinks && !client && rowTarget && (
          <Link href={askProjectPath(rowTarget, linkBase)} className={secondary}>
            Open in Projects
          </Link>
        )}
        {has('draftReminder') && !client && (
          <Link href={reminderComposeHref(linkBase, answer)} className={secondary}>
            Draft reminder
          </Link>
        )}
        {pageHref && (
          <a href={pageHref} target="_blank" rel="noreferrer" className={secondary}>
            Open as page
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
      {saveError && (
        <p role="alert" className="text-[12.5px] text-danger">
          {saveError}
        </p>
      )}

      {canVote && (
        <div data-copy-skip className="flex items-center justify-end gap-1 border-t border-line-soft pt-2">
          <button
            type="button"
            aria-label="Thumbs up"
            title="Thumbs up"
            aria-pressed={vote === 'up'}
            disabled={vote !== null}
            onClick={() => sendVote('up')}
            className={cn(voteButton, vote === 'up' ? 'text-positive' : 'text-ink-muted')}
          >
            <ThumbsUp className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            aria-label="Thumbs down"
            title="Thumbs down"
            aria-pressed={vote === 'down'}
            disabled={vote !== null}
            onClick={() => sendVote('down')}
            className={cn(voteButton, vote === 'down' ? 'text-danger' : 'text-ink-muted')}
          >
            <ThumbsDown className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
        </div>
      )}
      {canVote && !client && vote === 'down' && voteId && (
        <form
          data-copy-skip
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            sendReason();
          }}
        >
          {reasonSent ? (
            <p className="text-[12.5px] text-ink-muted">Sent to the firm admins.</p>
          ) : (
            <>
              <Input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={1000}
                aria-label="What was wrong? (optional)"
                placeholder="What was wrong? (optional)"
                className="h-8 text-[13px]"
              />
              <button type="submit" className={secondary} disabled={reason.trim().length < 4}>
                Send
              </button>
            </>
          )}
        </form>
      )}

      {answer.related && answer.related.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-line-soft pt-2">
          {answer.related.slice(0, 2).map((slug) => {
            const topic = getTopic(slug);
            if (!topic) return null;
            return (
              <button
                key={slug}
                type="button"
                onClick={() => void ask.showTopic(slug, undefined, topic.question)}
                className="rounded-md border-1.5 border-line px-2.5 py-1 text-left text-[12.5px] text-ink-2 hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/25"
              >
                {topic.question}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}
