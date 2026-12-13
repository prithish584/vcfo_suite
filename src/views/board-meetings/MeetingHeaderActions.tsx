'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarX2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DangerConfirm } from '@/components/ui/danger-confirm';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { toastSaved } from '@/components/ui/toast-saved';
import { errorMessage, toastError } from '@/lib/toast-errors';
import { useMeetingActions, type MeetingDto } from '@/hooks/use-board-meetings';
import { Field } from './parts';

/**
 * The meeting header's actions (audit T3), on every tab:
 *  - "Cancel meeting" asks for a reason. When the notice went out, the cancellation email goes
 *    through the "Send email" pop-up; otherwise nobody is emailed.
 *  - "Delete meeting" is only for a meeting that never went out (`can.delete`). It asks the person
 *    to type DELETE, then goes back to the meetings list. Inside a client record it drops
 *    `?meeting=` and `?mtab=` so the client's compliances show again.
 */
export function MeetingHeaderActions({ meeting, basePath, locked }: { meeting: MeetingDto; basePath: string; locked: boolean }) {
  const actions = useMeetingActions(meeting.id);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [cancelling, setCancelling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState('');

  if (!meeting.can.cancel && !meeting.can.delete) return null;

  const leave = () => {
    if (locked) {
      const next = new URLSearchParams(params.toString());
      next.delete('meeting');
      next.delete('mtab');
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
      return;
    }
    router.push(`${basePath}/obligations?cat=ns&type=meeting`);
  };

  const cancel = () =>
    actions.cancel.mutate(reason.trim(), {
      onSuccess: (m) => {
        if (!m) return; // the cancellation email was not sent, so the meeting stays as it was
        setCancelling(false);
        setReason('');
        toastSaved('Meeting cancelled', { sub: meeting.sentAt ? 'The directors got a cancellation' : undefined });
      },
      onError: (e) => toastError('Could not cancel', errorMessage(e)),
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {meeting.can.cancel ? (
        <Button size="sm" variant="secondary" onClick={() => setCancelling(true)}>
          <CalendarX2 className="h-4 w-4" aria-hidden /> Cancel meeting
        </Button>
      ) : null}
      {meeting.can.delete ? (
        <Button size="sm" variant="secondary" onClick={() => setDeleting(true)}>
          <Trash2 className="h-4 w-4" aria-hidden /> Delete meeting
        </Button>
      ) : null}

      {meeting.can.cancel ? (
        <Dialog open={cancelling} onOpenChange={setCancelling}>
          <DialogContent className="max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Cancel {meeting.meetingNo}?</DialogTitle>
              <DialogDescription>
                {meeting.sentAt
                  ? 'The directors get a cancellation and the event leaves their calendars. The meeting stays on record as cancelled.'
                  : 'The notice was not sent, so nobody is emailed. The meeting stays on record as cancelled.'}
              </DialogDescription>
            </DialogHeader>
            <Field label="Reason (goes to the directors)">
              <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setCancelling(false)}>
                Back
              </Button>
              <Button variant="destructive" onClick={cancel} disabled={!reason.trim() || actions.cancel.isPending}>
                Cancel meeting
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {meeting.can.delete ? (
        <DangerConfirm
          open={deleting}
          onOpenChange={setDeleting}
          title={`Delete ${meeting.meetingNo}?`}
          body="The notice was never sent, so nobody is emailed. The meeting, its draft notice and its task leave the records. Use this only for a meeting made by mistake."
          word="DELETE"
          confirm="Delete meeting"
          onConfirm={async () => {
            try {
              await actions.remove.mutateAsync();
              toastSaved('Meeting deleted', { sub: meeting.meetingNo });
              leave();
            } catch (e) {
              toastError('Could not delete the meeting', errorMessage(e));
            }
          }}
        />
      ) : null}
    </div>
  );
}
