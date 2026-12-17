'use client';

import { useState } from 'react';

/**
 * Posts one "Book a demo" request to `/api/public/demo-request` (G-30). The route stores it in
 * `demo_requests` (the super admin Growth screen reads it), emails the firm and sends the person a
 * confirmation. The Book a demo
 * dialog and the /contact form share this hook, so both send the same body and show the same
 * error words. `website` is the honeypot: hidden from people, filled by bots.
 */
const DEMO_REQUEST_URL = '/api/public/demo-request';

export interface DemoRequestBody {
  name: string;
  email: string;
  company: string;
  phone: string;
  message?: string;
  /** The picked demo slot (ISO), when the person picked one. */
  slot?: string;
  website: string;
}

export type DemoRequestState = 'idle' | 'sending' | 'sent';

const FAILED = 'Could not send the request. Try again.';

export function useDemoRequest() {
  const [state, setState] = useState<DemoRequestState>('idle');
  const [error, setError] = useState<string | null>(null);
  /** The error code of the last failed send, such as `slot_taken`. */
  const [code, setCode] = useState<string | null>(null);
  const [bookedSlot, setBookedSlot] = useState<string | null>(null);

  async function send(body: DemoRequestBody): Promise<{ ok: boolean; code: string | null }> {
    setState('sending');
    setError(null);
    setCode(null);
    try {
      const res = await fetch(DEMO_REQUEST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; slotStart?: string | null };
      if (!res.ok) {
        setCode(data.code ?? null);
        setError(data.error || FAILED);
        setState('idle');
        return { ok: false, code: data.code ?? null };
      }
      setBookedSlot(data.slotStart ?? null);
      setState('sent');
      return { ok: true, code: null };
    } catch {
      setError(FAILED);
      setState('idle');
      return { ok: false, code: null };
    }
  }

  function reset() {
    setState('idle');
    setError(null);
    setCode(null);
    setBookedSlot(null);
  }

  return { state, error, code, bookedSlot, send, reset };
}
