'use client';

import { SCREEN_TEXT_MAX } from '@/lib/navigator/types';

/**
 * Reads the page as a plain outline for the agent (docs/context/notes/ask-navigator.md): headings,
 * short texts, tables (head plus the first rows) and every control with its name, role, value and an
 * id. The id is written on the element as `data-nav-ref="n12"`, so a later click finds it again.
 *
 * Skipped: the Ask panel itself, anything marked `data-navigator-ignore`, hidden elements, and the
 * values of password and file inputs. Cut at SCREEN_TEXT_MAX characters.
 */

export const NAV_REF_ATTR = 'data-nav-ref';

const SKIP_SELECTOR = '#ask-panel, [data-navigator-ignore], script, style, noscript, template, svg, [aria-hidden="true"]:not([data-aria-hidden])';
const CONTROL_SELECTOR =
  'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="checkbox"], [role="switch"], [role="radio"], [role="combobox"], [role="treeitem"], [contenteditable="true"]';
const TABLE_ROWS = 15;
const TEXT_MAX = 160;

/** True when the element takes no space or is hidden by style. Kept loose so jsdom (no layout) reads everything. */
export function isHidden(el: Element): boolean {
  if (el.closest(SKIP_SELECTOR)) return true;
  if ((el as HTMLElement).hidden || el.closest('[hidden], [inert]')) return true;
  const style = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(el) : null;
  if (style && (style.display === 'none' || style.visibility === 'hidden')) return true;
  return false;
}

function clean(text: string | null | undefined, max = TEXT_MAX): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** The element's accessible name, near enough: aria-label, labelled-by, its label, its text, a title or a placeholder. */
export function controlName(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return clean(aria);
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const text = by
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    if (clean(text)) return clean(text);
  }
  const id = el.getAttribute('id');
  if (id && (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) {
    const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (label && clean(label.textContent)) return clean(label.textContent);
  }
  const wrap = el.closest('label');
  if (wrap && clean(wrap.textContent)) return clean(wrap.textContent);
  const text = clean(el.textContent);
  if (text) return text;
  return clean(el.getAttribute('title') ?? el.getAttribute('placeholder') ?? el.getAttribute('name') ?? '');
}

/** The role the agent reads: the explicit role, else one from the tag. */
export function controlRole(el: Element): string {
  const role = el.getAttribute('role');
  if (role) return role;
  const tag = el.tagName.toLowerCase();
  if (tag === 'a') return 'link';
  if (tag === 'select') return 'combobox';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'summary') return 'button';
  if (tag === 'input') {
    const type = (el as HTMLInputElement).type;
    if (type === 'checkbox' || type === 'radio') return type;
    if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
    return type === 'search' ? 'searchbox' : 'textbox';
  }
  if ((el as HTMLElement).isContentEditable) return 'textbox';
  return tag;
}

function controlValue(el: Element): string {
  if (el instanceof HTMLInputElement) {
    if (el.type === 'password' || el.type === 'file' || el.type === 'hidden') return '';
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? 'checked' : 'not checked';
    return el.value ? `"${clean(el.value, 80)}"` : '';
  }
  if (el instanceof HTMLTextAreaElement) return el.value ? `"${clean(el.value, 80)}"` : '';
  if (el instanceof HTMLSelectElement) return `"${clean(el.selectedOptions[0]?.textContent ?? el.value, 80)}"`;
  const state = ['aria-selected', 'aria-checked', 'aria-expanded', 'aria-pressed']
    .map((a) => (el.getAttribute(a) === 'true' ? a.replace('aria-', '') : ''))
    .filter(Boolean);
  return state.join(', ');
}

