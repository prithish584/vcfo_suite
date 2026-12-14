'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Chip } from '@/components/ui/spectrum-chip';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';

/**
 * The connect form on the Zoho MCP row of Settings, Connections (ask-general 4.6). A staff member
 * pastes the server URL from the Zoho MCP page and, when Zoho gave one separately, its key. The
 * server stores both encrypted (`/api/integrations/zoho-mcp`); the page only ever sees the host,
 * the dates and the last error, so a saved key is never shown again.
 */

interface McpStatus {
  connected: boolean;
  host: string | null;
  connectedAt: string | null;
  lastUsed: string | null;
  lastError: string | null;
}

const API = '/api/integrations/zoho-mcp';
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);

/** `showStatus` false leaves the status to the row the form sits on (Settings, Connections). */
export function ZohoMcpConnectForm({ initial, showStatus = true }: { initial?: McpStatus | null; showStatus?: boolean }) {
  const fieldId = useId();
  const [status, setStatus] = useState<McpStatus | null>(initial ?? null);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(API, { cache: 'no-store' });
    if (res.ok) setStatus((await res.json()) as McpStatus);
  }, []);

  useEffect(() => {
    if (!initial) void load();
  }, [initial, load]);

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, key }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? 'Zoho MCP could not be connected.');
        return;
      }
      setUrl('');
      setKey('');
      setEditing(false);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(API, { method: 'DELETE' });
      if (!res.ok) setError('Zoho MCP could not be disconnected.');
      await load();
    } finally {
      setBusy(false);
    }
  }

  const connected = Boolean(status?.connected);
  const showForm = !connected || editing;
  // Why Connect is off: the server URL is empty. The key is optional.
  const blocker = firstBlocker([{ when: !url.trim(), reason: 'Paste the server URL', to: `${fieldId}-url` }]);

  return (
    <div className="flex flex-col gap-3">
      {showStatus ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
          <Chip raw tone={status?.lastError ? 'bad' : connected ? 'ok' : 'idle'}>{status?.lastError ? 'Error' : connected ? 'Connected' : 'Not connected'}</Chip>
          {connected && status?.host ? <span className="font-mono">{status.host}</span> : null}
          {status?.lastUsed ? <span>Last used {day(status.lastUsed)}</span> : null}
        </div>
      ) : null}
      {showStatus && status?.lastError ? <p className="text-[13px] text-danger">{status.lastError}</p> : null}
      {showForm ? (
        <form onSubmit={connect} className="flex flex-col gap-2" aria-label="Connect Zoho MCP">
          <label htmlFor={`${fieldId}-url`} className="flex flex-col gap-1 text-[13px] text-ink">
            Server URL
            <Input id={`${fieldId}-url`} type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…zohomcp.in/mcp/…" autoComplete="off" />
          </label>
          <label htmlFor={`${fieldId}-key`} className="flex flex-col gap-1 text-[13px] text-ink">
            Key (only if Zoho gave one apart from the URL)
            <Input id={`${fieldId}-key`} type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
          </label>
          {error ? <p className="text-[13px] text-danger">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={busy || Boolean(blocker)} aria-describedby={blocker ? `${fieldId}-why` : undefined}>
              {connected ? 'Reconnect' : 'Connect'}
            </Button>
            {editing ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            ) : null}
            <SubmitBlockNote id={`${fieldId}-why`} blocker={blocker} />
          </div>
        </form>
      ) : (
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)} disabled={busy}>
            Reconnect
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={disconnect} disabled={busy}>
            Disconnect
          </Button>
        </div>
      )}
    </div>
  );
}
