'use client';

import { classifyControl, neverReason } from '@/lib/navigator/safety';
import type { ScreenBatchReport, ScreenBatchView, ScreenStep, ScreenStepResult } from '@/lib/navigator/types';
import { blockedReason, bringIntoView, findTextBox, humanClick, selectNative, typeText, waitForSettle, watchDownloads } from './act';
import { controlName, controlRole, findControl, readScreen } from './snapshot';

/**
 * Carries out one batch of screen steps in order and builds the report for the run
 * (docs/context/notes/ask-navigator.md). Kept apart from React so a test drives it on a fake page.
 *
 * The safety rule runs here again, on the real control's name and role: a `never` control is not
 * pressed, a `confirm` control waits for the person's Allow. Once a step does not go through, the
 * rest of the batch is skipped, so the agent reads the screen before it tries again.
 */

export interface BatchDeps {
  /** Opens an app address (the router). Resolves once the page has changed. */
  open(href: string): Promise<void>;
  /** Asks the person Allow / Don't allow for a click that changes something. */
  ask(label: string): Promise<boolean>;
  /** True once the person pressed Stop. */
  stopped(): boolean;
  /** The rail: a step starts or ends. */
  onStep(toolUseId: string, status: 'working' | ScreenStepResult['status']): void;
  /** Shows the cursor on the control about to be used, and waits a moment so the person sees it. */
  pointAt(el: Element | null): Promise<void>;
  /** How long to wait for a page to settle; shorter in tests. */
  settle?: () => Promise<void>;
}

/** The words the rail shows for a step. */
export function stepText(step: ScreenStep): string {
  if (step.why) return step.why;
  switch (step.kind) {
    case 'open':
      return `Open ${step.path.split('?')[0]}`;
    case 'read':
      return 'Read the page';
    case 'click':
      return `Click "${step.label}"`;
    case 'type':
      return `Type into "${step.label}"`;
    case 'select':
      return `Pick "${step.option}" in "${step.label}"`;
  }
}

type StepOutcome = Omit<ScreenStepResult, 'toolUseId'>;

const done = (note: string): StepOutcome => ({ status: 'done', note });
const failed = (note: string): StepOutcome => ({ status: 'failed', note });

async function clickControl(el: HTMLElement, deps: BatchDeps): Promise<StepOutcome> {
  const name = controlName(el) || 'this control';
  const blocked = blockedReason(el);
  if (blocked) return { status: 'refused', note: `Did not click "${name}". ${blocked}` };
  if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return failed(`"${name}" is disabled.`);
  const verdict = classifyControl(name, controlRole(el));
  if (verdict === 'never') return { status: 'refused', note: neverReason(name) };
  if (verdict === 'confirm') {
    await deps.pointAt(el);
    const allowed = await deps.ask(name);
    if (!allowed) return { status: 'declined', note: `The person did not allow clicking "${name}".` };
    if (deps.stopped()) return { status: 'skipped', note: 'The person pressed Stop.' };
  }
  bringIntoView(el);
  await deps.pointAt(el);
  humanClick(el);
  await (deps.settle ?? waitForSettle)();
  return done(`Clicked "${name}".`);
}

async function runStep(step: ScreenStep, deps: BatchDeps): Promise<StepOutcome> {
  switch (step.kind) {
    case 'read':
      return done('Read the page.');
    case 'open': {
      await deps.open(step.path);
      await (deps.settle ?? waitForSettle)();
      return done(`Opened ${window.location.pathname}${window.location.search}.`);
    }
    case 'click': {
      const el = findControl(step.ref, step.label);
      if (!el) return failed(`No control named "${step.label}" is on the screen. Read the screen for the controls there.`);
      return clickControl(el, deps);
    }
    case 'type': {
      const { el, refused } = findTextBox(step.ref, step.label);
      if (!el) return failed(`No box named "${step.label}" is on the screen.`);
      if (refused) return { status: 'refused', note: `Did not type into "${step.label}". ${refused}` };
      bringIntoView(el);
      await deps.pointAt(el);
      await typeText(el, step.text);
      await (deps.settle ?? waitForSettle)();
      return done(`Typed into "${controlName(el) || step.label}".`);
    }
    case 'select': {
      const el = findControl(step.ref, step.label);
      if (!el) return failed(`No list named "${step.label}" is on the screen.`);
      if (classifyControl(step.option) === 'never') return { status: 'refused', note: neverReason(step.option) };
      if (el instanceof HTMLSelectElement) {
        bringIntoView(el);
        await deps.pointAt(el);
        const picked = selectNative(el, step.option);
        await (deps.settle ?? waitForSettle)();
        return picked ? done(`Picked "${picked}" in "${controlName(el) || step.label}".`) : failed(`"${step.label}" has no option "${step.option}".`);
      }
      // A custom list (Radix select or menu): open it, then click the option.
      bringIntoView(el);
      await deps.pointAt(el);
      humanClick(el);
      await (deps.settle ?? waitForSettle)();
      const options = Array.from(document.querySelectorAll<HTMLElement>('[role="option"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'));
      const wanted = step.option.trim().toLowerCase();
      const option =
        options.find((o) => controlName(o).toLowerCase() === wanted) ?? options.find((o) => controlName(o).toLowerCase().includes(wanted)) ?? null;
      if (!option) return failed(`"${step.label}" has no option "${step.option}".`);
      const outcome = await clickControl(option, deps);
      return outcome.status === 'done' ? done(`Picked "${controlName(option)}" in "${step.label}".`) : outcome;
    }
  }
}

/** Carries out the batch and returns the report for the screen route. */
export async function runBatch(batch: ScreenBatchView, deps: BatchDeps): Promise<ScreenBatchReport> {
  const results: ScreenStepResult[] = [];
  let blocked = false;
  for (const { toolUseId, step } of batch.steps) {
    if (blocked || deps.stopped()) {
      const note = deps.stopped() ? 'The person pressed Stop.' : 'Not tried, because an earlier step did not go through.';
      results.push({ toolUseId, status: 'skipped', note });
      deps.onStep(toolUseId, 'skipped');
      continue;
    }
    deps.onStep(toolUseId, 'working');
    const downloads = watchDownloads();
    let outcome: StepOutcome;
    try {
      outcome = await runStep(step, deps);
      // A file starts downloading only once the server has made it, so a download click waits for it a while.
      if (outcome.status === 'done' && step.kind === 'click' && mayDownload(step.label)) {
        for (let waited = 0; waited < DOWNLOAD_WAIT_MS && downloads.names().length === 0; waited += 200) await sleep(200);
      }
    } catch (error) {
      outcome = failed(`The step failed: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}.`);
    } finally {
      downloads.stop();
    }
    const files = downloads.names();
    const result: ScreenStepResult = { toolUseId, ...outcome, ...(files.length ? { download: files.join(', ') } : {}) };
    results.push(result);
    deps.onStep(toolUseId, result.status);
    if (result.status !== 'done') blocked = true;
  }
  await deps.pointAt(null);
  return { batchId: batch.batchId, results, screen: readScreen(), url: `${window.location.pathname}${window.location.search}` };
}

const DOWNLOAD_WORDS = /download|excel|pdf|csv|zip|\breport\b/i;

/** A click that may start a file: a download word, or an Export button that did not open a menu. */
function mayDownload(label: string): boolean {
  if (DOWNLOAD_WORDS.test(label)) return true;
  return /export/i.test(label) && !document.querySelector('[role="menu"], [role="dialog"], [role="listbox"]');
}
const DOWNLOAD_WAIT_MS = 8_000;

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
