'use client';

import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isValidGstin } from '@/lib/gst-lookup/validate';
import type { NormalizedGstData } from '@/lib/gst-lookup/types';

const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;

/**
 * GSTIN and CIN for a company that is already incorporated (owner taste pass: the lookup lives
 * where the project is created, not in the sidebar). "Fetch" reads the GSTIN through the existing
 * `/api/tools/gst-lookup` and fills the legal name and the registered address; the CIN is typed,
 * since no MCA provider reads it. Every field can always be typed by hand.
 */
export function CreateProjectNumbersLookup({
  gstin,
  setGstin,
  cin,
  setCin,
  onFound,
}: {
  gstin: string;
  setGstin: (value: string) => void;
  cin: string;
  setCin: (value: string) => void;
  onFound: (data: { legalName: string; address: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const gstinOk = isValidGstin(gstin);
  const cinBad = cin.trim().length > 0 && !CIN_REGEX.test(cin.trim());

  async function fetchGstin() {
    if (!gstinOk || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch('/api/tools/gst-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gstin: gstin.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: NormalizedGstData; error?: string };
      if (!res.ok || !body.ok || !body.data) {
        setNote('Not found. Type the details below.');
        return;
      }
      onFound({ legalName: body.data.legalName || body.data.tradeName, address: body.data.principalAddress });
      setNote(`Filled from GST · ${body.data.status || 'status unknown'}`);
    } catch {
      setNote('Lookup failed. Type the details below.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor="create-gstin" className="text-[12px] text-ink-muted">
          GSTIN
        </Label>
        <div className="mt-2 flex gap-2">
          <Input
            id="create-gstin"
            value={gstin}
            onChange={(e) => setGstin(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void fetchGstin();
              }
            }}
            placeholder="29ABCDE1234F1Z5"
            maxLength={15}
            className="h-11 font-mono text-[14px] uppercase"
            autoComplete="off"
          />
          <Button type="button" variant="secondary" className="h-11" disabled={!gstinOk || busy} onClick={() => void fetchGstin()}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />}
            Fetch
          </Button>
        </div>
        {note ? <p className="mt-1.5 text-[12px] text-ink-muted">{note}</p> : null}
      </div>
      <div>
        <Label htmlFor="create-cin" className="text-[12px] text-ink-muted">
          CIN
        </Label>
        <Input
          id="create-cin"
          value={cin}
          onChange={(e) => setCin(e.target.value)}
          placeholder="U12345KA2024PTC123456"
          maxLength={21}
          className="mt-2 h-11 font-mono text-[14px] uppercase"
          aria-invalid={cinBad}
          autoComplete="off"
        />
        {cinBad ? <p className="mt-1.5 text-[12px] text-danger">21 characters, for example U12345KA2024PTC123456</p> : null}
      </div>
    </div>
  );
}
