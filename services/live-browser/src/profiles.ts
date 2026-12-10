/**
 * LB-08: browser profiles on disk. A session's browser context is in memory (incognito), so
 * portal cookies are never written to a profile folder. Older builds used a persistent profile
 * folder named `vcfo-live-*` in the temporary folder; a crash could leave one behind. The broker
 * removes any such folder when it starts, before it opens a browser.
 */
import { readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const PROFILE_PREFIX = 'vcfo-live-';

/** Removes the leftover `vcfo-live-*` folders in `dir`; answers how many were removed. */
export async function removeLeftoverProfiles(dir: string = os.tmpdir()): Promise<number> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(PROFILE_PREFIX)) continue;
    try {
      await rm(path.join(dir, entry.name), { recursive: true, force: true });
      removed += 1;
    } catch (err) {
      console.error(`[live-browser] could not remove the leftover profile ${entry.name}: ${(err as Error).message}`);
    }
  }
  return removed;
}
