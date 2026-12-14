/**
 * The in-app navigator (docs/context/notes/ask-navigator.md): Ask VCFO works the app on the person's
 * own screen, as a person would. The agent loop on the server plans the steps; the person's browser
 * carries them out with a visible cursor and sends back what happened.
 *
 * This file holds the shapes the server, the run poll and the browser share. Plain JSON only, because
 * a batch is saved in the run row (`ask_runs.state`) while the browser works on it.
 *
 * The navigator lives inside the app only. It is not the MCP connector (`/api/mcp`), which lets
 * outside apps read data; the two share no tools.
 */

/** One thing to do on screen. `ref` is a control's id from the last screen read (`n12`); `label` is its name. */
export type ScreenStep =
  /** Open a page of the app: a short address such as `/app/compliances/filings?range=this_month`. */
  | { kind: 'open'; path: string; why?: string }
  /** Read the page: headings, tables, text and every control with its id. */
  | { kind: 'read'; why?: string }
  /** Click a button, link, tab or menu item. */
  | { kind: 'click'; ref?: string; label: string; why?: string }
  /** Type into a text box. Typing never saves; the Save click is its own step. */
  | { kind: 'type'; ref?: string; label: string; text: string; why?: string }
  /** Pick an option in a list or drop-down. */
  | { kind: 'select'; ref?: string; label: string; option: string; why?: string };

export type ScreenStepKind = ScreenStep['kind'];

/** A step as the run saves it: the step and the model's tool call that asked for it. */
export interface ScreenBatchStep {
  toolUseId: string;
  step: ScreenStep;
}

/** The steps of one model turn, which the browser carries out in order. */
export interface ScreenBatchView {
  /** Changes with every turn, so the browser never carries out the same batch twice. */
  batchId: string;
  steps: ScreenBatchStep[];
}

/** What happened to one step, as the browser reports it. */
export type ScreenStepStatus =
  /** Done. */
  | 'done'
  /** The control or the page was not found, or the step failed. */
  | 'failed'
  /** The person pressed "Don't allow" on a step that changes something. */
  | 'declined'
  /** The safety rule keeps this step with the person (submit, pay, sign, delete, roles). */
  | 'refused'
  /** Not tried, because an earlier step of the batch did not go through. */
  | 'skipped';

export interface ScreenStepResult {
  toolUseId: string;
  status: ScreenStepStatus;
  /** One plain line: what happened. */
  note: string;
  /** A file the step started downloading, by its name. */
  download?: string;
}

/** The browser's report for one batch. `screen` is the page as it stands after the last step. */
export interface ScreenBatchReport {
  batchId: string;
  results: ScreenStepResult[];
  screen: string;
  /** Where the browser is now, for example `/app/admin/compliances/filings?range=this_month`. */
  url: string;
}

/** The longest page read the browser sends back; the loop cuts tool results again at its own limit. */
export const SCREEN_TEXT_MAX = 10_000;

/** The most steps one turn may ask for; the rest get an error so the model reads the screen between batches. */
export const SCREEN_BATCH_MAX = 8;

/** Set `ASK_NAVIGATOR=off` to take the screen tools away from the agent (the agent then works as before). */
export function navigatorEnabled(env: Record<string, string | undefined>): boolean {
  const value = (env.ASK_NAVIGATOR ?? '').trim().toLowerCase();
  return !['off', '0', 'false', 'no'].includes(value);
}
