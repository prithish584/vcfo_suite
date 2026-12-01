import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

/** POST /api/ask/runs/[id]/plan (ask-general item 1.11): staff only, and only the run's owner. */

vi.mock('server-only', () => ({}));
const requireAsk = vi.fn();
vi.mock('@/lib/ask/route-guard', () => ({ requireAsk: () => requireAsk() }));
const decidePlan = vi.fn();
vi.mock('@/lib/ask/agent/plan', () => ({ decidePlan: (...a: unknown[]) => decidePlan(...a) }));

const { POST } = await import('../../../../app/api/ask/runs/[id]/plan/route');

const RUN = '55555555-5555-4555-8555-555555555555';
const staff = { userId: 'u-1', role: 'manager', name: 'M', email: 'm@x.test' };
const post = (body: unknown, id = RUN) => POST(new Request('https://app.test/x', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  requireAsk.mockResolvedValue({ ok: true, ctx: staff });
});

describe('POST /api/ask/runs/[id]/plan', () => {
  it('runs the plan as the person', async () => {
    decidePlan.mockResolvedValue('running');
    const res = await post({ action: 'run' });
    expect(res.status).toBe(200);
    expect(decidePlan).toHaveBeenCalledWith(staff, RUN, { action: 'run' });
  });

  it('turns a client away with 403 before reading the run', async () => {
    requireAsk.mockResolvedValue({ ok: true, ctx: { ...staff, role: 'client' } });
    expect((await post({ action: 'run' })).status).toBe(403);
    expect(decidePlan).not.toHaveBeenCalled();
  });

  it("answers 404 for another staff member's run", async () => {
    decidePlan.mockResolvedValue('not_found');
    expect((await post({ action: 'run' })).status).toBe(404);
  });

  it('passes a signed-out or flag-off answer through, and refuses a bad body or id', async () => {
    requireAsk.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'x' }, { status: 401 }) });
    expect((await post({ action: 'run' })).status).toBe(401);
    requireAsk.mockResolvedValue({ ok: true, ctx: staff });
    expect((await post({ action: 'go' })).status).toBe(400);
    expect((await post({ action: 'edit', plan: { goal: '', steps: [] } })).status).toBe(400);
    expect((await post({ action: 'run' }, 'nope')).status).toBe(404);
    expect(decidePlan).not.toHaveBeenCalled();
  });

  it('answers 409 when the plan was already decided', async () => {
    decidePlan.mockResolvedValue('not_waiting');
    expect((await post({ action: 'cancel' })).status).toBe(409);
  });
});
