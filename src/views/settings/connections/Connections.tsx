'use client';

import { useState } from 'react';
import { ConnectorLogo, logoOfConnector } from '@/components/connections/ConnectorLogo';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { InlineConfirm } from '@/components/ui/inline-confirm';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import type { ConnectionStatusDto, ConnectorState } from '@/data/connections';
import { useConnections, useDisconnectConnection } from '@/hooks/use-connections';
import { plainDay, time24 } from '@/lib/date-format';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { cn } from '@/lib/utils';
import { connectLabel } from './connect-label';
import { ZohoMcpConnectForm } from './ZohoMcpConnectForm';
import { OutlookMailboxCard } from '../account/OutlookMailboxCard';
import { ProfileCard } from '../account/settings-layout';

/*
 * Settings > Connections (docs/specs/ask-general/SPEC.md, Changes 7; modelled on Linear's
 * integrations list, loop/DECISIONS.md #4). The person's own mailbox comes first, on its own card
 * (C7); the firm's connectors follow, one row each: name and purpose, a status chip, last use and
 * the last error, and one Connect or Reconnect button that starts the existing flow. Disconnect asks
 * in place first (R-40). Zoho MCP's row carries its URL form. Connectors set on the server only
 * show their status (C6's key form is not built yet).
 */

const CHIP: Record<ConnectorState, { tone: ChipTone; word: string }> = {
  connected: { tone: 'ok', word: 'Connected' },
  error: { tone: 'bad', word: 'Needs attention' },
  not_connected: { tone: 'idle', word: 'Not connected' },
  not_set_up: { tone: 'idle', word: 'Not set up' },
};

const when = (iso: string) => `${plainDay(iso)}, ${time24(new Date(iso))}`;

/** Microsoft 365 brings two sources, so its row names both with their own small logos. */
function MicrosoftParts() {
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-3 text-[12px] text-ink-muted" aria-label="Includes Outlook and SharePoint">
      <span className="flex items-center gap-1.5">
        <ConnectorLogo id="outlook" size={18} />
        Outlook
      </span>
      <span className="flex items-center gap-1.5">
        <ConnectorLogo id="sharepoint" size={18} />
        SharePoint
      </span>
    </span>
  );
}

function ConnectionRow({ row }: { row: ConnectionStatusDto }) {
  const [asking, setAsking] = useState(false);
  const disconnect = useDisconnectConnection();
  const chip = CHIP[row.state];
  const label = connectLabel(row);
  const canDisconnect = Boolean(row.disconnect) && row.state !== 'not_connected';
  const facts = [row.detail, row.lastUsedAt ? `Last used ${when(row.lastUsedAt)}` : null].filter(Boolean) as string[];

  return (
    <li className="border-t border-line-soft first:border-t-0" data-connector={row.id}>
      <div className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center md:px-5">
        <span className="flex min-w-0 items-start gap-3">
          <ConnectorLogo id={logoOfConnector(row.id)} size={36} className="mt-0.5" />
          <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-medium text-ink">{row.label}</span>
            <Chip tone={chip.tone} raw>
              {chip.word}
            </Chip>
          </span>
          <span className="mt-0.5 block text-[12.5px] text-ink-muted">{row.purpose}</span>
          {facts.length > 0 ? <span className="mt-0.5 block text-[12.5px] text-ink-2">{facts.join(' · ')}</span> : null}
          {row.lastError ? <span className="mt-0.5 block text-[12.5px] text-danger">{row.lastError}</span> : null}
          {row.id === 'microsoft365' ? <MicrosoftParts /> : null}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2 sm:justify-end">
          {canDisconnect ? (
            <Button type="button" variant="quiet" size="sm" disabled={disconnect.isPending} onClick={() => setAsking(true)}>
              Disconnect
            </Button>
          ) : null}
          {label && row.connectHref ? (
            <a href={row.connectHref} className={cn(buttonVariants({ size: 'sm', variant: row.state === 'connected' ? 'secondary' : 'default' }))}>
              {label}
            </a>
          ) : null}
        </span>
      </div>
      {row.id === 'zoho_mcp' ? (
        // Zoho MCP is connected by pasting its server URL, so its row carries the form (4.6).
        <div className="px-4 pb-3">
          <ZohoMcpConnectForm showStatus={false} />
        </div>
      ) : null}
      {asking ? (
        <InlineConfirm
          question={`Disconnect ${row.label}? Everyone at the firm loses what it reads until someone connects it again.`}
          confirm="Disconnect"
          busy={disconnect.isPending}
          onCancel={() => setAsking(false)}
          onConfirm={() =>
            disconnect.mutate(row, {
              onSuccess: () => toastSuccess(`${row.label} disconnected`),
              onError: (err) => toastError(`Could not disconnect ${row.label}`, errorMessage(err)),
              onSettled: () => setAsking(false),
            })
          }
        />
      ) : null}
    </li>
  );
}

export function Connections({ onMailboxChange }: { onMailboxChange?: (connected: boolean) => void }) {
  const q = useConnections();
  const firm = (q.data ?? []).filter((r) => r.scope === 'firm');

  return (
    <div className="grid min-w-0 gap-4">
      <OutlookMailboxCard title="Your mailbox" onConnectedChange={onMailboxChange} />
      <ProfileCard id="connections" title="Firm connections">
        {q.isLoading ? (
          <div className="px-4 py-3 md:px-5">
            <span className="block h-4 w-56 animate-pulse rounded-mark bg-surface-sunken" aria-hidden />
            <span className="sr-only">Checking connections</span>
          </div>
        ) : q.isError ? (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-[14px] text-ink-muted md:px-5">
            The connections could not be read just now.
            <Button type="button" variant="secondary" size="sm" className="ml-auto" onClick={() => void q.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <ul aria-label="Firm connections">
            {firm.map((row) => (
              <ConnectionRow key={row.id} row={row} />
            ))}
          </ul>
        )}
      </ProfileCard>
    </div>
  );
}
