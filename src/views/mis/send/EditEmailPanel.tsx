'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Switch } from '@/components/ui/switch';
import {
  DEFAULT_MIS_EMAIL,
  MIS_EMAIL_FIGURE_LABELS,
  MIS_EMAIL_FIGURES,
  MIS_EMAIL_MAX_FIGURES,
  MIS_EMAIL_MAX_PICKED,
  misEmailChanges,
  resolveMisEmail,
  templateOf,
  type MisEmailEdits,
} from '@/lib/mis/email-template';
import type { MisEmailFigure, MisEmailTemplate, MisSnapshot } from '@/lib/mis/model';
import { clientHealth } from '@/lib/mis/section-views';
import { cn } from '@/lib/utils';
import { INPUT, LABEL } from '../ui';

/**
 * The Send dialog's Edit email tab (owner, 10 Dec 2026: "anyone can change what they want to send").
 * The sender changes the greeting and sign-off, picks one to four figures, turns the change on last
 * month, the headline sentence and the client health line on or off, and chooses and rewords the
 * notes that need a decision. Amounts are never typed: they always come from the month.
 */

type Pick = { on: boolean; text: string; original: string };

const DEFAULT_PICKED = 2;

function picksFrom(snapshot: MisSnapshot | null): Pick[] {
  return (snapshot?.notes ?? []).filter((n) => n.flag === 'needs_decision').map((n, i) => ({ on: i < DEFAULT_PICKED, text: n.text, original: n.text }));
}

export function useEmailEdits(open: boolean, snapshot: MisSnapshot | null, saved: MisEmailTemplate | null, loaded: boolean) {
  const [t, setT] = useState<Required<MisEmailTemplate>>(DEFAULT_MIS_EMAIL);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [save, setSave] = useState(true);
  const filled = useRef(false);

  // The client's saved template fills the tab once each time the dialog opens.
  useEffect(() => {
    if (!open) {
      filled.current = false;
      return;
    }
    if (filled.current || !loaded) return;
    filled.current = true;
    setT(resolveMisEmail(saved));
    setSave(true);
  }, [open, loaded, saved]);
  useEffect(() => setPicks(picksFrom(snapshot)), [snapshot]);

  const picksChanged = picks.some((p, i) => p.on !== i < DEFAULT_PICKED || p.text.trim() !== p.original);
  const edits = useMemo<MisEmailEdits>(
    () => ({
      ...t,
      decisions: picksChanged ? picks.flatMap((p, index) => (p.on ? [{ index, ...(p.text.trim() !== p.original ? { text: p.text.trim() } : {}) }] : [])) : undefined,
    }),
    [t, picks, picksChanged],
  );
  const changes = misEmailChanges(t) + (picksChanged ? 1 : 0);
  const differsFromSaved = JSON.stringify(templateOf(t)) !== JSON.stringify(templateOf(saved ?? {}));

  return {
    template: t,
    set: <K extends keyof MisEmailTemplate>(key: K, value: Required<MisEmailTemplate>[K]) => setT((prev) => ({ ...prev, [key]: value })),
    picks,
    setPick: (index: number, patch: Partial<Pick>) => setPicks((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p))),
    reset: () => (setT(DEFAULT_MIS_EMAIL), setPicks(picksFrom(snapshot))),
    edits,
    changes,
    differsFromSaved,
    save,
    setSave,
  };
}

export type EmailEdits = ReturnType<typeof useEmailEdits>;

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={cn('flex items-center justify-between gap-3 py-1.5 text-[13px] text-ink', disabled && 'opacity-60')}>
      <span>
        {label}
        {hint ? <span className="block text-[12px] text-ink-muted">{hint}</span> : null}
      </span>
      <Switch size="sm" aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
}

const SECTION = 'mb-2 mt-4 flex items-center justify-between text-[12px] font-medium uppercase tracking-[0.06em] text-ink-muted first:mt-0';

