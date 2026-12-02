// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = {
  managedBook: vi.fn(),
  getVersion: vi.fn(),
  recordMisSend: vi.fn(),
  getMisSendStatus: vi.fn(),
  finishMisSend: vi.fn(),
  listMisSends: vi.fn(),
  lastRecipients: vi.fn(),
  getDraftMonth: vi.fn(),
  getShareLink: vi.fn(),
  createShareLink: vi.fn(),
};
vi.mock('@/db/repositories/mis', async () => {
  const shared = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  const emails = await vi.importActual<typeof import('@/db/repositories/mis/emails')>('@/db/repositories/mis/emails');
  return { ...repo, MisError: shared.MisError, cleanMisRecipients: emails.cleanMisRecipients };
});
vi.mock('@/db/client', () => ({ db: {} }));
vi.mock('server-only', () => ({}));
const outlook = { assertOutlookReady: vi.fn(), sendMailViaOutlook: vi.fn() };
vi.mock('@/db/repositories/outlook-connections', () => outlook);
// The picture and the two files are drawn elsewhere; here only what the route does with them is checked.
const report = { pdfFirstPagePng: vi.fn(), misReportPdf: vi.fn(), misReportWorkbook: vi.fn() };
vi.mock('@/lib/mis/report/page-image', () => ({ pdfFirstPagePng: (...a: unknown[]) => report.pdfFirstPagePng(...a) }));
vi.mock('@/lib/mis/report/pdf', async () => ({ ...(await vi.importActual<object>('@/lib/mis/report/pdf')), misReportPdf: (...a: unknown[]) => report.misReportPdf(...a) }));
const afterQueue: Array<() => Promise<void>> = [];
vi.mock('next/server', async () => ({ ...(await vi.importActual<object>('next/server')), after: (fn: () => Promise<void>) => afterQueue.push(fn) }));

const send = await import('../../app/api/mis/books/[id]/send/route');
const preview = await import('../../app/api/mis/books/[id]/send/preview/route');
const exportRoute = await import('../../app/api/mis/books/[id]/export/route');
const { MisError } = await import('@/db/repositories/mis/shared');
const ctx = { userId: 'u1', role: 'manager', email: 'me@sbc.example', name: 'SBC Manager' };
const BOOK = '11111111-1111-4111-8111-111111111111';
const VERSION = '22222222-2222-4222-8222-222222222222';
const TOKEN = 'live_token_1234567890abcd';
const params = { params: Promise.resolve({ id: BOOK }) };
const snapshot = {
  orgName: 'Acme',
  month: '2026-04',
  serviceLines: [],
  periodText: null,
  statement: {
    revenue: 1000,
    direct: 600,
    directOverheads: 0,
    corporateOverheads: 150,
    unallocatedOverheads: 0,
    ebitda: 250,
    ebitdaPct: 0.25,
    otherIncome: 0,
    depreciation: 0,
    interest: 0,
    tax: 0,
    pat: 250,
    cashClosing: 900,
    lines: [],
    heads: [],
  },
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
  repo.getVersion.mockResolvedValue({ id: VERSION, bookId: BOOK, seq: 3, snapshot });
  repo.getShareLink.mockResolvedValue({ token: TOKEN });
  repo.createShareLink.mockResolvedValue({ token: 'made_token_1234567890abcd' });
  report.misReportPdf.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
  report.pdfFirstPagePng.mockResolvedValue(Buffer.from('png-bytes'));
  repo.recordMisSend.mockResolvedValue({ id: 's1' });
  repo.finishMisSend.mockResolvedValue(undefined);
  outlook.assertOutlookReady.mockResolvedValue({ msEmail: 'me@sbc.example' });
  outlook.sendMailViaOutlook.mockResolvedValue({ msEmail: 'me@sbc.example' });
});

