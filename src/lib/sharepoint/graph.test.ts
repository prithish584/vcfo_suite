import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GRAPH_MAX_CONCURRENT, GraphError, graphDownload, graphItem, graphListChildren, graphLoad, graphUploadFile, retryWaitMs } from './graph';

/**
 * Graph throttling rules: a 429 or 503 is tried again after Retry-After (three tries, at most
 * 30 seconds before each), and at most four requests run at once. Every test uses a fake fetch,
 * so nothing reaches Microsoft.
 */

const ITEM = { id: 'item-1', name: 'Statutory Payments & Filings', size: 0, folder: { childCount: 3 } };

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('retryWaitMs', () => {
  it('reads seconds and caps the wait at 30 seconds', () => {
    expect(retryWaitMs('2', 1)).toBe(2000);
    expect(retryWaitMs('0', 1)).toBe(0);
    expect(retryWaitMs('120', 1)).toBe(30_000);
  });

  it('reads an HTTP date', () => {
    const now = Date.parse('2026-12-09T10:00:00Z');
    expect(retryWaitMs('Wed, 09 Dec 2026 10:00:05 GMT', 1, now)).toBe(5000);
    expect(retryWaitMs('Wed, 09 Dec 2026 09:59:00 GMT', 1, now)).toBe(0);
  });

  it('doubles from one second without a usable header', () => {
    expect(retryWaitMs(null, 1)).toBe(1000);
    expect(retryWaitMs('soon', 2)).toBe(2000);
  });
});

