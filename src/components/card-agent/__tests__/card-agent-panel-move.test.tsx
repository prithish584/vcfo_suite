import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findSubAgent } from '@/lib/assist-agents/catalog';
import { toCardAgentInfo } from '@/lib/card-agents/card-agents';

vi.mock('@/context/AppContext', () => ({
  useApp: () => ({ user: { id: 'u1', role: 'intern' }, role: 'intern', engagements: [{ id: 'eng-1', companyName: 'Kestrel Robotics' }] }),
}));
vi.mock('@/hooks/ask/use-ask-status', () => ({
  useAskStatus: () => ({ enabled: true, firmName: 'SBC' }),
}));
vi.mock('@/hooks/ask/use-ask-suggestions', () => ({
  useAskSuggestions: () => ({ data: { suggestions: [], snapshot: null }, isError: false }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/app/lead/registrations/eng-1~reg-4',
  useSearchParams: () => new URLSearchParams(),
}));

const { AskShellMount } = await import('@/components/ask/AskShellMount');
const { useCardAgent } = await import('@/hooks/use-card-agent');
const { useCardAgentPanelDims, CARD_AGENT_PANEL } = await import('@/components/card-agent/use-card-agent-panel-dims');

const gstAgent = toCardAgentInfo(findSubAgent('gst-reg-01')!, 'prepare');

function CardPage() {
  useCardAgent({ engagementId: 'eng-1', stepId: 'reg-4' });
  return <p>GST registration</p>;
}

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  // jsdom has no PointerEvent (so no clientX on pointer events) and no pointer capture.
  if (typeof window.PointerEvent === 'undefined') {
    class PointerEventShim extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.pointerType = init.pointerType ?? 'mouse';
      }
    }
    vi.stubGlobal('PointerEvent', PointerEventShim);
  }
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/card-agents')) return json({ ok: true, agents: [gstAgent], companyName: 'Kestrel Robotics' });
      if (url.includes('/gst-registration')) {
        return json({
          ok: true,
          engagementId: 'eng-1',
          projectKey: 'eng-1',
          view: { companyName: 'Kestrel Robotics', ready: false, line: '', gaps: [], gapCount: 1, confirm: [], actions: [] },
          missing: [{ key: 'goods.1.hsn', label: 'HSN codes', kind: 'value', source: 'client', where: 'GST step', stepId: 'reg-4', required: true }],
          fields: { 'partA.legalName': 'KESTREL ROBOTICS PVT LTD' },
          notes: [],
          documents: [],
          zoho: { linked: false },
        });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404, headers: { 'content-type': 'application/json' } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the GST Agent panel floats like Ask VCFO (owner, 17 Dec 2026)', () => {
  it('moves by its header, resizes by its edges, remembers both and puts itself back in the corner', async () => {
    render(wrap(<AskShellMount userRole="intern"><CardPage /></AskShellMount>));
    fireEvent.click(await screen.findByRole('button', { name: 'Open GST Agent, Prepares data' }));
    const panel = await screen.findByRole('complementary', { name: 'GST Agent' });
    expect(panel.style.right).toBe('20px');
    expect(panel.style.bottom).toBe('20px');
    expect(screen.queryByRole('button', { name: 'Put back in the corner' })).toBeNull();

    // Drag the header 100 px left and 50 px up.
    const header = screen.getByTitle('Drag to move. Double-click to put it back in the corner.');
    fireEvent.pointerDown(header, { clientX: 500, clientY: 400, pointerId: 1, button: 0 });
    fireEvent.pointerMove(header, { clientX: 400, clientY: 350, pointerId: 1 });
    fireEvent.pointerUp(header, { clientX: 400, clientY: 350, pointerId: 1 });
    expect(panel.style.right).toBe('120px');
    expect(panel.style.bottom).toBe('70px');
    expect(JSON.parse(window.localStorage.getItem('vcfo.agent.pos.u1')!)).toEqual({ right: 120, bottom: 70 });
    // Ask VCFO's own place is untouched.
    expect(window.localStorage.getItem('vcfo.ask.pos.u1')).toBeNull();

    // Widen it by its left edge with the keyboard (20 px a press).
    const [, , left] = screen.getAllByRole('separator', { name: 'Resize GST Agent' });
    fireEvent.keyDown(left!, { key: 'ArrowLeft' });
    expect(panel.style.width).toBe(`${CARD_AGENT_PANEL.width + 20}px`);
    expect(JSON.parse(window.localStorage.getItem('vcfo.agent.dims.u1')!).w).toBe(CARD_AGENT_PANEL.width + 20);

    // One button puts it back in the corner at its first size.
    fireEvent.click(screen.getByRole('button', { name: 'Put back in the corner' }));
    await waitFor(() => expect(panel.style.right).toBe('20px'));
    expect(panel.style.bottom).toBe('20px');
    expect(panel.style.width).toBe(`${CARD_AGENT_PANEL.width}px`);
    expect(window.localStorage.getItem('vcfo.agent.dims.u1')).toBeNull();
  });
});

describe('useCardAgentPanelDims', () => {
  it('keeps the size inside the window and its limits', () => {
    window.localStorage.setItem('vcfo.agent.dims.u2', JSON.stringify({ w: 5000, h: 100 }));
    const { result } = renderHook(() => useCardAgentPanelDims('u2'));
    expect(result.current.width).toBe(window.innerWidth - CARD_AGENT_PANEL.margin * 2);
    expect(result.current.height).toBe(CARD_AGENT_PANEL.minH);
    expect(result.current.custom).toBe(true);
    act(() => result.current.reset());
    expect(result.current.custom).toBe(false);
    expect(window.localStorage.getItem('vcfo.agent.dims.u2')).toBeNull();
  });
});
