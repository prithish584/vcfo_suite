'use client';

import { useQuery } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { DocumentsBlock } from '@/components/documents/DocumentsBlock';
import { downloadFilingProofs, proofItems, proofsZipPath } from '@/components/documents/record-documents';
import { cn } from '@/lib/utils';

/**
 * The read dialog of a filing's proof (prototype `ProofDialog`): the client as the
 * eyebrow, Filed on and Reference, and the shared Documents block: one row per proof file
 * with Download and Open in new tab, and "Download all" as one ZIP. It reads the scoped
 * `GET /api/client/compliances/:id/proofs` list. Writers get an Edit button that opens the
 * proof and details editor.
 */

export interface ProofFile {
  id: string;
  fileName: string;
  kind: string;
  uploadedAt: string;
}

/** Fetch the proof list of one filing (the editor shares the query key). */
function useFilingProofs(instanceId: string, enabled = true) {
  return useQuery({
    queryKey: ['filing-proofs', instanceId],
    enabled,
    queryFn: async () => {
      const res = await fetch(`/api/client/compliances/${encodeURIComponent(instanceId)}/proofs`);
      if (!res.ok) throw new Error('Could not load the proofs');
      return ((await res.json()) as { proofs?: ProofFile[] }).proofs ?? [];
    },
  });
}

/** Download every proof of a filing without leaving the page (one file, or one ZIP). */
export const downloadAllProofs = downloadFilingProofs;

export function FilingProofDialog({
  open,
  onOpenChange,
  instanceId,
  title,
  eyebrow,
  facts,
  onEdit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  instanceId: string;
  /** "GSTR-3B · Sep 2026". */
  title: string;
  /** The client's name. */
  eyebrow?: string;
  /** Filed on and Reference, already formatted. */
  facts: Array<{ k: string; v: string; mono?: boolean }>;
  /** Writers only: open the proof and details editor. */
  onEdit?: () => void;
}) {
  const proofs = useFilingProofs(instanceId, open);
  const files = proofs.data ?? [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-0 p-0">
        <DialogHeader className="border-b border-line-soft px-5 pb-3 pt-5">
          {eyebrow ? <DialogDescription className="text-[12.5px] text-ink-muted">{eyebrow}</DialogDescription> : null}
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 border-b border-line-soft px-5 py-4 text-[13.5px]">
          {facts.map((f) => (
            <div key={f.k} className="contents">
              <dt className="text-ink-muted">{f.k}</dt>
              <dd className={cn('min-w-0 truncate text-ink', f.mono && 'font-mono text-[13px]')}>{f.v}</dd>
            </div>
          ))}
        </dl>
        <DocumentsBlock
          variant="plain"
          title="Proof"
          items={proofItems(instanceId, files)}
          loading={proofs.isPending}
          error={proofs.isError ? 'Could not load the proofs' : null}
          zipUrl={proofsZipPath(instanceId)}
          empty="No proof uploaded"
        />
        {onEdit ? (
          <DialogFooter className="gap-2 border-t border-line-soft px-5 py-3">
            <Button variant="secondary" onClick={onEdit}>
              <Pencil aria-hidden />
              Edit
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
