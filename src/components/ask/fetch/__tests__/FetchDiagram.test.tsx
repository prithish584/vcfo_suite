import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FetchDiagram, linkPath, sourceNodes } from '../FetchDiagram';
import type { FetchTrail } from '@/lib/ask/fetch-trail';

const trail: FetchTrail = {
  done: true,
  steps: [
    { source: 'sharepoint', action: 'searched', what: '3 files', place: 'WebPT', status: 'done', note: null },
    { source: 'sharepoint', action: 'read', what: '1 file', place: 'WebPT', status: 'done', note: null },
    { source: 'outlook', action: 'searched', what: null, place: 'Your mailbox', status: 'failed', note: 'Not connected' },
  ],
};

describe('sourceNodes', () => {
  it('makes one node per source with a short summary', () => {
    const nodes = sourceNodes(trail);
    expect(nodes.map((n) => n.source)).toEqual(['sharepoint', 'outlook']);
    expect(nodes[0]).toMatchObject({ state: 'done', summary: 'Searched 3 files · Read 1 file', place: 'WebPT' });
    expect(nodes[1]).toMatchObject({ state: 'failed', summary: 'Not connected' });
  });

  it('marks a source being read as reading', () => {
    const nodes = sourceNodes({ steps: [{ source: 'zoho', action: 'listed', status: 'reading' }] });
    expect(nodes[0].state).toBe('reading');
  });
});

describe('linkPath', () => {
  it('draws from the row to the hub', () => {
    expect(linkPath(23, 49, 64)).toBe('M 4 23 C 32 23, 32 49, 62 49');
  });
});

describe('FetchDiagram', () => {
  it('shows each source with its logo and a line into Ask VCFO', () => {
    const { container } = render(<FetchDiagram trail={trail} settled />);
    expect(screen.getByText('Where the answer came from')).toBeTruthy();
    expect(screen.getByText('2 sources')).toBeTruthy();
    expect(container.querySelector('[data-source="sharepoint"] [data-logo="sharepoint"]')).toBeTruthy();
    expect(container.querySelector('[data-source="outlook"] [data-logo="outlook"]')).toBeTruthy();
    expect(container.querySelectorAll('[data-link]')).toHaveLength(2);
    expect(container.querySelector('[data-logo="app"]')).toBeTruthy();
    expect(screen.getByTestId('ask-fetch-diagram-text').textContent).toContain('SharePoint (3 files, WebPT)');
  });

  it('animates only while a source is being read', () => {
    const { container, rerender } = render(<FetchDiagram trail={{ steps: [{ source: 'zoho', action: 'listed', status: 'reading' }] }} />);
    expect(screen.getByTestId('ask-fetch-diagram').getAttribute('data-live')).toBe('true');
    expect(container.querySelector('.fdg-flow')).toBeTruthy();
    rerender(<FetchDiagram trail={trail} settled />);
    expect(container.querySelector('.fdg-flow')).toBeNull();
  });

  it('folds once settled', () => {
    const { container } = render(<FetchDiagram trail={trail} settled />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(container.querySelector('[data-source]')).toBeNull();
  });

  it('shows nothing for an empty trail', () => {
    const { container } = render(<FetchDiagram trail={{ steps: [] }} />);
    expect(container.firstChild).toBeNull();
  });
});