/** Gives every control an id and returns the outline. Ids restart from n1 on every read. */
export function readScreen(root: ParentNode = document.body): string {
  document.querySelectorAll(`[${NAV_REF_ATTR}]`).forEach((el) => el.removeAttribute(NAV_REF_ATTR));
  let next = 1;
  const lines: string[] = [];
  let size = 0;
  const push = (line: string) => {
    if (size > SCREEN_TEXT_MAX) return;
    lines.push(line);
    size += line.length + 1;
  };
  const refOf = (el: Element): string => {
    const existing = el.getAttribute(NAV_REF_ATTR);
    if (existing) return existing;
    const ref = `n${next++}`;
    el.setAttribute(NAV_REF_ATTR, ref);
    return ref;
  };
  const controlLine = (el: Element): string | null => {
    const name = controlName(el);
    const role = controlRole(el);
    const value = controlValue(el);
    if (!name && !value) return null;
    const disabled = (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true' ? ' (disabled)' : '';
    return `[${refOf(el)}] ${role} "${name}"${value ? ` ${value}` : ''}${disabled}`;
  };

  const title = document.title ? clean(document.title) : '';
  if (title) push(`Page: ${title}`);

  // Open dialogs and menus first: they sit over the page and are what the person sees now.
  const overlays = Array.from(root.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')).filter((el) => !isHidden(el));
  for (const overlay of overlays) {
    push(`Open ${overlay.getAttribute('role')}: ${clean(overlay.getAttribute('aria-label') ?? '', 80)}`);
    overlay.querySelectorAll(CONTROL_SELECTOR).forEach((el) => {
      if (isHidden(el)) return;
      const line = controlLine(el);
      if (line) push(`  ${line}`);
    });
  }

  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      const el = node as Element;
      if (el.matches(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
      if (overlays.some((o) => o.contains(el))) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (size > SCREEN_TEXT_MAX) break;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (/^h[1-4]$/.test(tag)) {
      if (!isHidden(el) && clean(el.textContent)) push(`${'#'.repeat(Number(tag[1]))} ${clean(el.textContent)}`);
      continue;
    }
    if (tag === 'table') {
      if (isHidden(el)) continue;
      const table = el as HTMLTableElement;
      const head = Array.from(table.querySelectorAll('thead th')).map((th) => clean(th.textContent, 40));
      const rows = Array.from(table.querySelectorAll('tbody tr'));
      push(`Table (${rows.length} rows)${head.length ? `: ${head.join(' | ')}` : ''}`);
      for (const row of rows.slice(0, TABLE_ROWS)) {
        const cells = Array.from(row.children).map((cell) => {
          const controls = Array.from(cell.querySelectorAll(CONTROL_SELECTOR)).filter((c) => !isHidden(c));
          const text = clean(cell.textContent, 60);
          const refs = controls.map((c) => `[${refOf(c)}]`).join('');
          return refs ? `${text} ${refs}` : text;
        });
        push(`  | ${cells.join(' | ')}`);
      }
      if (rows.length > TABLE_ROWS) push(`  … ${rows.length - TABLE_ROWS} more rows`);
      continue;
    }
    if (el.closest('table')) continue;
    if (el.matches(CONTROL_SELECTOR)) {
      if (isHidden(el)) continue;
      const line = controlLine(el);
      if (line) push(line);
      continue;
    }
    if (el.closest(CONTROL_SELECTOR)) continue;
    // Short texts: a paragraph, a label, a status line. Text only from the element's own text nodes.
    if (/^(p|li|dt|dd|span|div|label|strong|em|small)$/.test(tag)) {
      const own = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join(' ');
      const text = clean(own);
      if (text.length >= 2 && !isHidden(el)) push(text);
    }
  }
  const out = lines.join('\n');
  return out.length > SCREEN_TEXT_MAX ? `${out.slice(0, SCREEN_TEXT_MAX)}… (cut)` : out;
}

/** Finds a control by its id from the last read, else by its name (an exact match first, then one that starts with it). */
export function findControl(ref: string | undefined, label: string): HTMLElement | null {
  if (ref) {
    const byRef = document.querySelector<HTMLElement>(`[${NAV_REF_ATTR}="${CSS.escape(ref)}"]`);
    if (byRef && !isHidden(byRef)) {
      // An id from an older read may now sit on another control; the name must still fit.
      const name = controlName(byRef).toLowerCase();
      if (!label || name === label.toLowerCase() || name.includes(label.toLowerCase())) return byRef;
    }
  }
  const wanted = label.trim().toLowerCase();
  if (!wanted) return null;
  const all = Array.from(document.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)).filter((el) => !isHidden(el));
  // Open menus and dialogs first, since they cover the page.
  const inOverlay = (el: Element) => Boolean(el.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'));
  const ordered = [...all.filter(inOverlay), ...all.filter((el) => !inOverlay(el))];
  return (
    ordered.find((el) => controlName(el).toLowerCase() === wanted) ??
    ordered.find((el) => controlName(el).toLowerCase().startsWith(wanted)) ??
    ordered.find((el) => controlName(el).toLowerCase().includes(wanted)) ??
    null
  );
}
