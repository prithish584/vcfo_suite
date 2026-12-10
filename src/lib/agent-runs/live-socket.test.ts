import { describe, expect, it, vi } from 'vitest';

import { verifyViewerToken } from '@/lib/live-browser/contract';

vi.mock('server-only', () => ({}));

const { sendLiveControl, liveControlUrl } = await import('./live-socket');
const { BrokerUnavailable } = await import('@/lib/live-browser/broker-client');

/**
 * Pause and resume from Suite use the broker's existing viewer messages (Phase 4, A3): an `act`
 * token for the person, the internal address, the message only after the broker's hello, and
 * success once the broker's state shows the change.
 */

const SID = '44444444-4444-4444-8444-444444444444';
const ENV = { LIVE_BROWSER_URL: 'http://broker.internal:4319', LIVE_BROWSER_SHARED_SECRET: 'test-secret' };

type Listener = (e: { data?: unknown }) => void;

function fakeSocket() {
  const listeners: Record<string, Listener[]> = {};
  const sock = {
    url: '',
    sent: [] as string[],
    closed: false,
    addEventListener: (type: string, l: Listener) => (listeners[type] ??= []).push(l),
    send: (d: string) => sock.sent.push(d),
    close: () => {
      sock.closed = true;
    },
    emit: (type: string, data?: unknown) => (listeners[type] ?? []).forEach((l) => l({ data: data === undefined ? undefined : JSON.stringify(data) })),
  };
  return sock;
}

describe('the socket address', () => {
  it('is the internal broker address with an act token for this person and this session (LB-04)', () => {
    const url = new URL(liveControlUrl(SID, 'u-1', ENV));
    expect(url.protocol).toBe('ws:');
    expect(url.host).toBe('broker.internal:4319');
    expect(url.pathname).toBe(`/sessions/${SID}/stream`);
    expect(verifyViewerToken('test-secret', url.searchParams.get('token'), SID)).toMatchObject({ sid: SID, uid: 'u-1', role: 'act', via: 'suite' });
  });

  it('refuses when the live browser is not configured', () => {
    expect(() => liveControlUrl(SID, 'u-1', {})).toThrow(BrokerUnavailable);
  });
});

describe('sending', () => {
  it('waits for hello, sends pause, and settles on the paused state', async () => {
    const sock = fakeSocket();
    const p = sendLiveControl(SID, 'u-1', { t: 'pause' }, { env: ENV, factory: (u) => ((sock.url = u), sock) });
    expect(sock.sent).toEqual([]);
    sock.emit('message', { t: 'hello', role: 'watch', viewport: { w: 1, h: 1 } });
    expect(sock.sent).toEqual([JSON.stringify({ t: 'pause' })]);
    sock.emit('message', { t: 'state', state: { paused: false } });
    sock.emit('message', { t: 'state', state: { paused: true } });
    await expect(p).resolves.toEqual({ confirmed: true });
    expect(sock.closed).toBe(true);
  });

  it('an ended session or a socket that never opens is refused', async () => {
    const a = fakeSocket();
    const p1 = sendLiveControl(SID, 'u-1', { t: 'resume' }, { env: ENV, factory: () => a });
    a.emit('message', { t: 'end', reason: 'done' });
    await expect(p1).rejects.toBeInstanceOf(BrokerUnavailable);
    const b = fakeSocket();
    const p2 = sendLiveControl(SID, 'u-1', { t: 'resume' }, { env: ENV, factory: () => b });
    b.emit('error');
    await expect(p2).rejects.toBeInstanceOf(BrokerUnavailable);
  });

  it('sent but not confirmed in time resolves unconfirmed', async () => {
    const sock = fakeSocket();
    const p = sendLiveControl(SID, 'u-1', { t: 'resume' }, { env: ENV, factory: () => sock, waitMs: 10 });
    sock.emit('message', { t: 'hello', role: 'watch', viewport: { w: 1, h: 1 } });
    await expect(p).resolves.toEqual({ confirmed: false });
  });
});
