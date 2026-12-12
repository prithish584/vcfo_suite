import { pageMetadata } from '@/lib/shell/page-metadata';
import {
  APPROVAL_LINK_REFUSAL_TEXT,
  viewApprovalLink,
  type ApprovalLinkRefusal,
} from '@/lib/approvals/approval-link-act';
import { APPROVAL_LINK_TTL_HOURS } from '@/lib/approvals/action-token';

export const metadata = pageMetadata('Approval', 'Approve or send back a step from your email');
export const dynamic = 'force-dynamic';

type Props = { searchParams: Promise<{ t?: string; done?: string; error?: string }> };

const REFUSALS = new Set(Object.keys(APPROVAL_LINK_REFUSAL_TEXT));

/**
 * The confirm page behind an approval email's Approve and Send back links (owner answer Q12). No
 * sign-in: the signed link is the proof. Opening it changes nothing; the button posts the form to
 * /api/public/approval-link, which checks everything again and acts once.
 */
export default async function ApprovalLinkPage({ searchParams }: Props) {
  const q = await searchParams;
  const view = await viewApprovalLink(q.t);
  const error = q.error && REFUSALS.has(q.error) ? (q.error as ApprovalLinkRefusal) : null;
  // "Done" only for a link that was really used, and only for its own action, so an edited address
  // cannot show "Approved" for a step nobody decided.
  const done =
    view.ok === true && view.used && q.done === view.link.action && (q.done === 'accept' || q.done === 'reject') ? q.done : null;

  return (
    <main className="flex min-h-screen flex-col items-center gap-5 bg-surface-sunken px-4 py-12 text-ink">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid h-7 w-7 place-items-center rounded-md bg-brand text-[13px] font-bold text-white" aria-hidden>
          V
        </span>
        VCFO Suite <span className="font-normal text-ink-muted">for SBC</span>
      </div>
      <section className="w-full max-w-lg rounded-md border border-line bg-surface p-7">
        {view.ok === false ? (
          <>
            <h1 className="text-xl font-medium">This link does not work</h1>
            <p className="mt-2 text-sm text-ink-muted">{APPROVAL_LINK_REFUSAL_TEXT[view.reason]}</p>
          </>
        ) : done ? (
          <>
            <h1 className="text-xl font-medium">{done === 'accept' ? 'Approved' : 'Sent back'}</h1>
            <p className="mt-2 text-sm text-ink-muted">
              {done === 'accept'
                ? 'The step is approved. The team sees it now. Open the step in VCFO Suite to send the client email.'
                : 'The step went back with your reason. The project lead sees it now.'}
            </p>
            <StepCard company={view.target.companyName} step={view.target.stepTitle} />
          </>
        ) : (
          <>
            <h1 className="text-xl font-medium">
              {view.link.action === 'accept' ? 'Approve this step?' : 'Send this step back?'}
            </h1>
            <p className="mt-2 text-sm text-ink-muted">Hi {view.target.approverName.split(/\s+/)[0]}, confirm below.</p>
            <StepCard company={view.target.companyName} step={view.target.stepTitle} />
            {error ? (
              <p role="alert" className="mt-3 text-sm text-danger">
                {APPROVAL_LINK_REFUSAL_TEXT[error]}
              </p>
            ) : null}
            {view.used ? (
              <p className="mt-4 text-sm text-ink-muted">{APPROVAL_LINK_REFUSAL_TEXT.used}</p>
            ) : !view.target.stillWaiting ? (
              <p className="mt-4 text-sm text-ink-muted">{APPROVAL_LINK_REFUSAL_TEXT.moved}</p>
            ) : (
              <form method="post" action="/api/public/approval-link" className="mt-5 flex flex-col gap-3">
                <input type="hidden" name="t" value={q.t} />
                {view.link.action === 'reject' ? (
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-ink-muted">
                    Reason
                    <textarea
                      name="note"
                      required
                      maxLength={2000}
                      rows={3}
                      className="rounded-md border-[1.5px] border-line-strong px-2.5 py-2 text-sm text-ink"
                      placeholder="What should they change?"
                    />
                  </label>
                ) : null}
                <button
                  type="submit"
                  className={`h-10 rounded-md text-sm font-medium text-white ${view.link.action === 'accept' ? 'bg-brand' : 'bg-danger'}`}
                >
                  {view.link.action === 'accept' ? 'Approve' : 'Send back'}
                </button>
              </form>
            )}
          </>
        )}
        <p className="mt-5 text-xs text-ink-muted">This link is yours, works once and expires after {APPROVAL_LINK_TTL_HOURS} hours.</p>
      </section>
    </main>
  );
}

function StepCard({ company, step }: { company: string; step: string }) {
  return (
    <div className="mt-4 flex flex-col gap-1 rounded-md border-[1.5px] border-line p-3.5 text-sm text-ink-2">
      <span className="font-medium text-ink">{step}</span>
      <span>{company}</span>
    </div>
  );
}
