'use client';

import { useState } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Chip } from '@/components/ui/spectrum-chip';
import { useTdsBoard, useTdsRequestShares, useTdsSetPan } from '@/hooks/use-tds-certificates';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import type { TdsCertificateDto, TdsPeriod } from '@/lib/tds-certificates/wire';
import { CARD, ROW_BTN, SHARE_STATUS, TD, TH, type TdsTab } from './shared';

/**
 * Dashboard: the period's certificates, one row each, with who it is for and where its email is.
 * Share puts one certificate in Approvals; "Ask approval for all ready" puts every ready one there
 * whose recipient takes bulk emails. A held row says why and offers Set PAN.
 */
export function DashboardTab({ client, period, onTab }: { client: string; period: TdsPeriod; onTab: (t: TdsTab) => void }) {
  const board = useTdsBoard(client, period);
  const request = useTdsRequestShares(client);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [panFor, setPanFor] = useState<TdsCertificateDto | null>(null);

  if (board.isLoading) return <div className={`${CARD} h-40`} />;
  if (board.error) return <EmptyState tone="notice" title={(board.error as Error).message} />;
  const b = board.data!;
  const c = b.counts;

  const ask = (v: { fileIds?: string[]; allReady?: TdsPeriod }) =>
    request.mutate(v, {
      onSuccess: (r) => {
        setPicked(new Set());
        if (r.queued) toastSuccess(`${r.queued} email${r.queued === 1 ? '' : 's'} sent for approval`, r.skipped ? `${r.skipped} skipped: held, already asked, or not in the bulk list.` : 'A manager approves them in Approvals.');
        else toastError('Nothing to ask for', 'Every certificate is held, already asked or sent, or its recipient is not in the bulk list.');
      },
      onError: (e) => toastError('Could not ask for approval', (e as Error).message),
    });

  const tiles: Array<{ label: string; value: number; tone?: string; tab?: TdsTab }> = [
    { label: 'Certificates', value: c.inZip },
    { label: 'Matched', value: c.matched, tone: 'text-positive' },
    { label: 'Held', value: c.held, tone: c.held ? 'text-warning' : undefined },
    { label: 'Ready to share', value: c.ready },
    { label: 'Awaiting approval', value: c.awaiting, tone: c.awaiting ? 'text-warning' : undefined, tab: 'approvals' },
    { label: 'Sent', value: c.sent, tone: 'text-positive', tab: 'sent' },
    { label: 'Failed', value: c.failed, tone: c.failed ? 'text-danger' : undefined, tab: 'sent' },
  ];
  const readyPicked = [...picked].filter((id) => b.certificates.find((x) => x.fileId === id)?.ready);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((t) => (
          <button
            key={t.label}
            type="button"
            disabled={!t.tab}
            onClick={() => t.tab && onTab(t.tab)}
            className={`${CARD} flex flex-col items-start px-3 py-2 text-left enabled:hover:border-line-strong`}
          >
            <span className="text-[11.5px] font-semibold uppercase tracking-[.04em] text-ink-muted">{t.label}</span>
            <span className={`text-[22px] font-semibold tabular-nums ${t.tone ?? 'text-ink'}`}>{t.value}</span>
          </button>
        ))}
      </div>

      {b.staged.length ? (
        <div className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-[13px] text-ink-2">
          {b.staged.length === 1 ? 'A zip is' : `${b.staged.length} zips are`} read but not applied yet.{' '}
          <button type="button" className="font-medium text-brand underline" onClick={() => onTab('uploads')}>
            Open Uploads
          </button>
        </div>
      ) : null}

      <div className={CARD}>
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <p className="text-[13px] text-ink-2">Nothing is emailed until a manager approves it. Each email goes from the approver&apos;s Outlook with the certificate attached.</p>
          <span className="ml-auto flex gap-2">
            {readyPicked.length ? (
              <Button size="sm" variant="secondary" disabled={request.isPending} onClick={() => ask({ fileIds: readyPicked })}>
                Ask approval for {readyPicked.length} picked
              </Button>
            ) : null}
            <Button size="sm" disabled={!c.ready || request.isPending} onClick={() => ask({ allReady: period })}>
              <Send className="h-4 w-4" /> Ask approval for all ready ({c.ready})
            </Button>
          </span>
        </div>
        {b.certificates.length === 0 ? (
          <EmptyState className="m-3" title={`No certificates for ${b.formName} ${b.periodLabel} yet. Upload the TRACES zip or pull it from SharePoint.`} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={`${TH} w-8`} />
                  <th className={TH}>Certificate</th>
                  <th className={TH}>PAN</th>
                  <th className={TH}>Deductee</th>
                  <th className={TH}>Email</th>
                  <th className={TH}>Status</th>
                  <th className={TH} />
                </tr>
              </thead>
              <tbody>
                {b.certificates.map((cert) => (
                  <Row
                    key={cert.fileId}
                    cert={cert}
                    picked={picked.has(cert.fileId)}
                    onPick={(on) =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (on) n.add(cert.fileId);
                        else n.delete(cert.fileId);
                        return n;
                      })
                    }
                    onShare={() => ask({ fileIds: [cert.fileId] })}
                    onSetPan={() => setPanFor(cert)}
                    onRecipients={() => onTab('recipients')}
                    busy={request.isPending}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {panFor ? <SetPanDialog client={client} cert={panFor} onClose={() => setPanFor(null)} /> : null}
    </div>
  );
}

function Row({
  cert,
  picked,
  onPick,
  onShare,
  onSetPan,
  onRecipients,
  busy,
}: {
  cert: TdsCertificateDto;
  picked: boolean;
  onPick: (on: boolean) => void;
  onShare: () => void;
  onSetPan: () => void;
  onRecipients: () => void;
  busy: boolean;
}) {
  const last = cert.lastShare;
  let status: React.ReactNode;
  if (cert.status === 'held') status = <Chip tone="warn" raw>Held</Chip>;
  else if (last) {
    const s = SHARE_STATUS[last.status];
    status = (
      <span className={`whitespace-nowrap ${s.cls}`}>
        {s.icon} {s.label}
      </span>
    );
  } else if (cert.ready) status = <Chip tone="ok" raw>Ready</Chip>;
  else status = <Chip tone="bad" raw>Over 3 MB</Chip>;
  return (
    <tr>
      <td className={TD}>
        <Checkbox aria-label={`Pick ${cert.fileName}`} checked={picked} disabled={!cert.ready} onCheckedChange={(v) => onPick(v === true)} />
      </td>
      <td className={`${TD} max-w-[280px] truncate`} title={cert.fileName}>
        {cert.fileName}
        {cert.holdText ? <div className="truncate text-[12px] text-warning">{cert.holdText}</div> : null}
      </td>
      <td className={`${TD} font-mono text-[12.5px]`}>
        {cert.pan ?? '—'}
        {cert.panSetByHand ? <span className="ml-1 text-[11px] text-ink-muted">(set by hand)</span> : null}
      </td>
      <td className={TD}>{cert.recipient?.name ?? '—'}</td>
      <td className={`${TD} text-ink-2`}>{cert.recipient?.email ?? '—'}</td>
      <td className={TD}>{status}</td>
      <td className={`${TD} text-right`}>
        {cert.ready ? (
          <Button variant="outline" className={ROW_BTN} disabled={busy} onClick={onShare}>
            Share
          </Button>
        ) : cert.holdReason === 'no_pan' || cert.holdReason === 'several_pans' ? (
          <Button variant="outline" className={ROW_BTN} onClick={onSetPan}>
            Set PAN
          </Button>
        ) : cert.holdReason === 'no_recipient' || cert.holdReason === 'bad_email' ? (
          <Button variant="quiet" className={ROW_BTN} onClick={onRecipients}>
            Add recipient
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function SetPanDialog({ client, cert, onClose }: { client: string; cert: TdsCertificateDto; onClose: () => void }) {
  const setPan = useTdsSetPan(client);
  const [pan, setPanText] = useState(cert.pan ?? '');
  const save = (value: string | null) =>
    setPan.mutate(
      { fileId: cert.fileId, pan: value },
      { onSuccess: onClose, onError: (e) => toastError('Could not set the PAN', (e as Error).message) },
    );
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Set the PAN on this certificate"
      sub={cert.fileName}
      size="sm"
      footer={
        <>
          {cert.panSetByHand ? (
            <Button variant="quiet" onClick={() => save(null)} disabled={setPan.isPending}>
              Clear
            </Button>
          ) : null}
          <Button onClick={() => save(pan)} disabled={setPan.isPending || !pan.trim()}>
            Save
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-1 text-[13px] text-ink-2">
        PAN of the deductee
        <Input value={pan} onChange={(e) => setPanText(e.target.value.toUpperCase())} placeholder="ABCDE1234F" maxLength={10} className="font-mono" />
      </label>
      <p className="mt-2 text-[12.5px] text-ink-muted">The certificate then goes to the saved recipient with this PAN. Check it against the certificate itself.</p>
    </Modal>
  );
}
