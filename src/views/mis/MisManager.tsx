'use client';

import { useMyAccess } from '@/hooks/use-my-access';
import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Modal } from '@/components/ui/modal';
import { FilterSelect } from '@/components/ui/native-select';
import { Chip } from '@/components/ui/spectrum-chip';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useCreateBook, useDraftMonth, useMisBooks } from '@/hooks/use-mis';
import { toastError } from '@/lib/toast-errors';
import { DashboardTab } from './dashboard/DashboardTab';
import { closingMonth } from './format';
import { MIS_TABS, type MisTab } from './tabs';
import { EmployeesTab } from './employees/EmployeesTab';
import { SalariesTab } from './salaries/SalariesTab';
import type { SkippedFileDto, StagedUploadDto } from '@/lib/mis/wire';
import { MisHeader } from './MisHeader';
import { PublishBar } from './PublishBar';
import { ShareLinkButton } from './ShareLinkButton';
import { UploadMenu } from './uploads/UploadMenu';
import { TeamDialog } from './team/TeamDialog';
import { DeleteBookDialog } from './DeleteBookDialog';
import { DemoBooksButton } from './DemoBooksButton';
import { SentTab } from './sent/SentTab';
import { VersionsTab } from './versions/VersionsTab';

/**
 * The MIS page (docs/specs/mis/PLAN.md, section 6; wireframe 1). One client book and one month at a
 * time: pick the client and the month, then work through the tabs. The book, the month and the tab
 * live in the address (`?book=&month=&tab=`) so a link opens the same view; a tab that is not in the
 * list (an old `?tab=uploads` link) opens the Dashboard, where the uploads now sit.
 */

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function MisManager({ shellBase }: { shellBase: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const books = useMisBooks();
  const [creating, setCreating] = useState(false);

  const list = books.data?.books ?? [];
  const bookId = list.find((b) => b.id === params.get('book'))?.id ?? list[0]?.id ?? null;
  const month = MONTH_RE.test(params.get('month') ?? '') ? (params.get('month') as string) : closingMonth();
  // Access control: Salaries and Employees need `mis_salaries.view` (docs/specs/access-control/PLAN.md).
  const access = useMyAccess();
  const tabs = MIS_TABS.filter((t) => (t.key === 'salaries' || t.key === 'employees' ? access.can('mis_salaries.view') : true));
  const tab = (tabs.find((t) => t.key === params.get('tab'))?.key ?? 'dashboard') as MisTab;
  const draft = useDraftMonth(bookId, month);

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    router.replace(`${pathname}?${next.toString()}`);
  };

  // The server decides: admins, managers and the MIS team may start a book (whatever the shell).
  const canStart = books.data?.canStart ?? !shellBase.startsWith('/app/lead');
  const [team, setTeam] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // The uploads just read from the header (one import can bring several); each is shown, with
  // Discard or Apply, on the Dashboard. They belong to the book they were uploaded to, so switching
  // client hides them; switching month keeps them, as "Open <month>" on a file for another month
  // expects. A new import replaces the list; a card that is applied or discarded leaves it.
  // Files of that import the app could not use stay named on the Dashboard until dismissed or the next import.
  const [upload, setUpload] = useState<{ bookId: string; staged: StagedUploadDto[]; skipped: SkippedFileDto[] } | null>(null);
  const staged = upload && upload.bookId === bookId ? upload.staged : [];
  const skipped = upload && upload.bookId === bookId ? upload.skipped : [];
  const onStaged = (list: StagedUploadDto[], left: SkippedFileDto[] = []) => {
    if (bookId) setUpload({ bookId, staged: list, skipped: left });
    if (tab !== 'dashboard') go({ tab: 'dashboard' });
  };
  const onStagedRemove = (uploadId: string) => setUpload((now) => now && { ...now, staged: now.staged.filter((s) => s.upload.id !== uploadId) });
  const onSkippedDismiss = () => setUpload((now) => now && { ...now, skipped: [] });

  if (books.isLoading) return <div className="p-4 md:p-6" />;
  if (!list.length) {
    return (
      <div className="flex flex-col gap-4 p-4 md:p-6">
        <EmptyState
          tone={canStart ? 'plain' : 'notice'}
          title={canStart ? 'No MIS yet' : 'Not assigned to you'}
          action={canStart ? <Button onClick={() => setCreating(true)}>Start an MIS</Button> : undefined}
        />
        {books.data?.managesTeam ? (
          <div className="flex gap-2 self-start">
            <Button variant="quiet" size="sm" onClick={() => setTeam(true)}>
              MIS team
            </Button>
            <DemoBooksButton bookNames={[]} onLoaded={(id) => go({ book: id })} />
          </div>
        ) : null}
        <NewBookDialog open={creating} onOpenChange={setCreating} onCreated={(id) => go({ book: id })} />
        <TeamDialog open={team} onOpenChange={setTeam} />
      </div>
    );
  }

  const status = draft.data?.publishedVersionId ? <Chip tone="ok">Published</Chip> : <Chip tone="idle">Draft</Chip>;

  return (
    // The shell's main area already has the page padding, so the MIS page adds none and uses the full width.
    <div className="flex flex-col gap-3">
      {/* The logos, title and period on top, as the reference; the page's controls inside the same card. */}
      <MisHeader orgName={list.find((b) => b.id === bookId)?.orgName ?? list[0].orgName} month={month} ytd={draft.data?.snapshot.ytd}>
        {list.length > 1 ? (
          <FilterSelect aria-label="Client" value={bookId ?? ''} onChange={(e) => go({ book: e.target.value })} options={list.map((b) => ({ value: b.id, label: b.orgName }))} />
        ) : null}
        <input
          type="month"
          aria-label="Month"
          value={month}
          onChange={(e) => MONTH_RE.test(e.target.value) && go({ month: e.target.value })}
          className="h-control-sm rounded-md border-1.5 border-line-strong bg-surface-raised px-2 text-[13px] font-medium text-ink"
        />
        {bookId ? <UploadMenu bookId={bookId} month={month} onStaged={onStaged} /> : null}
        {bookId ? <PublishBar bookId={bookId} month={month} /> : status}
        {bookId ? <ShareLinkButton bookId={bookId} month={month} /> : null}
        {books.data?.managesTeam ? (
          <>
            <Button variant="quiet" size="sm" className="ml-auto" onClick={() => setTeam(true)}>
              MIS team
            </Button>
            <Button variant="quiet" size="sm" onClick={() => setDeleting(true)}>
              Delete MIS
            </Button>
            <DemoBooksButton bookNames={list.map((b) => b.orgName)} onLoaded={(id) => go({ book: id })} />
          </>
        ) : null}
        {canStart ? (
          <Button variant="quiet" size="sm" className={books.data?.managesTeam ? '' : 'ml-auto'} onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> New MIS
          </Button>
        ) : null}
      </MisHeader>

      <SpectrumTabs label="MIS" variant="underline" items={tabs} value={tab} onChange={(k) => go({ tab: k })} />

      {bookId ? (
        <TabBody tab={tab} bookId={bookId} month={month} onOpenMonth={(m) => go({ month: m })} staged={staged} onStagedRemove={onStagedRemove} skipped={skipped} onSkippedDismiss={onSkippedDismiss} />
      ) : null}
      <NewBookDialog open={creating} onOpenChange={setCreating} onCreated={(id) => go({ book: id })} />
      {bookId && deleting ? (
        <DeleteBookDialog book={{ id: bookId, orgName: list.find((b) => b.id === bookId)?.orgName ?? '' }} open={deleting} onOpenChange={setDeleting} onDeleted={() => go({ book: '' })} />
      ) : null}
      <TeamDialog open={team} onOpenChange={setTeam} />
    </div>
  );
}

