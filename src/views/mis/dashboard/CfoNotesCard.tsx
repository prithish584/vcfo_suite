'use client';

import { useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Chip } from '@/components/ui/spectrum-chip';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useMisActions, useMisNotes, type NoteOptionsInput } from '@/hooks/use-mis';
import { AI_NOTICE_LABEL } from '@/lib/ask/ai-review';
import type { NoteCategory, NoteFlag } from '@/lib/mis/model';
import type { NoteDto } from '@/lib/mis/wire';
import { toastError } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { INPUT, LABEL } from '../ui';
import { GENERATE_STEPS, NOTE_CATEGORIES, categoryLabel } from './notes';

/**
 * CFO notes (docs/specs/mis/WIREFRAMES.md, A to D). "Generate notes" asks the AI for drafts; every
 * number in a draft is checked against the month's figures, and a draft with a number the MIS does
 * not hold ([!!]) cannot be accepted until someone edits it. Only accepted notes go into a
 * published version and the email. "Write my own" works with or without AI.
 */

type Editing = { id: string | null; category: NoteCategory; flag: NoteFlag; text: string };
const BLANK: Editing = { id: null, category: 'margin', flag: 'info', text: '' };

export function CfoNotesCard({ bookId, month, className }: { bookId: string; month: string; className?: string }) {
  const notes = useMisNotes(bookId, month);
  const actions = useMisActions(bookId, month);
  const [options, setOptions] = useState<NoteOptionsInput>({ tone: 'plain', count: 4, focus: [] });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [aiOff, setAiOff] = useState(false);

  const list = notes.data?.notes ?? [];
  const job = notes.data?.job ?? null;
  const running = job?.status === 'queued' || job?.status === 'running' || actions.generateNotes.isPending;
  const drafts = list.filter((n) => n.status === 'draft');
  const accepted = list.filter((n) => n.status === 'accepted');
  const readyDrafts = drafts.filter((n) => !(n.source === 'ai' && n.numberCheck === 'failed'));

  const generate = () =>
    actions.generateNotes.mutate(options, {
      onError: (e) => {
        if ((e as { code?: string }).code === 'ai_unavailable') setAiOff(true);
        toastError('Could not generate notes', e.message);
      },
    });
  const change = (id: string, c: Parameters<typeof actions.changeNote.mutate>[0]['change']) =>
    actions.changeNote.mutate({ id, change: c }, { onError: (e) => toastError('Could not save the note', e.message) });
  const acceptAll = async () => {
    for (const n of readyDrafts) await actions.changeNote.mutateAsync({ id: n.id, change: { action: 'accept' } }).catch((e: Error) => toastError('Could not accept a note', e.message));
  };
  const save = () => {
    if (!editing) return;
    const done = { onSuccess: () => setEditing(null), onError: (e: Error) => toastError('Could not save the note', e.message) };
    if (editing.id) actions.changeNote.mutate({ id: editing.id, change: { action: 'edit', text: editing.text, category: editing.category, flag: editing.flag } }, done);
    else actions.addNote.mutate({ category: editing.category, flag: editing.flag, text: editing.text }, done);
  };

  const toggleFocus = (c: NoteCategory) => setOptions((o) => ({ ...o, focus: o.focus.includes(c) ? o.focus.filter((x) => x !== c) : [...o.focus, c] }));
  // Why Save is off in the note dialog; the reason moves to the text box.
  const noteBlocker = firstBlocker([{ when: editing && !editing.text.trim(), reason: 'Write the note', to: 'cfo-note-text' }]);

  return (
    <DashSection title="CFO notes" meta={monthLabel(month)} className={className}>
      <div className="flex flex-col gap-3 text-[13px]">
        {running ? (
          <div className="flex flex-col gap-1.5" role="status">
            <p className="font-medium text-ink">Generating…</p>
            {GENERATE_STEPS.map((step, i) => (
              <p key={step} className="font-mono text-[12.5px] text-ink-muted">
                {i < 2 ? '[OK]' : i === 2 ? '[..]' : '[  ]'} {step}
              </p>
            ))}
          </div>
        ) : null}

        {job?.status === 'failed' && !running ? (
          <p className="text-danger">{job.error === 'ai_unavailable' ? 'AI notes are not set up here. Write your own notes.' : `The last run failed: ${job.error ?? 'unknown error'}`}</p>
        ) : null}

        {list.length === 0 && !running ? (
          <div className="flex flex-col gap-3">
            <p className="text-ink">Nothing yet for {monthLabel(month)}.</p>
            <p className="text-ink-muted">Short notes on what changed and what needs a decision.</p>
            <div className="grid grid-cols-2 gap-2">
              <label className={LABEL}>
                Tone
                <select className={INPUT} value={options.tone} onChange={(e) => setOptions((o) => ({ ...o, tone: e.target.value as NoteOptionsInput['tone'] }))}>
                  <option value="plain">CFO, short</option>
                  <option value="board">Board pack, formal</option>
                </select>
              </label>
              <label className={LABEL}>
                Notes
                <select className={INPUT} value={options.count} onChange={(e) => setOptions((o) => ({ ...o, count: Number(e.target.value) }))}>
                  {[3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {`Up to ${n}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset className="flex flex-wrap gap-x-3 gap-y-1">
              <legend className="mb-1 text-[12.5px] font-medium text-ink-2">Focus first (optional)</legend>
              {NOTE_CATEGORIES.filter((c) => c.value !== 'other').map((c) => (
                <label key={c.value} className="flex items-center gap-1.5 text-ink">
                  <input type="checkbox" checked={options.focus.includes(c.value)} onChange={() => toggleFocus(c.value)} />
                  {c.label}
                </label>
              ))}
            </fieldset>
          </div>
        ) : null}

        {list.length > 0 ? (
          <>
            {drafts.some((n) => n.source === 'ai') ? (
              <div className="flex items-center gap-2">
                <Chip tone="violet">{AI_NOTICE_LABEL}</Chip>
                <span className="text-ink-muted">Review before sending.</span>
              </div>
            ) : null}
            <ol className="flex flex-col divide-y divide-line-soft">
              {list.map((n, i) => (
                <NoteItem key={n.id} n={n} i={i} onAccept={() => change(n.id, { action: 'accept' })} onDrop={() => change(n.id, { action: 'drop' })} onEdit={() => setEditing({ id: n.id, category: n.category, flag: n.flag, text: n.text })} />
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-ink-muted">{`Accepted ${accepted.length} of ${list.length}`}</span>
              {readyDrafts.length > 0 ? (
                <Button size="sm" onClick={acceptAll} disabled={actions.changeNote.isPending}>
                  Accept all [OK]
                </Button>
              ) : null}
            </div>
          </>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {!aiOff ? (
            <Button size="sm" variant={list.length ? 'outline' : 'default'} onClick={generate} disabled={running}>
              {list.length ? 'Regenerate drafts' : 'Generate notes'}
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => setEditing(BLANK)}>
            Write my own
          </Button>
        </div>
      </div>

      <Modal
        open={Boolean(editing)}
        onOpenChange={(o) => (o ? null : setEditing(null))}
        title={editing?.id ? 'Edit note' : 'Write a note'}
        sub="Your words go out as written; the number check is for AI drafts only."
        footer={
          <>
            <SubmitBlockNote id="cfo-note-why" blocker={noteBlocker} className="mr-auto" />
            <Button
              onClick={save}
              disabled={Boolean(noteBlocker) || !editing || actions.changeNote.isPending || actions.addNote.isPending}
              aria-describedby={noteBlocker ? 'cfo-note-why' : undefined}
            >
              Save
            </Button>
          </>
        }
      >
        {editing ? (
          <div className="flex flex-col gap-3">
            <label className={LABEL}>
              Category
              <select className={INPUT} value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value as NoteCategory })}>
                {NOTE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="flex gap-4 text-[13px] text-ink">
              <legend className="mb-1 text-[12.5px] font-medium text-ink-2">Flag</legend>
              {(['info', 'needs_decision'] as const).map((f) => (
                <label key={f} className="flex items-center gap-1.5">
                  <input type="radio" name="note-flag" checked={editing.flag === f} onChange={() => setEditing({ ...editing, flag: f })} />
                  {f === 'info' ? 'Info' : 'Needs decision'}
                </label>
              ))}
            </fieldset>
            <label className={LABEL}>
              Text
              <textarea id="cfo-note-text" className={`${INPUT} h-28 py-2`} maxLength={600} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
            </label>
          </div>
        ) : null}
      </Modal>
    </DashSection>
  );
}

function NoteItem({ n, i, onAccept, onDrop, onEdit }: { n: NoteDto; i: number; onAccept: () => void; onDrop: () => void; onEdit: () => void }) {
  const blocked = n.source === 'ai' && n.numberCheck === 'failed';
  return (
    <li className="flex flex-col gap-1.5 py-2.5">
      <div className="flex items-center gap-2">
        <span className="font-mono text-ink-muted">{i + 1}</span>
        <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">{categoryLabel(n.category)}</span>
        <span className="ml-auto">{n.flag === 'needs_decision' ? <Chip tone="warn">needs decision</Chip> : <Chip tone="idle">info</Chip>}</span>
      </div>
      <p className="text-ink">{n.text}</p>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        {n.source === 'ai' ? (
          blocked ? <span className="font-mono text-danger">[!!] a number is not in the MIS; edit before accepting</span> : <span className="font-mono text-positive">[OK] numbers</span>
        ) : (
          <span className="text-ink-muted">{n.source === 'manual' ? 'Written by hand' : 'AI draft, edited'}</span>
        )}
        <span className="ml-auto flex gap-1.5">
          {n.status === 'accepted' ? (
            <Chip tone="ok">Accepted</Chip>
          ) : (
            <Button size="sm" onClick={onAccept} disabled={blocked} title={blocked ? 'Edit the note first' : undefined}>
              Accept
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onEdit}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" onClick={onDrop}>
            Drop
          </Button>
        </span>
      </div>
    </li>
  );
}
