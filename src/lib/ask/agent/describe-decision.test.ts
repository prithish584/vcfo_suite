import { describe, expect, it } from 'vitest';
import { describeDecision } from './run';

describe('describeDecision', () => {
  it('gives the agent the reason each row failed or was held', () => {
    const text = describeDecision({
      changeset: { status: 'partially_applied' },
      rows: [
        { status: 'applied', label: 'Project' },
        { status: 'failed', label: 'Client email', error: 'That email already has an account. Change the email on the card.' },
        { status: 'held', label: 'Project lead', heldReason: 'No single project lead matches "x@y.in".' },
      ],
    });
    expect(text).toContain('Failed: 1');
    expect(text).toContain('Client email failed: That email already has an account.');
    expect(text).toContain('Project lead held: No single project lead matches');
  });

  it('keeps the plain counts when nothing failed', () => {
    const text = describeDecision({ changeset: { status: 'applied' }, rows: [{ status: 'applied' }] });
    expect(text).toBe('The person decided the card (applied). Applied: 1. Held: 0. Failed: 0. Not accepted yet: 0.');
  });
});
