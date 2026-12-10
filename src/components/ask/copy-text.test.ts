// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { elementText, threadText } from './copy-text';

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
});
