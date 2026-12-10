import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { removeLeftoverProfiles } from '../src/profiles';

/**
 * LB-08: a browser profile left on disk by a crash is removed when the broker starts. Only the
 * broker's own profile folders go; anything else in the temporary folder stays.
 */
describe('leftover profiles (LB-08)', () => {
  let root = '';

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('removes the broker profile folders a crash left and keeps everything else', async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'lb08-'));
    await mkdir(path.join(root, 'vcfo-live-abc123', 'Default'), { recursive: true });
    await writeFile(path.join(root, 'vcfo-live-abc123', 'Default', 'Cookies'), 'portal cookie');
    await mkdir(path.join(root, 'vcfo-live-def456'));
    await mkdir(path.join(root, 'someone-else'));
    await writeFile(path.join(root, 'vcfo-live-note.txt'), 'a file, not a profile');

    const removed = await removeLeftoverProfiles(root);

    expect(removed).toBe(2);
    expect((await readdir(root)).sort()).toEqual(['someone-else', 'vcfo-live-note.txt']);
  });

  it('answers 0 when the folder cannot be read', async () => {
    expect(await removeLeftoverProfiles(path.join(os.tmpdir(), 'lb08-does-not-exist-xyz'))).toBe(0);
  });
});
