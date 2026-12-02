// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { managedBook: vi.fn(), getVersion: vi.fn(), recordMisSend: vi.fn(), getMisSendStatus: vi.fn(), finishMisSend: vi.fn(), listMisSends: vi.fn(), lastRecipients: vi.fn(), getDraftMonth: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const shared = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  const emails = await vi.importActual<typeof import('@/db/repositories/mis/emails')>('@/db/repositories/mis/emails');
  return { ...repo, MisError: shared.MisError, cleanMisRecipients: emails.cleanMisRecipients };
});
vi.mock('@/db/client', () => ({ db: {} }));
vi.mock('server-only', () => ({}));
const outlook = { assertOutlookReady: vi.fn(), sendMailViaOutlook: vi.fn() };
vi.mock('@/db/repositories/outlook-connections', () => outlook);
const afterQueue: Array<() => Promise<void>> = [];
vi.mock('next/server', async () => ({ ...(await vi.importActual<object>('next/server')), after: (fn: () => Promise<void>) => afterQueue.push(fn) }));

const send = await import('../../app/api/mis/books/[id]/send/route');
const exportRoute = await import('../../app/api/mis/books/[id]/export/route');
const { MisError } = await import('@/db/repositories/mis/shared');
const ctx = { userId: 'u1', role: 'manager', email: 'me@sbc.example', name: 'SBC Manager' };
const BOOK = '11111111-1111-4111-8111-111111111111';
const VERSION = '22222222-2222-4222-8222-222222222222';
const params = { params: Promise.resolve({ id: BOOK }) };
const snapshot = {
  orgName: 'Acme',
  month: '2026-04',
  serviceLines: [],
  periodText: null,
  statement: { revenue: 1000, direct: 600, directOverheads: 0, corporateOverheads: 150, unallocatedOverheads: 0, ebitda: 250, ebitdaPct: 0.25, otherIncome: 0, depreciation: 0, interest: 0, tax: 0, pat: 250, cashClosing: 900, lines: [], heads: [] },
  kpis: { revenue: 1000, ebitda: 250, ebitdaPct: 0.25, pat: 250, cashClosing: 900, previous: null },
  salary: null,
  checks: [],
  notes: [{ category: 'margin', flag: 'info', text: 'A steady month.' }],
};
const post = (b: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(b) });

beforeEach(() => {
  vi.clearAllMocks();
  afterQueue.length = 0;
  guard.mockResolvedValue({ ok: true, ctx });
  repo.managedBook.mockResolvedValue({ id: BOOK });
  repo.getVersion.mockResolvedValue({ id: VERSION, bookId: BOOK, snapshot });
  repo.recordMisSend.mockResolvedValue({ id: 's1' });
  repo.finishMisSend.mockResolvedValue(undefined);
  outlook.assertOutlookReady.mockResolvedValue({ msEmail: 'me@sbc.example' });
  outlook.sendMailViaOutlook.mockResolvedValue({ msEmail: 'me@sbc.example' });
});

