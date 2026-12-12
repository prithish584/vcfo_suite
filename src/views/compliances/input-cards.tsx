'use client';

/**
 * Staff cards of the obligation and registration records built on migration 0029:
 *  - The documents and the client's details moved to "What is needed" (`record-work.tsx`,
 *    owner redesign Dec 2026), with one Ask client pop-up in place of the Ask on each row.
 *  - `StaffSbcFieldsCard` (S-811): the values SBC records; click a value to edit it, Enter or
 *    leaving the field saves it (R-40).
 *  - `AppliesLine` (S-813) and `StartsList` (S-814): why a registration applies (or why it is
 *    not needed) and the obligations it starts, from `/api/registrations/applicability`, in the
 *    registration's About card.
 * Data: `/api/compliance-inputs`, scoped in the repository; nothing is sample data.
 */
import Link from 'next/link';
import { DashSection } from '@/components/dash/DashSection';
import { InfoButton } from '@/components/ui/info-button';
import { Input } from '@/components/ui/input';
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state';
import { cn } from '@/lib/utils';
import { errorMessage, toastError } from '@/lib/toast-errors';
import { toastSaved } from '@/components/ui/toast-saved';
import {
  useComplianceStarts,
  useInputsAction,
  useSubjectInputs,
} from '@/components/compliances/use-compliance-records';
import { isIdentifier, plainDate } from '@/lib/compliance/spectrum-status';

/** Label and value on one row (prototype `ItemScreen` KV). */
function KvRow({ k, first, children }: { k: string; first?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn('grid grid-cols-1 gap-1 border-line-soft px-4 py-2 sm:grid-cols-[190px_minmax(0,1fr)] sm:items-center sm:gap-3 md:px-5', !first && 'border-t')}>
      <dt className="text-[13px] text-ink-muted">{k}</dt>
      <dd className="m-0 min-w-0 text-[14px]">{children}</dd>
    </div>
  );
}

