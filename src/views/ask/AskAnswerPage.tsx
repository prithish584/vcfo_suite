import type { AnswerEnvelope } from '@/data/ask/schema';
import { isAiAnswer } from '@/lib/ask/ai-review';
import { AiNotice } from '@/components/ask/AiNotice';
import { BlockRenderer } from '@/components/ask/visuals/blocks/BlockRenderer';
import { PrintDocFooter, PrintDocHeader } from '@/components/print/PrintDocFrame';
import { PrintNow } from '@/views/receivables/manager/PrintNow';

const dateOf = (when: Date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(when);

/**
 * One Ask VCFO answer as a clean page, without the app shell, to read, print or save as PDF.
 * The same block components as the chat draw it; the page adds only the question, the date and
 * the sources. The model never writes any of this markup. `ask-print-page` carries the A4 rules
 * in `app/globals.css`.
 */
export function AskAnswerPage({ answer, question, createdAt }: { answer: AnswerEnvelope; question: string | null; createdAt: Date }) {
  return (
    <main className="ask-print-page min-h-screen bg-surface text-ink print:bg-white">
      <div className="mx-auto grid max-w-[860px] gap-4 px-4 py-6 print:max-w-none print:p-0">
        <PrintDocHeader title="Ask VCFO answer" on={createdAt} />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
          <div className="grid gap-0.5">
            <p className="text-[12px] font-medium text-ink-muted">Ask VCFO · {dateOf(createdAt)}</p>
            {question && <h1 className="text-[18px] font-medium leading-snug text-ink">{question}</h1>}
          </div>
          <PrintNow auto={false} label="Print or save as PDF" />
        </header>

        <p className="max-w-[70ch] text-[14px] leading-relaxed text-ink">{answer.line}</p>
        {isAiAnswer(answer) && <AiNotice />}

        <BlockRenderer blocks={answer.blocks} />

        {answer.citations.length > 0 && (
          <section className="border-t border-line pt-3">
            <h2 className="mb-1 text-[12px] font-medium text-ink-muted">Sources</h2>
            <ol className="grid gap-1 text-[12.5px] text-ink-2">
              {answer.citations.map((c, i) => (
                <li key={c.id} className="flex min-w-0 gap-2">
                  <span className="tabular-nums text-ink-muted">{i + 1}.</span>
                  <span className="min-w-0">
                    {c.label}
                    {c.url && <span className="break-all text-ink-muted"> · {c.url}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      <PrintDocFooter />
    </main>
  );
}
