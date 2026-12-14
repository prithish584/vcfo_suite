'use client';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Chip } from '@/components/ui/spectrum-chip';
import { useTdsBoard, useTdsDecideUpload } from '@/hooks/use-tds-certificates';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import type { TdsPeriod, TdsReadCardDto } from '@/lib/tds-certificates/wire';
import { CARD, TD, TH, when } from './shared';

const SP_NOTE: Record<string, string> = {
  off: 'Not saved to SharePoint: saving is switched off until write access is approved.',
  not_connected: 'Not saved to SharePoint: connect Outlook in Settings > Connections.',
  reconnect: 'Not saved to SharePoint: reconnect Outlook to allow saving files.',
  no_folder: 'Not saved to SharePoint: this client has no SharePoint folder linked.',
  no_access: 'Not saved to SharePoint: Microsoft refused the save.',
  failed: 'Not saved to SharePoint: the save failed.',
};

/**
 * Uploads: each zip read but not applied, as a read card (what matched, what is held), with
 * Discard or Apply; under it, every zip of the period.
 */
export function UploadsTab({ client, period }: { client: string; period: TdsPeriod }) {
  const board = useTdsBoard(client, period);
  if (board.isLoading) return <div className={`${CARD} h-40`} />;
  if (board.error) return <EmptyState tone="notice" title={(board.error as Error).message} />;
  const b = board.data!;
  return (
    <div className="flex flex-col gap-3">
      {b.staged.length === 0 ? <EmptyState title="No zip is waiting. Upload the TRACES zip or pull it from SharePoint." /> : null}
      {b.staged.map((card) => (
        <ReadCard key={card.upload.id} client={client} card={card} />
      ))}
      <div className={CARD}>
        <p className="px-3 py-2 text-[13px] font-semibold text-ink">History · {b.formName} {b.periodLabel}</p>
        {b.uploads.length === 0 ? (
          <p className="px-3 pb-3 text-[13px] text-ink-muted">Nothing applied or discarded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={TH}>Zip</th>
                  <th className={TH}>From</th>
                  <th className={TH}>PDFs</th>
                  <th className={TH}>By</th>
                  <th className={TH}>When</th>
                  <th className={TH}>Status</th>
                </tr>
              </thead>
              <tbody>
                {b.uploads.map((u) => (
                  <tr key={u.id}>
                    <td className={TD}>
                      {u.sharepointUrl ? (
                        <a href={u.sharepointUrl} target="_blank" rel="noreferrer" className="text-brand underline">
                          {u.fileName}
                        </a>
                      ) : (
                        u.fileName
                      )}
                    </td>
                    <td className={TD}>{u.source === 'sharepoint' ? 'SharePoint' : 'Upload'}</td>
                    <td className={`${TD} tabular-nums`}>{u.pdfCount}</td>
                    <td className={TD}>{u.uploadedByName ?? ''}</td>
                    <td className={TD}>{when(u.uploadedAt)}</td>
                    <td className={TD}>
                      <Chip tone={u.status === 'applied' ? 'ok' : 'idle'} raw>
                        {u.status === 'applied' ? 'Applied' : 'Discarded'}
                      </Chip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function ReadCard({ client, card }: { client: string; card: TdsReadCardDto }) {
  const decide = useTdsDecideUpload(client);
  const u = card.upload;
  const run = (decision: 'apply' | 'discard') =>
    decide.mutate(
      { uploadId: u.id, decision },
      {
        onSuccess: () => toastSuccess(decision === 'apply' ? `${u.pdfCount} certificates applied` : 'Zip discarded'),
        onError: (e) => toastError('Could not do that', (e as Error).message),
      },
    );
  const lines: Array<{ ok: boolean; text: string }> = [
    { ok: true, text: `${u.pdfCount} PDF${u.pdfCount === 1 ? '' : 's'} read from ${u.fileName}` },
    { ok: true, text: `${card.matched} matched to a saved recipient by PAN` },
  ];
  if (card.noRecipient) lines.push({ ok: false, text: `${card.noRecipient} with a PAN that has no saved recipient or email: add them in Recipients` });
  if (card.noPan) lines.push({ ok: false, text: `${card.noPan} with no PAN, or several, in the file name: set the PAN after Apply` });
  if (card.otherQuarter) lines.push({ ok: false, text: `${card.otherQuarter} whose file name says another quarter than the one picked` });
  if (card.tooLarge) lines.push({ ok: false, text: `${card.tooLarge} over 3 MB, which cannot be attached to an email` });
  if (u.skipped.length) lines.push({ ok: false, text: `${u.skipped.length} file${u.skipped.length === 1 ? '' : 's'} in the zip left out (not PDF): ${u.skipped.slice(0, 3).join(', ')}${u.skipped.length > 3 ? '…' : ''}` });
  if (u.sharepointUrl) lines.push({ ok: true, text: 'Saved to the client’s SharePoint folder' });
  else if (u.sharepointNote && SP_NOTE[u.sharepointNote]) lines.push({ ok: false, text: SP_NOTE[u.sharepointNote]! });
  return (
    <div className={`${CARD} flex flex-col gap-2 px-4 py-3`}>
      <div className="flex items-center gap-2">
        <p className="text-[14px] font-semibold text-ink">{u.fileName}</p>
        <Chip tone="prog" raw>
          Read, not applied
        </Chip>
        <span className="text-[12.5px] text-ink-muted">
          {u.source === 'sharepoint' ? 'Pulled from SharePoint' : 'Uploaded'} {u.uploadedByName ? `by ${u.uploadedByName}` : ''} · {when(u.uploadedAt)}
        </span>
      </div>
      <ul className="flex flex-col gap-0.5 font-mono text-[12.5px]">
        {lines.map((l) => (
          <li key={l.text} className={l.ok ? 'text-ink-2' : 'text-warning'}>
            {l.ok ? 'OK ' : '!! '}
            {l.text}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button size="sm" variant="quiet" disabled={decide.isPending} onClick={() => run('discard')}>
          Discard
        </Button>
        <Button size="sm" disabled={decide.isPending} onClick={() => run('apply')}>
          Apply
        </Button>
      </div>
    </div>
  );
}