export function StaffSbcFieldsCard({
  engagementId,
  kind,
  subjectKey,
  locked,
  facts = [],
}: {
  engagementId: string;
  kind: 'obligation' | 'registration';
  subjectKey: string;
  /** After filing the values stay as filed. */
  locked?: boolean;
  /** Read-only facts of the filing shown before the editable values (statutory detail D-2.2: filed on, ARN, amount paid). */
  facts?: Array<{ key: string; label: string; value: string | null; sub?: string | null }>;
}) {
  const q = useSubjectInputs({ engagementId, kind, key: subjectKey });
  const act = useInputsAction();
  // A registration's copy of a finished checklist value shows only once it holds one.
  const rows = (q.data?.sbc ?? []).filter((f) => !f.copy || f.value);
  const save = (key: string, value: string, before: string | null) => {
    if ((value.trim() || null) === before) return;
    act.mutate(
      { action: 'save', engagementId, kind, key: subjectKey, side: 'sbc', values: { [key]: value.trim() || null } },
      { onSuccess: () => toastSaved('Saved'), onError: (e) => toastError('Could not save', errorMessage(e)) },
    );
  };
  return (
    <DashSection title="Filled by SBC" meta={locked ? 'Locked after filing' : undefined} flush>
      {q.isLoading ? (
        <div className="p-4">
          <SkeletonRows rows={2} />
        </div>
      ) : q.isError ? (
        <p className="px-4 py-3 text-[13px] text-ink-faint md:px-5">Could not load the fields</p>
      ) : rows.length === 0 && facts.length === 0 ? (
        <div className="p-3">
          <EmptyState title="No SBC fields" className="min-h-[72px] py-4 text-[13px]" />
        </div>
      ) : (
        <dl className="m-0">
          {facts.map((f, i) => (
            <KvRow key={`fact-${f.key}`} k={f.label} first={i === 0}>
              <b className={cn('font-medium', f.value ? 'text-ink' : 'font-normal text-ink-faint', f.value && isIdentifier(f.value) && 'font-mono text-[13.5px]')}>{f.value ?? '-'}</b>
              {f.sub ? <span className="ml-1.5 font-sans text-[12.5px] text-ink-muted">{f.sub}</span> : null}
            </KvRow>
          ))}
          {rows.map((f, i) => {
            const mono = f.mono || Boolean(f.value && isIdentifier(f.value));
            return (
              <KvRow key={f.key} k={f.label} first={!facts.length && i === 0}>
                {locked ? (
                  <b className={cn('font-medium', f.value ? 'text-ink' : 'font-normal text-ink-faint', mono && 'font-mono text-[13.5px]')}>{f.value ?? '-'}</b>
                ) : (
                  <Input
                    key={f.value ?? ''}
                    aria-label={f.label}
                    defaultValue={f.value ?? ''}
                    placeholder="-"
                    className={cn(mono && 'font-mono')}
                    onBlur={(e) => save(f.key, e.target.value, f.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                  />
                )}
              </KvRow>
            );
          })}
        </dl>
      )}
    </DashSection>
  );
}

/**
 * Why the registration applies, or why it is not needed (S-813): one line in the About card,
 * the full explanation behind the "i".
 */
export function AppliesLine({
  engagementId,
  stepId,
  companyName,
  notNeeded,
  questionnaireHref,
}: {
  engagementId: string;
  stepId: string;
  companyName: string;
  notNeeded: boolean;
  /** The project's Questionnaire tab, for the "Not answered" note. */
  questionnaireHref?: string;
}) {
  const q = useComplianceStarts(engagementId);
  const rule = q.data?.byStep[stepId];
  if (!rule) return null;
  const skip = notNeeded || rule.applies === false;
  const title = skip ? 'Not needed' : 'Applies because';
  return (
    <span className="flex items-start gap-1.5">
      <span className="min-w-0 flex-1 text-[13.5px] text-ink-2">{skip ? rule.notNeeded : rule.why}</span>
      <InfoButton title={title} label={`${title}: explanation`}>
        <AppliesExplanation rule={rule} skip={skip} companyName={companyName} questionnaireHref={questionnaireHref} />
      </InfoButton>
    </span>
  );
}

function AppliesExplanation({
  rule,
  skip,
  companyName,
  questionnaireHref,
}: {
  rule: NonNullable<ReturnType<typeof useComplianceStarts>['data']>['byStep'][string];
  skip: boolean;
  companyName: string;
  questionnaireHref?: string;
}) {
  return (
    <>
        <p>{skip ? rule.notNeeded : `Applies to ${companyName} because: ${rule.why}`}</p>
        {rule.answers.length ? (
          <ul className="grid gap-0.5 text-ink-muted">
            {rule.answers.map((a) => (
              <li key={a.question}>
                {a.label} <b className="font-medium text-ink">{a.value}</b>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-muted">
            Not answered in the compliance questionnaire.
            {questionnaireHref ? (
              <>
                {' '}
                <Link href={questionnaireHref} className="font-medium text-brand-text hover:underline">
                  Answer it now
                </Link>
              </>
            ) : null}
          </p>
        )}
        <p className="text-ink-muted">Rule: {rule.rule}</p>
    </>
  );
}

/** The obligations a registration starts, with links to their records (S-814). */
export function StartsList({
  engagementId,
  stepId,
  obligationsBase,
  hrefOf,
}: {
  engagementId: string;
  stepId: string;
  obligationsBase: string;
  /** Where one started obligation opens; inside a client's record it stays in that record. */
  hrefOf?: (obligationId: string) => string;
}) {
  const q = useComplianceStarts(engagementId);
  const rule = q.data?.byStep[stepId];
  if (!rule || !rule.starts.length) return null;
  const now = new Date();
  return (
    <div className="grid gap-1">
      {rule.startsOn ? <span className="text-[12.5px] text-ink-muted">From {plainDate(rule.startsOn, now)}</span> : null}
      <ul className="flex flex-wrap gap-1.5">
        {rule.starts.map((o) => (
          <li key={o.id}>
            <Link
              href={hrefOf ? hrefOf(o.id) : `${obligationsBase}/${encodeURIComponent(o.id)}?company=${encodeURIComponent(engagementId)}`}
              className="inline-block rounded-mark border-1.5 border-line px-2 py-0.5 text-[12.5px] font-medium text-ink-2 hover:border-brand hover:text-brand-text"
              title={`${o.name} · ${o.freqLabel} · ${o.authorityName}`}
            >
              {o.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
