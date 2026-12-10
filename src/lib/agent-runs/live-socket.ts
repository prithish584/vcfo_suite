import 'server-only';

import { BrokerUnavailable, liveBrowserEnv } from '@/lib/live-browser/broker-client';
import { signViewerToken, type StreamClientMessage, type StreamServerMessage } from '@/lib/live-browser/contract';

/**
 * PAUSE AND RESUME A LIVE SESSION FROM SUITE (Phase 4, A3). The broker takes pause and resume only
 * as viewer messages on the session's WebSocket (`services/live-browser/src/session.ts`, `onMessage`),
 * and only from the `act` viewer (LB-04). The caller has already checked that the person may act
 * on the session (`assertSessionOwner`: the starter, or an admin or manager in scope, the same rule
 * as the act token route). So Suite opens a short `act` socket on the broker's internal address
 * with a token signed for that person, sends the one message, waits for the state that shows it
 * took effect, and closes. It never sends input.
 *
 * The token carries `via: 'suite'`. So the broker records the control as used by the person
 * (LB-13), but it does not record a viewer join and does not replace the act evidence (G23) of the
 * person at the screen. Resume does not make an unattended run type on its own: with no viewer left the broker
 * holds the fill again (G12, proposed G20), so a person must watch the session for it to carry on.
 */

export type LiveControlMessage = Extract<StreamClientMessage, { t: 'pause' } | { t: 'resume' }>;

/** The parts of a WebSocket this needs; the global WebSocket of Node 22 fits. */
export interface SocketLike {
  addEventListener(type: 'open' | 'message' | 'error' | 'close', listener: (event: { data?: unknown }) => void): void;
  send(data: string): void;
  close(): void;
}

export type SocketFactory = (url: string) => SocketLike;

const defaultFactory: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike;

const WAIT_MS = 5_000;

export interface SendResult {
  /** The broker's state came back showing the change. */
  confirmed: boolean;
}

/** The socket address for one session, as the person's `act` viewer. Only after `assertSessionOwner`. */
export function liveControlUrl(sessionId: string, userId: string, env: Record<string, string | undefined> = process.env): string {
  const { url, secret } = liveBrowserEnv(env);
  if (!url || !secret) throw new BrokerUnavailable('live browser not configured');
  const token = signViewerToken(secret, { sid: sessionId, uid: userId, role: 'act', via: 'suite' });
  return `${url.replace(/^http/, 'ws')}/sessions/${sessionId}/stream?token=${encodeURIComponent(token)}`;
}

/** Sends one pause or resume. Rejects with `BrokerUnavailable` when the socket does not open or answer. */
export function sendLiveControl(
  sessionId: string,
  userId: string,
  message: LiveControlMessage,
  opts: { factory?: SocketFactory; env?: Record<string, string | undefined>; waitMs?: number } = {},
): Promise<SendResult> {
  const url = liveControlUrl(sessionId, userId, opts.env);
  const want = message.t === 'pause';
  return new Promise<SendResult>((resolve, reject) => {
    let ws: SocketLike;
    try {
      ws = (opts.factory ?? defaultFactory)(url);
    } catch (error) {
      reject(new BrokerUnavailable((error as Error).message));
      return;
    }
    let sent = false;
    let settled = false;
    const finish = (result: SendResult | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      if (result instanceof Error) reject(result);
      else resolve(result);
    };
    const timer = setTimeout(() => finish(sent ? { confirmed: false } : new BrokerUnavailable('the live browser did not answer')), opts.waitMs ?? WAIT_MS);
    ws.addEventListener('message', (event) => {
      let msg: StreamServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as StreamServerMessage;
      } catch {
        return;
      }
      if (msg.t === 'end') return finish(new BrokerUnavailable('the session has ended'));
      // The broker greets each viewer first; only then is the socket's message handler in place.
      if (msg.t === 'hello' && !sent) {
        sent = true;
        ws.send(JSON.stringify(message));
        return;
      }
      if (sent && msg.t === 'state' && msg.state.paused === want) finish({ confirmed: true });
    });
    ws.addEventListener('error', () => finish(new BrokerUnavailable('the live browser socket failed')));
    ws.addEventListener('close', () => finish(sent ? { confirmed: false } : new BrokerUnavailable('the live browser closed the socket')));
  });
}
