import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import type { CallbackOp, SessionStartBody, StreamServerMessage, ViewerRole } from '../../../src/lib/live-browser/contract';
import { readConfig } from '../src/config';
import { LiveSession } from '../src/session';
import { PROFILE } from './fixtures';

/**
 * LB-04 and LB-13 without a browser: a watch viewer cannot pause, resume or confirm, and every
 * control the act viewer uses, and every viewer that joins, is reported to Suite with its user id.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const signed = JSON.parse(readFileSync(path.join(here, '../../../extensions/vcfo-assist/src/recipes/bundled.json'), 'utf8')).recipes['spice-a'];
const SID = '3b0b1c2d-1f7e-4d55-9a07-1b2c3d4e5f60';

class FakeSocket extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  sent: StreamServerMessage[] = [];
  send(raw: string) {
    this.sent.push(JSON.parse(raw) as StreamServerMessage);
  }
  close() {
    this.readyState = 3;
  }
  say(m: unknown) {
    this.emit('message', JSON.stringify(m));
  }
}

function session() {
  const ops: CallbackOp[] = [];
  const start: SessionStartBody = {
    sessionId: SID,
    demo: false,
    userId: 'lead-1',
    engagementId: 'eng-1',
    engagementName: 'Orbit Labs',
    agentId: 'incorporation',
    taskId: 'spice-a',
    recipeId: 'spice-a',
    startUrl: 'http://127.0.0.1:4318/spice-a.html',
    portalLoginLabel: 'lead.mca@firm.test',
    catalog: {},
    signedRecipe: signed,
    profile: { ok: true, profile: PROFILE },
    approved: [],
    limits: { idleMinutes: 15, maxMinutes: 90 },
  };
  const cfg = readConfig({ LIVE_BROWSER_SHARED_SECRET: 'x'.repeat(40), SUITE_URL: 'http://127.0.0.1:1' });
  const s = new LiveSession(start, { cfg, script: '', onClosed: () => undefined, callback: async (op) => void ops.push(op as CallbackOp) });
  const join = (role: ViewerRole, uid: string, via?: 'suite') => {
    const ws = new FakeSocket();
    s.addViewer(ws as unknown as WebSocket, { v: 1, sid: SID, uid, role, exp: 9_999_999_999, jti: 'f'.repeat(32), ...(via ? { via } : {}) }, '10.0.0.1', 'test');
    return ws;
  };
  const events = () => ops.flatMap((o) => (o.op === 'event' ? [o.event] : []));
  return { s, join, events };
}

describe('viewer controls (LB-04)', () => {
  it('ignores pause and resume from a watch viewer', async () => {
    const { s, join, events } = session();
    const watch = join('watch', 'manager-1');
    watch.say({ t: 'pause' });
    expect(s.viewState().paused).toBe(false);
    expect(events().some((e) => e.control)).toBe(false);
    await s.end('cancelled');
  });

  it('ignores Fill page, Fill again and Skip from a watch viewer', async () => {
    const { s, join, events } = session();
    const watch = join('watch', 'manager-1');
    for (const event of ['CONFIRM_FILL', 'REFILL', 'SKIP_TEACH', 'RETRY']) watch.say({ t: 'event', event });
    expect(events().some((e) => e.control)).toBe(false);
    await s.end('cancelled');
  });

  it('accepts pause and resume from the act viewer and records who used them (LB-13)', async () => {
    const { s, join, events } = session();
    const act = join('act', 'lead-1');
    act.say({ t: 'pause' });
    expect(s.viewState().paused).toBe(true);
    act.say({ t: 'resume' });
    expect(s.viewState().paused).toBe(false);
    act.say({ t: 'event', event: 'CONFIRM_FILL' });
    const used = events().flatMap((e) => (e.control ? [e.control] : []));
    expect(used).toEqual([
      { action: 'pause', userId: 'lead-1' },
      { action: 'resume', userId: 'lead-1' },
      { action: 'confirm', userId: 'lead-1' },
    ]);
    await s.end('cancelled');
  });

  it('takes a control from Suite without counting Suite as a viewer or as the act evidence', async () => {
    const { s, join, events } = session();
    join('act', 'lead-1');
    const before = (s as unknown as { lastSeen: unknown }).lastSeen;
    const suite = join('act', 'manager-1', 'suite');
    suite.say({ t: 'pause' });
    expect(s.viewState().paused).toBe(true);
    expect((s as unknown as { lastSeen: unknown }).lastSeen).toBe(before);
    expect(events().filter((e) => e.viewer).map((e) => e.viewer!.userId)).toEqual(['lead-1']);
    expect(events().flatMap((e) => (e.control ? [e.control] : []))).toEqual([{ action: 'pause', userId: 'manager-1' }]);
    await s.end('cancelled');
  });

  it('reports every viewer that joins, with its user id and role (LB-13)', async () => {
    const { s, join, events } = session();
    join('watch', 'manager-1');
    join('act', 'lead-1');
    const joined = events().flatMap((e) => (e.viewer ? [{ userId: e.viewer.userId, role: e.viewer.role }] : []));
    expect(joined).toEqual([
      { userId: 'manager-1', role: 'watch' },
      { userId: 'lead-1', role: 'act' },
    ]);
    await s.end('cancelled');
  });
});
