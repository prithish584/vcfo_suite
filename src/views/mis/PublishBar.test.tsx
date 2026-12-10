import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** The MIS header's Export button: its panel picks PDF, Excel or both, then downloads the latest version or saves the next one. */

const toast = vi.hoisted(() => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
vi.mock('@/lib/toast-errors', () => toast);
const { PublishBar } = await import('./PublishBar');

const VERSIONS = [{ id: 'v1', monthId: 'm1', seq: 1, note: '', publishedAt: '2026-05-05T10:00:00Z', publishedByName: 'Manager' }];
const calls: Array<{ url: string; method: string; body: unknown }> = [];
let clicked: string[] = [];
let failExport = false;

function renderIt(draft: object, versions: unknown[] = VERSIONS) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (url.includes('/export?')) {
        clicked.push(url);
        if (failExport) return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
        return new Response('file', { status: 200, headers: { 'Content-Disposition': 'attachment; filename="MIS Report.xlsx"' } });
      }
      if (url.includes('/publish')) return ok({ version: { id: 'v2', seq: 2 } }, 201);
      if (url.includes('/versions?')) return ok({ versions });
      return ok(draft);
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <PublishBar bookId="b1" month="2026-04" />
    </QueryClientProvider>,
  );
}

/** Opens the Export panel and picks the format. */
async function exportAs(format: 'PDF' | 'Excel' | 'Both') {
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
  fireEvent.click(await screen.findByRole('radio', { name: format }));
}

/** Each section's chart type, filled in from the stored views' natural types. */
const CHARTS = encodeURIComponent('org:bar,clients:bar,lines:bar');

beforeEach(() => {
  clicked = [];
  failExport = false;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  if (!URL.createObjectURL) Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
  try {
    window.localStorage.setItem('vcfo.mis.views.v4', 'org:mvy,clients:ebitda,lines:pct');
  } catch {
    // Storage missing: the defaults are used.
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('PublishBar', () => {
  it('opens a panel with the three sections, prefilled from the dashboard, and the three formats', async () => {
    renderIt({ manages: true, publishable: true });
    expect(await screen.findByText('Published v1')).toBeTruthy();
    expect(screen.queryByText('Excel report')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const org = (await screen.findByLabelText('Chart view for Organisation level')) as HTMLSelectElement;
    expect(org.value).toBe('mvy');
    // The Organisation level offers only P&L Composition and Monthly vs YTD (owner, 10 Dec 2026).
    expect([...org.options].map((o) => o.value)).toEqual(['composition', 'mvy']);
    expect((screen.getByLabelText('Chart view for Client level') as HTMLSelectElement).value).toBe('ebitda');
    expect((screen.getByLabelText('Chart view for Service line level') as HTMLSelectElement).value).toBe('pct');
    expect(screen.getByRole('radio', { name: 'PDF' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Excel' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Both' })).toBeTruthy();
  });

  it('someone who cannot publish downloads the latest version only, drawn their way', async () => {
    renderIt({ manages: false, publishable: true });
    await screen.findByText('Published v1');
    await exportAs('Excel');
    expect(await screen.findByRole('button', { name: 'Download v1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Save as v2/ })).toBeNull();
    expect(screen.getByText("Only the MIS's manager exports, so a new version cannot be saved here.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download v1' }));
    await waitFor(() => expect(clicked.length).toBe(1));
    expect(clicked).toEqual([`/api/mis/books/b1/export?kind=report&version=v1&views=${encodeURIComponent('org:mvy,clients:ebitda,lines:pct')}&charts=${CHARTS}`]);
    expect(calls.some((c) => c.url.includes('/publish'))).toBe(false);
    expect(toast.toastSuccess).toHaveBeenCalledWith('Downloading Apr-26 v1', 'The Excel report is downloading.');
  });

  it('the manager saves the next version with the note and downloads the PDF and the Excel report', async () => {
    renderIt({ manages: true, publishable: true });
    await screen.findByText('Published v1');
    await exportAs('Both');
    expect(await screen.findByRole('button', { name: 'Download v1' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('What changed (optional)'), { target: { value: 'Final' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as v2 and download' }));
    await waitFor(() => expect(calls.find((c) => c.url.includes('/publish'))?.body).toEqual({ note: 'Final' }));
    await waitFor(() => expect(clicked.length).toBe(2), { timeout: 2000 });
    expect(clicked[0]).toMatch(/^\/api\/mis\/books\/b1\/export\?kind=pdf&version=v2&views=/);
    expect(clicked[1]).toMatch(/^\/api\/mis\/books\/b1\/export\?kind=report&version=v2&views=/);
    expect(decodeURIComponent(clicked[0])).toContain('views=org:mvy,clients:ebitda,lines:pct');
    expect(toast.toastSuccess).toHaveBeenCalledWith('Exported Apr-26 v2', 'The PDF and the Excel report are downloading.');
  });

  it('choices in the panel go into the file but leave the dashboard as it was', async () => {
    renderIt({ manages: false, publishable: true });
    await screen.findByText('Published v1');
    await exportAs('PDF');
    fireEvent.change(screen.getByLabelText('Chart view for Organisation level'), { target: { value: 'composition' } });
    fireEvent.change(screen.getByLabelText('Chart type for Organisation level'), { target: { value: 'line' } });
    fireEvent.click(screen.getByRole('button', { name: 'Download v1' }));
    await waitFor(() => expect(clicked.length).toBe(1));
    const q = new URLSearchParams(clicked[0].split('?')[1]);
    expect(q.get('views')).toBe('org:composition,clients:ebitda,lines:pct');
    expect(q.get('charts')).toBe('org:line,clients:bar,lines:bar');
    expect(window.localStorage.getItem('vcfo.mis.views.v4')).toBe('org:mvy,clients:ebitda,lines:pct');
    expect(window.localStorage.getItem('vcfo.mis.charts')).toBeNull();
  });

  it('with no version yet and a failing check, Export is off with the reason', async () => {
    renderIt({ manages: true, publishable: false }, []);
    expect(await screen.findByText('Fix or explain the failing checks first')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('with a failing check the manager can still download the latest version', async () => {
    renderIt({ manages: true, publishable: false });
    await screen.findByText('Published v1');
    await exportAs('PDF');
    expect(await screen.findByRole('button', { name: 'Download v1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Save as/ })).toBeNull();
  });

  it('says so when a file cannot be made, instead of leaving the page', async () => {
    failExport = true;
    renderIt({ manages: false, publishable: true });
    await screen.findByText('Published v1');
    await exportAs('PDF');
    fireEvent.click(await screen.findByRole('button', { name: 'Download v1' }));
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('Download failed', 'The PDF could not be made (not_found).'));
  });
});
