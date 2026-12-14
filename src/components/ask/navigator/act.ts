'use client';

import { typingAllowed } from '@/lib/navigator/safety';
import { controlName, controlRole, findControl } from './snapshot';

/**
 * Carries out one screen step the way a person would (docs/context/notes/ask-navigator.md): a click
 * is the full pointer sequence (a Radix menu opens on pointerdown, not on click), typing goes
 * through the input's own setter so React sees it, and a step waits for the page to settle.
 *
 * Nothing here decides what may be pressed: the player checks every control with the safety rule
 * first. These helpers only refuse what a person's browser must never do for them: a link to
 * another site, a file picker, a password box.
 */

export const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** The centre of an element on screen, for the cursor. */
export function centreOf(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}

/** Scrolls the control into view when it is off screen. */
export function bringIntoView(el: Element): void {
  const r = el.getBoundingClientRect();
  const inView = r.top >= 0 && r.bottom <= (window.innerHeight || 0) && r.left >= 0 && r.right <= (window.innerWidth || 0);
  if (!inView && typeof (el as HTMLElement).scrollIntoView === 'function') (el as HTMLElement).scrollIntoView({ block: 'center', inline: 'nearest' });
}

/** Waits until the page stops changing for `quietMs`, or `maxMs` passes. */
export async function waitForSettle(quietMs = 400, maxMs = 6_000): Promise<void> {
  if (typeof MutationObserver === 'undefined') return sleep(quietMs);
  await new Promise<void>((resolve) => {
    let last = Date.now();
    const started = last;
    const observer = new MutationObserver(() => {
      last = Date.now();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const tick = () => {
      const now = Date.now();
      if (now - last >= quietMs || now - started >= maxMs) {
        observer.disconnect();
        resolve();
      } else window.setTimeout(tick, 100);
    };
    window.setTimeout(tick, Math.min(quietMs, 150));
  });
}

/** Why a control may not be touched at all, or null. */
export function blockedReason(el: Element): string | null {
  if (el instanceof HTMLInputElement && el.type === 'file') return 'It opens a file picker; choosing a file stays with you.';
  if (el instanceof HTMLInputElement && el.type === 'password') return 'It is a password box; you type passwords yourself.';
  const anchor = el.closest('a[href]') as HTMLAnchorElement | null;
  if (anchor) {
    const href = anchor.getAttribute('href') ?? '';
    if (/^\s*javascript:/i.test(href)) return 'It runs a script link.';
    try {
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return 'It goes to another site; open it yourself if you want it.';
    } catch {
      return 'Its link cannot be read.';
    }
  }
  return null;
}

/** A click as a person makes it: pointer and mouse down and up, then click. */
export function humanClick(el: HTMLElement): void {
  const { x, y } = centreOf(el);
  const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0 };
  const PointerCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  el.dispatchEvent(new PointerCtor('pointerover', base));
  el.dispatchEvent(new PointerCtor('pointerdown', { ...base, buttons: 1, pointerType: 'mouse', isPrimary: true } as PointerEventInit));
  el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));
  if (typeof el.focus === 'function') el.focus({ preventScroll: true });
  el.dispatchEvent(new PointerCtor('pointerup', { ...base, pointerType: 'mouse', isPrimary: true } as PointerEventInit));
  el.dispatchEvent(new MouseEvent('mouseup', base));
  // A Radix trigger already opened on pointerdown; its click would close it again, so it gets none.
  const radixTrigger = el.hasAttribute('aria-haspopup') && el.getAttribute('data-state') === 'open';
  if (!radixTrigger) el.click();
}

/** Sets a text box's value through the native setter, so React's onChange sees it, a few characters at a time. */
export async function typeText(el: HTMLInputElement | HTMLTextAreaElement | HTMLElement, text: string, delayMs = 20): Promise<void> {
  if (typeof el.focus === 'function') el.focus({ preventScroll: true });
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    const chunk = Math.max(1, Math.ceil(text.length / 30));
    for (let end = 0; end <= text.length; end += chunk) {
      const value = text.slice(0, Math.min(end, text.length));
      if (setter) setter.call(el, value);
      else el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (end < text.length && delayMs > 0) await sleep(delayMs);
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if (el.isContentEditable) {
    el.textContent = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
  }
}

/** Sets a native select by an option's text or value. Returns the option's text, or null when none fits. */
export function selectNative(el: HTMLSelectElement, option: string): string | null {
  const wanted = option.trim().toLowerCase();
  const match =
    Array.from(el.options).find((o) => o.text.trim().toLowerCase() === wanted || o.value.toLowerCase() === wanted) ??
    Array.from(el.options).find((o) => o.text.trim().toLowerCase().includes(wanted));
  if (!match) return null;
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  if (setter) setter.call(el, match.value);
  else el.value = match.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return match.text.trim();
}

/**
 * Watches for files the page starts downloading while a step runs. The app saves a file by clicking
 * an `<a download>` (`saveExportFile`), so one listener in the capture phase sees every one.
 */
export function watchDownloads(): { names: () => string[]; stop: () => void } {
  const names: string[] = [];
  const onClick = (event: Event) => {
    const a = (event.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (a) names.push(a.getAttribute('download') || 'a file');
  };
  window.addEventListener('click', onClick, true);
  return { names: () => [...names], stop: () => window.removeEventListener('click', onClick, true) };
}

/** Finds a text box by id or name and checks it may be typed into. */
export function findTextBox(ref: string | undefined, label: string): { el: HTMLElement | null; refused?: string } {
  const el = findControl(ref, label);
  if (!el) return { el: null };
  const field = el as HTMLInputElement;
  if (!typingAllowed({ label: controlName(el), type: field.type ?? null, name: field.name ?? null, autocomplete: field.autocomplete ?? null })) {
    return { el, refused: 'It holds a password, a code or an ID number, which you type yourself.' };
  }
  const role = controlRole(el);
  if (!['textbox', 'searchbox', 'combobox'].includes(role) && !el.isContentEditable) return { el, refused: `"${controlName(el)}" is not a text box.` };
  return { el };
}
