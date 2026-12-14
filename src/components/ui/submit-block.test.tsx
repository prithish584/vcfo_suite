import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { fillHref, firstBlocker } from '@/lib/submit-block';
import { SubmitBlockNote } from './submit-block';

describe('firstBlocker', () => {
  it('returns the first reason whose condition holds', () => {
    const b = firstBlocker([
      { when: false, reason: 'Pick a client' },
      { when: '', reason: 'Never shown' },
      { when: true, reason: 'Add a title' },
      { when: true, reason: 'Pick a person' },
    ]);
    expect(b?.reason).toBe('Add a title');
  });

  it('returns null when nothing stops the submit', () => {
    expect(firstBlocker([{ when: 0, reason: 'x' }])).toBeNull();
  });
});

describe('fillHref', () => {
  it('adds the field to the path as a #fill hash', () => {
    expect(fillHref('/app/admin/settings', 'agent key')).toBe('/app/admin/settings#fill=agent%20key');
  });
});

describe('SubmitBlockNote', () => {
  it('renders nothing when there is no blocker', () => {
    const { container } = render(<SubmitBlockNote blocker={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the reason as a plain amber line when it has no place to go', () => {
    render(<SubmitBlockNote blocker={{ when: true, reason: 'Wait for the upload' }} />);
    const line = screen.getByRole('status');
    expect(line).toHaveTextContent('Wait for the upload');
    expect(line).toHaveClass('text-warning-text');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('moves to the field on this page and focuses it', () => {
    render(
      <>
        <input id="assign-title" aria-label="Title" />
        <SubmitBlockNote blocker={{ when: true, reason: 'Add a title', to: 'assign-title' }} />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add a title' }));
    expect(screen.getByLabelText('Title')).toHaveFocus();
  });

  it('focuses the first field inside a wrapper id', () => {
    render(
      <>
        <div id="client-pick">
          <span>Client</span>
          <select aria-label="Client">
            <option>A</option>
          </select>
        </div>
        <SubmitBlockNote blocker={{ when: true, reason: 'Pick a client', to: 'client-pick' }} />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pick a client' }));
    expect(screen.getByLabelText('Client')).toHaveFocus();
  });

  it('runs a custom move', () => {
    const go = vi.fn();
    render(<SubmitBlockNote blocker={{ when: true, reason: 'Finish the Team tab', to: go }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish the Team tab' }));
    expect(go).toHaveBeenCalledOnce();
  });

  it('links to another page when the field lives there', () => {
    render(<SubmitBlockNote blocker={{ when: true, reason: 'Connect Outlook', to: '/app/admin/settings#fill=outlook' }} />);
    expect(screen.getByRole('link', { name: 'Connect Outlook' })).toHaveAttribute('href', '/app/admin/settings#fill=outlook');
  });

  it('loads a sign-in path in full, as a plain link', () => {
    render(<SubmitBlockNote blocker={{ when: true, reason: 'Connect Outlook first', to: '/api/outlook/connect?return=/x' }} />);
    const link = screen.getByRole('link', { name: 'Connect Outlook first' });
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', '/api/outlook/connect?return=/x');
  });
});
