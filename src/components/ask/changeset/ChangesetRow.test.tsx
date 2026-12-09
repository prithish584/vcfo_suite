import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChangesetRowView } from '@/lib/ask/changeset/view-types';
import { ChangesetRow } from './ChangesetRow';

const base: ChangesetRowView = {
  id: 'r1',
  stepId: 'pre-1',
  stepTitle: 'Client Details',
  label: 'Business description',
  displayOld: '',
  displayNew: 'The subsidiary will build a cloud platform.',
  sensitive: false,
  source: 'Quarry Board Resolution.docx, page 1',
  checks: [{ rule: 'documents_differ', ok: false, message: 'Quarry MOA.pdf says To develop software platforms.', choice: 'To develop software platforms.' }],
  status: 'proposed',
  heldReason: null,
  error: null,
  canDecide: true,
  canAccept: true,
  needsLook: true,
  editable: true,
  inputType: 'text',
  groupKey: 'values',
  groupTitle: 'Checklist values',
  groupKind: 'values',
  sourceFile: null,
};

const props = (row: ChangesetRowView, onSaveEdit = vi.fn()) => ({ row, open: true, pickable: true, accepted: false, editing: false, pending: false, onToggle: vi.fn(), onEdit: vi.fn(), onCancelEdit: vi.fn(), onSaveEdit });

describe('ChangesetRow, two documents differ (PLAN M)', () => {
  it('shows the other document and takes its value with one press', () => {
    const onSaveEdit = vi.fn();
    render(<ChangesetRow {...props(base, onSaveEdit)} />);
    expect(screen.getByText('Quarry MOA.pdf says To develop software platforms.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use this' }));
    expect(onSaveEdit).toHaveBeenCalledWith('To develop software platforms.');
  });

  it('offers no choice on a row that cannot be edited', () => {
    render(<ChangesetRow {...props({ ...base, editable: false })} />);
    expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
  });
});

describe('ChangesetRow, held rows (Remove and Update anyway)', () => {
  const finished = 'Held: "Client Details" is finished (submitted), so a fill does not change it. It has to be reopened first. You can also press Update anyway.';
  const held: ChangesetRowView = {
    ...base,
    checks: [{ rule: 'gate', ok: false, finished: true, message: finished }],
    heldReason: finished,
    status: 'held',
    canAccept: false,
    removable: true,
  };

  it('says why the row is held and offers Remove, which skips it', () => {
    const onRemove = vi.fn();
    render(<ChangesetRow {...props(held)} pickable={false} onRemove={onRemove} />);
    expect(screen.getByText(finished)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Business description' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Update anyway' })).toBeNull();
  });

  it('offers Update anyway only when the server allows it (an admin or a manager)', () => {
    const onUpdateFinished = vi.fn();
    render(<ChangesetRow {...props({ ...held, canUpdateFinished: true })} pickable={false} onUpdateFinished={onUpdateFinished} />);
    fireEvent.click(screen.getByRole('button', { name: 'Update anyway' }));
    expect(onUpdateFinished).toHaveBeenCalledTimes(1);
  });

  it('offers no Remove on a decided row', () => {
    render(<ChangesetRow {...props({ ...held, status: 'applied', removable: false })} onRemove={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });
});
