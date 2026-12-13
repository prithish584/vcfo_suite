/**
 * Onboarding loader: onboards one existing project from its SharePoint folder, as a named admin or
 * manager, without anyone clicking through the onboarding page (client onboarding, plan "Production
 * go-live"). It runs the same repository functions the page runs, in the page's order:
 *
 *   1. Start point and registrations held (and the compliance profile they imply).
 *   2. Profile exclusions from the input file (for example ESI when the client files none).
 *   3. Build the calendar from the track-from month.
 *   4. Import the tracker workbook, switch on every filing it names, and publish its filed dates.
 *   5. Crawl the SharePoint evidence folder and attach the proofs (copied to S3, with the link).
 *   6. Mark the rest of a chosen month range filed on their due date, where no tracker date and
 *      no proof exists (owner answer 6), with a note saying so.
 *   7. Mark the project live when nothing is left in conflict (or with --mark-live).
 *
 * It never overwrites work: a filed row stays as it is, a checklist step that has work is kept, and
 * a profile row a person set is kept. It sends no email or WhatsApp; every write is audited as the
 * person given with --as. Without --apply it only reads and prints what it would do.
 *
 * Production (through the SSM tunnel, see scripts/demo-prod.mjs):
 *   npm run onboarding:load:prod -- --as <admin email> --input <file.json>            # dry run
 *   npm run onboarding:load:prod -- --as <admin email> --input <file.json> --apply    # writes
 * Locally: npm run onboarding:load -- … (uses .env.local).
 *
 * The input file (keep it outside the repository; it holds client data):
 *   {
 *     "project": "webpt",                 // part of the project's name or its slug
 *     "startPoint": "compliances",        // or "registrations"
 *     "trackFrom": "2026-04-01",
 *     "incorporationDate": "YYYY-MM-DD", "cin": "…", "pan": "…",
 *     "registrations": [{ "kind": "gst", "number": "…", "date": "YYYY-MM-DD" }, …],
 *     "exclude": [{ "obligationId": "labour-esi-return", "note": "…" }],
 *     "dueDateFallback": { "from": "2026-04", "to": "2026-05", "includeWithProof": true }
 *   }
 *
 * Options:
 *   --as <email>        the admin or manager every write is made as (required)
 *   --input <file>      the input file above (required)
 *   --tracker <file>    read the tracker from this .xlsx instead of SharePoint
 *   --graph-as <email>  read SharePoint with this person's Microsoft 365 connection (default --as)
 *   --skip-evidence     leave the evidence step for the page
 *   --mark-live         mark the project live even when rows are left in conflict
 *   --no-live           never mark the project live; a person presses Mark live after a check
 *   --fill <file>       first fill the client's details (company, capital, office, directors,
 *                       registrations) from a file of checked values, through Ask VCFO's fill path
 *                       (scripts/onboarding-load-fill.ts). The card it saves can be undone.
 *   --fill-as <email>   run the --fill step as this person ("lead" for the project's own lead), who may fill
 *                       the fields an admin may not. Fields only the client fills stay held.
 *   --apply             write; without it nothing changes
 */
import './load-env';

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import type { AuthContext } from '@/auth/guards';
import { systemActorContextByEmail } from '@/db/repositories/actor-context';
import { listEngagements } from '@/db/repositories/engagements/read';
import {
  applyOnboardingStart,
  buildOnboardingCalendar,
  getOnboarding,
  markOnboardingLive,
  onboardingCalendarCounts,
  type OnboardingState,
} from '@/db/repositories/engagement-onboarding';
import {
  applyRegistrationsHeldProfile,
  getEngagementObligations,
  upsertEngagementObligations,
} from '@/db/repositories/engagement-obligations';
import {
  createTrackerImport,
  dryRunTrackerImport,
  getTrackerImport,
  listTrackerImports,
  startTrackerPublish,
  suggestProfileFromTracker,
  type TrackerFileInput,
} from '@/db/repositories/compliance-imports';
import { isAdminOrManager } from '@/lib/auth';
import { HELD_REGISTRATION_KINDS, START_POINTS, type HeldRegistration, type StartPoint } from '@/lib/projects/start-point';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';

