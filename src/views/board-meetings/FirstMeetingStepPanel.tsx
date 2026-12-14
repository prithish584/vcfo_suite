'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CalendarPlus, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useApp } from '@/context/AppContext';
import { shortDate } from '@/lib/board-meetings/dates';
import { useMeetings } from '@/hooks/use-board-meetings';
import { MeetingWord } from './MeetingWord';
import { NewMeetingDialog } from './NewMeetingDialog';
import { incorporationDateOf, isIncorporated } from '@/lib/compliance/incorporation-state';
import { meetingsBase } from './view-model';

/**
 * INCORPORATION › POST-1 (First board meeting): staff only. Shows the first meeting of the
 * company with its state and a link to it, or a button that creates it (type First, marked
 * post-incorporation). The meeting itself runs on its own page under Obligations.
 */
export function FirstMeetingStepPanel({ engagementId, companyName }: { engagementId: string; companyName: string }) {
  const { user, engagements, getStateForEngagement } = useApp();
  const q = useMeetings(engagementId);
  const [open, setOpen] = useState<false | 'new' | 'held'>(false);
  const base = meetingsBase(user?.role);
  // Stage gate: the first board meeting can only be created after the Certificate of Incorporation.
  const engagement = engagements.find((e) => e.id === engagementId);
  const state = engagement ? getStateForEngagement(engagement) : undefined;
  const incorporated = engagement ? isIncorporated(engagement, state) : false;
  const incorporatedOn = engagement ? incorporationDateOf(engagement, state) : null;
  const first = (q.data ?? []).find((m) => m.postInc && m.status !== 'cancelled') ?? (q.data ?? []).find((m) => m.meetingType === 'first' && m.status !== 'cancelled');
  // Why the first meeting cannot be created yet. The certificate is recorded on the incorporation
  // steps, not in one field here, so the reason has no place to move to.
  const blocker = firstBlocker([{ when: !incorporated, reason: 'Needs the incorporation certificate first' }]);
  if (q.isPending) return null;
  return (
    <section aria-label="First board meeting" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface px-4 py-3">
      {first ? (
        <>
          <div className="min-w-0 text-[14px]">
            <p className="m-0 font-medium">
              First board meeting · {shortDate(first.meetingDate)}
            </p>
            <p className="m-0 text-[13px] text-ink-muted">
              {first.meetingNo} · {first.stage}
              {first.recordedAfterEvent ? ' · Recorded after the event. No email goes to the directors.' : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <MeetingWord word={first.word} />
            <Button size="sm" asChild>
              <Link href={`${base}/obligations/meetings/${first.id}`}>Open meeting</Link>
            </Button>
          </div>
        </>
      ) : (
        <>
          {blocker ? (
            <SubmitBlockNote id={`first-meeting-why-${engagementId}`} blocker={blocker} />
          ) : (
            <p className="m-0 text-[14px] text-ink-2">Within 30 days of incorporation.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setOpen('held')} disabled={Boolean(blocker)} aria-describedby={blocker ? `first-meeting-why-${engagementId}` : undefined}>
              <History className="h-4 w-4" aria-hidden /> Already held
            </Button>
            <Button size="sm" onClick={() => setOpen('new')} disabled={Boolean(blocker)} aria-describedby={blocker ? `first-meeting-why-${engagementId}` : undefined}>
              <CalendarPlus className="h-4 w-4" aria-hidden /> Create first board meeting
            </Button>
          </div>
          {open && incorporated ? (
            <NewMeetingDialog
              open
              onOpenChange={(v) => setOpen(v ? open : false)}
              defaultHeld={open === 'held'}
              companies={[{ id: engagementId, name: companyName, incorporatedOn }]}
              defaultCompany={engagementId}
              basePath={base}
              postInc
              defaultType="first"
            />
          ) : null}
        </>
      )}
    </section>
  );
}
