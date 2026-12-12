/**
 * The one place that moves the app tab to a page of the app itself with a full load: the shell
 * sending a person to their own home (or sign-in), and starting or stopping View as, where the
 * shell must read the session again. Never a file; see `src/lib/open-file.ts` for those.
 */
export function goToAppPage(path: string, opts: { replace?: boolean } = {}): void {
  if (!path.startsWith('/') || path.startsWith('//')) return;
  if (opts.replace) window.location.replace(path);
  else window.location.assign(path);
}