import { loadEvidence, markRestFiledOnDueDate } from './onboarding-load-evidence';
import { fillClientDetails } from './onboarding-load-fill';

interface LoaderInput {
  project: string;
  startPoint: StartPoint;
  trackFrom: string;
  incorporationDate?: string | null;
  cin?: string | null;
  pan?: string | null;
  registrations?: HeldRegistration[];
  exclude?: { obligationId: string; note?: string | null }[];
  dueDateFallback?: { from: string; to: string; includeWithProof?: boolean } | null;
}

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
function value(name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1]!.startsWith('--') ? argv[i + 1] : undefined;
}

const APPLY = flag('apply');
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;

function fail(message: string): never {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

function heading(text: string) {
  console.log(`\n── ${text} ${'─'.repeat(Math.max(0, 70 - text.length))}`);
}

function readInput(path: string): LoaderInput {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const input = raw as LoaderInput;
  if (!input.project?.trim()) fail('the input file has no "project".');
  if (!(START_POINTS as readonly string[]).includes(input.startPoint) || input.startPoint === 'incorporation') {
    fail('"startPoint" must be "registrations" or "compliances".');
  }
  if (!ISO_DATE.test(input.trackFrom ?? '') || !input.trackFrom.endsWith('-01')) fail('"trackFrom" must be the first of a month, YYYY-MM-01.');
  if (input.incorporationDate && !ISO_DATE.test(input.incorporationDate)) fail('"incorporationDate" must be YYYY-MM-DD.');
  for (const r of input.registrations ?? []) {
    if (!(HELD_REGISTRATION_KINDS as readonly string[]).includes(r.kind)) fail(`unknown registration kind "${r.kind}".`);
    if (r.date && !ISO_DATE.test(r.date)) fail(`the ${r.kind} date must be YYYY-MM-DD.`);
  }
  const range = input.dueDateFallback;
  if (range && (!ISO_MONTH.test(range.from) || !ISO_MONTH.test(range.to) || range.from > range.to)) {
    fail('"dueDateFallback" must be { "from": "YYYY-MM", "to": "YYYY-MM" }.');
  }
  return input;
}

async function actorOf(email: string | undefined, what: string): Promise<AuthContext> {
  if (!email) fail(`give ${what} as an email.`);
  const ctx = await systemActorContextByEmail(email);
  if (!ctx) fail(`${email} has no active staff login.`);
  return ctx;
}

/** The project's primary lead (else its first), who may fill the fields the screen gives the lead. */
async function projectLead(ctx: AuthContext, engagementId: string): Promise<AuthContext> {
  const { listEngagementLeads } = await import('@/db/repositories/engagement-leads');
  const { systemActorContext } = await import('@/db/repositories/actor-context');
  const leads = await listEngagementLeads(ctx, engagementId);
  const lead = leads.find((l) => l.isPrimary && l.profileId) ?? leads.find((l) => l.profileId);
  const lctx = lead ? await systemActorContext(lead.profileId) : null;
  if (!lctx) fail('the project has no project lead with a login, so --fill-as lead cannot be used.');
  console.log(`Filling the client's details as the project lead, ${lctx.name} <${lctx.email}>.`);
  return lctx;
}

/**
 * Whose Microsoft 365 connection reads SharePoint: the --as person when they have one that may read
 * files, else the first active admin or manager who has. The loader says whom it chose.
 */
async function sharepointReader(ctx: AuthContext): Promise<AuthContext> {
  const { systemProfileIdsWithFileAccess } = await import('@/db/repositories/outlook-connections');
  const { systemActorContext } = await import('@/db/repositories/actor-context');
  const ids = await systemProfileIdsWithFileAccess();
  if (ids.includes(ctx.userId)) return ctx;
  for (const id of ids) {
    const other = await systemActorContext(id);
    if (other && isAdminOrManager(other.role)) {
      console.log(`${ctx.email} has no Microsoft 365 connection that reads SharePoint; reading it as ${other.email}.`);
      return other;
    }
  }
  console.log('No admin or manager has a Microsoft 365 connection that reads SharePoint, so SharePoint steps are skipped.');
  return ctx;
}

async function findProject(ctx: AuthContext, needle: string) {
  const want = needle.trim().toLowerCase();
  const rows = (await listEngagements(ctx)).filter((r) => {
    const row = r as { companyName?: string | null; slug?: string | null; deletedAt?: Date | null };
    if (row.deletedAt) return false;
    return (row.slug ?? '').toLowerCase() === want || (row.companyName ?? '').toLowerCase().includes(want);
  });
  if (rows.length === 0) fail(`no project that ${ctx.email} can open matches "${needle}".`);
  if (rows.length > 1) {
    fail(`"${needle}" matches ${rows.length} projects: ${rows.map((r) => `${r.companyName} (${r.slug ?? r.id})`).join(', ')}. Use the slug.`);
  }
  return rows[0]!;
}

/** Registrations already recorded win; the input adds the ones missing. */
function mergedRegistrations(recorded: readonly HeldRegistration[], given: readonly HeldRegistration[]): HeldRegistration[] {
  const byKind = new Map(recorded.map((r) => [r.kind, r] as const));
  for (const r of given) {
    const have = byKind.get(r.kind);
    byKind.set(r.kind, { kind: r.kind, number: have?.number?.trim() || r.number || null, date: have?.date || r.date || null });
  }
  return [...byKind.values()];
}

function printState(state: OnboardingState) {
  console.log(`Project:            ${state.companyName} (${state.slug ?? state.engagementId})`);
  console.log(`Now at:             ${state.stage}`);
  console.log(`Incorporated on:    ${state.incorporationDate ?? '—'}`);
  console.log(`Track from:         ${state.complianceStartOn ?? '—'}`);
  console.log(`Registrations held: ${state.registrations.map((r) => r.kind.toUpperCase()).join(', ') || 'none recorded'}`);
  console.log(`Onboarding:         ${state.onboarding ? `${state.onboarding.status}, steps ${Object.keys(state.onboarding.steps).join(', ') || 'none'}` : 'not started'}`);
}

async function trackerFile(graphCtx: AuthContext, engagementId: string): Promise<TrackerFileInput | null> {
  const local = value('tracker');
  if (local) return { fileName: basename(local), bytes: new Uint8Array(readFileSync(local)) };
  const { listTrackerCandidates, downloadTrackerFile } = await import('@/lib/onboarding/import/sharepoint');
  try {
    const found = await listTrackerCandidates(graphCtx, engagementId);
    if (found.note) console.log(found.note);
    const pick = found.files[0];
    if (!pick) {
      console.log(`No .xlsx tracker in ${found.folder?.path ?? 'the client folder'}.`);
      return null;
    }
    console.log(`Tracker: ${found.folder?.path ?? ''}/${pick.name}`);
    return await downloadTrackerFile(graphCtx, engagementId, pick);
  } catch (error) {
    console.log(`SharePoint: ${error instanceof Error ? error.message : String(error)}`);
    console.log(`Connect Microsoft 365 as ${graphCtx.email} (Settings, Connections), or pass --tracker <file.xlsx>.`);
    return null;
  }
}

async function loadTracker(ctx: AuthContext, graphCtx: AuthContext, engagementId: string): Promise<{ conflicts: number; published: boolean }> {
  heading('4. Tracker');
  const file = await trackerFile(graphCtx, engagementId);
  if (!file) return { conflicts: 0, published: false };
  const totals = (await dryRunTrackerImport(ctx, engagementId, file)).totals;
  const n = (k: keyof typeof totals) => Number(totals[k] ?? 0);
  console.log(
    `Rows ${totals.rows}: ${n('matched')} matched (${totals.withFiledDate} with a filed date), ${n('duplicate')} duplicates, ` +
      `${n('conflict')} conflicts, ${n('invalid_date')} bad dates, ${n('unmapped')} unmapped, ${n('before_start')} before the start.`,
  );
  if (!APPLY) return { conflicts: n('conflict'), published: false };

  const existing = (await listTrackerImports(ctx, engagementId))?.imports ?? [];
  // A published import of this file is not imported again, unless rows failed in it (for example a
  // filing that was not on the calendar then). Importing again is safe: a filed row stays filed.
  const published = existing.find((i) => i.status === 'published' && i.fileName === file.fileName);
  if (published) {
    const view = await getTrackerImport(ctx, engagementId, published.id);
    const failed = (view?.rows ?? []).filter((r) => r.outcome === 'error').length;
    const conflicts = (view?.rows ?? []).filter((r) => r.outcome === 'conflict').length;
    if (!failed) {
      console.log(`Already published on ${published.publishedAt?.slice(0, 10) ?? '—'} (${published.fileName}); not imported again.`);
      return { conflicts, published: true };
    }
    console.log(`The earlier publish left ${failed} rows failed; importing the file again.`);
  }
  const preview = existing.find((i) => i.status === 'preview' && i.fileName === file.fileName);
  const imp = preview ? await getTrackerImport(ctx, engagementId, preview.id) : await createTrackerImport(ctx, engagementId, file);
  if (!imp) fail('the tracker preview could not be read back.');
  console.log(preview ? `Using the stored preview ${imp.id}.` : `Preview stored: ${imp.id}.`);

  const profile = await suggestProfileFromTracker(ctx, engagementId, imp.id);
  console.log(`Profile from the tracker: ${profile.written} filings switched on${profile.keptManual.length ? `, ${profile.keptManual.length} kept as set by hand` : ''}.`);

  await startTrackerPublish(ctx, engagementId, imp.id, 'publish');
  const { runTrackerPublishInline } = await import('@/jobs/compliance-import');
  await runTrackerPublishInline(imp.id);
  const done = await getTrackerImport(ctx, engagementId, imp.id);
  const counts = new Map<string, number>();
  for (const row of done?.rows ?? []) counts.set(row.outcome ?? 'unknown', (counts.get(row.outcome ?? 'unknown') ?? 0) + 1);
  console.log(`Publish ${done?.status ?? 'unknown'}${done?.error ? `: ${done.error}` : ''}.`);
  console.log(`Row outcomes: ${[...counts].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  return { conflicts: counts.get('conflict') ?? 0, published: done?.status === 'published' };
}

async function main() {
  const inputPath = value('input');
  if (!inputPath) fail('give --input <file.json>.');
  const input = readInput(inputPath);
  const ctx = await actorOf(value('as'), '--as');
  if (!isAdminOrManager(ctx.role)) fail(`${ctx.email} is a ${ctx.role}; the loader needs an admin or manager.`);
  const graphCtx = value('graph-as') ? await actorOf(value('graph-as'), '--graph-as') : await sharepointReader(ctx);

  console.log(APPLY ? 'APPLY: changes will be written.' : 'DRY RUN: nothing will change. Add --apply to write.');
  console.log(`Acting as ${ctx.name} <${ctx.email}> (${ctx.role}). Client messages: ${process.env.CLIENT_MESSAGES?.trim() || 'off'}.`);

  const project = await findProject(ctx, input.project);
  const engagementId = appEngagementId(project.id);
  const before = await getOnboarding(ctx, engagementId);
  if (!before) fail('the project is not reachable for this person.');
  heading('Now');
  printState(before);

  // 0. The client's details, before the start point closes the skipped steps.
  const fillPath = value('fill');
  if (fillPath) {
    // The screen lets the project lead fill most fields, so the fill can run as the lead (--fill-as).
    const fillCtx = value('fill-as') === 'lead' ? await projectLead(ctx, engagementId) : value('fill-as') ? await actorOf(value('fill-as'), '--fill-as') : ctx;
    await fillClientDetails({ ctx: fillCtx, engagementId, file: fillPath, apply: APPLY, heading });
  }

  // 1. Start point and registrations held.
  heading('1. Start point and registrations held');
  const registrations = mergedRegistrations(before.registrations, input.registrations ?? []);
  console.log(`Start: ${input.startPoint}, track from ${input.trackFrom}, incorporated ${input.incorporationDate ?? before.incorporationDate ?? '—'}.`);
  console.log(`Registrations: ${registrations.map((r) => `${r.kind.toUpperCase()} ${r.number ?? ''}`.trim()).join(' · ')}`);
  if (APPLY) {
    const state = await applyOnboardingStart(ctx, engagementId, {
      startPoint: input.startPoint,
      incorporationDate: before.incorporationDate ?? input.incorporationDate ?? null,
      trackFrom: input.trackFrom,
      registrations,
      cin: before.cin ?? input.cin ?? null,
      pan: before.pan ?? input.pan ?? null,
    });
    const held = await applyRegistrationsHeldProfile(ctx, engagementId, { startPoint: state.startPoint, held: state.registrations.map((r) => r.kind) });
    console.log(`Done. Profile from the registrations: ${held.written} set, ${held.removed} removed.`);
  }

  // 2. Exclusions from the input file. A row a person already set is kept.
  heading('2. Compliance profile exclusions');
  const current = await getEngagementObligations(ctx, engagementId);
  const has = new Set((current?.rows ?? []).filter((r) => r.source !== 'registrations').map((r) => r.obligationId));
  const excludes = (input.exclude ?? []).filter((e) => !has.has(e.obligationId));
  console.log(excludes.length ? excludes.map((e) => `exclude ${e.obligationId}`).join('\n') : 'Nothing to exclude.');
  if (APPLY && excludes.length) {
    await upsertEngagementObligations(
      ctx,
      engagementId,
      excludes.map((e) => ({ obligationId: e.obligationId, mode: 'exclude' as const, note: e.note ?? null })),
      'profile',
    );
  }

  // 3. Calendar.
  heading('3. Calendar');
  if (APPLY) {
    const { counts } = await buildOnboardingCalendar(ctx, engagementId);
    console.log(`${counts.reduce((n, c) => n + c.total, 0)} periods across ${counts.length} filings.`);
  } else {
    const counts = (await onboardingCalendarCounts(ctx, engagementId)) ?? [];
    console.log(`Today: ${counts.reduce((n, c) => n + c.total, 0)} periods across ${counts.length} filings (rebuilt on --apply).`);
  }

  // 4. Tracker.
  const tracker = await loadTracker(ctx, graphCtx, engagementId);

  // 5. Evidence.
  let evidenceConflicts = 0;
  if (flag('skip-evidence')) {
    heading('5. Evidence');
    console.log('Skipped (--skip-evidence).');
  } else {
    evidenceConflicts = await loadEvidence({ ctx, graphCtx, engagementId, apply: APPLY, heading });
  }

  // 6. Due-date fallback (owner answer 6).
  if (input.dueDateFallback) {
    await markRestFiledOnDueDate({ ctx, engagementId, apply: APPLY, range: input.dueDateFallback, heading });
  }

  // 7. Live.
  heading('7. Live');
  const conflicts = tracker.conflicts + evidenceConflicts;
  if (flag('no-live')) {
    console.log('Left in onboarding (--no-live). Check the project, then press Mark live on its onboarding page.');
  } else if (!APPLY) {
    console.log(`Would mark live ${conflicts && !flag('mark-live') ? 'only after the conflicts are checked' : 'at the end'}.`);
  } else if (conflicts && !flag('mark-live')) {
    console.log(`${conflicts} rows are in conflict. Check them on the onboarding page, then press Mark live.`);
  } else {
    await markOnboardingLive(ctx, engagementId);
    console.log('Marked live.');
  }

  heading('After');
  const after = await getOnboarding(ctx, engagementId);
  if (after) printState(after);
  const counts = (await onboardingCalendarCounts(ctx, engagementId)) ?? [];
  for (const c of counts) {
    console.log(`  ${c.particular.padEnd(48).slice(0, 48)} ${String(c.filed).padStart(3)}/${String(c.total).padEnd(3)} filed   ${c.firstDue ?? ''} → ${c.lastDue ?? ''}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exit(1);
  });
