'use client';

import { useState, type DragEvent } from 'react';
import { FileStack, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { misErrorText, misUploadErrorText, useDraftMonth, useMisActions, useMisSetup, useMisUploads } from '@/hooks/use-mis';
import type { SkippedFileDto, StagedUploadDto } from '@/lib/mis/wire';
import { toastError, toastInfo } from '@/lib/toast-errors';
import { cn } from '@/lib/utils';
import { monthLong } from '../format';
import { FilePick, FileRow } from './FileRow';
import { FilesThisMonth } from './FilesThisMonth';
import { FILE_GROUPS, fileStates, filesIn, type EntomoKey, type FileDef, type HeldFile } from './upload-files';
import { useLegacyImport } from './use-legacy-import';
import { ZohoSalesRow, ZohoTbRow } from './ZohoSync';

/**
 * "Upload data · N of 5 in" in the MIS header opens a checklist panel with one button per file, in
 * the order to do them (owner, 3 Dec 2026), so a person who is not an accountant sees which file goes
 * where and what is still missing. Each row says what the file gives, where to get it, what is in
 * (the applied file's name) and its status: Done, Needed or Waiting (`fileStates` in
 * `upload-files.ts`).
 *
 *  1. **MIS set-up workbook**, once per client: the client's existing workbook, read by the same set-up
 *     import as the Dashboard's set-up card (`useLegacyImport`). Only people who manage the book get
 *     its button; others see the status.
 *  2. **Trial balance** and 3. **Client revenue**: each posts kind `accounts` and the server works out
 *     what the file is (`stageAccountsUpload`; a zip, or two files, is sorted file by file). Client
 *     revenue can also be read straight from Zoho Books ("Sync from Zoho", `ZohoSalesRow`); the trial
 *     balance's Sync from Zoho only explains that Zoho Books does not give it to apps yet.
 *  4. **Pay register** and 5. **Timesheet** from entomo. The server reads the two together (kind
 *     `timesheet` with `file` and `file2`), so a file picked alone is held here in the browser, its
 *     row marked "Chosen · waiting for the …" and the other row asked for; when the other one comes,
 *     both go up together. Both can also be picked at once from either row, and a zip from either row
 *     goes straight up. "Read it on its own" sends a held file alone, for the older single Cost-Centre
 *     TimeSheet Allocation sheet that holds both.
 *
 * Files, or one zip, dropped anywhere on the panel go up as `accounts`, which the server sorts (two
 * entomo files are read together as the month's timesheet). Every send follows one rule: one file
 * goes up as `file`, two as `file` and `file2`, one zip as `file` alone; more than two files, or a zip
 * beside other files, is refused before sending.
 *
 * One import can stage several uploads, each for its own month: the answer carries the first at the
 * top and the rest in `others`, and `onStaged` gets them as one list for the Dashboard to show with
 * Discard and Apply; the panel closes. Files in a zip that could not be used come back in `skipped`;
 * they are named in one toast and handed on with the staged uploads. "Files this month" opens the
 * month's uploads, where a staged file can be applied.
 */
export function UploadMenu({ bookId, month, onStaged }: { bookId: string; month: string; onStaged: (staged: StagedUploadDto[], skipped: SkippedFileDto[]) => void }) {
  const draft = useDraftMonth(bookId, month);
  const setup = useMisSetup(bookId);
  const uploads = useMisUploads(bookId, month);
  const actions = useMisActions(bookId, month);
  const legacy = useLegacyImport(bookId, month);
  const [open, setOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  // An entomo file picked alone waits here for the other one. It belongs to the book and month it was picked for.
  const [held, setHeld] = useState<(HeldFile & { at: string }) | null>(null);
  const at = `${bookId}|${month}`;
  const heldNow = held && held.at === at ? held : null;

  const states = fileStates(draft.data, setup.data, heldNow);
  const done = filesIn(states);
  const loading = !draft.data || !setup.data;
  const busy = actions.upload.isPending || legacy.pending;
  const files = uploads.data ?? [];

  const send = (kind: 'accounts' | 'timesheet', picked: File[]) => {
    // One zip goes up alone and the server opens it; a zip beside other files, or a third file, is refused here.
    const zips = picked.filter((f) => /\.zip$/i.test(f.name)).length;
    if (picked.length > 2 || (zips > 0 && picked.length > 1)) return toastError(zips ? 'A zip goes up on its own' : 'Too many files', misErrorText('too_many_files'));
    actions.upload.mutate(
      { kind, files: picked, month },
      {
        onSuccess: ({ others = [], skipped = [], ...first }) => {
          if (skipped.length) {
            const left = `${skipped.length} ${skipped.length === 1 ? 'file' : 'files'}${zips ? ' in the zip' : ''} ${skipped.length === 1 ? 'was' : 'were'} left out`;
            toastInfo(left, skipped.map((f) => `${f.fileName}: ${misErrorText(f.error)}`).join(' '));
          }
          if (kind === 'timesheet') setHeld(null);
          setOpen(false);
          onStaged([first, ...others], skipped);
        },
        onError: (e) => toastError(picked.length > 1 ? 'The files could not be read' : 'The file could not be read', misUploadErrorText(e, month)),
      },
    );
  };

  /**
   * A file from the pay register or timesheet row. Two files or a zip go up as they are. One file is
   * held until the other row's file comes, then the two go up together, the pay register first.
   */
  const pickEntomo = (key: EntomoKey, picked: File[]) => {
    if (picked.length > 1 || /\.zip$/i.test(picked[0].name)) return send('timesheet', picked);
    const other = heldNow && heldNow.key !== key ? heldNow : null;
    if (!other) return setHeld({ key, file: picked[0], at });
    setHeld(null);
    send('timesheet', key === 'pay' ? [picked[0], other.file] : [other.file, picked[0]]);
  };

  const synced = (staged: StagedUploadDto) => {
    setOpen(false);
    onStaged([staged], []);
  };

  const apply = (id: string) =>
    actions.applyUpload.mutate(id, {
      onSuccess: () => setFilesOpen(false),
      onError: (e) => toastError('Could not apply', e.message),
    });

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (dropped.length && !busy) send('accounts', dropped);
  };

  const pick = (def: FileDef) => <FilePick def={def} state={states[def.key]} disabled={busy} multiple onFiles={(f) => send('accounts', f)} />;
  const row = (def: FileDef) => {
    const state = states[def.key];
    switch (def.key) {
      case 'setup':
        return <FileRow key={def.key} def={def} state={state} actions={draft.data?.manages ? <FilePick def={def} state={state} disabled={busy} onFiles={(f) => legacy.run(f[0])} /> : null} />;
      case 'tb':
        return <ZohoTbRow key={def.key} def={def} state={state} upload={pick(def)} />;
      case 'sales':
        return <ZohoSalesRow key={def.key} bookId={bookId} month={month} def={def} state={state} upload={pick(def)} busy={busy} onStaged={synced} />;
      default: {
        const key = def.key;
        const waiting = heldNow?.key === key;
        return (
          <FileRow
            key={key}
            def={def}
            state={state}
            extra={
              waiting ? (
                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[12.5px]">
                  <Button
                    variant="link"
                    size="sm"
                    className="text-[12.5px]"
                    title="For the older single Cost-Centre TimeSheet Allocation sheet, which holds both"
                    disabled={busy}
                    onClick={() => send('timesheet', [heldNow.file])}
                  >
                    Read it on its own
                  </Button>
                  <Button variant="link" size="sm" className="text-[12.5px]" onClick={() => setHeld(null)}>
                    Clear
                  </Button>
                </div>
              ) : null
            }
            actions={<FilePick def={def} state={state} disabled={busy} multiple onFiles={(f) => pickEntomo(key, f)} />}
          />
        );
      }
    }
  };

  const pct = Math.round((done / 5) * 100);

  return (
    <>
      <Button size="sm" variant={!loading && done < 5 ? 'default' : 'secondary'} disabled={busy} onClick={() => setOpen(true)}>
        <Upload size={14} strokeWidth={1.8} aria-hidden />
        {busy ? 'Uploading…' : loading ? 'Upload data' : `Upload data · ${done} of 5 in`}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        size="lg"
        flush
        title={`Files for ${monthLong(month)}`}
        sub="Upload each file with its own button. Every file is checked and shown to you before it is used."
        right={
          <div className="hidden w-[140px] text-right text-[12.5px] text-ink-2 sm:block">
            {done} of 5 in
            <div role="progressbar" aria-label="Files in" aria-valuemin={0} aria-valuemax={5} aria-valuenow={done} className="mt-1 h-2 w-full overflow-hidden rounded-full bg-surface-sunken">
              <i className="block h-full rounded-full bg-positive" style={{ width: `${pct}%` }} />
            </div>
          </div>
        }
        footer={
          <>
            <Button size="sm" variant="secondary" onClick={() => setFilesOpen(true)}>
              <FileStack size={14} strokeWidth={1.8} aria-hidden />
              Files this month ({files.length})
            </Button>
            <span className="mr-auto text-[12.5px] text-ink-muted">Tip: you can also drop one zip with all the month&apos;s files on this panel.</span>
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
              Close
            </Button>
          </>
        }
      >
        <div
          role="group"
          aria-label="Files for the month"
          className={cn('min-h-full outline outline-2 -outline-offset-4 outline-transparent transition-[outline-color]', dragging && 'outline-brand')}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={onDrop}
        >
          <p className="px-4 pt-3 text-[12.5px] text-ink-2 sm:hidden">{done} of 5 in</p>
          {FILE_GROUPS.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <h3 className="border-b border-line-soft bg-surface-sunken px-4 py-2 text-[11.5px] font-medium uppercase tracking-[.06em] text-ink-muted md:px-5">{g.label}</h3>
              <ul>{g.files.map(row)}</ul>
            </div>
          ))}
        </div>
      </Modal>
      <Modal open={filesOpen} onOpenChange={setFilesOpen} title={`Uploads for ${monthLong(month)}`} sub="Every file uploaded this month, newest first. A file not applied yet can be applied here.">
        <FilesThisMonth files={files} month={month} onApply={apply} />
      </Modal>
    </>
  );
}
