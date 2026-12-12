'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';

/** A PDF ready to show and save. */
export type PreviewFile = { blob: Blob; fileName: string };

/**
 * The preview before a PDF download (owner, 12 Dec 2026: "when I click on the download button, it
 * should show me the preview rather than directly downloading it"). It asks for the file once when
 * it opens, shows it in the browser's own PDF view (page arrows, zoom), and Download PDF saves the
 * same file. Nothing is saved until Download PDF is pressed.
 */
export function PdfPreviewModal({
  open,
  onOpenChange,
  title,
  chips,
  load,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Short facts beside the title, such as the client and the FY. */
  chips?: readonly string[];
  /** Makes the PDF. Called once each time the preview opens. */
  load: () => Promise<PreviewFile>;
}) {
  const [file, setFile] = useState<PreviewFile | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setFile(null);
    setError(null);
    load()
      .then((f) => {
        if (live) setFile(f);
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : 'The PDF could not be made');
      });
    return () => {
      live = false;
    };
    // `load` is a new function on every render of the page; the preview asks once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    // The PDF type lets the browser show the file in its own PDF view.
    const next = URL.createObjectURL(new Blob([file.blob], { type: 'application/pdf' }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const save = () => {
    if (!file || !url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = file.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      eyebrow="Preview"
      title={title}
      description="A preview of the PDF before you download it."
      sub={(chips ?? []).filter(Boolean).map((c) => (
        <span key={c} className="rounded-full bg-surface-sunken px-2 py-0.5 text-[12px] text-ink-2">
          {c}
        </span>
      ))}
      flush
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={save} disabled={!url}>
            <Download aria-hidden />
            Download PDF
          </Button>
        </>
      }
    >
      <div className="h-[68vh] min-h-[420px] bg-surface-sunken">
        {error ? (
          <p className="p-6 text-[13px] text-danger" role="alert">
            {error}
          </p>
        ) : url ? (
          <iframe title={`${title} preview`} src={`${url}#view=FitH`} className="h-full w-full border-0" />
        ) : (
          <p className="p-6 text-[13px] text-ink-muted" role="status">
            Making the PDF…
          </p>
        )}
      </div>
    </Modal>
  );
}
