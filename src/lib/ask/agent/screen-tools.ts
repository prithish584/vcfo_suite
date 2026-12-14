import type { AuthContext } from '@/auth/guards';
import { pagesText, resolvePagePath } from '@/lib/navigator/pages';
import { classifyControl, neverReason, typingAllowed } from '@/lib/navigator/safety';
import { navigatorEnabled, type ScreenStep } from '@/lib/navigator/types';
import type { AgentTool, AgentToolOutput } from './types';

/**
 * The in-app navigator's tools (docs/context/notes/ask-navigator.md): Ask VCFO works the app on the
 * person's own screen, as a person would, with a visible cursor. Each call is one step; the loop
 * saves a turn's steps as a batch, the person's browser carries them out, and each step's result
 * (the last with the page as it now stands) comes back as the result of its call.
 *
 * A step is checked twice: here, before it is sent, and in the browser on the real control. A click
 * that submits, files, pays, signs, deletes or changes roles is never sent. A click that saves or
 * sends something shows the person Allow / Don't allow first. Typing never saves.
 *
 * Staff only, as every agent tool is. `ASK_NAVIGATOR=off` takes these tools away.
 * These tools are separate from the MCP connector (`/api/mcp`); the two share nothing.
 */

const MAX_TEXT = 500;
const MAX_LABEL = 200;

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function ref(value: unknown): string | undefined {
  const r = str(value, 20);
  return /^n\d{1,5}$/.test(r) ? r : undefined;
}

const step = (screen: ScreenStep): AgentToolOutput => ({ content: '', screen });
const refuse = (content: string): AgentToolOutput => ({ content, isError: true });

const REF_PROP = { type: 'string', description: 'The control id from the last screen read, such as n12. Give it when you have it.' } as const;
const LABEL_PROP = { type: 'string', description: 'The control name as the screen shows it, such as "Export" or "Excel report".' } as const;
const WHY_PROP = { type: 'string', description: 'A few words the person sees beside the cursor, such as "Opening this month’s filings".' } as const;

export function screenTools(ctx: AuthContext, env: Record<string, string | undefined> = process.env): AgentTool[] {
  if (ctx.role === 'client' || !navigatorEnabled(env)) return [];
  const role = ctx.role;
  return [
    {
      kind: 'read',
      source: 'screen_pages',
      definition: {
        name: 'screen_pages',
        description: 'The pages of this app the person may open, by short address, with what each is for and its address options. Read it before screen_open when you do not know the address.',
        input_schema: { type: 'object', properties: {} },
      },
      run: async () => ({ content: pagesText(role) }),
    },
    {
      kind: 'screen',
      source: 'screen_open',
      definition: {
        name: 'screen_open',
        description:
          'Opens a page of this app on the person’s screen, by its short address, with options where the page takes them (for example /app/compliances/filings?range=this_month). Only /app addresses.',
        input_schema: { type: 'object', properties: { path: { type: 'string' }, why: WHY_PROP }, required: ['path'] },
      },
      run: async (input) => {
        const resolved = resolvePagePath(str(input.path, 400), role);
        if (resolved.ok === false) return refuse(`Not done: ${resolved.reason}`);
        return step({ kind: 'open', path: resolved.href, why: str(input.why, 120) });
      },
    },
    {
      kind: 'screen',
      source: 'screen_read',
      definition: {
        name: 'screen_read',
        description: 'Reads the page on the person’s screen: headings, tables, text, and every button, link, box and menu with its id (n1, n2…). Read before you click on a page you have not read.',
        input_schema: { type: 'object', properties: { why: WHY_PROP } },
      },
      run: async (input) => step({ kind: 'read', why: str(input.why, 120) }),
    },
    {
      kind: 'screen',
      source: 'screen_click',
      definition: {
        name: 'screen_click',
        description:
          'Clicks a button, link, tab or menu item on the person’s screen. Opening, filtering, searching, exporting and downloading run at once. Saving, sending or approving asks the person first. Submitting to a government portal, filing, paying, signing, deleting and changing roles are never done: those stay with the person.',
        input_schema: { type: 'object', properties: { ref: REF_PROP, label: LABEL_PROP, why: WHY_PROP }, required: ['label'] },
      },
      run: async (input) => {
        const label = str(input.label, MAX_LABEL);
        if (!label) return refuse('Not done: give the control name as the screen shows it.');
        if (classifyControl(label) === 'never') return refuse(`Not done: ${neverReason(label)} Tell the person where it is so they can do it.`);
        const r = ref(input.ref);
        return step({ kind: 'click', label, ...(r ? { ref: r } : {}), why: str(input.why, 120) });
      },
    },
    {
      kind: 'screen',
      source: 'screen_type',
      definition: {
        name: 'screen_type',
        description: 'Types into a text box on the person’s screen (a search box, a filter, a form field). Typing never saves; a Save click is its own step. Never types a password, a one-time code or an ID number.',
        input_schema: { type: 'object', properties: { ref: REF_PROP, label: LABEL_PROP, text: { type: 'string' }, why: WHY_PROP }, required: ['label', 'text'] },
      },
      run: async (input) => {
        const label = str(input.label, MAX_LABEL);
        const text = typeof input.text === 'string' ? input.text.slice(0, MAX_TEXT) : '';
        if (!label) return refuse('Not done: give the box name as the screen shows it.');
        if (!typingAllowed({ label })) return refuse(`Not done: "${label}" holds a secret or an ID number, which the person types themselves.`);
        const r = ref(input.ref);
        return step({ kind: 'type', label, text, ...(r ? { ref: r } : {}), why: str(input.why, 120) });
      },
    },
    {
      kind: 'screen',
      source: 'screen_select',
      definition: {
        name: 'screen_select',
        description: 'Picks an option in a list or drop-down on the person’s screen, such as a date range or a status filter.',
        input_schema: { type: 'object', properties: { ref: REF_PROP, label: LABEL_PROP, option: { type: 'string' }, why: WHY_PROP }, required: ['label', 'option'] },
      },
      run: async (input) => {
        const label = str(input.label, MAX_LABEL);
        const option = str(input.option, MAX_LABEL);
        if (!label || !option) return refuse('Not done: give the list name and the option.');
        if (classifyControl(option) === 'never') return refuse(`Not done: ${neverReason(option)}`);
        const r = ref(input.ref);
        return step({ kind: 'select', label, option, ...(r ? { ref: r } : {}), why: str(input.why, 120) });
      },
    },
  ];
}
