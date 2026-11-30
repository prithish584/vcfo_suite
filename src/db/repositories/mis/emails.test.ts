import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const VERSION = '99999999-9999-4999-8999-999999999999';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = (managerUserId: string) => ({ id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() });

beforeEach(() => resetDb());

describe('cleanMisRecipients', () => {
  it('lower-cases, drops duplicates across To/Cc/Bcc and keeps the first place', () => {
    expect(repo.cleanMisRecipients({ to: [{ email: ' CEO@Acme.in ' }], cc: [{ email: 'ceo@acme.in' }, { email: 'cfo@acme.in' }], bcc: [{ email: 'cfo@acme.in' }] })).toEqual({
      to: [{ email: 'ceo@acme.in', name: undefined }],
      cc: [{ email: 'cfo@acme.in', name: undefined }],
      bcc: [],
    });
  });

  it('needs someone in To and refuses a bad address', () => {
    expect(() => repo.cleanMisRecipients({ to: [], cc: [{ email: 'a@b.in' }], bcc: [] })).toThrow('to_required');
    expect(() => repo.cleanMisRecipients({ to: [{ email: 'not-an-email' }], cc: [], bcc: [] })).toThrow('bad_email');
  });
});

describe('recordMisSend', () => {
  it('the manager records a send of a version of their book, as sending', async () => {
    state.results = [[book('user-manager')], [{ bookId: BOOK }], [{ id: 'send1' }]];
    await repo.recordMisSend(ctx('manager'), BOOK, { versionId: VERSION, subject: ' Acme | MIS April ', to: [{ email: 'ceo@acme.in' }], cc: [], bcc: [] });
    expect(calls.find((c) => c.op === 'insert')!.values).toMatchObject({ bookId: BOOK, versionId: VERSION, subject: 'Acme | MIS April', status: 'sending', sentBy: 'user-manager' });
  });

  it("refuses a version of another book", async () => {
    state.results = [[book('user-manager')], [{ bookId: 'other-book' }]];
    await expect(repo.recordMisSend(ctx('manager'), BOOK, { versionId: VERSION, subject: 'S', to: [{ email: 'a@b.in' }], cc: [], bcc: [] })).rejects.toMatchObject({ code: 'version_required' });
  });

  it('an editor cannot send', async () => {
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }]];
    await expect(repo.recordMisSend(ctx('intern'), BOOK, { versionId: VERSION, subject: 'S', to: [{ email: 'a@b.in' }], cc: [], bcc: [] })).rejects.toMatchObject({ status: 403 });
  });
});

describe('lastRecipients', () => {
  it('takes the last send that went out, skipping a failed one', async () => {
    state.results = [
      [book('user-manager')],
      [
        { status: 'failed', toList: [{ email: 'x@y.in' }], ccList: [], bccList: [] },
        { status: 'sent', toList: [{ email: 'ceo@acme.in' }], ccList: [{ email: 'cfo@acme.in' }], bccList: [] },
      ],
    ];
    expect(await repo.lastRecipients(ctx('manager'), BOOK)).toEqual({ to: [{ email: 'ceo@acme.in' }], cc: [{ email: 'cfo@acme.in' }], bcc: [] });
  });
});
