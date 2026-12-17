'use client';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { istSlotLabel } from '@/lib/growth/demo-slots';
import { DemoSlotPicker } from './DemoSlotPicker';
import type { DemoRequestBody } from './use-demo-request';

/**
 * The Book a demo questions, shared by the /contact form and the Book a demo pop-up (home page and
 * sign-in page): name, work email, phone with country code and company are required, and a short
 * message is optional. Kept to five on purpose (17 Dec 2026, "keep it simple").
 *
 * The form has two steps: these questions, then "Pick a time" (`DemoSlotPicker`), which the
 * person may skip. Both steps send one request, with `slot` only when a time was picked.
 */

const COUNTRY_CODES = ['+91', '+1', '+44', '+971', '+65', '+61'] as const;

const EMPTY = { name: '', email: '', countryCode: '+91', phone: '', company: '', message: '', website: '' };
type DemoFormValues = typeof EMPTY;

export function useDemoForm() {
  const [values, setValues] = useState<DemoFormValues>(EMPTY);
  const [step, setStep] = useState<'details' | 'time'>('details');
  const [slot, setSlot] = useState<string | null>(null);
  /** Bumped after a 409, so the picker reloads the free times. */
  const [slotsVersion, setSlotsVersion] = useState(0);
  /** Set by "Skip, just send" just before its submit, so that send goes without the slot. */
  const skipNext = useRef(false);
  const set = (key: keyof DemoFormValues, value: string) => setValues((v) => ({ ...v, [key]: value }));
  /** The request body. The phone goes as "+91 98765 43210"; `slot` only when a time is picked and kept. */
  const body = (withSlot = true): DemoRequestBody => ({
    name: values.name,
    email: values.email,
    company: values.company,
    phone: `${values.countryCode} ${values.phone.trim()}`,
    ...(values.message.trim() ? { message: values.message } : {}),
    ...(withSlot && slot ? { slot } : {}),
    website: values.website,
  });
  const slotTaken = () => {
    setSlot(null);
    setSlotsVersion((n) => n + 1);
  };
  const reset = () => {
    setValues(EMPTY);
    setStep('details');
    setSlot(null);
  };
  /**
   * The form's submit: on the questions it moves to Pick a time; on Pick a time it sends, with
   * the slot unless "Skip, just send" was pressed. A slot someone else just took clears the pick
   * and reloads the times. Resolves true once sent.
   */
  async function submit(
    e: FormEvent,
    send: (body: DemoRequestBody) => Promise<{ ok: boolean; code: string | null }>,
  ): Promise<boolean> {
    e.preventDefault();
    if (step === 'details') {
      setStep('time');
      return false;
    }
    const skip = skipNext.current;
    skipNext.current = false;
    const res = await send(body(!skip));
    if (!res.ok && (res.code === 'slot_taken' || res.code === 'slot_gone')) slotTaken();
    return res.ok;
  }
  return { values, set, step, setStep, slot, setSlot, slotsVersion, slotTaken, skipNext, body, reset, submit };
}

export type DemoForm = ReturnType<typeof useDemoForm>;

function Field({ id, label, optional, children }: { id: string; label: string; optional?: boolean; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-ink">
        {label}
        {optional ? <span className="font-normal text-ink-muted"> (optional)</span> : null}
      </label>
      {children}
    </div>
  );
}

export function DemoRequestFields({ form, idPrefix, wide = false }: { form: DemoForm; idPrefix: string; wide?: boolean }) {
  const { values, set } = form;
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <>
      {/* Honeypot: hidden from people, filled by bots. */}
      <div aria-hidden="true" className="absolute left-[-10000px] top-auto h-px w-px overflow-hidden">
        <label htmlFor={id('website')}>Website</label>
        <input id={id('website')} name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set('website', e.target.value)} />
      </div>

      <div className={wide ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-3.5'}>
        <Field id={id('name')} label="Name">
          <Input id={id('name')} required autoComplete="name" value={values.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field id={id('email')} label="Work email">
          <Input id={id('email')} type="email" required autoComplete="email" value={values.email} onChange={(e) => set('email', e.target.value)} />
        </Field>
        <Field id={id('phone')} label="Phone">
          <div className="flex gap-2">
            <select
              aria-label="Country code"
              value={values.countryCode}
              onChange={(e) => set('countryCode', e.target.value)}
              className="h-9 flex-none rounded-md border border-line bg-surface-raised px-2 text-[14px] text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/25"
            >
              {COUNTRY_CODES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <Input id={id('phone')} type="tel" required autoComplete="tel-national" inputMode="tel" value={values.phone} onChange={(e) => set('phone', e.target.value)} />
          </div>
        </Field>
        <Field id={id('company')} label="Company">
          <Input id={id('company')} required autoComplete="organization" value={values.company} onChange={(e) => set('company', e.target.value)} />
        </Field>
      </div>

      <Field id={id('message')} label="Message" optional>
        <textarea
          id={id('message')}
          rows={3}
          value={values.message}
          onChange={(e) => set('message', e.target.value)}
          className="w-full rounded-md border border-line bg-surface-raised px-3 py-2 text-[14px] text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/25"
        />
      </Field>
    </>
  );
}

/** Step two: pick a time, or skip. Both buttons submit the form; Skip sends without the slot. */
export function DemoTimeStep({ form, sending, error }: { form: DemoForm; sending: boolean; error: string | null }) {
  return (
    <div className="grid gap-3">
      <p className="text-[14px] text-ink-2">Pick a preferred time for your 30-minute demo, or skip. We will confirm the time by email.</p>
      <DemoSlotPicker value={form.slot} onChange={form.setSlot} refreshKey={form.slotsVersion} />
      {form.slot ? <p className="text-[13px] text-ink">Selected: {istSlotLabel(form.slot)}</p> : null}
      {error ? (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="quiet" onClick={() => form.setStep('details')} disabled={sending}>
          Back
        </Button>
        <Button type="submit" variant="outline" disabled={sending} onClick={() => (form.skipNext.current = true)}>
          Skip, just send
        </Button>
        <Button type="submit" disabled={sending || !form.slot} onClick={() => (form.skipNext.current = false)}>
          {sending ? 'Sending' : 'Send request'}
        </Button>
      </div>
    </div>
  );
}
