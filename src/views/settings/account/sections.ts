/* Which Profile section opens first (P-612): the prototype's `?tab=`, the Outlook connect return
   and the older `#section` links. Kept apart from the view so it can be tested alone. The Outlook
   card moved from Email to Connections (loop/DECISIONS.md C7), so the old `email` names lead there
   when a role has Connections. */

/** Prototype names that mean the same section. */
const TAB_ALIAS: Record<string, string> = { about: 'profile', look: 'appearance' };

/** The old Email section's names, for a role that has Connections instead. */
const MOVED: Record<string, string> = { email: 'connections' };

function resolve(name: string, sections: readonly string[]): string | null {
  const aliased = TAB_ALIAS[name] ?? name;
  if (sections.includes(aliased)) return aliased;
  const moved = MOVED[aliased];
  return moved && sections.includes(moved) ? moved : null;
}

/** The section to open first: `?<param>=`, then `?outlook=` or `?zoho=` (Connections, or Email), then the hash. */
export function sectionFromLocation(
  search: string,
  hash: string,
  param: string,
  sections: readonly string[],
): string | null {
  const params = new URLSearchParams(search);
  const fromTab = resolve(params.get(param) ?? '', sections);
  if (fromTab) return fromTab;
  if (params.has('outlook') || params.has('zoho')) {
    const back = resolve('email', sections);
    if (back) return back;
  }
  return resolve(hash.replace('#', ''), sections);
}

