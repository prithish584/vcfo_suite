'use client';

import { useRef, type ReactNode } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/spectrum-chip';
import type { FileDef, FileState } from './upload-files';

const CHIP: Record<FileState['status'], { tone: 'ok' | 'bad' | 'warn' | 'idle'; word: string } | null> = {
  done: { tone: 'ok', word: 'Done' },
  needed: { tone: 'bad', word: 'Needed' },
  waiting: { tone: 'warn', word: 'Waiting' },
  loading: null,
};

/**
 * One file of the Upload data panel: its number, title, what it gives and where to get it, what is
 * in (in mono, with a tick), its status chip and its buttons. From 640px the chip and the buttons
 * sit in their own columns; on a phone they drop under the text.
 */
export function FileRow({ def, state, actions, extra }: { def: FileDef; state: FileState; actions: ReactNode; extra?: ReactNode }) {
  const chip = CHIP[state.status];
  return (
    <li
      aria-label={def.title}
      className="grid grid-cols-[28px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2 border-b border-line-soft px-4 py-3 last:border-b-0 sm:grid-cols-[28px_minmax(0,1fr)_104px_auto] md:px-5"
    >
      <span className="grid h-7 w-7 place-items-center self-start rounded-full bg-brand-soft text-[13px] font-medium text-brand-text sm:self-center" aria-hidden>
        {def.n}
      </span>
      <div className="min-w-0">
        <p className="text-[14px] font-medium text-ink">{def.title}</p>
        <p className="mt-0.5 text-[12.5px] leading-snug text-ink-muted">{def.gives}</p>
        {def.from ? <p className="text-[12.5px] leading-snug text-ink-muted">From: {def.from}</p> : null}
        {state.name ? (
          <p className={`mt-1 truncate font-mono text-[12px] ${state.status === 'done' ? 'text-positive' : 'text-ink-2'}`} title={state.name}>
            {state.status === 'done' ? '✓ ' : ''}
            {state.name}
          </p>
        ) : null}
        {state.note ? <p className="mt-1 text-[12.5px] text-warning">{state.note}</p> : null}
        {extra}
      </div>
      <div className="col-start-2 sm:col-start-auto">
        {chip ? (
          <Chip raw tone={chip.tone}>
            {chip.word}
          </Chip>
        ) : null}
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-auto sm:justify-end">{actions}</div>
    </li>
  );
}

/**
 * A row's own file button: Upload while the file is needed (the main button), Replace once it is
 * in, Change while it waits for its pair. The hidden input carries the file's name for screen
 * readers. `multiple` lets the accounts and entomo rows take two files, or one zip, at once.
 */
export function FilePick({ def, state, disabled, multiple, onFiles }: { def: FileDef; state: FileState; disabled?: boolean; multiple?: boolean; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const verb = state.status === 'done' ? 'Replace' : state.status === 'waiting' ? 'Change' : 'Upload';
  return (
    <>
      <Button size="sm" variant={verb === 'Upload' ? 'default' : 'secondary'} disabled={disabled} aria-label={`${verb}: ${def.title}`} onClick={() => input.current?.click()}>
        {verb === 'Upload' ? <Upload size={14} strokeWidth={1.8} aria-hidden /> : null}
        {verb}
      </Button>
      <input
        ref={input}
        type="file"
        accept={def.accept}
        multiple={multiple}
        className="hidden"
        aria-label={def.inputLabel}
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (picked.length) onFiles(picked);
        }}
      />
    </>
  );
}
