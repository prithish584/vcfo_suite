'use client';

import { Button } from '@/components/ui/button';
import { istSlotLabel } from '@/lib/growth/demo-slots';
import { DemoRequestFields, DemoTimeStep, useDemoForm } from './DemoRequestFields';
import { useDemoRequest } from './use-demo-request';

/**
 * "Book a demo" on the /contact page (G-30). The same two steps as the Book a demo pop-up: the
 * questions (`DemoRequestFields`, two columns here), then Pick a time (`DemoTimeStep`), which the
 * person may skip. Posts through `useDemoRequest`.
 */
export function ContactForm() {
  const { state, error, bookedSlot, send } = useDemoRequest();
  const form = useDemoForm();

  if (state === 'sent') {
    return (
      <div data-state="open" className="discrete-fade-up space-y-2" role="status">
        <p className="text-[15px] font-medium text-ink">Thank you for requesting a demo.</p>
        <p className="text-[14px] leading-relaxed text-ink-2">
          {bookedSlot
            ? `Your preferred time is ${istSlotLabel(bookedSlot)}. We have emailed ${form.values.email} and will confirm the time once we review your request.`
            : `We have emailed ${form.values.email} and will be in touch to fix a time.`}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void form.submit(e, send)} className="grid gap-4">
      {form.step === 'details' ? (
        <>
          <DemoRequestFields form={form} idPrefix="contact" wide />
          <div className="flex justify-end">
            <Button type="submit">Next: pick a time</Button>
          </div>
        </>
      ) : (
        <DemoTimeStep form={form} sending={state === 'sending'} error={error} />
      )}
    </form>
  );
}
