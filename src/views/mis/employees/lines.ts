import type { ServiceLine } from '@/lib/mis/model';

/** A service line as people read it: its full name, or its code while it has no name. */
export function lineLabel(line: Pick<ServiceLine, 'code' | 'name'> | null | undefined): string | null {
  if (!line) return null;
  return line.name?.trim() || line.code;
}

/**
 * The line a sheet category most likely means, for the "Service line needed" card. The category's
 * first word is compared with each line's code and full name ("TA - Recruiting" means TA), and a
 * category that starts with a line's full name ("Talent Acquisition") means that line. Returns
 * null when nothing matches, so the person picks the line.
 */
export function guessLine(category: string | null | undefined, lines: ServiceLine[]): string | null {
  const text = (category ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) return null;
  const first = text.split(/[\s\-–_/,:]+/)[0];
  const byWord = lines.find((l) => l.code.toLowerCase() === first || (l.name ?? '').trim().toLowerCase() === first);
  if (byWord) return byWord.id;
  const byName = lines.find((l) => {
    const name = (l.name ?? '').trim().toLowerCase();
    return name.length > 0 && (text === name || text.startsWith(`${name} `) || text.startsWith(`${name}-`));
  });
  return byName?.id ?? null;
}
