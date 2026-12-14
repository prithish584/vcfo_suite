import 'server-only';

/**
 * The few Microsoft Graph calls that read a SharePoint folder, as the signed-in person (delegated
 * Files.Read.All / Sites.Read.All). One call writes: `graphUploadFile`, which saves a filing proof
 * into a client folder and needs Files.ReadWrite.All (`getGraphFileWriteAccess`). The token comes
 * from the Outlook connection repository and never leaves the server.
 *
 * Every call goes through `graphFetch`, which keeps Graph's throttling rules: at most four requests
 * run at once in this server process, and a 429 or 503 answer is tried again after the wait that
 * Graph's Retry-After header asks for (three tries in all, at most 30 seconds before each retry).
 */

const GRAPH = 'https://graph.microsoft.com/v1.0';

export interface DriveItem {
  id: string;
  name: string;
  size: number;
  /** Set for a folder. */
  folder?: { childCount?: number };
  /** Set for a file. */
  file?: { mimeType?: string };
  /** Set for a OneNote notebook and similar packages, which are not plain files. */
  package?: { type?: string };
  /** Content tag: changes only when the file's bytes change, not on a rename or a move. */
  cTag?: string;
  /** Entity tag: changes on any change to the item. Used as the file's tag when Graph gives no `cTag`. */
  eTag?: string;
  /** When the item last changed (ISO), for the chat's folder search. */
  lastModifiedDateTime?: string;
  /** The item's address in SharePoint, for the person to open it there. */
  webUrl?: string;
}

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'GraphError';
  }
}

/** How many Graph requests may run at once in this process. */
export const GRAPH_MAX_CONCURRENT = 4;
/** How many times one request is tried in all, the first try included. */
export const GRAPH_MAX_TRIES = 3;
/** The longest one request may take, its body included. A download gets longer (GRAPH_DOWNLOAD_TIMEOUT_MS). */
export const GRAPH_TIMEOUT_MS = 30_000;
export const GRAPH_DOWNLOAD_TIMEOUT_MS = 120_000;
/** The longest wait before a retry, whatever Retry-After asks for. */
export const GRAPH_MAX_RETRY_WAIT_MS = 30_000;
/** The wait before a retry when Graph sends no Retry-After header: 1 second, then 2. */
const GRAPH_DEFAULT_WAIT_MS = 1_000;

/** Answers that mean "too many requests" or "busy, try again", which Graph asks callers to retry. */
const RETRYABLE = new Set([429, 503]);

let running = 0;
const waiting: Array<() => void> = [];

