'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FolderOpen, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DocumentsBlock, type DocumentsBlockItem } from '@/components/documents/DocumentsBlock';
import { downloadFile } from '@/lib/open-file';
import { toastInfo } from '@/lib/toast-errors';
import type { MeetingDocumentDto } from '@/lib/board-meetings/wire';

/**
 * The Documents block wired to each kind of record: a registration (every file and version,
 * from `/api/registrations/:stepId/documents`), and a filing's proof (from the proofs routes).
 * Board-meeting papers build their rows from the meeting they already hold.
 */

/* ------------------------------------------------------------- registrations */

export interface RegistrationDocumentDto {
  id: string;
  fileName: string;
  uploadedAt: string | null;
  source: 'sbc' | 'client';
  certificate: boolean;
  current: boolean;
  downloadUrl: string;
  openUrl: string | null;
}

function registrationQuery(stepId: string, engagementId?: string | null): string {
  return engagementId ? `?engagementId=${encodeURIComponent(engagementId)}` : '';
}

export function registrationDocumentsPath(stepId: string, engagementId?: string | null): string {
  return `/api/registrations/${encodeURIComponent(stepId)}/documents${registrationQuery(stepId, engagementId)}`;
}

export function registrationDocumentsZipPath(stepId: string, engagementId?: string | null): string {
  return `/api/registrations/${encodeURIComponent(stepId)}/documents/zip${registrationQuery(stepId, engagementId)}`;
}

const LOAD_ERROR: Record<string, string> = {
  forbidden: 'You do not have access to these documents.',
  not_found: 'This registration could not be found.',
};

/** Every document of one registration. Staff name the engagement; a client leaves it out. */
export function useRegistrationDocuments(opts: { stepId: string; engagementId?: string | null; enabled?: boolean }) {
  const engagementId = opts.engagementId?.trim() || null;
  return useQuery({
    queryKey: ['registration-documents', engagementId ?? 'mine', opts.stepId],
    enabled: opts.enabled ?? true,
    staleTime: 30_000,
    retry: false,
    queryFn: async (): Promise<RegistrationDocumentDto[]> => {
      const res = await fetch(registrationDocumentsPath(opts.stepId, engagementId), { cache: 'no-store' });
      const out = (await res.json().catch(() => ({}))) as { documents?: RegistrationDocumentDto[]; error?: string };
      if (!res.ok) throw new Error(LOAD_ERROR[out.error ?? ''] ?? 'The documents could not be loaded.');
      return out.documents ?? [];
    },
  });
}

/** Rows for the block: the certificate first, then the newest; who sent it and old versions in the meta. */
export function registrationItems(docs: readonly RegistrationDocumentDto[]): DocumentsBlockItem[] {
  return docs.map((d) => ({
    id: d.id,
    name: d.fileName,
    date: d.uploadedAt,
    meta: [d.certificate ? 'Certificate' : null, d.source === 'client' ? 'From the client' : null, d.current ? null : 'Earlier version']
      .filter(Boolean)
      .join(' · '),
    downloadUrl: d.downloadUrl,
    openUrl: d.openUrl,
  }));
}

export function RegistrationDocuments({
  stepId,
  engagementId,
  variant = 'card',
  enabled = true,
}: {
  stepId: string;
  /** Staff must name the engagement; a client leaves it out. */
  engagementId?: string | null;
  variant?: 'card' | 'plain';
  enabled?: boolean;
}) {
  const q = useRegistrationDocuments({ stepId, engagementId, enabled });
  return (
    <DocumentsBlock
      variant={variant}
      items={registrationItems(q.data ?? [])}
      loading={q.isPending && enabled}
      error={q.isError ? (q.error as Error).message : null}
      zipUrl={registrationDocumentsZipPath(stepId, engagementId)}
      empty="No documents for this registration yet"
    />
  );
}

