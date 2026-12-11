import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The owner's taste rules (TASTE.md, review of 11 Dec 2026, plan item P28), checked on the
 * source so a new page cannot bring a removed pattern back. Each rule lists the files that may
 * keep the pattern today and why; any other file that adds it fails. When you remove the pattern
 * from a listed file, take the file off its list too.
 */
const ROOTS = ['src', 'app'];
const SKIP = [/node_modules/, /\/css\//, /\.test\.tsx?$/];

function walk(dir: string, out: string[]): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (SKIP.some((re) => re.test(p))) continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const FILES = ROOTS.flatMap((r) => walk(r, []));
const filesMatching = (re: RegExp) => FILES.filter((f) => re.test(readFileSync(f, 'utf8'))).sort();

/** The top bar names the page, so app pages carry only an sr-only h1. */
const VISIBLE_H1_ALLOWED = [
  // Public pages outside the app shell (no top bar).
  'app/contact/page.tsx',
  'app/meeting-reply/page.tsx',
  'app/mis/s/[token]/page.tsx',
  'app/portals/page.tsx',
  'app/roles/page.tsx',
  'src/components/marketing/landing/LandingScreen.tsx',
  'src/components/common/LoadingScreen.tsx',
  'src/views/auth/ChangePasswordPage.tsx',
  'src/views/auth/ResetPassword.tsx',
  'src/components/client-portal/pages/team/SetPasswordPage.tsx',
  // Print and shared views that are read outside the app.
  'src/views/mis/shared/SharedMisView.tsx',
  'src/views/receivables/manager/PrintView.tsx',
  'src/views/receivables/shared/SharedNotice.tsx',
  'src/views/receivables/shared/SharedView.tsx',
  'src/views/receivables/partner/AccountPage.tsx',
  // Shared heads that show a title only when the caller asks for one.
  'src/components/admin/PageHeader.tsx',
  'src/components/dash/DashHero.tsx',
  // A card title inside a panel, not a page title.
  'src/components/admin/StepDetailContentSections.tsx',
  // Ask VCFO answers and the full-page chat, where the title is the question.
  'src/components/ask/AskFullPage.tsx',
  'src/components/ask/AskReader.tsx',
  'src/views/ask/AskAnswerPage.tsx',
  // Client portal record heads (the client's own obligation, meeting or step); next pass.
  'src/components/client-portal/pages/compliances/detail-parts.tsx',
  'src/components/client-portal/pages/compliances/MeetingPage.tsx',
  'src/components/client-portal/pages/compliances/ObligationPage.tsx',
  'src/components/client-portal/pages/compliances/spectrum.tsx',
  'src/components/client-portal/pages/credentials/CredentialsPage.tsx',
  'src/components/client-portal/pages/incorporation/spectrum.tsx',
];

/** Yellow warning boxes become a triangle beside the thing; these keep a box for a reason. */
const WARNING_BOX_ALLOWED = [
  // A highlighted field or row tint, not a message box.
  'src/views/compliances/RegistrationView.tsx',
  'src/views/board-meetings/NoticeTab.tsx',
  'src/views/onboarding/import/AliasMapper.tsx',
  // A list of items or a prompt with buttons that cannot fit in a tooltip.
  'src/views/receivables/manager/EmailLogTab.tsx',
  'src/views/intern/BoardResolutionEditorView.tsx',
  'src/views/live-portal/LiveRail.tsx',
  'src/components/assist-profile/CopyForAssist.tsx',
  'src/components/ask/drop/SkippedList.tsx',
];

/** No "Open" button where the whole row opens. These are not rows: */
const OPEN_BUTTON_ALLOWED = [
  // Reopens a signed copy that failed to load.
  'src/components/board-doc/SignedCopyView.tsx',
  // The one action of a pop-up or detail dialog: open the page the notice links to.
  'src/components/client-portal/pages/team/AnnouncementsPage.tsx',
  'src/components/notifications/NotificationLivePopup.tsx',
  'src/views/notifications/NotificationHistoryPage.tsx',
];

describe('owner taste rules', () => {
  it('app pages keep their h1 for screen readers only', () => {
    const hits = filesMatching(/<h1 className="(?![^"]*\bsr-only\b)[^"]*"/);
    expect(hits.filter((f) => !VISIBLE_H1_ALLOWED.includes(f))).toEqual([]);
  });

  it('no browser confirm pop-ups (use ConfirmDialog or an Undo toast)', () => {
    expect(filesMatching(/\bwindow\.confirm\(/)).toEqual([]);
  });

  it('no yellow warning boxes (use WarnNote beside the thing)', () => {
    const hits = filesMatching(/bg-warning-soft[^"'`]*border-warning|border-warning[^"'`]*bg-warning-soft/);
    expect(hits.filter((f) => !WARNING_BOX_ALLOWED.includes(f))).toEqual([]);
  });

  it('no Open buttons (the row itself opens)', () => {
    const hits = filesMatching(/>\s*Open\s*<\/(?:Button|Link|a)>/);
    expect(hits.filter((f) => !OPEN_BUTTON_ALLOWED.includes(f))).toEqual([]);
  });

  it('every allowed file still has its pattern, so a fixed file leaves its list', () => {
    const stale = [
      ...VISIBLE_H1_ALLOWED.filter((f) => !/<h1 className="(?![^"]*\bsr-only\b)[^"]*"/.test(readFileSync(f, 'utf8'))),
      ...WARNING_BOX_ALLOWED.filter((f) => !/bg-warning-soft[^"'`]*border-warning|border-warning[^"'`]*bg-warning-soft/.test(readFileSync(f, 'utf8'))),
      ...OPEN_BUTTON_ALLOWED.filter((f) => !/>\s*Open\s*<\/(?:Button|Link|a)>/.test(readFileSync(f, 'utf8'))),
    ];
    expect(stale).toEqual([]);
  });
});
