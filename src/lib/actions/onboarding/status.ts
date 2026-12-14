import 'server-only';

import { z } from 'zod';
import type { AuthContext } from '@/auth/guards';
import { getOnboarding, type OnboardingStepKey } from '@/db/repositories/engagement-onboarding';
import { listRegisterProjects } from '@/db/repositories/onboarding-register';
import { isAdminOrManager } from '@/lib/auth';
import { START_POINT_LABEL } from '@/lib/projects/start-point';
import { STAFF_ROLES } from '../shared';
import { defineAction, type ActionResult } from '../types';

/**
 * `onboarding.status` (client onboarding M5, T0): where onboarding stands. Named for one client,
 * it gives that project's start, track-from month and each step; with no client, it counts the
 * projects that are live, in progress and not started. It reads only, through the scoped
 * repositories: a manager counts their own projects, and a project lead asks about one client they
 * lead. It reads no SharePoint, so it answers at once and needs no Microsoft 365 connection.
 */

const STEP_LABEL: Record<OnboardingStepKey, string> = {
  start: 'Start point',
  registrations: 'Registrations held',
  profile: 'Compliance profile',
  calendar: 'Build calendar',
  import: 'Import tracker',
  history: 'Past filings (before go-live)',
  evidence: 'Evidence',
  live: 'Mark live',
};
const STEP_ORDER = Object.keys(STEP_LABEL) as OnboardingStepKey[];

/** "1 Apr 2026" from `2026-04-01`. */
function day(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(m ?? 1) - 1];
  return `${d} ${month} ${y}`;
}

/** The project's onboarding page in this person's shell. The super admin uses the admin pages. */
export function projectOnboardingHref(role: string, project: { engagementId: string; slug: string | null }): string {
  const key = encodeURIComponent(project.slug ?? project.engagementId);
  if (role === 'intern') return `/app/lead/engagements/${key}/onboarding`;
  return `${role === 'manager' ? '/app/manager' : '/app/admin'}/projects/${key}/onboarding`;
}

/** The onboarding register in this person's shell, or null for a role that has none. */
export function registerHref(role: string): string | null {
  if (role === 'super_admin') return '/app/super/onboarding';
  if (role === 'admin') return '/app/admin/onboarding';
  if (role === 'manager') return '/app/manager/onboarding';
  return null;
}

async function oneProject(auth: AuthContext, engagementId: string): Promise<ActionResult> {
  const state = await getOnboarding(auth, engagementId);
  if (!state) return { ok: false, error: 'This project is not available.' };
  const href = projectOnboardingHref(auth.role, state);
  const start = `${START_POINT_LABEL[state.startPoint]} start`;
  const from = state.startPoint !== 'incorporation' && state.complianceStartOn ? `, live from ${day(state.complianceStartOn)}` : '';
  const row = state.onboarding;
  if (!row) return { ok: true, summary: `${state.companyName}: ${start}${from}. Onboarding has not started for this project.`, href };
  if (row.status === 'live') {
    return { ok: true, summary: `${state.companyName}: ${start}${from}. Live${row.liveAt ? ` since ${day(row.liveAt)}` : ''}.`, href };
  }
  // The open steps come first and by name, so an answer never says "4 steps open" without naming them.
  const status = (k: OnboardingStepKey) => row.steps[k]?.status;
  const open = STEP_ORDER.filter((k) => status(k) !== 'done' && status(k) !== 'skipped').map((k) => STEP_LABEL[k]);
  const done = STEP_ORDER.filter((k) => k !== 'live' && status(k) === 'done').map((k) => STEP_LABEL[k]);
  const skipped = STEP_ORDER.filter((k) => k !== 'live' && status(k) === 'skipped').map((k) => STEP_LABEL[k]);
  const parts = [
    `${open.length} onboarding step${open.length === 1 ? '' : 's'} open: ${open.join(', ')}.`,
    done.length ? `Done: ${done.join(', ')}.` : '',
    skipped.length ? `Skipped: ${skipped.join(', ')}.` : '',
  ].filter(Boolean);
  return { ok: true, summary: `${state.companyName}: ${start}${from}. In progress. ${parts.join(' ')}`, href };
}

async function register(auth: AuthContext): Promise<ActionResult> {
  if (!isAdminOrManager(auth.role)) return { ok: false, error: 'Name the client whose onboarding you want to see.' };
  const projects = await listRegisterProjects(auth);
  const live = projects.filter((p) => p.onboarding?.status === 'live');
  const progress = projects.filter((p) => p.onboarding?.status === 'in_progress');
  const notStarted = projects.length - live.length - progress.length;
  const names = progress
    .slice(0, 5)
    .map((p) => p.companyName)
    .join(', ');
  const more = progress.length > 5 ? ` and ${progress.length - 5} more` : '';
  const href = registerHref(auth.role) ?? undefined;
  return {
    ok: true,
    summary:
      `${projects.length} project${projects.length === 1 ? '' : 's'}: ${live.length} live, ${progress.length} in onboarding, ${notStarted} not started.` +
      (progress.length > 0 ? ` In onboarding: ${names}${more}.` : ''),
    ...(href ? { href } : {}),
  };
}

export const onboardingStatus = defineAction({
  name: 'onboarding.status',
  description:
    "Where client onboarding stands. With a client: its start phase, track-from month and each onboarding step (start point, registrations held, compliance profile, calendar, tracker import, past filings before go-live, evidence, live). Without one: how many projects are live, in onboarding or not started. Use when the user asks how a client's onboarding is going, or which clients are onboarded.",
  capability: "Say where a client's onboarding stands, or how many clients are live",
  input: z.object({ engagementId: z.string().trim().min(1).optional() }),
  tier: 'T0',
  roles: STAFF_ROLES,
  preview: async () => null,
  async execute(actx, input) {
    return input.engagementId ? oneProject(actx.auth, input.engagementId) : register(actx.auth);
  },
});
