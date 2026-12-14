import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { AgendaItem } from '@/lib/board-meetings/model';

const item = (id: string, topic: string, scenario: string) => ({
  id,
  topic,
  scenario,
  wording: `${scenario} wording`,
  law: '',
  applicability: 'First Board Meeting',
  action: 'Approve',
  notes: '',
  active: true,
});

const ITEMS = [
  item('BM-001', 'Opening and Procedural Matters', 'Chairperson'),
  item('BM-002', 'Opening and Procedural Matters', 'Leave of absence'),
  item('BM-003', 'Opening and Procedural Matters', 'Quorum'),
  item('BM-011', 'Opening and Procedural Matters', 'Vote of thanks'),
  item('BM-012', 'First Board Meeting and Incorporation', 'Note the certificate of incorporation'),
  item('BM-050', 'Finance, Accounts, Audit and Banking', 'Open a second bank account'),
];

vi.mock('@/hooks/use-board-meetings', () => ({
  useAgendaLibrary: () => ({ data: { items: ITEMS, topics: [] }, isPending: false }),
  useSaveTemplate: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const { AgendaPickerDialog } = await import('./AgendaPickerDialog');

const fixedAgenda: AgendaItem[] = [
  { key: 'fx-BM-001', libraryId: 'BM-001', text: 'Chairperson', subs: [], fixed: 'top' },
  { key: 'fx-BM-012', libraryId: 'BM-012', text: 'Note the certificate', subs: [] },
];

function setup(agenda = fixedAgenda) {
  const onApply = vi.fn();
  const view = render(<AgendaPickerDialog open onOpenChange={vi.fn()} meetingType="first" agenda={agenda} engagementId="e1" onApply={onApply} />);
  return { onApply, view };
}

const agendaList = () => screen.getByRole('list', { name: "This meeting's agenda" });

describe('AgendaPickerDialog', () => {
  it('offers every library item once the suggested items are all added', () => {
    setup();
    expect(screen.getByText('All suggested items added')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all items' }));
    expect(screen.getByText('Open a second bank account')).toBeInTheDocument();
  });

  it('adds a library item and an own item, and hands both back', () => {
    const { onApply } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Show all items' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add BM-050' }));
    fireEvent.change(screen.getByLabelText('Add your own item'), { target: { value: 'Approve the office lease' } });
    fireEvent.keyDown(screen.getByLabelText('Add your own item'), { key: 'Enter' });
    expect(within(agendaList()).getByText('Approve the office lease')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use this agenda' }));
    const applied = onApply.mock.calls[0]![0] as AgendaItem[];
    expect(applied.map((a) => a.libraryId)).toEqual(['BM-001', 'BM-012', 'BM-050', null]);
  });

  it('keeps the added items when the meeting behind the pop-up refreshes', () => {
    const { view } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Show all items' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add BM-050' }));
    // The meeting query refetches: same agenda, new array.
    view.rerender(<AgendaPickerDialog open onOpenChange={vi.fn()} meetingType="first" agenda={[...fixedAgenda]} engagementId="e1" onApply={vi.fn()} />);
    expect(within(agendaList()).getByText('Open a second bank account wording')).toBeInTheDocument();
  });
});