describe('send route', () => {
  it('logs the send, answers 202, then sends the picture inline with the PDF and Excel attached and marks it sent', async () => {
    const res = await send.POST(
      post({
        versionId: VERSION,
        to: [{ email: ' Founder@Acme.example ', name: 'Asha Rao' }],
        cc: [{ email: 'founder@acme.example' }, { email: 'cfo@acme.example' }],
        views: 'org:cost',
        charts: 'org:bar',
      }),
      params,
    );
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true, sendId: 's1', from: 'me@sbc.example' });
    expect(repo.recordMisSend).toHaveBeenCalledWith(
      ctx,
      BOOK,
      expect.objectContaining({ versionId: VERSION, subject: 'Acme | MIS April 2026 | EBITDA ₹250', to: [{ email: 'founder@acme.example', name: 'Asha Rao' }], cc: [{ email: 'cfo@acme.example' }] }),
    );
    expect(repo.getShareLink).toHaveBeenCalledWith(ctx, BOOK, '2026-04');
    expect(repo.createShareLink).not.toHaveBeenCalled();
    expect(outlook.sendMailViaOutlook).not.toHaveBeenCalled();
    expect(report.misReportPdf).not.toHaveBeenCalled();
    await afterQueue[0]();
    expect(report.misReportPdf).toHaveBeenCalledWith(snapshot, { views: { org: 'cost', clients: 'cost', lines: 'revenue' }, charts: { org: 'bar' }, versionSeq: 3 });
    const mail = outlook.sendMailViaOutlook.mock.calls[0][1];
    expect(mail).toMatchObject({ to: ['founder@acme.example'], cc: ['cfo@acme.example'], subject: 'Acme | MIS April 2026 | EBITDA ₹250' });
    expect(mail.html).toContain('Dear Asha,');
    expect(mail.html).toContain('A steady month.');
    expect(mail.html).toContain('src="cid:mis-dashboard"');
    expect(mail.html).toContain(`/mis/s/${TOKEN}"`);
    expect(mail.html).toContain(`/api/public/mis/${TOKEN}/export?kind=pdf&amp;views=org%3Acost`);
    expect(mail.attachments).toEqual([
      { name: 'mis-dashboard.png', contentType: 'image/png', contentBase64: Buffer.from('png-bytes').toString('base64'), contentId: 'mis-dashboard' },
      { name: 'MIS Report Acme Apr-26.pdf', contentType: 'application/pdf', contentBase64: Buffer.from([37, 80, 68, 70]).toString('base64') },
      expect.objectContaining({ name: 'MIS Report Acme Apr-26.xlsx', contentBase64: expect.any(String) }),
    ]);
    expect(repo.finishMisSend).toHaveBeenCalledWith('s1', { status: 'sent' });
  });

  it('makes the month’s share link when there is none', async () => {
    repo.getShareLink.mockResolvedValue(null);
    await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }], attachPdf: false, attachExcel: false }), params);
    expect(repo.createShareLink).toHaveBeenCalledWith(ctx, BOOK, '2026-04');
    await afterQueue[0]();
    const mail = outlook.sendMailViaOutlook.mock.calls[0][1];
    expect(mail.html).toContain('/mis/s/made_token_1234567890abcd"');
    expect(mail.html).toContain('Dear all,');
    expect(mail.attachments).toEqual([expect.objectContaining({ contentId: 'mis-dashboard' })]);
  });

  it('sends without the picture when it cannot be drawn', async () => {
    report.pdfFirstPagePng.mockResolvedValue(null);
    await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }], attachExcel: false }), params);
    await afterQueue[0]();
    const mail = outlook.sendMailViaOutlook.mock.calls[0][1];
    expect(mail.html).not.toContain('cid:');
    expect(mail.html).toContain('Open interactive MIS');
    expect(mail.attachments.map((a: { name: string }) => a.name)).toEqual(['MIS Report Acme Apr-26.pdf']);
    expect(repo.finishMisSend).toHaveBeenCalledWith('s1', { status: 'sent' });
  });

  it('still sends the text when the PDF cannot be made and is not attached, and fails the send when it was asked for', async () => {
    report.misReportPdf.mockRejectedValue(new Error('no fonts'));
    await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }], attachPdf: false, attachExcel: false }), params);
    await afterQueue[0]();
    expect(outlook.sendMailViaOutlook.mock.calls[0][1]).toMatchObject({ attachments: undefined });
    expect(repo.finishMisSend).toHaveBeenLastCalledWith('s1', { status: 'sent' });
    await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }] }), params);
    await afterQueue[1]();
    expect(outlook.sendMailViaOutlook).toHaveBeenCalledTimes(1);
    expect(repo.finishMisSend).toHaveBeenLastCalledWith('s1', { status: 'failed', error: 'The PDF report could not be made.' });
  });

  it('records a failed Graph send on the row', async () => {
    outlook.sendMailViaOutlook.mockRejectedValue(new Error('graph 500'));
    await send.POST(post({ versionId: VERSION, to: [{ email: 'a@acme.example' }], subject: 'April MIS' }), params);
    await afterQueue[0]();
    expect(outlook.sendMailViaOutlook.mock.calls[0][1]).toMatchObject({ subject: 'April MIS' });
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
    expect(repo.createShareLink).not.toHaveBeenCalled();
  });
});

describe('send preview route', () => {
  it('returns the email with the picture as a data URI, makes no link and sends nothing', async () => {
    repo.getShareLink.mockResolvedValue(null);
    const res = await preview.POST(post({ versionId: VERSION, message: 'April is below.', greetingName: 'Asha', views: 'org:mvy' }), params);
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out).toMatchObject({ subject: 'Acme | MIS April 2026 | EBITDA ₹250', hasPicture: true });
    expect(out.html).toContain(`src="data:image/png;base64,${Buffer.from('png-bytes').toString('base64')}"`);
    expect(out.html).toContain('Dear Asha,');
    expect(out.html).toContain('April is below.');
    expect(out.html).toContain('Open interactive MIS');
    expect(repo.createShareLink).not.toHaveBeenCalled();
    expect(repo.recordMisSend).not.toHaveBeenCalled();
    expect(outlook.sendMailViaOutlook).not.toHaveBeenCalled();
    // The same version in the same views is drawn once.
    await preview.POST(post({ versionId: VERSION, message: 'A longer message.', views: 'org:mvy' }), params);
    expect(report.misReportPdf).toHaveBeenCalledTimes(1);
  });

  it('previews without the picture when it cannot be drawn, and refuses an editor and another book’s version', async () => {
    report.pdfFirstPagePng.mockResolvedValue(null);
    const bare = await (await preview.POST(post({ versionId: VERSION, views: 'org:contribution' }), params)).json();
    expect(bare.hasPicture).toBe(false);
    expect(bare.html).not.toContain('data:image/png');
    expect(bare.html).toContain('Dear all,');
    repo.managedBook.mockRejectedValueOnce(new MisError(403, 'manager_only'));
    expect((await preview.POST(post({ versionId: VERSION }), params)).status).toBe(403);
    repo.getVersion.mockResolvedValueOnce({ id: VERSION, bookId: 'other', snapshot });
    expect((await preview.POST(post({ versionId: VERSION }), params)).status).toBe(400);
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
