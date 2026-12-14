import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The shared-key path now reads the person like the sign-in does: keys and client scope included. */

vi.mock('server-only', () => ({}));
const byEmail = vi.fn();
const linkContext = vi.fn();
vi.mock('@/db/repositories/actor-context', () => ({ systemActorContextByEmail: (...a: unknown[]) => byEmail(...a) }));
vi.mock('@/lib/mcp-oauth/server', () => ({ linkContext: (...a: unknown[]) => linkContext(...a) }));
vi.mock('./catalog', () => ({ LinkToolError: class extends Error {}, linkServer: () => null }));
for (const path of [
  '@/data/checklist',
  '@/db/repositories/ask-changesets',
  '@/db/repositories/audit-events',
  '@/db/repositories/credentials/registrations',
  '@/db/repositories/engagements',
  '@/lib/actions/registry',
  '@/lib/ask/agent/tools',
  '@/lib/ask/config',
  '@/lib/ask/tools/connectors',
  '@/lib/ask/tools/my-day',
  '@/lib/ask/tools/staff',
  '@/lib/ask/tools/staff-areas',
  '@/lib/ask/tools/staff-data',
  '@/db/repositories/activity',
  '@/db/repositories/approvals-inbox',
  '@/db/repositories/ask-documents',
  '@/db/repositories/board-meetings/meetings',
  '@/db/repositories/budgets/budgets',
  '@/db/repositories/client-messages',
  '@/db/repositories/documents',
  '@/db/repositories/engagement-leads',
  '@/db/repositories/engagement-notes',
  '@/db/repositories/expiry-items',
  '@/db/repositories/labour-registers',
  '@/db/repositories/profiles',
  '@/db/repositories/tasks',
  '@/lib/ask/ingest/extract',
  '@/lib/ask/tools/connectors/sharepoint',
  '@/lib/ask/tools/query-records',
  '@/storage/s3',
  './link-tools',
]) {
  vi.doMock(path, () => ({}));
}

const { resolveActor } = await import('./server-tools');
const config = { off: false, keySource: 'env', serviceEmail: null, writes: false, ready: true, missing: [] } as never;
const ASHA = { userId: 'u-1', email: 'asha@sbc.test', name: 'Asha', role: 'manager', access: ['ask.view'], clientScope: ['e-1'] };

beforeEach(() => {
  byEmail.mockReset();
  linkContext.mockReset();
});

describe('resolveActor (shared key)', () => {
  it('acts as the named person, with their client scope', async () => {
    byEmail.mockResolvedValue({ userId: 'u-1', role: 'manager' });
    linkContext.mockResolvedValue(ASHA);
    expect(await resolveActor('asha@sbc.test', config)).toEqual({ ok: true, ctx: ASHA, via: 'person' });
    expect(linkContext).toHaveBeenCalledWith('u-1');
  });

  it('refuses nobody, an unknown email, and a person the link may not act as', async () => {
    expect(await resolveActor(null, config)).toEqual({ ok: false, reason: 'no_actor' });
    byEmail.mockResolvedValue(null);
    expect(await resolveActor('who@x.test', config)).toEqual({ ok: false, reason: 'not_staff' });
    byEmail.mockResolvedValue({ userId: 'c-1', role: 'client' });
    linkContext.mockResolvedValue(null);
    expect(await resolveActor('client@x.test', config)).toEqual({ ok: false, reason: 'not_staff' });
  });
});