describe('graphFetch time limit', () => {
  const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });

  it('passes a time limit to every request and tries a timed-out one again', async () => {
    fetchMock.mockRejectedValueOnce(timeout()).mockResolvedValueOnce(json(ITEM));
    await expect(graphItem('token', 'drive-1', 'item-1')).resolves.toMatchObject({ id: 'item-1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  });

  it('gives up with a timeout error after three tries', async () => {
    fetchMock.mockRejectedValue(timeout());
    await expect(graphItem('token', 'drive-1', 'item-1')).rejects.toMatchObject({ message: 'graph_timeout', status: 504 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('refuses a download that says it is too big before reading it', async () => {
    fetchMock.mockResolvedValueOnce(new Response('x'.repeat(10), { status: 200, headers: { 'content-length': '5000000' } }));
    await expect(graphDownload('token', 'drive-1', 'item-1', 1000)).rejects.toMatchObject({ message: 'graph_download_too_large' });
  });
});

describe('graphFetch retries', () => {
  it('tries a 429 again after the Retry-After wait', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(json({ error: 'throttled' }, 429, { 'retry-after': '2' })).mockResolvedValueOnce(json(ITEM));
    const pending = graphItem('token', 'drive-1', 'item-1');
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({ id: 'item-1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('waits at most 30 seconds even when Graph asks for longer', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(json({}, 503, { 'retry-after': '300' })).mockResolvedValueOnce(json(ITEM));
    const pending = graphItem('token', 'drive-1', 'item-1');
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({ id: 'item-1' });
  });

  it('gives up after three tries with the last status', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => json({}, 503, { 'retry-after': '1' }));
    const pending = graphItem('token', 'drive-1', 'item-1');
    const outcome = pending.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(5000);
    const error = await outcome;
    expect(error).toBeInstanceOf(GraphError);
    expect((error as GraphError).status).toBe(503);
    expect((error as GraphError).message).toBe('graph_503');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry other failures', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 404));
    await expect(graphItem('token', 'drive-1', 'missing')).rejects.toMatchObject({ status: 404, message: 'graph_404' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a download and keeps its own error names', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(new Response('busy', { status: 429 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
    const pending = graphDownload('token', 'drive-1', 'file-1', 10);
    await vi.advanceTimersByTimeAsync(1000);
    expect([...(await pending)]).toEqual([1, 2, 3]);

    fetchMock.mockResolvedValueOnce(new Response('gone', { status: 410 }));
    await expect(graphDownload('token', 'drive-1', 'file-1', 10)).rejects.toMatchObject({ message: 'graph_download_410' });
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array(20)));
    await expect(graphDownload('token', 'drive-1', 'file-1', 10)).rejects.toMatchObject({ message: 'graph_download_too_large' });
  });

  it('retries one page of a listing without losing the pages before it', async () => {
    vi.useFakeTimers();
    const next = 'https://graph.microsoft.com/v1.0/drives/d/items/i/children?$skiptoken=2';
    fetchMock
      .mockResolvedValueOnce(json({ value: [{ id: 'a', name: 'GST', size: 0, folder: {} }], '@odata.nextLink': next }))
      .mockResolvedValueOnce(json({}, 429, { 'retry-after': '1' }))
      .mockResolvedValueOnce(json({ value: [{ id: 'b', name: 'PF', size: 0, folder: {} }] }));
    const pending = graphListChildren('token', 'd', 'i');
    await vi.advanceTimersByTimeAsync(1000);
    expect((await pending).map((item) => item.id)).toEqual(['a', 'b']);
  });
});

describe('graphFetch concurrency', () => {
  it('runs at most four requests at once and starts the rest as slots free up', async () => {
    let inFlight = 0;
    let peak = 0;
    const gates: Array<() => void> = [];
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          gates.push(() => {
            inFlight -= 1;
            resolve(json(ITEM));
          });
        }),
    );

    const all = Promise.all(Array.from({ length: 10 }, (_, i) => graphItem('token', 'drive-1', `item-${i}`)));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(GRAPH_MAX_CONCURRENT));
    expect(graphLoad()).toEqual({ running: 4, waiting: 6 });

    // Free the slots one at a time; each freed slot starts exactly one waiting request.
    while (gates.length) {
      gates.shift()!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(10));
    while (gates.length) {
      gates.shift()!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await all;
    expect(peak).toBe(GRAPH_MAX_CONCURRENT);
    expect(graphLoad()).toEqual({ running: 0, waiting: 0 });
  });

  it('frees the slot when a request throws', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    await expect(graphItem('token', 'drive-1', 'item-1')).rejects.toThrow('network down');
    expect(graphLoad()).toEqual({ running: 0, waiting: 0 });
  });
});

describe('graphUploadFile', () => {
  it('PUTs the bytes under the folder, keeping a file of the same name', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'new-1', name: 'challan.pdf', size: 3, webUrl: 'https://example.sharepoint.com/x/challan.pdf' }, 201));
    const item = await graphUploadFile('token', 'drive-1', 'folder-1', 'Compliance proofs/GSTR-3B · Nov 2026/challan.pdf', new Uint8Array([1, 2, 3]), 'application/pdf');
    expect(item).toMatchObject({ id: 'new-1', webUrl: 'https://example.sharepoint.com/x/challan.pdf' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      'https://graph.microsoft.com/v1.0/drives/drive-1/items/folder-1:/Compliance%20proofs/GSTR-3B%20%C2%B7%20Nov%202026/challan.pdf:/content?@microsoft.graph.conflictBehavior=rename',
    );
    expect(init.method).toBe('PUT');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer token', 'Content-Type': 'application/pdf' });
    expect(Array.from(init.body as Uint8Array)).toEqual([1, 2, 3]);
  });

  it('refuses an empty file and a failed answer', async () => {
    await expect(graphUploadFile('token', 'drive-1', 'folder-1', 'a.pdf', new Uint8Array(), null)).rejects.toBeInstanceOf(GraphError);
    fetchMock.mockResolvedValueOnce(json({ error: 'denied' }, 403));
    await expect(graphUploadFile('token', 'drive-1', 'folder-1', 'a.pdf', new Uint8Array([1]), null)).rejects.toMatchObject({ message: 'graph_upload_403', status: 403 });
  });
});
