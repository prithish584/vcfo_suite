'use client';

import { useId, useRef } from 'react';
import { BellRing, Lock, Send, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { DocumentsBlock } from '@/components/documents/DocumentsBlock';
import { meetingPaperItems } from '@/components/documents/record-documents';
import { toastSaved } from '@/components/ui/toast-saved';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { errorMessage, toastError } from '@/lib/toast-errors';
import { cn } from '@/lib/utils';
import { useMeetingActions, type MeetingDto } from '@/hooks/use-board-meetings';
import type { MeetingDocumentDto } from '@/lib/board-meetings/wire';
import { stamp } from './view-model';

const SIGNER: Record<MeetingDocumentDto['signers'][number]['state'], { word: string; tone: ChipTone }> = {
  not_sent: { word: 'Not sent', tone: 'idle' },
  sent: { word: 'Sent', tone: 'teal' },
  opened: { word: 'Opened', tone: 'prog' },
  reminded: { word: 'Reminded', tone: 'warn' },
  signed: { word: 'Signed', tone: 'ok' },
};

/** The four steps of the signing loop, the same for the MoM and for a resolution. */
export function SigningLoop({ doc }: { doc: MeetingDocumentDto | null }) {
  const at = !doc ? 0 : doc.status === 'draft' ? 1 : doc.status === 'sent' ? 2 : doc.finalSentAt ? 4 : 3;
  const steps = ['Uploaded', 'Sent to directors', 'Signed copy back', 'Locked and shared'];
  return (
    <ol className="flex flex-wrap items-center gap-2 text-[13px]" aria-label="Signing steps">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span
            className={cn(
              'rounded-[4px] px-2 py-1 font-medium',
              i < at ? 'bg-positive-soft text-positive' : i === at ? 'bg-brand text-white' : 'border-1.5 border-line-strong text-ink-muted',
            )}
          >
            {i + 1}. {s}
          </span>
          {i < steps.length - 1 ? <span className="text-ink-faint">›</span> : null}
        </li>
      ))}
    </ol>
  );
}

/**
 * One document in the signing loop: the files, the directors who sign with their state and
 * log, and the next action (send, remind, upload the signed copy). Locked means read-only.
 */
export function SigningPanel({ meeting, doc, canAct }: { meeting: MeetingDto; doc: MeetingDocumentDto; canAct: boolean }) {
  const actions = useMeetingActions(meeting.id);
  const signedRef = useRef<HTMLInputElement>(null);
  const locked = doc.status === 'locked';
  const whyId = useId();
  // Why the document cannot go out for signing. The signers come from the notice's invited
  // directors (minutes) or the resolution's own form, so there is no one field to move to.
  const sendBlocker = firstBlocker([{ when: !doc.signers.length, reason: 'No directors to sign yet' }]);

  const send = (reminder: boolean) =>
    actions.sendForSignature.mutate(
      { docId: doc.id, reminder },
      {
        onSuccess: (m) => (m ? toastSaved(reminder ? 'Reminder sent' : 'Sent to the directors to sign') : undefined),
        onError: (e) => toastError('Could not send', errorMessage(e)),
      },
    );
  const uploadSigned = (file: File | undefined) => {
    if (!file) return;
    actions.uploadSigned.mutate(
      { docId: doc.id, file, email: meeting.minutesEmails },
      {
        onSuccess: (r) => toastSaved('Signed copy saved and locked', { sub: r.emailed ? 'The final copy went to the directors, admin and lead' : 'The final copy is not sent yet. Use "Send the signed copy".' }),
        onError: (e) => toastError('Could not upload', errorMessage(e)),
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {doc.hasFile || doc.hasSigned ? (
        <div className="overflow-hidden rounded-md border border-line">
          <DocumentsBlock variant="plain" title="Papers" items={meetingPaperItems(doc, true)} />
        </div>
      ) : null}

      <table className="w-full text-[14px]">
        <thead>
          <tr className="text-left text-[12px] text-ink-muted">
            <th className="py-1.5 pr-3 font-medium">Signs</th>
            <th className="py-1.5 pr-3 font-medium">State</th>
            <th className="py-1.5 font-medium">Log</th>
          </tr>
        </thead>
        <tbody>
          {doc.signers.map((s) => (
            <tr key={s.id} className="border-t border-line-soft align-top">
              <td className="py-2 pr-3">
                <span className="font-medium">{s.name}</span>
                {s.din ? <span className="ml-2 font-mono text-[12.5px] text-ink-muted">{s.din}</span> : null}
              </td>
              <td className="py-2 pr-3">
                <Chip tone={SIGNER[s.state].tone} fixed raw>
                  {SIGNER[s.state].word}
                </Chip>
              </td>
              <td className="py-2 text-[12.5px] text-ink-muted">
                {s.log.length ? s.log.map((l) => `${l.event} ${stamp(l.at)}`).join(' · ') : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {locked ? (
        <p className="m-0 flex items-center gap-2 text-[13px] text-ink-muted">
          <Lock className="h-4 w-4" aria-hidden /> Locked {stamp(doc.lockedAt)}. No edits.
          {doc.finalSentAt ? ` Final copy emailed ${stamp(doc.finalSentAt)}.` : ''}
          {!meeting.minutesEmails ? ' The notice did not go out from VCFO, so no copy is emailed to the directors.' : ''}
          {!doc.finalSentAt && canAct && meeting.minutesEmails ? (
            <Button
              size="sm"
              variant="outline"
              className="ml-2"
              disabled={actions.sendFinalCopy.isPending}
              onClick={() =>
                actions.sendFinalCopy.mutate(doc.id, {
                  onSuccess: (m) => (m ? toastSaved('Signed copy sent', { sub: 'To the directors, admin and lead' }) : undefined),
                  onError: (e) => toastError('Could not send', errorMessage(e)),
                })
              }
            >
              <Send className="h-4 w-4" aria-hidden /> Send the signed copy
            </Button>
          ) : null}
        </p>
      ) : canAct ? (
        <div className="flex flex-wrap items-center gap-2">
          {!meeting.minutesEmails ? (
            <>
              <Button size="sm" onClick={() => signedRef.current?.click()} disabled={actions.uploadSigned.isPending}>
                <Upload className="h-4 w-4" aria-hidden /> {actions.uploadSigned.isPending ? 'Uploading…' : 'Upload signed copy'}
              </Button>
              <span className="text-[12.5px] text-ink-muted">The notice did not go out from VCFO, so nothing is emailed to the directors. Upload the copy they signed.</span>
            </>
          ) : doc.status === 'draft' ? (
            <>
              <Button
                size="sm"
                onClick={() => send(false)}
                disabled={Boolean(sendBlocker) || actions.sendForSignature.isPending}
                aria-describedby={sendBlocker ? whyId : undefined}
              >
                <Send className="h-4 w-4" aria-hidden /> Send to directors to sign
              </Button>
              <SubmitBlockNote id={whyId} blocker={sendBlocker} />
            </>
          ) : (
            <>
              <Button size="sm" onClick={() => signedRef.current?.click()} disabled={actions.uploadSigned.isPending}>
                <Upload className="h-4 w-4" aria-hidden /> {actions.uploadSigned.isPending ? 'Uploading…' : 'Upload signed copy'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => send(true)} disabled={actions.sendForSignature.isPending}>
                <BellRing className="h-4 w-4" aria-hidden /> Remind
              </Button>
            </>
          )}
          <input
            ref={signedRef}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => {
              uploadSigned(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
