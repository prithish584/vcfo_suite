// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * GUARD (owner rule, 10 Dec 2026): a download never replaces the app tab. Files open in a new tab
 * (`openFile`) or are saved in place (`downloadFile`), both in `src/lib/open-file.ts`.
 *
 * This test reads every source file under `src/` and `app/` and fails when code
 *   1. sends a tab somewhere by hand (`location.href =`, `location.assign(`, `location.replace(`,
 *      `location =`), or
 *   2. links to a file route (`/api/...`, or a `*download*Href` / `*fileUrl` style value) with an
 *      `<a>` or `<Link>` that has neither `download` nor `target=`.
 *
 * The allowlists below are the only exceptions. Each one names its reason; keep them small.
 */

const ROOT = path.resolve(import.meta.dirname, '../..');

/** Files that may move a tab by hand, and why. None of them points at a file. */
const NAVIGATION_ALLOWED: Record<string, string> = {
  'src/lib/open-file.ts': 'Sends the NEW tab it opened (never the app tab) to the file.',
  'src/context/app-provider/use-session-auth.ts': 'Sends a signed-out person to /login.',
  'src/lib/app-home-nav.ts': 'A full load of a page of the app itself: the shell sending a person home, and starting or stopping View as.',
  'src/components/dash/EFilingGrid.tsx': 'Row click to an app page when there is no router (tests).',
  'src/views/labour-registers/BatchPage.tsx': 'Moves to the mapping page of the same app.',
  'src/views/settings/account/OutlookMailboxCard.tsx': 'Microsoft sign-in (OAuth) page.',
  'src/components/email/ComposeOutgoingEmailHost.tsx': 'Microsoft sign-in (OAuth) page.',
  'src/views/intern/BoardResolutionEditorView.tsx': 'A mailto: link that opens the mail app.',
  'src/components/client/overview/ClientTeamCard.tsx': 'A mailto: link that opens the mail app.',
  'src/components/client-portal/Sidebar.tsx': 'A mailto: or tel: link that opens the mail or phone app.',
  'src/components/auth/PasswordChangeGate.tsx': 'Sends a person who must change their password to /change-password (full load, so the session refreshes).',
  'src/views/auth/ChangePasswordPage.tsx': 'After a password change, a full load to the same-site page the person asked for (checked by afterPasswordChangePath).',
};

/** Links to `/api/...` that are sign-in pages, not files: `file` + a piece of the href. */
const LINK_ALLOWED: Array<{ file: string; href: string; reason: string }> = [
  { file: 'src/views/firm-settings/sections-extra.tsx', href: '/api/outlook/connect', reason: 'Microsoft sign-in (OAuth) page.' },
  { file: 'src/views/firm-settings/zoho/ZohoIntegration.tsx', href: '/api/integrations/zoho/connect', reason: 'Zoho sign-in (OAuth) page.' },
  { file: 'src/views/mis/send/SendDialog.tsx', href: 'connectHref', reason: 'Microsoft sign-in (OAuth) page.' },
];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

const files = [...sourceFiles(path.join(ROOT, 'src')), ...sourceFiles(path.join(ROOT, 'app'))].map((full) => ({
  rel: path.relative(ROOT, full).split(path.sep).join('/'),
  text: readFileSync(full, 'utf8'),
}));

/** Drop comments so prose about the rule is not read as code. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

const NAVIGATION = /(?<!\b(?:const|let|var)\s+)\blocation\s*(?:\.\s*(?:href\s*=(?!=)|assign\s*\(|replace\s*\()|=(?!=))/g;

/** Every `<a ...>` and `<Link ...>` opening tag, with braces balanced so `=>` inside does not end it. */
function openingTags(text: string): Array<{ tag: string; line: number }> {
  const out: Array<{ tag: string; line: number }> = [];
  const start = /<(a|Link)(?=[\s>])/g;
  let m: RegExpExecArray | null;
  while ((m = start.exec(text))) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    out.push({ tag: text.slice(m.index, i + 1), line: text.slice(0, m.index).split('\n').length });
  }
  return out;
}

const FILE_VALUE = /\b\w*(?:download|signed|export|file|proof|attachment|zip|csv|pdf)\w*(?:href|url)\b/i;

function hrefOf(tag: string): string | null {
  const m = /\bhref=(\{[\s\S]*?\}(?=\s|\/?>|$)|"[^"]*"|'[^']*')/.exec(tag);
  return m ? m[1]! : null;
}

describe('downloads never replace the app tab', () => {
  it('no code moves a tab by hand outside the allowlist', () => {
    const offenders: string[] = [];
    for (const f of files) {
      if (NAVIGATION_ALLOWED[f.rel]) continue;
      const code = stripComments(f.text);
      for (const m of code.matchAll(NAVIGATION)) {
        offenders.push(`${f.rel}:${code.slice(0, m.index).split('\n').length} sets location. Use openFile or downloadFile (src/lib/open-file.ts).`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('every link to a file route has download or target', () => {
    const offenders: string[] = [];
    for (const f of files) {
      if (!f.rel.endsWith('.tsx')) continue;
      for (const { tag, line } of openingTags(stripComments(f.text))) {
        const href = hrefOf(tag);
        if (!href) continue;
        const toFile = href.includes('/api/') || FILE_VALUE.test(href);
        if (!toFile) continue;
        if (/\sdownload(?=[\s=>/]|$)/.test(tag) || /\starget=/.test(tag)) continue;
        if (LINK_ALLOWED.some((a) => a.file === f.rel && href.includes(a.href))) continue;
        offenders.push(`${f.rel}:${line} links to ${href} without download or target="_blank".`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the allowlists small and current', () => {
    expect(Object.keys(NAVIGATION_ALLOWED).length).toBeLessThanOrEqual(12);
    expect(LINK_ALLOWED.length).toBeLessThanOrEqual(5);
    const known = new Set(files.map((f) => f.rel));
    for (const rel of [...Object.keys(NAVIGATION_ALLOWED), ...LINK_ALLOWED.map((a) => a.file)]) expect(known.has(rel), rel).toBe(true);
  });
});
