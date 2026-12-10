'use client';

import { fileNameFrom, saveBlob } from '@/lib/document-downloads/client';
import { toastError } from '@/lib/toast-errors';

/**
 * The only two ways the app hands a file to the browser (owner rule, 10 Dec 2026: a download
 * never replaces the app tab).
 *
 *   openFile(url)          — the file opens in a NEW tab, cut off from this page (noopener).
 *   downloadFile(url, name) — the file is saved; this page stays exactly where it is.
 *
 * Both check the answer first, so a missing file or a refused request shows a small toast
 * instead of an error page. A route that redirects to storage (a short-lived signed link) is
 * served as an attachment by the server, so following it saves the file without leaving the
 * page. `src/lib/open-file-guard.test.ts` fails the build when code sends the tab to a file.
 */

const DEFAULT_ERROR = 'The file could not be reached. Try again in a moment.';

/** A short, readable reason from a failed answer (`{ error }` JSON, else the status). */
async function failureText(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
  const code = typeof body?.error === 'string' ? body.error : typeof body?.message === 'string' ? body.message : '';
  if (res.status === 401) return 'Your session has ended. Sign in again.';
  if (res.status === 403) return 'You do not have access to this file.';
  if (res.status === 404 || code === 'not_found') return 'This file is no longer available.';
  if (code && !/^[a-z_]+$/.test(code)) return code;
  return DEFAULT_ERROR;
}

function errorText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : DEFAULT_ERROR;
}

function isSameOrigin(url: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

const UNSAFE_LINK = 'This link is not a web address, so it was not opened.';

/** Only web addresses (http or https, resolved against this page) may reach a tab or a link. */
function isWebUrl(url: string): boolean {
  try {
    const base = typeof window === 'undefined' ? undefined : window.location.href;
    const { protocol } = new URL(url, base);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** The last path segment, as a fallback file name. */
function nameFromUrl(url: string): string {
  try {
    const seg = new URL(url, 'http://x').pathname.split('/').filter(Boolean).pop() ?? '';
    return decodeURIComponent(seg) || 'download';
  } catch {
    return 'download';
  }
}

/**
 * Ask a same-origin route without following a redirect: `redirect` when it hands over a storage
 * link, `ok` with the answer when it sends the file itself. Throws the readable reason otherwise.
 */
async function probe(url: string): Promise<{ kind: 'redirect' } | { kind: 'ok'; res: Response }> {
  const res = await fetch(url, { credentials: 'same-origin', redirect: 'manual', cache: 'no-store' });
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { kind: 'redirect' };
  if (!res.ok) throw new Error(await failureText(res));
  return { kind: 'ok', res };
}

/** Save through a link click with `download`. The page stays: the answer is an attachment. */
function clickDownload(url: string, name?: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = name ?? '';
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Save a file without leaving the page. A same-origin route is checked first: its file is saved
 * from the answer, a storage redirect is followed as an attachment, and a failure is a toast.
 * Returns true when the download started.
 */
export async function downloadFile(url: string, name?: string): Promise<boolean> {
  if (!url) return false;
  try {
    if (!isSameOrigin(url)) {
      if (!isWebUrl(url)) throw new Error(UNSAFE_LINK);
      clickDownload(url, name);
      return true;
    }
    const answer = await probe(url);
    if (answer.kind === 'redirect') {
      clickDownload(url, name);
      return true;
    }
    const fileName = name || fileNameFrom(answer.res.headers.get('content-disposition'), nameFromUrl(url));
    saveBlob(await answer.res.blob(), fileName);
    return true;
  } catch (e) {
    toastError('The download did not start', errorText(e));
    return false;
  }
}

/**
 * Open a file in a new tab. `target` is the URL, or a function that finds it (a signed link
 * fetched on click). The tab opens inside the click, so pop-up blockers let it through, and is
 * cut off from this page before anything loads. A failure closes it again and shows a toast.
 * Returns true when the file was sent to the new tab.
 */
export async function openFile(target: string | (() => Promise<string>)): Promise<boolean> {
  const tab = window.open('', '_blank');
  if (!tab) {
    toastError('The file did not open', 'Allow pop-ups for this site, then try again.');
    return false;
  }
  tab.opener = null;
  try {
    const url = typeof target === 'string' ? target : await target();
    if (!url) throw new Error(DEFAULT_ERROR);
    if (!isWebUrl(url)) throw new Error(UNSAFE_LINK);
    if (isSameOrigin(url)) {
      const answer = await probe(url);
      if (answer.kind === 'ok') await answer.res.body?.cancel().catch(() => undefined);
    }
    tab.location.replace(url);
    return true;
  } catch (e) {
    tab.close();
    toastError('The file did not open', errorText(e));
    return false;
  }
}