function TabBody({
  tab,
  bookId,
  month,
  onOpenMonth,
  staged,
  onStagedRemove,
  skipped,
  onSkippedDismiss,
}: {
  tab: MisTab;
  bookId: string;
  month: string;
  onOpenMonth: (m: string) => void;
  staged: StagedUploadDto[];
  onStagedRemove: (uploadId: string) => void;
  skipped: SkippedFileDto[];
  onSkippedDismiss: () => void;
}) {
  switch (tab) {
    case 'salaries':
      return <SalariesTab bookId={bookId} month={month} />;
    case 'employees':
      return <EmployeesTab bookId={bookId} month={month} />;
    case 'versions':
      return <VersionsTab bookId={bookId} month={month} />;
    case 'sent':
      return <SentTab bookId={bookId} month={month} />;
    default:
      return <DashboardTab bookId={bookId} month={month} onOpenMonth={onOpenMonth} staged={staged} onStagedRemove={onStagedRemove} skipped={skipped} onSkippedDismiss={onSkippedDismiss} />;
  }
}

function NewBookDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; onCreated: (id: string) => void }) {
  const create = useCreateBook();
  const [name, setName] = useState('');
  const [first, setFirst] = useState('');
  const submit = () =>
    create.mutate(
      { orgName: name.trim(), firstMonth: first || null },
      {
        onSuccess: (book) => {
          onOpenChange(false);
          setName('');
          onCreated(book.id);
        },
        onError: (e) => toastError('Could not start the MIS', e.message),
      },
    );
  // Why Start is off; the reason moves to the organisation box.
  const blocker = firstBlocker([{ when: !name.trim(), reason: 'Enter the client organisation', to: 'mis-new-org' }]);
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Start an MIS"
      footer={
        <>
          <SubmitBlockNote id="mis-new-why" blocker={blocker} className="mr-auto" />
          <Button onClick={submit} disabled={Boolean(blocker) || create.isPending} aria-describedby={blocker ? 'mis-new-why' : undefined}>
            Start
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
          Client organisation
          <input id="mis-new-org" value={name} onChange={(e) => setName(e.target.value)} className="h-control-md rounded-md border-1.5 border-line-strong bg-surface-raised px-2.5 text-[14px]" />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
          First month of the reporting year (optional)
          <input type="month" value={first} onChange={(e) => setFirst(e.target.value)} className="h-control-md rounded-md border-1.5 border-line-strong bg-surface-raised px-2.5 text-[14px]" />
        </label>
      </div>
    </Modal>
  );
}
