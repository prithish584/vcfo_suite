'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DemoSlotPicker } from '@/components/marketing/DemoSlotPicker';
import type { DemoRequest } from '@/lib/growth/demo-request';
import { istSlotLabel } from '@/lib/growth/demo-slots';

/**
 * Growth: change a demo request's time (17 Dec 2026). Shows the free slots; saving emails the
 * person the new time with a calendar invite.
 */
export function DemoSlotDialog({
  request,
  saving,
  onOpenChange,
  onSave,
}: {
  request: DemoRequest | null;
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (slot: string) => void;
}) {
  const [pick, setPick] = useState<string | null>(null);
  return (
    <Dialog
      open={!!request}
      onOpenChange={(open) => {
        if (!open) setPick(null);
        onOpenChange(open);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[17px] font-medium">{request?.slotStart ? 'Change demo time' : 'Set demo time'}</DialogTitle>
          <p className="text-[13px] text-ink-muted">
            {request?.company || request?.name}
            {request?.slotStart ? ` · now ${istSlotLabel(request.slotStart)}` : ''}
          </p>
        </DialogHeader>
        {request ? <DemoSlotPicker value={pick} onChange={setPick} /> : null}
        <DialogFooter className="gap-2">
          <p className="text-[12px] text-ink-muted sm:mr-auto">{request?.email} gets an email with the new time.</p>
          <Button type="button" variant="quiet" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!pick || saving} onClick={() => pick && onSave(pick)}>
            Save time
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
