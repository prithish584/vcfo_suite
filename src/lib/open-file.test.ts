import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toastError = vi.fn();
vi.mock('@/lib/toast-errors', () => ({ toastError: (...a: unknown[]) => toastError(...a) }));
const saveBlob = vi.fn();
vi.mock('@/lib/document-downloads/client', async (orig) => {
  const actual = await orig<typeof import('@/lib/document-downloads/client')>();
  return { ...actual, saveBlob: (...a: unknown[]) => saveBlob(...a) };
});

const { downloadFile, openFile } = await import('@/lib/open-file');

const fetchMock = vi.fn();
const startHref = window.location.href;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function redirectResponse(): Response {
  return { type: 'opaqueredirect', status: 0, ok: false, headers: new Headers() } as unknown as Response;
}

describe('downloadFile', () => {
  it('saves the file from the answer and keeps the page', async () => {
    fetchMock.mockResolvedValue(new Response('bytes', { status: 200, headers: { 'content-disposition': 'attachment; filename="Proof_Ember_10-12-2026.pdf"' } }));
    expect(await downloadFile('/api/x/file')).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('/api/x/file', expect.objectContaining({ redirect: 'manual', credentials: 'same-origin' }));
    // Response.blob() returns Node's Blob, not jsdom's, so check the fields instead of the class.
    expect(saveBlob).toHaveBeenCalledTimes(1);
    const [blob, name] = saveBlob.mock.calls[0] as [{ size: number }, string];
    expect(name).toBe('Proof_Ember_10-12-2026.pdf');
    expect(blob.size).toBe(5);
    expect(window.location.href).toBe(startHref);
  });

  it('follows a storage redirect through a download link, not the tab', async () => {
    fetchMock.mockResolvedValue(redirectResponse());
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    expect(await downloadFile('/api/proofs/1', 'ack.pdf')).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe('ack.pdf');
    expect(anchor.target).toBe('');
    expect(saveBlob).not.toHaveBeenCalled();
  });

  it('shows a toast, not an error page, when the file is missing', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'not_found' }), { status: 404 }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    expect(await downloadFile('/api/x/missing')).toBe(false);
    expect(toastError).toHaveBeenCalledWith('The download did not start', 'This file is no longer available.');
    expect(click).not.toHaveBeenCalled();
    expect(window.location.href).toBe(startHref);
  });

  it('refuses a javascript: link with a toast and clicks nothing', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    expect(await downloadFile('javascript:alert(1)')).toBe(false);
    expect(click).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith('The download did not start', 'This link is not a web address, so it was not opened.');
  });

  it('still saves a cross-origin https link (a signed storage link)', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    expect(await downloadFile('https://bucket.example.com/f.pdf?sig=1', 'f.pdf')).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('shows a toast when the network fails', async () => {
    fetchMock.mockRejectedValue(new Error('Failed to fetch'));
    expect(await downloadFile('/api/x')).toBe(false);
    expect(toastError).toHaveBeenCalled();
  });
});

describe('openFile', () => {
  function fakeTab() {
    return { opener: {} as unknown, close: vi.fn(), location: { replace: vi.fn() } };
  }

  it('opens a new tab cut off from this page and sends it to the file', async () => {
    const tab = fakeTab();
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    fetchMock.mockResolvedValue(redirectResponse());
    expect(await openFile('/api/proofs/1?open=1')).toBe(true);
    expect(open).toHaveBeenCalledWith('', '_blank');
    expect(tab.opener).toBeNull();
    expect(tab.location.replace).toHaveBeenCalledWith('/api/proofs/1?open=1');
    expect(window.location.href).toBe(startHref);
  });

  it('resolves a lazy URL and closes the tab with a toast on failure', async () => {
    const tab = fakeTab();
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    expect(await openFile(async () => { throw new Error('The certificate is not uploaded yet.'); })).toBe(false);
    expect(tab.close).toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith('The file did not open', 'The certificate is not uploaded yet.');
  });

  it('checks a same-origin route first and never opens an error page', async () => {
    const tab = fakeTab();
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    fetchMock.mockResolvedValue(new Response('{}', { status: 403 }));
    expect(await openFile('/api/x')).toBe(false);
    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(tab.close).toHaveBeenCalled();
  });

  it('never sends the tab to a javascript: or data: link', async () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>1</script>']) {
      const tab = fakeTab();
      vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
      toastError.mockClear();
      expect(await openFile(async () => bad)).toBe(false);
      expect(tab.location.replace).not.toHaveBeenCalled();
      expect(tab.close).toHaveBeenCalled();
      expect(toastError).toHaveBeenCalledWith('The file did not open', 'This link is not a web address, so it was not opened.');
    }
  });

  it('says so when a pop-up blocker stops the tab', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    expect(await openFile('/api/x')).toBe(false);
    expect(toastError).toHaveBeenCalledWith('The file did not open', 'Allow pop-ups for this site, then try again.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