export function EditEmailPanel({ edit, snapshot }: { edit: EmailEdits; snapshot: MisSnapshot | null }) {
  const { template: t } = edit;
  const [editing, setEditing] = useState<number | null>(null);
  const health = useMemo(() => (snapshot ? clientHealth(snapshot) : null), [snapshot]);
  const pickedCount = edit.picks.filter((p) => p.on).length;

  const toggleFigure = (f: MisEmailFigure) => {
    const on = t.figures.includes(f);
    if (on && t.figures.length === 1) return;
    if (!on && t.figures.length >= MIS_EMAIL_MAX_FIGURES) return;
    // Keep the standard order, so the tiles read the same way every month.
    edit.set('figures', on ? t.figures.filter((x) => x !== f) : MIS_EMAIL_FIGURES.filter((x) => x === f || t.figures.includes(x)));
  };

  return (
    <div className="flex flex-col">
      <div className={SECTION}>
        <span>Text</span>
        <button type="button" className="text-[12.5px] font-medium normal-case tracking-normal text-brand-text hover:underline" onClick={edit.reset}>
          Reset to default
        </button>
      </div>
      <div className="flex flex-col gap-3">
        <label className={LABEL}>
          Greeting
          <input className={INPUT} value={t.greeting} maxLength={200} placeholder={`Dear ${snapshot?.orgName ?? 'client'} team,`} onChange={(e) => edit.set('greeting', e.target.value)} />
        </label>
        <label className={LABEL}>
          Sign-off
          <textarea className={`${INPUT} h-16 py-2`} value={t.signOff} maxLength={500} placeholder={'Regards,\nYour name'} onChange={(e) => edit.set('signOff', e.target.value)} />
        </label>
      </div>

      <div className={SECTION}>
        <span>Figures</span>
        <span className="normal-case tracking-normal">Pick 1 to {MIS_EMAIL_MAX_FIGURES}</span>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Figures">
        {MIS_EMAIL_FIGURES.map((f) => {
          const on = t.figures.includes(f);
          const locked = (on && t.figures.length === 1) || (!on && t.figures.length >= MIS_EMAIL_MAX_FIGURES);
          return (
            <button
              key={f}
              type="button"
              aria-pressed={on}
              disabled={locked}
              onClick={() => toggleFigure(f)}
              className={cn(
                'inline-flex h-7 items-center gap-1 rounded-full border px-3 text-[12.5px] transition-colors disabled:cursor-not-allowed',
                on ? 'border-brand/40 bg-brand-soft font-medium text-brand-text' : 'border-line bg-surface-raised text-ink hover:border-line-strong',
                locked && !on && 'opacity-50',
              )}
            >
              {on ? '✓ ' : ''}
              {MIS_EMAIL_FIGURE_LABELS[f]}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex flex-col">
        <Toggle label="Change on last month" checked={t.showChange} onChange={(v) => edit.set('showChange', v)} />
        <Toggle label="Headline sentence" checked={t.showHeadline} onChange={(v) => edit.set('showHeadline', v)} />
        <Toggle
          label="Client health (Good · Average · Bad)"
          hint={health ? `${health.good} good · ${health.average} average · ${health.bad} bad this month` : 'Needs the month’s sales file'}
          checked={t.showHealth}
          onChange={(v) => edit.set('showHealth', v)}
        />
      </div>

      <div className={SECTION}>
        <span>Needs your decision</span>
        {edit.picks.length ? <span className="normal-case tracking-normal">Up to {MIS_EMAIL_MAX_PICKED}</span> : null}
      </div>
      {edit.picks.length ? (
        <ul className="flex flex-col">
          {edit.picks.map((p, i) => (
            <li key={i} className="border-t border-line-soft py-2 first:border-t-0">
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-[3px]"
                  aria-label={`Send note ${i + 1}`}
                  checked={p.on}
                  disabled={!p.on && pickedCount >= MIS_EMAIL_MAX_PICKED}
                  onChange={() => edit.setPick(i, { on: !p.on })}
                />
                <span className="flex-1 text-[13px] leading-[18px] text-ink">{p.text || p.original}</span>
                <button type="button" className="text-[12.5px] text-brand-text hover:underline" onClick={() => setEditing(editing === i ? null : i)}>
                  {editing === i ? 'Done' : 'Edit'}
                </button>
              </div>
              {editing === i ? (
                <textarea
                  aria-label={`Wording of note ${i + 1}`}
                  className={`${INPUT} mt-2 h-20 py-2`}
                  maxLength={1000}
                  value={p.text}
                  onChange={(e) => edit.setPick(i, { text: e.target.value })}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12.5px] text-ink-muted">No accepted CFO note is marked &ldquo;needs decision&rdquo; this month, so the email has no such section.</p>
      )}
      <p className="mt-3 rounded-md bg-surface-sunken px-3 py-2 text-[12.5px] leading-[17px] text-ink-muted">
        Figures always come from the month and cannot be typed over. Salaries per person are never in the email. A reworded note changes this email only.
      </p>
    </div>
  );
}
