"use client";

import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import Link from 'next/link';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FileBadge, fileType } from '@/components/ui/file-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { DashSection } from '@/components/dash/DashSection';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import type {
  KnowledgeBankDeleteTarget,
  KnowledgeBankFile,
  KnowledgeBankFolder,
} from '@/views/knowledge-bank/knowledge-bank-ui-state';
import { cn } from '@/lib/utils';
import { ChevronRight, Download, Loader2, Search, Trash2, Upload } from 'lucide-react';

/* VCFO Spectrum knowledge bank (prototype src/screens/shared/KnowledgeBankScreen.tsx, rows
   C-0107 and C-0110). A plain toolbar (folder path, search, New folder, Upload document), the
   folders drawn as shelves, the open folder's documents as clean rows with file badges, and the
   "Upload to library" form in a dialog behind one Upload button (owner taste pass). Every upload, folder, download and delete call is
   the page's own; this file only draws them. */

/** Plain date (R-29): "14 Oct", with the year only when it is not this year. */
function plainDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/* Muted spine colours from the soft status and data tokens (R-25: no off-system colours), so
   they hold in light and dark. One colour family per shelf (its category); books vary in height. */
const SPINES = [
  'bg-brand-soft text-brand-text',
  'bg-positive-soft text-positive',
  'bg-identity-soft text-identity',
  'bg-info-soft text-info',
  'bg-warning-soft text-warning',
  'bg-waiting-soft text-waiting',
];

/** A stable small number from an id, so each shelf and book keeps its own look. */
function seedOf(id: string): number {
  let n = 0;
  for (let i = 0; i < id.length; i += 1) n = (n * 31 + id.charCodeAt(i)) % 997;
  return n;
}

const ICON_BTN = cn(buttonVariants({ variant: 'outline', size: 'icon' }), 'h-[30px] w-[30px] min-w-0 text-ink-2');

/** Books shown on one shelf before a "+n" spine. */
const SHELF_BOOKS = 12;

/**
 * One shelf of the bookcase (owner taste pass): the folder's documents as book spines with their
 * titles written up the spine, on a wooden plank. A spine opens the document; the plate on the
 * left opens the folder.
 */
