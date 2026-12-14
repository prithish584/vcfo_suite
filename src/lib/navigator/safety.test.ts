import { describe, expect, it } from 'vitest';
import { classifyControl, typingAllowed } from './safety';

describe('classifyControl', () => {
  it.each([
    'Submit to MCA',
    'File return',
    'File GSTR-3B',
    'Pay now',
    'Make payment',
    'Sign with DSC',
    'E-sign',
    'Delete client',
    'Remove member',
    'Revoke access',
    'Deactivate user',
    'Change role',
    'Finalise',
    'Lock the books',
    'Reset password',
  ])('keeps "%s" with the person', (label) => {
    expect(classifyControl(label)).toBe('never');
  });

  it.each(['Export', 'Excel report', 'PDF report', 'CSV (raw data)', 'Download', 'Filter', 'Search', 'Next', 'Close', 'Cancel', 'This Month', 'Previous Month', 'View', 'Open'])(
    'lets the agent press "%s"',
    (label) => {
      expect(classifyControl(label)).toBe('free');
    },
  );

  it.each(['Save', 'Send reminder', 'Approve', 'Mark as filed', 'Create task', 'Upload', 'Invite', 'Frobnicate', ''])('asks first for "%s"', (label) => {
    expect(classifyControl(label)).toBe('confirm');
  });

  it('lets a tab or in-app link through, unless its name changes something', () => {
    expect(classifyControl('Overdue', 'tab')).toBe('free');
    expect(classifyControl('Acme Pvt Ltd', 'link')).toBe('free');
    expect(classifyControl('Approve all', 'link')).toBe('confirm');
    expect(classifyControl('Delete', 'tab')).toBe('never');
  });

  it('treats clearing a filter as free', () => {
    expect(classifyControl('Remove filter')).toBe('free');
  });
});

describe('typingAllowed', () => {
  it('allows an ordinary box', () => {
    expect(typingAllowed({ label: 'Search clients', type: 'search' })).toBe(true);
  });
  it('refuses secrets and ID numbers', () => {
    expect(typingAllowed({ label: 'Password', type: 'password' })).toBe(false);
    expect(typingAllowed({ label: 'Enter OTP', type: 'text' })).toBe(false);
    expect(typingAllowed({ label: 'Aadhaar', type: 'text' })).toBe(false);
    expect(typingAllowed({ label: 'Upload', type: 'file' })).toBe(false);
  });
});
