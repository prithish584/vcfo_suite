'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { istSlotLabel } from '@/lib/growth/demo-slots';
import { DemoSlotPicker } from './DemoSlotPicker';

/** The /demo/time page's picker: saves the chosen slot through the signed link. */
export function DemoTimeChooser({ token, firstName, current }: { token: string; firstName: string; current: string | null }) {
  const [booked, setBooked] = useState<string | null>(current);
  const [pick, setPick] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [done, setDone] = useState(false);

  async function save() {
    if (!pick) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/public/demo-booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ t: token, slot: pick }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; slotStart?: string };
      if (!res.ok) {
        setError(data.error || 'Could not save the time. Try again.');
        if (data.code === 'slot_taken' || data.code === 'slot_gone') {
          setPick(null);
          setVersion((n) => n + 1);
        }
        return;
      }
      setBooked(data.slotStart ?? pick);
      setPick(null);
      setDone(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-xl font-medium">{booked ? 'Change your demo time' : 'Pick a time for your demo'}</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Hi {firstName}.{' '}
          {booked ? `Your demo is booked for ${istSlotLabel(booked)}.` : 'Pick any free 30-minute slot below.'}
        </p>
      </div>
      {done ? (
        <p className="rounded-md border border-line bg-surface-raised p-3 text-sm" role="status">
          Saved. We have emailed you the new time and a calendar invite.
        </p>
      ) : null}
      <DemoSlotPicker value={pick} onChange={setPick} refreshKey={version} />
      {error ? (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button onClick={() => void save()} disabled={!pick || saving}>
          {saving ? 'Saving' : booked ? 'Move to this time' : 'Book this time'}
        </Button>
      </div>
    </div>
  );
}
