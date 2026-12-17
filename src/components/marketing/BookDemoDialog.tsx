'use client';

import { useState, type FormEvent } from 'react';
import { istSlotLabel } from '@/lib/growth/demo-slots';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DemoRequestFields, DemoTimeStep, useDemoForm } from './DemoRequestFields';
import { useDemoRequest } from './use-demo-request';

/**
 * "Book a demo" as the prototype's small modal (VCFO Spectrum, BookDemoDialog): a 420 px card on
 * the scrim with a 52 px head and two steps: the shared Book a demo questions
 * (`DemoRequestFields`: name, work email, phone and company, and an optional message), then Pick a
 * time (`DemoTimeStep`), which the person may skip. Unlike the prototype it really sends: it posts to `/api/public/demo-request` through
 * `useDemoRequest`, shows the route's error in a red line, and after a send shows "Request sent
 * to SBC" with Close. On a phone it rises from the bottom edge.
 */
export function BookDemoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { state, error, bookedSlot, send, reset } = useDemoRequest();
  const form = useDemoForm();
  const [sentTo, setSentTo] = useState('');

  const change = (next: boolean) => {
    onOpenChange(next);
    if (!next && state === 'sent') {
      reset();
      form.reset();
      setSentTo('');
    }
  };

  async function onSubmit(e: FormEvent) {
    if (await form.submit(e, send)) setSentTo(form.values.email.trim());
  }

  const sent = state === 'sent';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={change}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            'fixed inset-x-0 bottom-0 top-auto z-50 flex max-h-[92vh] w-full max-w-[420px] flex-col overflow-hidden rounded-t-md border border-line bg-surface-raised text-ink shadow-dialog outline-none',
            'max-sm:max-w-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[86vh] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-md',
          )}
        >
          <header className="flex min-h-head items-start gap-3 border-b border-line-soft px-4 py-3 md:px-5">
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="text-[15px] font-medium leading-snug">Book a demo</DialogPrimitive.Title>
            </div>
            <DialogPrimitive.Close
              className="grid h-8 w-8 flex-none place-items-center rounded-md text-ink-muted hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/25"
              aria-label="Close"
            >
              <X size={16} strokeWidth={1.6} />
            </DialogPrimitive.Close>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
            {sent ? (
              <p className="text-[14px] text-ink-2" role="status">
                {bookedSlot
                  ? `Thank you for requesting a demo. Your preferred time is ${istSlotLabel(bookedSlot)}. We have emailed ${sentTo} and will confirm the time once we review your request.`
                  : `Thank you for requesting a demo. We have emailed ${sentTo} and will be in touch to fix a time.`}
              </p>
            ) : (
              <form id="book-demo-form" onSubmit={onSubmit} className="grid gap-3.5">
                {form.step === 'details' ? (
                  <DemoRequestFields form={form} idPrefix="book-demo" />
                ) : (
                  <DemoTimeStep form={form} sending={state === 'sending'} error={error} />
                )}
              </form>
            )}
          </div>

          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft px-4 py-3 md:px-5">
            {sent ? (
              <Button onClick={() => change(false)}>Close</Button>
            ) : form.step === 'details' ? (
              <Button type="submit" form="book-demo-form">
                Next: pick a time
              </Button>
            ) : null}
          </footer>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
