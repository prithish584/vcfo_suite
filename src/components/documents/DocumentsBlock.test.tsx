import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const downloadFile = vi.fn(async () => true);
const openFile = vi.fn(async () => true);
vi.mock('@/lib/open-file', () => ({
  downloadFile: (...a: unknown[]) => downloadFile(...(a as [])),
  openFile: (...a: unknown[]) => openFile(...(a as [])),
}));

const { DocumentsBlock, documentDate } = await import('@/components/documents/DocumentsBlock');

const items = [
  { id: 'a', name: 'GST certificate.pdf', date: '2026-11-05T20:00:00.000Z', meta: 'Certificate', downloadUrl: '/api/a?download=1', openUrl: '/api/a' },
  { id: 'b', name: 'Rent agreement.docx', date: '2026-10-01', downloadUrl: '/api/b?download=1', openUrl: null },
];

beforeEach(() => vi.clearAllMocks());

describe('documentDate', () => {
  it('writes dd-MMM-yyyy in India time', () => {
    // 20:00 UTC on 5 Nov is 01:30 on 6 Nov in India.
    expect(documentDate('2026-11-05T20:00:00.000Z')).toBe('06-Nov-2026');
    expect(documentDate('2026-10-01')).toBe('01-Oct-2026');
    expect(documentDate(null)).toBe('');
    expect(documentDate('not a date')).toBe('');
  });
});

describe('DocumentsBlock', () => {
  it('lists each file with its date, Download and Open in new tab', () => {
    render(<DocumentsBlock items={items} />);
    expect(screen.getByRole('heading', { name: 'Documents' })).toBeInTheDocument();
    expect(screen.getByText('GST certificate.pdf')).toBeInTheDocument();
    expect(screen.getByText('06-Nov-2026 · Certificate')).toBeInTheDocument();
    expect(screen.getByText('01-Oct-2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download GST certificate.pdf' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open GST certificate.pdf in a new tab' })).toBeInTheDocument();
    // A Word file cannot show in a tab, so it only downloads.
    expect(screen.queryByRole('button', { name: 'Open Rent agreement.docx in a new tab' })).toBeNull();
    // No plain links that could move the tab.
    expect(document.querySelectorAll('a[href^="/api/"]')).toHaveLength(0);
  });

  it('downloads and opens through the tab-safe helpers', async () => {
    render(<DocumentsBlock items={items} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download GST certificate.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open GST certificate.pdf in a new tab' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith('/api/a?download=1', 'GST certificate.pdf'));
    expect(openFile).toHaveBeenCalledWith('/api/a');
  });

  it('offers Download all for more than one file, as one ZIP when there is a ZIP route', async () => {
    render(<DocumentsBlock items={items} zipUrl="/api/zip" />);
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith('/api/zip'));
  });

  it('downloads the files one by one without a ZIP route', async () => {
    render(<DocumentsBlock items={items} variant="plain" />);
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(2));
  });

  it('hides Download all for a single file and shows the empty and error states', () => {
    const { rerender } = render(<DocumentsBlock items={[items[0]!]} />);
    expect(screen.queryByRole('button', { name: 'Download all' })).toBeNull();
    rerender(<DocumentsBlock items={[]} empty="No documents for this registration yet" />);
    expect(screen.getByText('No documents for this registration yet')).toBeInTheDocument();
    rerender(<DocumentsBlock items={[]} error="You do not have access to these documents." />);
    expect(screen.getByRole('alert')).toHaveTextContent('You do not have access');
  });
});
