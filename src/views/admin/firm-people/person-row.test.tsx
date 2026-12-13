/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createPersonRow } from './person-row';
import type { FirmPeopleState } from './use-firm-people';
import type { StaffRow } from './types';

const manager: StaffRow = { id: 'm1', name: 'Satish Kumar', email: 's@x.in', role: 'manager' };

function setup(over: Partial<Record<string, unknown>> = {}, person: StaffRow = manager) {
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
    setRoleTarget: vi.fn(),
    ...over,
  } as unknown as FirmPeopleState;
  const PersonRow = createPersonRow(ctx);
  render(<PersonRow person={person} canManage canAssign />);
  return { openAssign, setReportsToTarget, setRoleTarget: ctx.setRoleTarget as ReturnType<typeof vi.fn> };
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

describe('PersonRow Make admin / Remove admin (firm admins and the super admin)', () => {
  const admin: StaffRow = { id: 'a2', name: 'Asha Rao', email: 'a@x.in', role: 'admin' };

  function menuItems(name: string) {
    fireEvent.keyDown(screen.getByRole('button', { name: `Actions for ${name}` }), { key: 'Enter' });
    return within(screen.getByRole('menu')).queryAllByRole('menuitem').map((i) => i.textContent);
  }

  it('offers Make admin for a manager to the super admin, and sets the target', () => {
    const { setRoleTarget } = setup({ isSuperAdmin: true, user: { id: 'owner', role: 'super_admin' } });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Satish Kumar' }), { key: 'Enter' });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Make admin/ }));
    expect(setRoleTarget).toHaveBeenCalledWith({ person: manager, role: 'admin' });
  });

  it('offers Remove admin, not Make admin, for a firm admin', () => {
    setup({ isSuperAdmin: true, user: { id: 'owner', role: 'super_admin' } }, admin);
    const items = menuItems('Asha Rao');
    expect(items.some((t) => t?.includes('Remove admin'))).toBe(true);
    expect(items.some((t) => t?.includes('Make admin'))).toBe(false);
  });

  it('offers Make admin to a firm admin too', () => {
    setup({ isAdmin: true, isSuperAdmin: false, user: { id: 'admin-1', role: 'admin' } });
    const items = menuItems('Satish Kumar');
    expect(items.some((t) => t?.includes('Make admin'))).toBe(true);
  });

  it('hides both from a project manager', () => {
    setup({ isAdmin: false, isSuperAdmin: false, user: { id: 'm9', role: 'manager' } });
    const items = menuItems('Satish Kumar');
    expect(items.some((t) => t?.includes('Make admin') || t?.includes('Remove admin'))).toBe(false);
  });
});

describe('PersonRow Delete person (only the owner deletes a firm admin)', () => {
  const admin: StaffRow = { id: 'a2', name: 'Asha Rao', email: 'a@x.in', role: 'admin' };

  function hasDelete(name: string) {
    fireEvent.keyDown(screen.getByRole('button', { name: `Actions for ${name}` }), { key: 'Enter' });
    return within(screen.getByRole('menu')).queryAllByRole('menuitem').some((i) => i.textContent?.includes('Delete person'));
  }

  it('hides Delete person on another admin from a firm admin', () => {
    setup({ isAdmin: true, isSuperAdmin: false, user: { id: 'admin-1', role: 'admin' } }, admin);
    expect(hasDelete('Asha Rao')).toBe(false);
  });

  it('shows Delete person on an admin to the super admin', () => {
    setup({ isSuperAdmin: true, user: { id: 'owner', role: 'super_admin' } }, admin);
    expect(hasDelete('Asha Rao')).toBe(true);
  });

  it('shows Delete person on a manager to a firm admin', () => {
    setup({ isAdmin: true, isSuperAdmin: false, user: { id: 'admin-1', role: 'admin' } });
    expect(hasDelete('Satish Kumar')).toBe(true);
  });
});