function FolderShelf({
  folder,
  books,
  count,
  canDelete,
  empty,
  readerHref,
  onOpen,
  onDelete,
}: {
  folder: KnowledgeBankFolder;
  /** Documents filed directly in this folder. */
  books: KnowledgeBankFile[];
  count: number;
  canDelete: boolean;
  empty: boolean;
  readerHref: (id: string) => string;
  onOpen: (id: string) => void;
  onDelete: (folder: KnowledgeBankFolder) => void;
}) {
  const tone = SPINES[seedOf(folder.id) % SPINES.length];
  const shown = books.slice(0, SHELF_BOOKS);
  const more = count - shown.length;
  return (
    <div className="group grid min-w-0 grid-cols-[132px_minmax(0,1fr)] items-end gap-3">
      <div className="flex min-w-0 flex-col gap-1 pb-3">
        <button
          type="button"
          onClick={() => onOpen(folder.id)}
          className="min-w-0 truncate text-left text-[14px] font-medium text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Open ${folder.name}`}
        >
          {folder.name}
        </button>
        <span className="flex items-center gap-1.5">
          <span className="text-[12.5px] tabular-nums text-ink-muted">
            {count} {count === 1 ? 'doc' : 'docs'}
          </span>
          {canDelete && empty ? (
            <button
              type="button"
              onClick={() => onDelete(folder)}
              className="grid h-6 w-6 place-items-center rounded-mark text-ink-muted opacity-0 hover:bg-danger-soft hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
              aria-label={`Delete ${folder.name}`}
              title="Delete folder"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
        </span>
      </div>
      <div className="min-w-0">
        <div className="flex h-[168px] items-end gap-1 overflow-hidden px-2">
          {shown.length === 0 ? (
            <button
              type="button"
              onClick={() => onOpen(folder.id)}
              className="mb-2 text-[12.5px] text-ink-faint hover:text-ink-muted"
            >
              Empty shelf
            </button>
          ) : null}
          {shown.map((book) => {
            const seed = seedOf(book.id);
            return (
              <Link
                key={book.id}
                href={readerHref(book.id)}
                title={book.title}
                className={cn(
                  'relative flex flex-none origin-bottom flex-col items-center justify-between rounded-t-[3px] border border-b-0 border-line/60 px-1 py-2',
                  'transition-transform duration-150 hover:-translate-y-1.5 focus-visible:-translate-y-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  tone,
                )}
                style={{ width: 30 + (seed % 3) * 5, height: 118 + (seed % 5) * 11 }}
              >
                <i aria-hidden className="block h-px w-full bg-current opacity-30" />
                <span
                  className="min-h-0 flex-1 overflow-hidden py-1.5 text-[11.5px] font-medium leading-tight [writing-mode:vertical-rl] rotate-180"
                  style={{ textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {book.title}
                </span>
                <i aria-hidden className="block h-px w-full bg-current opacity-30" />
              </Link>
            );
          })}
          {more > 0 ? (
            <button
              type="button"
              onClick={() => onOpen(folder.id)}
              className="grid h-[118px] w-[30px] flex-none place-items-center rounded-t-[3px] border border-b-0 border-dashed border-line-strong text-[11.5px] tabular-nums text-ink-muted hover:text-ink"
              aria-label={`${more} more in ${folder.name}`}
            >
              +{more}
            </button>
          ) : null}
        </div>
        {/* The plank: a warm hairline shelf with a soft shadow under it. */}
        <div aria-hidden className="h-2.5 rounded-[2px] bg-highlight/35 shadow-[0_3px_6px_-3px_oklch(var(--shadow-ink)/0.35)]" />
      </div>
    </div>
  );
}

function DocumentRow({
  file,
  canDelete,
  downloadingId,
  showFolderPath,
  readerHref,
  onDownload,
  onDelete,
}: {
  file: KnowledgeBankFile;
  /** The staff reader for this file (`<knowledge bank>/<id>`). */
  readerHref: string;
  canDelete: boolean;
  downloadingId: string | null;
  showFolderPath: boolean;
  onDownload: (file: KnowledgeBankFile) => void;
  onDelete: (file: KnowledgeBankFile) => void;
}) {
  const isDownloading = downloadingId === file.id;
  const second = [
    showFolderPath ? file.folderPath || 'Knowledge bank' : null,
    file.description?.trim() || file.fileName,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li className="group flex min-h-[56px] items-center gap-3 border-t border-line-soft px-4 py-2 text-[14px] first:border-t-0 hover:bg-surface-sunken md:px-5">
      <FileBadge name={file.fileName} />
      <span className="min-w-0 flex-1">
        <Link href={readerHref} className="block truncate font-medium text-ink hover:underline" title={file.title}>
          {file.title}
        </Link>
        <span className="block truncate text-[12.5px] text-ink-muted" title={second}>
          {second}
        </span>
      </span>
      <time dateTime={file.createdAt} className="w-[72px] flex-none text-right text-[12.5px] tabular-nums text-ink-muted">
        {plainDate(file.createdAt)}
      </time>
      {/* The date alone stays on the row; the file actions show on hover and focus. */}
      <span className="flex flex-none items-center gap-1.5 opacity-0 focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100">
        <button
          type="button"
          className={ICON_BTN}
          disabled={isDownloading}
          onClick={() => onDownload(file)}
          aria-label={`Download ${file.title}`}
          title="Download"
        >
          {isDownloading ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
        </button>
        {canDelete ? (
          <button
            type="button"
            className={cn(ICON_BTN, 'hover:border-danger/40 hover:bg-danger-soft hover:text-danger')}
            onClick={() => onDelete(file)}
            aria-label={`Delete ${file.title}`}
            title="Delete"
          >
            <Trash2 aria-hidden />
          </button>
        ) : null}
      </span>
    </li>
  );
}

interface KnowledgeBankPageViewProps {
  basePath: string;
  canDelete: boolean;
  title: string;
  setTitle: (value: string) => void;
  description: string;
  setDescription: (value: string) => void;
  selectedFile: File | null;
  setSelectedFile: (value: File | null) => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  uploading: boolean;
  handleUpload: (e: FormEvent) => Promise<void>;
  folderName: string;
  setFolderName: (value: string) => void;
  creatingFolder: boolean;
  handleCreateFolder: (e: FormEvent) => Promise<void>;
  libraryQuery: UseQueryResult<{ files: KnowledgeBankFile[]; folders: KnowledgeBankFolder[] }, Error>;
  filteredFiles: KnowledgeBankFile[];
  filteredFolders: KnowledgeBankFolder[];
  q: string;
  setQ: (value: string) => void;
  searching: boolean;
  currentFolderId: string | null;
  ancestors: KnowledgeBankFolder[];
  openFolder: (folderId: string | null) => void;
  folderIsEmpty: (folderId: string) => boolean;
  /** Documents filed directly in a folder, for the shelf. */
  folderDocCount: (folderId: string) => number;
  handleDownload: (file: KnowledgeBankFile) => Promise<void>;
  downloadingId: string | null;
  deleteTarget: KnowledgeBankDeleteTarget | null;
  setDeleteTarget: (value: KnowledgeBankDeleteTarget | null) => void;
  confirmDelete: () => Promise<void>;
  deleting: boolean;
}

export function KnowledgeBankPageView(props: KnowledgeBankPageViewProps) {
  const {
    basePath, canDelete, title, setTitle, description, setDescription,
    selectedFile, setSelectedFile, fileInputRef, uploading, handleUpload,
    folderName, setFolderName, creatingFolder, handleCreateFolder,
    libraryQuery, filteredFiles, filteredFolders, q, setQ, searching,
    currentFolderId, ancestors, openFolder, folderIsEmpty, folderDocCount, handleDownload,
    downloadingId, deleteTarget, setDeleteTarget, confirmDelete, deleting,
  } = props;

  const [folderOpen, setFolderOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const wasUploadingRef = useRef(false);

  // The page clears the form once the upload is done; close the dialog then.
  useEffect(() => {
    if (wasUploadingRef.current && !uploading && !selectedFile) setUploadOpen(false);
    wasUploadingRef.current = uploading;
  }, [uploading, selectedFile]);
  const [dragging, setDragging] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const wasCreatingRef = useRef(false);

  // The page clears the folder name only when the folder was created; close the dialog then.
  useEffect(() => {
    if (wasCreatingRef.current && !creatingFolder && !folderName) {
      setFolderOpen(false);
    }
    wasCreatingRef.current = creatingFolder;
  }, [creatingFolder, folderName]);

  function focusUpload() {
    setUploadOpen(true);
  }

  function resetUploadForm() {
    if (uploading) return;
    setTitle('');
    setDescription('');
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function closeFolderDialog() {
    if (creatingFolder) return;
    setFolderOpen(false);
    setFolderName('');
  }

  const currentName = ancestors.at(-1)?.name;
  const loading = libraryQuery.isLoading;
  const docsTitle = searching
    ? `${filteredFiles.length} ${filteredFiles.length === 1 ? 'match' : 'matches'}`
    : `${currentName ?? 'Knowledge bank'} · ${filteredFiles.length} ${filteredFiles.length === 1 ? 'document' : 'documents'}`;
  const nothingHere = filteredFolders.length === 0 && filteredFiles.length === 0;

  return (
    <PageTransition>
      <SEO
        title="Knowledge Bank — VCFO Suite"
        description="Shared reference library for managers and project leads."
        path={basePath}
      />
      {/* The top bar names the page, so the page keeps a hidden heading and a plain toolbar. */}
      <h1 className="sr-only">Knowledge bank</h1>

      <div className="grid grid-cols-1 gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <nav aria-label="Folder path" className="mr-auto flex min-w-0 flex-wrap items-center gap-1 text-[13px] text-ink-muted">
            <button
              type="button"
              onClick={() => openFolder(null)}
              className={cn('rounded-mark px-1 py-0.5 hover:text-ink', !currentFolderId && 'font-medium text-ink')}
              aria-current={!currentFolderId ? 'page' : undefined}
            >
              All
            </button>
            {ancestors.map((folder, index) => {
              const last = index === ancestors.length - 1;
              return (
                <span key={folder.id} className="inline-flex min-w-0 items-center gap-1">
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden />
                  <button
                    type="button"
                    onClick={() => openFolder(folder.id)}
                    className={cn('max-w-[12rem] truncate rounded-mark px-1 py-0.5 hover:text-ink', last && 'font-medium text-ink')}
                    aria-current={last ? 'page' : undefined}
                  >
                    {folder.name}
                  </button>
                </span>
              );
            })}
          </nav>
          <label className="flex h-control-md w-full items-center gap-2 rounded-md border-1.5 border-line-strong bg-surface-raised px-3 focus-within:border-brand focus-within:ring-4 focus-within:ring-focus-ring/25 sm:w-[260px]">
            <Search className="h-[15px] w-[15px] text-ink-muted" strokeWidth={1.6} aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search files by name…"
              aria-label="Search files by name"
              className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-faint"
            />
          </label>
          <Button type="button" variant="outline" onClick={() => setFolderOpen(true)}>
            New folder
          </Button>
          <Button type="button" onClick={focusUpload}>
            <Upload aria-hidden /> Upload
          </Button>
        </div>

        <div className="grid grid-cols-1 items-start gap-4">
          <div className="grid min-w-0 gap-4">
            {loading ? (
              // L1 (R-48): the shelves card keeps its place while the library loads.
              <DashSection title="Shelves" loading loadingVariant="block" bodyClassName="px-4 pb-4 pt-3">
                <div className="h-24" />
              </DashSection>
            ) : filteredFolders.length > 0 ? (
              <DashSection title={searching ? 'Matching folders' : 'Shelves'} bodyClassName="px-4 pb-4 pt-3">
                <div className="grid grid-cols-1 gap-y-6">
                  {filteredFolders.map((folder) => (
                    <FolderShelf
                      key={folder.id}
                      folder={folder}
                      books={(libraryQuery.data?.files ?? []).filter((f) => f.folderId === folder.id)}
                      readerHref={(id) => `${basePath}/${id}`}
                      count={folderDocCount(folder.id)}
                      canDelete={canDelete}
                      empty={folderIsEmpty(folder.id)}
                      onOpen={openFolder}
                      onDelete={(value) => setDeleteTarget({ kind: 'folder', folder: value })}
                    />
                  ))}
                </div>
              </DashSection>
            ) : null}

            <DashSection title={loading ? 'Documents' : docsTitle} bodyClassName="p-0" loading={loading}>
              {loading ? (
                <div className="h-60" aria-busy="true" aria-label="Loading the knowledge bank" />
              ) : libraryQuery.isError ? (
                <div className="p-4">
                  <EmptyState
                    title="Could not load the knowledge bank"
                    action={
                      <Button type="button" variant="outline" size="sm" onClick={() => void libraryQuery.refetch()}>
                        Try again
                      </Button>
                    }
                  />
                </div>
              ) : filteredFiles.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title={
                      searching
                        ? 'No documents match your search'
                        : nothingHere && currentFolderId
                          ? 'This folder is empty. Documents uploaded here appear in this list.'
                          : nothingHere
                            ? 'No documents yet. Documents the firm uploads to the library appear here.'
                            : currentFolderId
                              ? 'No documents sit directly in this folder. Open a folder above to see its documents.'
                              : 'No documents sit outside a shelf. Open a shelf above to see its documents.'
                    }
                    action={
                      searching ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => setQ('')}>
                          Clear search
                        </Button>
                      ) : (
                        <Button type="button" variant="outline" size="sm" onClick={focusUpload}>
                          Upload document
                        </Button>
                      )
                    }
                  />
                </div>
              ) : (
                <ul>
                  {filteredFiles.map((file) => (
                    <DocumentRow
                      key={file.id}
                      file={file}
                      canDelete={canDelete}
                      downloadingId={downloadingId}
                      showFolderPath={searching}
                      readerHref={`${basePath}/${file.id}`}
                      onDownload={handleDownload}
                      onDelete={(value) => setDeleteTarget({ kind: 'file', file: value })}
                    />
                  ))}
                </ul>
              )}
            </DashSection>
          </div>

        </div>
      </div>

      <Dialog
        open={uploadOpen}
        onOpenChange={(open) => {
          if (open) setUploadOpen(true);
          else if (!uploading) {
            resetUploadForm();
            setUploadOpen(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Upload to library</DialogTitle>
            <DialogDescription>{currentName ? `Into ${currentName}` : 'Into the knowledge bank'}</DialogDescription>
          </DialogHeader>
            <form
              onSubmit={(e) => {
                void handleUpload(e);
              }}
              className="grid gap-3"
            >
              <div className="grid gap-1.5">
                <Label htmlFor="kb-title" className="text-[13px] font-medium text-ink-2">Title</Label>
                <Input
                  id="kb-title"
                  ref={titleRef}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Board resolution checklist"
                  maxLength={200}
                  disabled={uploading}
                />
              </div>
              <div className="grid gap-1.5">
                <span className="text-[13px] font-medium text-ink-2">File</span>
                <div
                  className={cn(
                    'flex flex-col items-center gap-2.5 rounded-md border-fine px-4 py-5 text-center',
                    dragging ? 'bg-brand-soft [--edge-color:oklch(var(--brand))]' : 'bg-surface-raised',
                  )}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!uploading) setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    if (uploading) return;
                    const dropped = e.dataTransfer.files?.[0];
                    if (dropped) setSelectedFile(dropped);
                  }}
                >
                  {selectedFile ? (
                    <span className="flex max-w-full items-center gap-2">
                      <FileBadge type={fileType(selectedFile.name)} />
                      <span className="truncate text-[14px] text-ink" title={selectedFile.name}>
                        {selectedFile.name}
                      </span>
                    </span>
                  ) : (
                    <>
                      <span className="grid h-10 w-10 place-items-center rounded-md bg-brand-soft text-brand-text" aria-hidden>
                        <Upload className="h-[18px] w-[18px]" strokeWidth={1.6} />
                      </span>
                      <span className="text-[15px] font-medium text-ink">Drop a file here</span>
                    </>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {selectedFile ? 'Change file' : 'Choose file'}
                  </Button>
                  <input
                    id="kb-file"
                    ref={fileInputRef}
                    type="file"
                    className="sr-only"
                    aria-label="File"
                    tabIndex={-1}
                    accept=".pdf,.doc,.docx,.xlsx,.pptx,.txt,.jpg,.jpeg,.png,.webp"
                    disabled={uploading}
                    onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="kb-description" className="text-[13px] font-medium text-ink-2">When to use this document…</Label>
                <Textarea
                  id="kb-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  disabled={uploading}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={uploading}
                  onClick={() => {
                    resetUploadForm();
                    setUploadOpen(false);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={uploading}>
                  {uploading ? <Loader2 className="animate-spin" aria-hidden /> : null}
                  {uploading ? 'Uploading…' : 'Upload to library'}
                </Button>
              </div>
            </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={folderOpen}
        onOpenChange={(open) => {
          if (open) setFolderOpen(true);
          else closeFolderDialog();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New folder</DialogTitle>
            <DialogDescription>{currentName ? `Inside ${currentName}` : 'In the knowledge bank'}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              void handleCreateFolder(e);
            }}
            className="grid gap-4 py-1"
          >
            <div className="grid gap-1.5">
              <Label htmlFor="kb-folder-name">Folder name</Label>
              <Input
                id="kb-folder-name"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder="GST"
                maxLength={80}
                disabled={creatingFolder}
                // eslint-disable-next-line jsx-a11y/no-autofocus -- deliberate: focuses the first field when this form opens
                autoFocus
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="ghost" disabled={creatingFolder} onClick={closeFolderDialog}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingFolder || !folderName.trim()}>
                {creatingFolder ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {creatingFolder ? 'Creating…' : 'Create folder'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget?.kind === 'folder' ? 'Delete this folder?' : 'Delete this document?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.kind === 'folder'
                ? `"${deleteTarget.folder.name}" will be removed. Only empty folders can be deleted.`
                : deleteTarget?.kind === 'file'
                  ? `"${deleteTarget.file.title}" will be permanently removed from the knowledge bank. This cannot be undone.`
                  : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
              className={buttonVariants({ variant: 'destructive' })}
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageTransition>
  );
}
