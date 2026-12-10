/**
 * LB-02 in the broker: the session keeps to the portal's own hosts after the start. A pop-up on
 * another host is closed, never adopted, and a main-frame navigation to another host pauses the
 * fill. The session runs here over a fake Playwright context, so no Chromium is needed.
 */
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SessionStartBody } from '../../../src/lib/live-browser/contract';
import { sessionHosts, urlAllowed } from '../src/hosts';
import { LiveSession, type LaunchedBrowser } from '../src/session';
import type { BrokerConfig } from '../src/config';
import { PROFILE } from './fixtures';

const here = path.dirname(fileURLToPath(import.meta.url));
const signed = JSON.parse(readFileSync(path.join(here, '../../../extensions/vcfo-assist/src/recipes/bundled.json'), 'utf8')).recipes['spice-a'];
const START_URL = 'http://127.0.0.1:4318/spice-a.html';

describe('session hosts (LB-02)', () => {
  it('allows the start host and the pack hosts Suite signed, and nothing else', () => {
    const hosts = sessionHosts({ startUrl: 'https://www.gst.gov.in/x', allowedHosts: ['reg.gst.gov.in', 'Services.GST.gov.in'] });
    expect(hosts).toEqual(['www.gst.gov.in', 'reg.gst.gov.in', 'services.gst.gov.in']);
    expect(urlAllowed('https://reg.gst.gov.in/a', hosts)).toBe(true);
    expect(urlAllowed('https://www.gst.gov.in.evil.example/a', hosts)).toBe(false);
    expect(urlAllowed('https://evil.example/www.gst.gov.in', hosts)).toBe(false);
    expect(urlAllowed('about:blank', hosts)).toBe(true);
    expect(urlAllowed('file:///etc/passwd', hosts)).toBe(false);
    expect(urlAllowed('data:text/html,hi', hosts)).toBe(false);
    expect(urlAllowed('http://localhost:4318/spice-a.html', sessionHosts({ startUrl: START_URL }))).toBe(false);
  });
});

// ---------- a fake Playwright context, just enough for LiveSession.open ----------

class FakeFrame {
  constructor(readonly page: FakePage) {}
  url(): string {
    return this.page.current;
  }
}

class FakePage extends EventEmitter {
  closed = false;
  readonly frame = new FakeFrame(this);
  constructor(public current = 'about:blank') {
    super();
  }
  url(): string {
    return this.current;
  }
  mainFrame(): FakeFrame {
    return this.frame;
  }
  isClosed(): boolean {
    return this.closed;
  }
  async goto(url: string): Promise<null> {
    this.navigate(url);
    return null;
  }
  async close(): Promise<void> {
    this.closed = true;
    this.emit('close');
  }
  async waitForURL(test: (u: URL) => boolean, _opts?: unknown): Promise<void> {
    if (this.current !== 'about:blank' && test(new URL(this.current))) return;
    await new Promise<void>((resolve) => this.on('framenavigated', () => resolve()));
  }
  navigate(url: string): void {
    this.current = url;
    this.emit('framenavigated', this.frame);
  }
}

class FakeContext extends EventEmitter {
  readonly list: FakePage[] = [new FakePage()];
  async addInitScript(): Promise<void> {}
  pages(): FakePage[] {
    return this.list.filter((p) => !p.closed);
  }
  async newPage(): Promise<FakePage> {
    const p = new FakePage();
    this.list.push(p);
    return p;
  }
  async newCDPSession() {
    return { on() {}, send: async () => undefined, detach: async () => undefined };
  }
  browser() {
    return null;
  }
  async close(): Promise<void> {}
  popup(url: string): FakePage {
    const p = new FakePage(url);
    this.list.push(p);
    this.emit('page', p);
    return p;
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function openSession(start: Partial<SessionStartBody> = {}) {
  const events: unknown[] = [];
  const body = {
    sessionId: '0a6c3a52-1f7e-4d55-9a07-1b2c3d4e5f60',
    demo: false,
    userId: 'u-1',
    engagementId: 'eng-1',
    engagementName: 'Orbit',
    agentId: 'incorporation',
    taskId: 'spice-a',
    recipeId: 'spice-a',
    startUrl: START_URL,
    portalLoginLabel: 'login-1',
    catalog: { liveAllowed: false, agents: [] },
    signedRecipe: { ok: true, ...signed },
    profile: { ok: true, schemaVersion: 1, companyName: 'Orbit', profile: PROFILE, missing: [], notes: [] },
    approved: [],
    limits: { idleMinutes: 15, maxMinutes: 90 },
    ...start,
  } as SessionStartBody;
  const cfg = { node: 'test', egressIp: null, suiteUrl: 'http://suite.test', secret: 's'.repeat(40), typeMsPerChar: 0, fieldMaxMs: 0 } as unknown as BrokerConfig;
  const session = new LiveSession(body, { cfg, script: '', onClosed: () => undefined, callback: async (op) => void events.push(op) });
  const context = new FakeContext();
  await session.open({ context, close: async () => undefined } as unknown as LaunchedBrowser);
  await tick();
  const current = () => (session as unknown as { page: FakePage | null }).page;
  return { session, context, events, current, main: context.list[0]! };
}

describe('LiveSession keeps to its hosts (LB-02)', () => {
  it('adopts a pop-up on the portal host', async () => {
    const { session, context, current } = await openSession();
    const popup = context.popup('http://127.0.0.1:4318/spice-a.html?step=2');
    await tick();
    expect(current()).toBe(popup);
    expect(popup.closed).toBe(false);
    await session.end('cancelled');
  });

  it('closes a pop-up on another host and keeps the portal page', async () => {
    const { session, context, current, main } = await openSession();
    const popup = context.popup('https://evil.example/login');
    await tick();
    expect(popup.closed).toBe(true);
    expect(current()).toBe(main);
    await session.end('cancelled');
  });

  it('closes a blank pop-up once it loads another host', async () => {
    const { session, context, current, main } = await openSession();
    const popup = context.popup('about:blank');
    await tick();
    expect(current()).toBe(main);
    popup.navigate('https://evil.example/');
    await tick();
    expect(popup.closed).toBe(true);
    expect(current()).toBe(main);
    await session.end('cancelled');
  });

  it('pauses the fill when the portal page navigates to another host, and stays paused there', async () => {
    const { session, main } = await openSession();
    expect(session.viewState().paused).toBe(false);
    main.navigate('https://evil.example/spice-a.html');
    await tick();
    expect(session.viewState().paused).toBe(true);
    // Resume does nothing while the page is still on the other host.
    (session as unknown as { onMessage: (v: unknown, raw: string) => void }).onMessage({ claims: { role: 'act' } }, JSON.stringify({ t: 'resume' }));
    expect(session.viewState().paused).toBe(true);
    main.navigate(START_URL);
    (session as unknown as { onMessage: (v: unknown, raw: string) => void }).onMessage({ claims: { role: 'act' } }, JSON.stringify({ t: 'resume' }));
    expect(session.viewState().paused).toBe(false);
    await session.end('cancelled');
  });
});