/** A small "Documents" button for a list row or a box; the block opens in a dialog. */
export function RegistrationDocumentsButton({
  stepId,
  engagementId,
  title,
  size = 'sm',
}: {
  stepId: string;
  engagementId?: string | null;
  /** "GST registration · Ember Technologies". */
  title: string;
  size?: 'sm' | 'iconSm';
}) {
  const [open, setOpen] = useState(false);
  // Clicks inside the dialog bubble through the React tree; keep them off a clickable list row.
  return (
    <span role="presentation" className="contents" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Button
        size={size}
        variant="quiet"
        title="Documents"
        aria-label={`Documents of ${title}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <FolderOpen aria-hidden />
        {size === 'sm' ? 'Documents' : null}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg gap-0 p-0">
          <DialogHeader className="border-b border-line-soft px-5 pb-3 pt-5">
            <DialogTitle>Documents</DialogTitle>
            <DialogDescription className="text-[12.5px] text-ink-muted">{title}</DialogDescription>
          </DialogHeader>
          <RegistrationDocuments stepId={stepId} engagementId={engagementId} variant="plain" enabled={open} />
        </DialogContent>
      </Dialog>
    </span>
  );
}

/* ------------------------------------------------------------- filing proofs */

export interface FilingProofDto {
  id: string;
  fileName: string;
  uploadedAt: string;
  kind?: string;
  byClient?: boolean;
}

/** Storage redirect served as an attachment (Download). */
export function proofDownloadPath(instanceId: string, proofId: string): string {
  return `/api/client/compliances/${encodeURIComponent(instanceId)}/proofs/${encodeURIComponent(proofId)}`;
}

/** The same file inline, for a new tab only. */
export function proofOpenPath(instanceId: string, proofId: string): string {
  return `${proofDownloadPath(instanceId, proofId)}?open=1`;
}

export function proofsZipPath(instanceId: string): string {
  return `/api/client/compliances/${encodeURIComponent(instanceId)}/proofs/zip`;
}

const KIND_WORD: Record<string, string> = { acknowledgement: 'Acknowledgement', challan: 'Challan', certificate: 'Certificate' };

export function proofItems(instanceId: string, proofs: readonly FilingProofDto[], clientWords = false): DocumentsBlockItem[] {
  return proofs.map((p) => ({
    id: p.id,
    name: p.fileName,
    date: p.uploadedAt,
    meta: [KIND_WORD[p.kind ?? ''] ?? null, p.byClient ? (clientWords ? 'From you · SBC checks it' : 'From the client') : null].filter(Boolean).join(' · '),
    downloadUrl: proofDownloadPath(instanceId, p.id),
    openUrl: proofOpenPath(instanceId, p.id),
  }));
}

async function fetchProofList(instanceId: string): Promise<FilingProofDto[]> {
  const res = await fetch(`/api/client/compliances/${encodeURIComponent(instanceId)}/proofs`, { cache: 'no-store' });
  if (!res.ok) throw new Error('The proof could not be loaded.');
  return ((await res.json()) as { proofs?: FilingProofDto[] }).proofs ?? [];
}

/**
 * Download a filing's proof without leaving the page: the file itself when there is one, one ZIP
 * when there are more. Returns the number of files (0 shows a toast).
 */
export async function downloadFilingProofs(instanceId: string): Promise<number> {
  const proofs = await fetchProofList(instanceId);
  if (proofs.length === 0) {
    toastInfo('No proof uploaded yet');
    return 0;
  }
  if (proofs.length === 1) await downloadFile(proofDownloadPath(instanceId, proofs[0]!.id), proofs[0]!.fileName);
  else await downloadFile(proofsZipPath(instanceId));
  return proofs.length;
}

/** A Download icon button for any filing row (the calendar, the register). */
export function FilingProofDownloadButton({ instanceId, label }: { instanceId: string; label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="iconSm"
      variant="quiet"
      title="Download proof"
      aria-label={`Download proof of ${label}`}
      disabled={busy}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        setBusy(true);
        try {
          await downloadFilingProofs(instanceId);
        } catch (err) {
          toastInfo(err instanceof Error ? err.message : 'The proof could not be loaded.');
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
    </Button>
  );
}

/* ------------------------------------------------------------- board-meeting papers */

type MeetingPaper = Pick<MeetingDocumentDto, 'id' | 'kind' | 'title' | 'fileName' | 'signedName' | 'hasFile' | 'hasSigned' | 'createdAt' | 'lockedAt'>;

function meetingFilePath(docId: string, which: 'file' | 'signed', open = false): string {
  return `/api/board-meetings/documents/${encodeURIComponent(docId)}/file?which=${which}${open ? '&open=1' : ''}`;
}

/**
 * The files of one board-meeting document as Documents rows: the signed copy, and (staff only)
 * the unsigned copy. A client reaches only signed copies of locked documents (the route checks).
 */
export function meetingPaperItems(doc: MeetingPaper, includeUnsigned: boolean): DocumentsBlockItem[] {
  const label = doc.kind === 'mom' ? 'Minutes of meeting' : `Resolution: ${doc.title}`;
  const items: DocumentsBlockItem[] = [];
  if (doc.hasSigned) {
    items.push({
      id: `${doc.id}:signed`,
      name: doc.signedName ?? `${label} (signed).pdf`,
      date: doc.lockedAt ?? doc.createdAt,
      meta: `${label} · Signed`,
      downloadUrl: meetingFilePath(doc.id, 'signed'),
      openUrl: meetingFilePath(doc.id, 'signed', true),
    });
  }
  if (includeUnsigned && doc.hasFile) {
    items.push({
      id: `${doc.id}:file`,
      name: doc.fileName ?? `${label}.pdf`,
      date: doc.createdAt,
      meta: `${label} · Unsigned copy`,
      downloadUrl: meetingFilePath(doc.id, 'file'),
      openUrl: meetingFilePath(doc.id, 'file', true),
    });
  }
  return items;
}
