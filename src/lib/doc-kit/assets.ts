import { readFileSync } from 'node:fs';
import path from 'node:path';

const LOGO_FILES = {
  sbc: ['sbc-logo-light.png'],
  vcfo: ['client-portal', 'vcfo-logo-on-white.png'],
} as const;

export type LogoName = keyof typeof LOGO_FILES;

const cache: Partial<Record<LogoName, Buffer>> = {};

/** A logo's PNG bytes from `public/` (read once). A missing file gives null, so a document never fails for a logo. */
export function logoPng(which: LogoName): Buffer | null {
  if (cache[which]) return cache[which]!;
  try {
    cache[which] = readFileSync(path.join(process.cwd(), 'public', ...LOGO_FILES[which]));
    return cache[which]!;
  } catch {
    return null;
  }
}
