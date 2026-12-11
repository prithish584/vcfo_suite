/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createPersonRow } from './person-row';
import type { FirmPeopleState } from './use-firm-people';
import type { StaffRow } from './types';

const manager: StaffRow = { id: 'm1', name: 'Satish Kumar', email: 's@x.in', role: 'manager' };

function setup(over: Partial<Record<string, unknown>> = {}) {
  const openAssign = vi.fn();
  const setReportsToTarget = vi.fn();
  const ctx = {
    user: { id: 'admin-1' },
    staffBase: '/app/admin',
    deletingId: null,
    onDelete: vi.fn(),
    setResetTarget: vi.fn(),
    openChangeEmail: vi.fn(),
    projectsForPerson: () => [
      { id: 'e1', slug: 'acme', company: 'Acme Private Limited', stuck: false },
      { id: 'e2', slug: 'birch', company: 'Birch LLP', stuck: false },
    ],
    openAssign,
    isAdmin: true,
    admins: [{ id: 'a1', name: 'Krishna Rao' }],
    reportingQuery: { isPending: false },
    reportingSaving: null,
    adminIdOfManager: () => 'a1',
    setReportsToTarget,
    ...over,
  } as unknown as FirmPeopleState;
  const PersonRow = createPersonRow(ctx);
  render(<PersonRow person={manager} canManage canAssign />);
  return { openAssign, setReportsToTarget };
}

describe('PersonRow (P16, P25)', () => {
  it('keeps the Reports to picker and the Assign project button out of the row', () => {
    setup();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Assign project' })).toBeNull();
    expect(screen.getByText(/› Krishna/)).toBeInTheDocument();
  });

  it('puts Reports to and Assign project in the row menu', () => {
    const { openAssign, setReportsToTarget } = setup();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Satish Kumar' }), { key: 'Enter' });
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Reports to/ }));
    expect(setReportsToTarget).toHaveBeenCalledWith(manager);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Satish Kumar' }), { key: 'Enter' });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Assign project/ }));
    expect(openAssign).toHaveBeenCalledWith(manager);
  });

  it('shows project chips with the short name, the full name on hover and the client identity colour', () => {
    setup();
    const chip = screen.getByRole('link', { name: /Acme/ });
    expect(chip).toHaveTextContent('Acme');
    expect(chip).not.toHaveTextContent('Private Limited');
    expect(chip).toHaveAttribute('title', 'Acme Private Limited');
    expect(chip.className).toMatch(/bg-|text-/);
  });
});
