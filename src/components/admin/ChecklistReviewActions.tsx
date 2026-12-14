'use client';

import { useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { AccentButton } from '@/components/noir';
import { useApp } from '@/context/AppContext';
import { useStepLockMessage } from '@/hooks/use-step-lock';
import { useMyAccess } from '@/hooks/use-my-access';
import { APPROVE_KEY, selfApprovalReason } from '@/lib/access/approve';
import {
  getInternReviewLabel,
  isAwaitingReview,
  isReviewAccepted,
  isReviewRejected,
} from '@/lib/checklist/checklist-item-review';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { isAdminOrManager } from '@/lib/auth';
import { toastError, toastSuccess, errorMessage } from '@/lib/toast-errors';
import { cn } from '@/lib/utils';
import { isDirectFlowStep, MANAGER_APPROVAL_STEP_ID } from '@/lib/incorporation/pre-inc-direct-flow';

interface ChecklistReviewActionsProps {
  engagementId: string;
  itemId: string;
  itemState?: ChecklistItemStateSlice;
  theme?: 'light' | 'dark';
  className?: string;
}

export function ChecklistReviewActions({
  engagementId,
  itemId,
  itemState,
  theme = 'light',
  className,
}: ChecklistReviewActionsProps) {
  const { reviewChecklistItem, user } = useApp();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [busy, setBusy] = useState<'accept' | 'reject' | null>(null);
  // Accept completes the step, so a step behind the sequential lock cannot be accepted yet.
  // Reject stays available: it only sends the step back.
  const lockMessage = useStepLockMessage(engagementId, itemId);

  const access = useMyAccess();
  // Z3: the profile's Approvals > Approve box decides, on top of the role (until Z4).
  const canApprove = isAdminOrManager(user?.role) && access.can(APPROVE_KEY);
  // Nobody approves their own work; Send back stays open to them.
  const ownWork = selfApprovalReason(itemState, user?.id);
  const isLight = theme === 'light';
  const isLeadRequest = itemState?.reviewSource === 'lead_manager_request';
  const awaiting = isAwaitingReview(itemState);
  const accepted = isReviewAccepted(itemState);
  const rejected = isReviewRejected(itemState);
  const statusLabel = getInternReviewLabel(itemState);

  if (!awaiting && !accepted && !rejected) return null;
  // No Accept / Reject on a direct-flow step; the board resolution has its own
  // "Approve and send to client" / "Send back" panel.
  if (isDirectFlowStep(itemId) || itemId === MANAGER_APPROVAL_STEP_ID) return null;

  const runReview = async (action: 'accept' | 'reject', note?: string) => {
    if (!canApprove || (action === 'accept' && ownWork)) return;
    setBusy(action);
    try {
      await reviewChecklistItem(engagementId, itemId, action, note);
      toastSuccess(
        action === 'accept' ? 'Submission accepted' : 'Sent back',
        action === 'accept'
          ? 'This milestone is marked approved. Send the client email (admin and lead are on CC).'
          : isLeadRequest
            ? 'The project lead has your reason and can ask again.'
            : 'The client can update unlocked fields and resubmit.',
      );
      if (action === 'reject') {
        setRejectOpen(false);
        setRejectNote('');
      }
    } catch (err) {
      toastError(
        action === 'accept' ? 'Could not accept' : 'Could not reject',
        errorMessage(err, 'Try again.'),
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className={cn(
        'space-y-3',
        isLight ? 'surface px-4 py-4' : 'rounded-md border border-line bg-surface-sunken/40 px-3 py-3',
        className,
      )}
    >
      <p
        className={cn(
          'text-xs font-medium',
          isLight ? 'text-ink' : 'text-ink',
        )}
      >
        {isLeadRequest ? 'Lead → manager approval' : 'KYC / client submission review'}
      </p>
      {statusLabel && (
        <p className={cn('text-[11px]', isLight ? 'text-ink-muted' : 'text-ink-muted')}>
          {canApprove
            ? statusLabel
            : awaiting
              ? 'Awaiting project manager or admin approval'
              : statusLabel}
        </p>
      )}

      {awaiting && canApprove && (
        <div className="flex flex-wrap items-center gap-2">
          {isLight ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={busy !== null}
                onClick={() => setRejectOpen(true)}
              >
                <XCircle className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                {busy === 'reject' ? 'Rejecting…' : 'Reject'}
              </Button>
              {!ownWork && <Button
                type="button"
                size="sm"
                variant="success"
                disabled={busy !== null || Boolean(lockMessage)}
                title={lockMessage ?? undefined}
                onClick={() => void runReview('accept')}
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                {busy === 'accept' ? 'Accepting…' : 'Accept'}
              </Button>}
            </>
          ) : (
            <>
              <AccentButton
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={() => setRejectOpen(true)}
                className="text-danger hover:text-danger"
              >
                Reject
              </AccentButton>
              {!ownWork && <AccentButton
                size="sm"
                disabled={busy !== null || Boolean(lockMessage)}
                title={lockMessage ?? undefined}
                onClick={() => void runReview('accept')}
                className="bg-positive text-on-brand hover:bg-positive/90 hover:brightness-100 active:brightness-95"
              >
                {busy === 'accept' ? 'Accepting…' : 'Accept'}
              </AccentButton>}
            </>
          )}
        </div>
      )}
      {awaiting && canApprove && ownWork ? (
        <p className="text-[11px] text-ink-muted" role="note">{ownWork}</p>
      ) : null}
      {awaiting && canApprove && !ownWork && lockMessage ? (
        <p className="text-[11px] text-ink-muted">{lockMessage}</p>
      ) : null}

      <AlertDialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{isLeadRequest ? 'Send back to the project lead' : 'Reject submission'}</AlertDialogTitle>
            <AlertDialogDescription>
              {isLeadRequest
                ? 'Only the project lead sees this reason. The client is not told.'
                : 'The client will see this reason and be asked to fix and resubmit.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-1">
            <Label htmlFor="reject-note" className="text-xs">
              Reason
            </Label>
            <Textarea
              id="reject-note"
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              rows={3}
              placeholder={isLeadRequest ? 'e.g. Use the PAN from the new certificate.' : 'e.g. Please re-upload a clearer passport scan.'}
              className="text-sm"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === 'reject'}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-white hover:bg-danger/90"
              disabled={busy === 'reject' || !rejectNote.trim()}
              onClick={(e) => {
                e.preventDefault();
                // Every send-back carries a reason (BUG-02); the server refuses one without.
                if (!rejectNote.trim()) return;
                void runReview('reject', rejectNote.trim());
              }}
            >
              {busy === 'reject' ? 'Sending back…' : 'Send back'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
