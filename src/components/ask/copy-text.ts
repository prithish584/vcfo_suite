/**
 * Copy for Ask VCFO: one answer, or the whole chat as plain text. The text is read from what is on
 * screen, so cards, plans and tables copy as they are shown. Buttons, icons and hidden helpers are
 * left out. Each message element carries `data-copy-role` ("You", "VCFO" or "Error").
 */

const SKIP_TAGS = new Set(['BUTTON', 'SVG', 'svg', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT']);
const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'ARTICLE', 'SECTION', 'OL', 'UL', 'TABLE', 'THEAD', 'TBODY', 'DL', 'DT', 'DD']);

function skip(el: Element): boolean {
  return SKIP_TAGS.has(el.tagName) || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('data-copy-skip') || el.classList.contains('sr-only');
}

function squash(text: string): string {
  return text.replace(/[ \t\u00a0]+/g, ' ').trim();
}

/** The readable text of an element: one line per block, table rows as "a | b". */
export function elementText(root: Element): string {
  const lines: string[] = [];
  let current = '';
  const flush = () => {
    const line = squash(current);
    if (line) lines.push(line);
    current = '';
  };
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      current += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (skip(el)) return;
    if (el.tagName === 'TR') {
      flush();
      const cells = Array.from(el.children)
        .filter((c) => !skip(c))
        .map((c) => squash(elementText(c).replace(/\n/g, ' ')))
        .filter(Boolean);
      if (cells.length) lines.push(cells.join(' | '));
      return;
    }
    if (el.tagName === 'BR') {
      flush();
      return;
    }
    const block = BLOCK_TAGS.has(el.tagName);
    if (block) flush();
    el.childNodes.forEach(walk);
    if (block) flush();
  };
  walk(root);
  flush();
  return lines.join('\n');
}

/** The whole chat: each message as "Role: text", in order, with a blank line between messages. */
export function threadText(root: ParentNode): string {
  return Array.from(root.querySelectorAll('[data-copy-role]'))
    .filter((el) => !el.parentElement?.closest('[data-copy-role]'))
    .map((el) => {
      const text = elementText(el);
      return text ? `${el.getAttribute('data-copy-role')}: ${text}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

/**
 * The chat text for a mouse selection (owner report, 13 Dec 2026: drag-selecting the whole chat
 * and copying seemed to leave the person's own messages out). When the selection lies inside
 * `root` and covers two or more messages, it returns them as "Role: text" in order, like Copy
 * chat, but only the selected part. Anything smaller (a word or a line inside one message) returns
 * null, so the browser's own copy is kept.
 */
export function selectionThreadText(root: Element, selection: Selection | null): string | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const box = root.ownerDocument.createElement('div');
  box.appendChild(range.cloneContents());
  const messages = Array.from(box.querySelectorAll('[data-copy-role]')).filter((el) => !el.parentElement?.closest('[data-copy-role]'));
  if (messages.length < 2) return null;
  return threadText(box) || null;
}

/** Writes text to the clipboard; falls back to a hidden textarea where the Clipboard API is refused. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** The chat on screen (the panel's or the full page's), as text. Empty when no chat is open. */
export function copyChatText(): string {
  const roots = Array.from(document.querySelectorAll('[data-ask-thread]'));
  const root = roots[roots.length - 1];
  return root ? threadText(root) : '';
}
