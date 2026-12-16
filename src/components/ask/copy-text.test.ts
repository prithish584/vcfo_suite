// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { elementText, selectionThreadText, threadText } from './copy-text';

function dom(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}

describe('copy-text', () => {
  it('copies the whole chat in order with who said it, leaving buttons and icons out', () => {
    const root = dom(`
      <div data-ask-thread>
        <div data-copy-role="You"><button>Copy message</button><p>create a project for acumatica</p><span aria-hidden="true">KT</span></div>
        <div data-copy-role="VCFO"><svg></svg><article><p>Question: does the parent invest?</p><button>Run</button>
          <table><tr><th>Field</th><th>Value</th></tr><tr><td>Client email</td><td>a@b.in</td></tr></table></article></div>
        <p data-copy-role="Error">Ask VCFO is unavailable right now.</p>
      </div>`);
    expect(threadText(root)).toBe(
      [
        'You: create a project for acumatica',
        'VCFO: Question: does the parent invest?\nField | Value\nClient email | a@b.in',
        'Error: Ask VCFO is unavailable right now.',
      ].join('\n\n'),
    );
  });

  it('reads one answer as lines', () => {
    expect(elementText(dom('<article><p>Line one</p><ol><li>first</li><li>second</li></ol></article>'))).toBe('Line one\nfirst\nsecond');
  });

  it("copies a drag across messages with the person's own messages, in order", () => {
    const root = dom(`
      <div data-copy-role="You"><button>Copy message</button><p id="q">Fetch the GST papers</p><span aria-hidden="true">N</span></div>
      <div data-copy-role="VCFO"><article><p>Reading the SharePoint folder.</p><button>Copy answer</button></article></div>
      <div data-copy-role="You"><p id="q2">Thanks, next step?</p></div>`);
    document.body.appendChild(root);
    const range = document.createRange();
    range.setStart(root.querySelector('#q')!.firstChild!, 0);
    range.setEnd(root.querySelector('#q2')!.firstChild!, 7);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    expect(selectionThreadText(root, sel)).toBe(['You: Fetch the GST papers', 'VCFO: Reading the SharePoint folder.', 'You: Thanks,'].join('\n\n'));
    root.remove();
  });

  it('leaves a selection inside one message, or outside the chat, to the browser', () => {
    const root = dom('<div data-copy-role="You"><p id="q">Fetch the GST papers</p></div><div data-copy-role="VCFO"><p>Done.</p></div>');
    const outside = document.createElement('p');
    outside.textContent = 'page text';
    document.body.append(root, outside);
    const sel = document.getSelection()!;
    const inOne = document.createRange();
    inOne.selectNodeContents(root.querySelector('#q')!);
    sel.removeAllRanges();
    sel.addRange(inOne);
    expect(selectionThreadText(root, sel)).toBeNull();
    const elsewhere = document.createRange();
    elsewhere.selectNodeContents(outside);
    sel.removeAllRanges();
    sel.addRange(elsewhere);
    expect(selectionThreadText(root, sel)).toBeNull();
    root.remove();
    outside.remove();
  });
});
