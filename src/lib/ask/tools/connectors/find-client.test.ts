// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { StaffData, StaffEngagement } from '../staff';

vi.mock('@/lib/sharepoint/client-folder', () => {
  const SHAREPOINT_COPY = {
    not_connected: 'Microsoft 365 is not connected.',
    graph_failed: 'SharePoint did not answer just now. Please try again in a minute.',
  } as Record<string, string>;
  class SharepointRefused extends Error {
    constructor(readonly code: string) {
      super(SHAREPOINT_COPY[code] ?? code);
    }
  }
  return { SharepointRefused, SHAREPOINT_COPY, openClientsRoot: vi.fn(), listClientFolders: vi.fn() };
});

vi.mock('@/db/repositories/sharepoint-files-seen', () => ({ listSeenSharepointFiles: vi.fn() }));
vi.mock('@/storage/s3', () => ({ getObjectBuffer: vi.fn() }));

const { createFindClientTool } = await import('./find-client');
const { nameSimilarity, rankSimilarNames } = await import('@/lib/sharepoint/match');
const { SharepointRefused } = (await import('@/lib/sharepoint/client-folder')) as unknown as { SharepointRefused: new (code: string) => Error };

const lead = { userId: 'lead-1', role: 'intern', internId: 'i-1' } as unknown as AuthContext;
const client = { userId: 'c-1', role: 'client', clientId: 'cl-1' } as unknown as AuthContext;

const eng = (slug: string, companyName: string) =>
  ({ dbId: `db-${slug}`, engagement: { id: `eng-${slug}`, slug, companyName, stage: 'Incorporation' }, state: {} }) as unknown as StaffEngagement;
const webApp = eng('web-pt', 'Web PT Pvt Ltd');
const kestrel = eng('kestrel', 'Kestrel Analytics Private Limited');
/** Only what the scoped repositories returned for this lead: no other firm's or lead's clients. */
const data: StaffData = { engagements: [kestrel, webApp], filings: [], now: new Date('2026-12-01T10:00:00Z') };

const clientsRoot = { access: 'tok', driveId: 'drive-1', rootId: 'clients' };
const folders = [
  { id: 'd-bon', name: 'Bonterra Foods' },
  { id: 'd-webx', name: 'Webex Traders ABCDE1234F' },
  { id: 'd-web', name: 'WebPT' },
  { id: 'd-kes', name: 'Kestrel Analytics' },
];
const openRoot = vi.fn(async (..._a: unknown[]) => clientsRoot);
const listFolders = vi.fn(async (..._a: unknown[]) => folders);
const tool = createFindClientTool({ openRoot, listFolders });
const find = (input: Record<string, unknown>, ctx: AuthContext = lead, d: StaffData = data) =>
  tool.run({ ctx, data: d }, input) as Promise<{ matches: Array<Record<string, unknown> & { name: string; source: string; score: number }>; [k: string]: unknown }>;

beforeEach(() => {
  openRoot.mockReset().mockResolvedValue(clientsRoot);
  listFolders.mockReset().mockResolvedValue(folders);
});

describe('nameSimilarity and rankSimilarNames', () => {
  it('ranks "Web PT Pvt Ltd" above unrelated names for "WebPT"', () => {
    expect(nameSimilarity('WebPT', 'Web PT Pvt Ltd')).toBe(0.95);
    expect(nameSimilarity('WebPT', 'WebPT Private Limited')).toBe(1);
    expect(nameSimilarity('WebPT', 'Bonterra Foods')).toBeLessThan(0.5);
    const ranked = rankSimilarNames('WebPT', ['Bonterra Foods', 'Webex Traders', 'Web PT Pvt Ltd', 'Kestrel Analytics'], (n) => n);
    expect(ranked[0]).toEqual({ item: 'Web PT Pvt Ltd', score: 0.95 });
    expect(ranked.map((r) => r.item)).not.toContain('Bonterra Foods');
    expect(ranked.map((r) => r.item)).not.toContain('Kestrel Analytics');
  });

  it('gives nothing for an empty name', () => {
    expect(nameSimilarity('', 'Web PT')).toBe(0);
    expect(rankSimilarNames('Pvt Ltd', ['Web PT Pvt Ltd'], (n) => n)).toEqual([]);
  });
});

describe('findClient', () => {
  it('returns close matches from the app and from SharePoint, best first', async () => {
    const out = await find({ name: 'WebPT' });
    expect(openRoot).toHaveBeenCalledWith(lead);
    expect(out.query).toBe('WebPT');
    const names = out.matches.map((m: { name: string }) => m.name);
    expect(names.slice(0, 2).sort()).toEqual(['Web PT Pvt Ltd', 'WebPT']);
    expect(out.matches[0].score).toBeGreaterThanOrEqual(out.matches[1].score);
    expect(out.matches).toContainEqual({ name: 'Web PT Pvt Ltd', source: 'app', score: 0.95, engagementId: 'web-pt' });
    // The fetch's folder rule does not link "WebPT" to "Web PT Pvt Ltd", so the folder is not marked as that client.
    expect(out.matches).toContainEqual({ name: 'WebPT', source: 'sharepoint', score: 1, inApp: false });
    expect(names).not.toContain('Bonterra Foods');
    expect(names).not.toContain('Kestrel Analytics Private Limited');
    expect(names).not.toContain('Kestrel Analytics');
  });

  it('marks a SharePoint folder that already belongs to a client the caller can see', async () => {
    const out = await find({ name: 'Kestrel' });
    expect(out.matches).toContainEqual({ name: 'Kestrel Analytics', source: 'sharepoint', score: 0.85, inApp: true, client: 'Kestrel Analytics Private Limited', engagementId: 'kestrel' });
    expect(out.matches).toContainEqual({ name: 'Kestrel Analytics Private Limited', source: 'app', score: 0.85, engagementId: 'kestrel' });
  });

  it('respects the caller scope: a client outside data is never listed from the app', async () => {
    const out = await find({ name: 'WebPT' }, lead, { ...data, engagements: [kestrel] });
    const app = out.matches.filter((m: { source: string }) => m.source === 'app');
    expect(app).toEqual([]);
    // The SharePoint folder is still there, but not marked as a client this caller can open.
    expect(out.matches).toContainEqual({ name: 'WebPT', source: 'sharepoint', score: 1, inApp: false });
  });

  it('masks identity numbers in folder names', async () => {
    const out = await find({ name: 'Webex Traders' });
    expect(JSON.stringify(out)).not.toContain('ABCDE1234F');
    expect(out.matches[0]).toMatchObject({ source: 'sharepoint', inApp: false });
  });

  it('still answers from the app when SharePoint is not connected, with a connect hint', async () => {
    openRoot.mockRejectedValue(new SharepointRefused('not_connected'));
    const out = await find({ name: 'WebPT' });
    expect(out.matches).toEqual([{ name: 'Web PT Pvt Ltd', source: 'app', score: 0.95, engagementId: 'web-pt' }]);
    expect(out.sharepoint).toMatchObject({ error: 'not_connected', connect: 'microsoft365' });
  });

  it('asks for a name, and refuses the client shell without any Graph call', async () => {
    expect((await find({})).error).toBe('no_name');
    expect((await find({ name: 'WebPT' }, client)).error).toBe('not_available');
    expect(openRoot).not.toHaveBeenCalled();
  });

  it('caps the list at the limit', async () => {
    const out = await find({ name: 'Web', limit: 1 });
    expect(out.matches).toHaveLength(1);
  });
});