/** Waits for one of the request slots. Each `acquire` must be paired with one `release`. */
function acquire(): Promise<void> {
  if (running < GRAPH_MAX_CONCURRENT) {
    running += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

/** Frees a slot, handing it straight to the next waiting request when there is one. */
function release(): void {
  const next = waiting.shift();
  if (next) next();
  else running -= 1;
}

/** The requests running now and waiting now, for tests and logs. */
export function graphLoad(): { running: number; waiting: number } {
  return { running, waiting: waiting.length };
}

/**
 * The wait Retry-After asks for, in milliseconds, capped at 30 seconds. The header holds either a
 * number of seconds or an HTTP date. Without a usable header the wait doubles from one second.
 */
export function retryWaitMs(header: string | null, attempt: number, now: number = Date.now()): number {
  const raw = header?.trim();
  let wait = GRAPH_DEFAULT_WAIT_MS * 2 ** (attempt - 1);
  if (raw) {
    if (/^\d+(\.\d+)?$/.test(raw)) wait = Number(raw) * 1000;
    else {
      const at = Date.parse(raw);
      if (Number.isFinite(at)) wait = at - now;
    }
  }
  return Math.min(Math.max(0, Math.round(wait)), GRAPH_MAX_RETRY_WAIT_MS);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * One Graph request with the throttling rules above. `read` turns a successful answer into the
 * result and runs while the request still holds its slot, so a download's bytes count against the
 * four as well. A failed answer that is not retried, or the last 429 or 503, becomes a GraphError
 * named `<prefix>_<status>`. A retry waits outside the slot, so a throttled request does not block
 * the others.
 */
async function graphFetch<T>(
  url: string,
  access: string,
  prefix: string,
  read: (res: Response) => Promise<T>,
  timeoutMs: number = GRAPH_TIMEOUT_MS,
  init?: { method: 'PUT'; body: Uint8Array<ArrayBuffer>; contentType: string },
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    await acquire();
    let retryAfter: string | null = null;
    // The time limit covers the answer and reading its body, so a stalled request cannot hold a slot for ever.
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(Object.assign(new Error('graph request timed out'), { name: 'TimeoutError' })), timeoutMs);
    try {
      const res = init
        ? await fetch(url, { method: init.method, body: init.body, headers: { Authorization: `Bearer ${access}`, 'Content-Type': init.contentType }, signal: limit.signal })
        : await fetch(url, { headers: { Authorization: `Bearer ${access}` }, signal: limit.signal });
      if (res.ok) return await read(res);
      if (!RETRYABLE.has(res.status) || attempt >= GRAPH_MAX_TRIES) throw new GraphError(`${prefix}_${res.status}`, res.status);
      retryAfter = res.headers.get('retry-after');
      // The body is not needed; dropping it lets the connection be reused.
      await res.body?.cancel().catch(() => undefined);
    } catch (error) {
      // A request that ran out of time is tried again, like a 503; the last one becomes a GraphError.
      if (!isTimeout(error)) throw error;
      if (attempt >= GRAPH_MAX_TRIES) throw new GraphError(`${prefix}_timeout`, 504);
    } finally {
      clearTimeout(timer);
      release();
    }
    await sleep(retryWaitMs(retryAfter, attempt));
  }
}

function isTimeout(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

async function getJson<T>(access: string, url: string): Promise<T> {
  return graphFetch(url, access, 'graph', async (res) => (await res.json()) as T);
}

const encodePath = (path: string) => path.split('/').filter(Boolean).map(encodeURIComponent).join('/');

export interface SiteDrive {
  id: string;
  /** The library's display name, for example "Documents" or "Steadfast". */
  name: string;
  /** The library's address; its last part is the URL name, for example "Shared Documents". */
  webUrl?: string;
}

/** The site's document libraries and which one is the default. */
export async function graphSiteDrives(access: string, hostname: string, sitePath: string): Promise<{ defaultId: string; drives: SiteDrive[] }> {
  const siteUrl = sitePath ? `${GRAPH}/sites/${hostname}:/${encodePath(sitePath)}` : `${GRAPH}/sites/${hostname}`;
  const site = await getJson<{ id: string }>(access, `${siteUrl}?$select=id`);
  const base = `${GRAPH}/sites/${encodeURIComponent(site.id)}`;
  const [main, list] = await Promise.all([
    getJson<{ id: string }>(access, `${base}/drive?$select=id`),
    getJson<{ value: SiteDrive[] }>(access, `${base}/drives?$select=id,name,webUrl`),
  ]);
  return { defaultId: main.id, drives: list.value };
}

/** A folder or file by its path inside the drive. */
export async function graphItemByPath(access: string, driveId: string, path: string): Promise<DriveItem> {
  return getJson<DriveItem>(access, `${GRAPH}/drives/${encodeURIComponent(driveId)}/root:/${encodePath(path)}?$select=id,name,size,folder,file,package,cTag`);
}

/** One folder item, by id, to check it still exists and to read its name. */
export async function graphItem(access: string, driveId: string, itemId: string): Promise<DriveItem> {
  return getJson<DriveItem>(access, `${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}?$select=id,name,size,folder,file,package,cTag`);
}

/** Every child of a folder, following Graph's pages. */
export async function graphListChildren(access: string, driveId: string, itemId: string): Promise<DriveItem[]> {
  const items: DriveItem[] = [];
  let url: string | undefined = `${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/children?$select=id,name,size,folder,file,package,cTag,eTag,lastModifiedDateTime,webUrl&$top=200`;
  let pages = 0;
  while (url && pages < 50) {
    const page: { value: DriveItem[]; '@odata.nextLink'?: string } = await getJson(access, url);
    items.push(...page.value);
    const next: string | undefined = page['@odata.nextLink'];
    // Only follow a next page on Graph itself, so a token is never sent anywhere else.
    url = next && next.startsWith(`${GRAPH}/`) ? next : undefined;
    pages += 1;
  }
  return items;
}

/**
 * Items under a folder whose name or text matches `query`, as SharePoint's own search finds them
 * (one page, ids only). The caller keeps only ids it found by walking the folder, because a search
 * on a folder can return items from elsewhere in the drive.
 */
export async function graphSearchFolder(access: string, driveId: string, itemId: string, query: string): Promise<string[]> {
  const q = encodeURIComponent(query.replace(/'/g, "''"));
  const page = await getJson<{ value: Array<{ id: string }> }>(access, `${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/search(q='${q}')?$select=id&$top=200`);
  return page.value.map((item) => item.id);
}

/**
 * A file's bytes. Graph answers with a redirect to a short-lived download URL that needs no token;
 * fetch drops the Authorization header when the redirect leaves graph.microsoft.com.
 */
export async function graphDownload(access: string, driveId: string, itemId: string, maxBytes: number): Promise<Buffer> {
  const url = `${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/content`;
  const bytes = await graphFetch(
    url,
    access,
    'graph_download',
    async (res) => {
      // Refuse a file that says it is too big before its bytes are held in memory.
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) {
        await res.body?.cancel().catch(() => undefined);
        throw new GraphError('graph_download_too_large', 413);
      }
      return Buffer.from(await res.arrayBuffer());
    },
    GRAPH_DOWNLOAD_TIMEOUT_MS,
  );
  if (bytes.length > maxBytes) throw new GraphError('graph_download_too_large', 413);
  return bytes;
}

/** Graph's simple upload takes a file of up to 250 MB in one request; proofs are far smaller. */
export const GRAPH_SIMPLE_UPLOAD_MAX_BYTES = 250 * 1024 * 1024;

/**
 * Saves a file at `relativePath` under a folder, creating the sub-folders on the way. A file of the
 * same name is kept and the new one is renamed by SharePoint ("challan 1.pdf"), so nothing that is
 * already there is ever overwritten. Answers the new item, with its web address.
 */
export async function graphUploadFile(
  access: string,
  driveId: string,
  parentItemId: string,
  relativePath: string,
  bytes: Uint8Array,
  contentType: string | null | undefined,
): Promise<DriveItem> {
  if (bytes.byteLength === 0 || bytes.byteLength > GRAPH_SIMPLE_UPLOAD_MAX_BYTES) throw new GraphError('graph_upload_size', 413);
  const path = encodePath(relativePath);
  if (!path) throw new GraphError('graph_upload_path', 400);
  const url = `${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(parentItemId)}:/${path}:/content?@microsoft.graph.conflictBehavior=rename`;
  return graphFetch(url, access, 'graph_upload', async (res) => (await res.json()) as DriveItem, GRAPH_DOWNLOAD_TIMEOUT_MS, {
    method: 'PUT',
    body: new Uint8Array(bytes),
    contentType: contentType?.trim() || 'application/octet-stream',
  });
}