describe('send route', () => {
  it('logs the send, answers 202, then sends from Outlook with the pack attached and marks it sent', async () => {
    const res = await send.POST(post({ versionId: VERSION, to: [{ email: ' Founder@Acme.example ' }], cc: [{ email: 'founder@acme.example' }, { email: 'cfo@acme.example' }] }), params);
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true, sendId: 's1', from: 'me@sbc.example' });
    expect(repo.recordMisSend).toHaveBeenCalledWith(ctx, BOOK, expect.objectContaining({ versionId: VERSION, subject: 'Acme | MIS April 2026 | EBITDA ₹250', to: [{ email: 'founder@acme.example' }], cc: [{ email: 'cfo@acme.example' }] }));
    expect(outlook.sendMailViaOutlook).not.toHaveBeenCalled();
    await afterQueue[0]();
    const mail = outlook.sendMailViaOutlook.mock.calls[0][1];
    expect(mail).toMatchObject({ to: ['founder@acme.example'], cc: ['cfo@acme.example'], subject: 'Acme | MIS April 2026 | EBITDA ₹250' });
    expect(mail.html).toContain('A steady month.');
    expect(mail.attachments).toEqual([expect.objectContaining({ name: 'MIS Report Acme Apr-26.xlsx', contentBase64: expect.any(String) })]);
    expect(repo.finishMisSend).toHaveBeenCalledWith('s1', { status: 'sent' });
  });

  it('records a failed Graph send on the row', async () => {
    outlook.sendMailViaOutlook.mockRejectedValue(new Error('graph 500'));
    await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }], attachPack: false, subject: 'April MIS' }), params);
    await afterQueue[0]();
    expect(outlook.sendMailViaOutlook.mock.calls[0][1]).toMatchObject({ subject: 'April MIS', attachments: undefined });
    expect(repo.finishMisSend).toHaveBeenCalledWith('s1', { status: 'failed', error: 'graph 500' });
  });

  it('refuses an editor, a bad address, another book’s version and an unlinked Outlook before logging', async () => {
    repo.managedBook.mockRejectedValueOnce(new MisError(403, 'manager_only'));
    expect((await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }] }), params)).status).toBe(403);
    const bad = await send.POST(post({ versionId: VERSION, to: [{ email: 'not an email' }] }), params);
    expect([bad.status, (await bad.json()).error]).toEqual([400, 'bad_email']);
    repo.getVersion.mockResolvedValueOnce({ id: VERSION, bookId: 'other', snapshot });
    expect((await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }] }), params)).status).toBe(400);
    outlook.assertOutlookReady.mockRejectedValueOnce(new Error('outlook_not_connected'));
    const unlinked = await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }] }), params);
    expect([unlinked.status, (await unlinked.json()).error]).toEqual([409, 'outlook_not_connected']);
    expect(repo.recordMisSend).not.toHaveBeenCalled();
  });
});

describe('export route', () => {
  it('downloads the Excel report of a version; only the manager gets Salary detail', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const split = { employeeId: 'e1', name: 'Person One', serviceLineId: null, gross: 600, timesheetHours: 1, bookedHours: 1, costPerHour: 600, cost: {}, unallocated: 600, flags: [] };
    const sheets = async (res: Response) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as unknown as ArrayBuffer);
      return wb.worksheets.map((w) => w.name);
    };
    repo.getDraftMonth.mockResolvedValue({ manages: false, splits: null, snapshot });
    const editor = await exportRoute.GET(new Request(`http://x?kind=report&version=${VERSION}`), params);
    expect(editor.headers.get('content-type')).toContain('spreadsheetml');
    expect(editor.headers.get('content-disposition')).toContain('MIS%20Report%20Acme%20Apr-26.xlsx');
    expect(await sheets(editor)).toEqual(['MIS', 'Organisation', 'Clients', 'Service lines']);
    repo.getDraftMonth.mockResolvedValue({ manages: true, splits: [split], snapshot });
    expect(await sheets(await exportRoute.GET(new Request(`http://x?kind=report&version=${VERSION}`), params))).toEqual(['MIS', 'Organisation', 'Clients', 'Service lines', 'Salary detail']);
    expect(repo.getDraftMonth).toHaveBeenCalledWith(ctx, BOOK, '2026-04');
  });

  it('gives the salaries sheet to the manager only', async () => {
    repo.getDraftMonth.mockResolvedValue({ manages: false, splits: null, snapshot });
    const res = await exportRoute.GET(new Request('http://x?kind=salaries&month=2026-04'), params);
    expect([res.status, (await res.json()).error]).toEqual([403, 'manager_only']);
    repo.getDraftMonth.mockResolvedValue({ manages: true, splits: [], snapshot });
    expect((await exportRoute.GET(new Request('http://x?kind=salaries&month=2026-04'), params)).status).toBe(200);
  });
});
