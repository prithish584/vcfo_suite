import type { ConnectionStatusDto } from '@/data/connections';

/** "Connect" or "Reconnect" for a sign-in flow; "Connect" or "Manage" for a page that pairs or switches it on. */
export function connectLabel(row: Pick<ConnectionStatusDto, 'state' | 'connectHref'>): string | null {
  if (!row.connectHref || row.state === 'not_set_up') return null;
  const flow = row.connectHref.startsWith('/api/');
  if (row.state === 'not_connected') return 'Connect';
  return flow ? 'Reconnect' : 'Manage';
}
