'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Loader2, Upload, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One upload slot as a large drop box (owner taste pass): an icon, the name, and its status below
 * (the file taken, "Uploading…", or the hint). Click or drop a file on it. Used in a grid wherever a
 * screen takes several files: the labour register inputs and the checklist step file fields.
 * Anything extra (a Columns link, a Remove button, a warning) goes in `footer`, below the box.
 */
export function UploadTile({
  label,
  hint,
  fileName,
  detail,
  busy = false,
  disabled = false,
  required = false,
  error,
  accept,
  icon: Icon = Upload,
  footer,
  labelAddon,
  onPick,
  inputId,
  inputProps,
  className,
}: {
  label: string;
  /** Shown when no file is in the slot yet. */
  hint?: ReactNode;
  /** The file in the slot, if any. */
  fileName?: string | null;
  /** One line under the file name (rows read, sheet). */
  detail?: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  required?: boolean;
  error?: ReactNode;
  accept?: string;
  icon?: LucideIcon;
  footer?: ReactNode;
  /** Sits right after the name (a warning button); a button inside the label does not open the picker. */
  labelAddon?: ReactNode;
  onPick: (file: File) => void;
  /** The input's id, when a label elsewhere points at it. */
  inputId?: string;
  /** Extra attributes for the file input (aria-invalid, aria-describedby). */
  inputProps?: Record<string, unknown>;
  className?: string;
}) {
  const ownId = useId();
  const id = inputId ?? ownId;
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const off = disabled || busy;

  function take(files: FileList | null) {
    const file = files?.[0];
    if (file && !off) onPick(file);
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label
        htmlFor={id}
        onDragOver={(e) => {
          if (off) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files);
        }}
        className={cn(
          'flex min-h-[124px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-1.5 px-4 py-4 text-center transition-colors',
          fileName
            ? 'border-positive/50 bg-positive-soft/40'
            : 'border-line-strong bg-surface-raised hover:border-brand-line hover:bg-brand-soft/40',
          over && 'border-brand bg-brand-soft',
          error && 'border-danger',
          off && 'cursor-not-allowed opacity-60',
        )}
      >
        <span
          className={cn(
            'grid h-9 w-9 place-items-center rounded-lg',
            fileName ? 'bg-positive-soft text-positive' : 'bg-brand-soft text-brand-text',
          )}
          aria-hidden
        >
          {busy ? (
            <Loader2 className="h-[18px] w-[18px] animate-spin" />
          ) : fileName ? (
            <CheckCircle2 className="h-[18px] w-[18px]" strokeWidth={1.8} />
          ) : (
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.7} />
          )}
        </span>
        <span className="text-[13.5px] font-semibold text-ink">
          {label}
          {required ? <span className="ml-1 text-danger" aria-label="required">*</span> : null}
          {labelAddon ? <span className="ml-1 inline-flex align-middle">{labelAddon}</span> : null}
        </span>
        <span className="w-full min-w-0 text-[12px] text-ink-muted">
          {busy ? (
            'Uploading…'
          ) : fileName ? (
            <>
              <span className="block truncate font-mono text-ink-2" title={fileName}>
                {fileName}
              </span>
              {detail ? <span className="block truncate">{detail}</span> : null}
            </>
          ) : (
            (hint ?? 'Drop a file or click to choose')
          )}
        </span>
        <input
          id={id}
          ref={input}
          type="file"
          accept={accept}
          className="sr-only"
          disabled={off}
          {...inputProps}
          onChange={(e) => {
            take(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      {error ? (
        <p className="m-0 text-[12px] text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {footer}
    </div>
  );
}
