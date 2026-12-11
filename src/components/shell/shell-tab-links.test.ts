import { describe, expect, it } from 'vitest';
import { SUPER_AUDIT_TABS, activeShellTab, documentsTabs } from './shell-tab-links';
import { officialUpdatesHref } from './bell-panel-tabs';

describe('documentsTabs (P03)', () => {
  it('has Vault and Knowledge bank on the role base', () => {
    expect(documentsTabs('/app/manager')).toEqual([
      { href: '/app/manager/vault', label: 'Vault' },
      { href: '/app/manager/knowledge-bank', label: 'Knowledge bank' },
    ]);
  });

  it('gives the super admin the Vault alone, so no row', () => {
    expect(activeShellTab('/app/super/vault', documentsTabs('/app/super'))).toBeNull();
  });
});

describe('activeShellTab', () => {
  const tabs = documentsTabs('/app/lead');

  it('marks the tab whose route is open, with or without a trailing slash', () => {
    expect(activeShellTab('/app/lead/vault', tabs)?.label).toBe('Vault');
    expect(activeShellTab('/app/lead/knowledge-bank/', tabs)?.label).toBe('Knowledge bank');
  });

  it('shows no row on a page below a tab (viewer, article)', () => {
    expect(activeShellTab('/app/lead/vault/view/abc', tabs)).toBeNull();
    expect(activeShellTab('/app/lead/knowledge-bank/abc', tabs)).toBeNull();
  });
});

describe('super admin Audit tabs (P06)', () => {
  it('are Firm and Client, one per old log', () => {
    expect(SUPER_AUDIT_TABS.map((t) => [t.label, t.href])).toEqual([
      ['Firm', '/app/admin/audit-log'],
      ['Client', '/app/client/audit'],
    ]);
    expect(activeShellTab('/app/client/audit', SUPER_AUDIT_TABS)?.label).toBe('Client');
  });
});

describe('officialUpdatesHref (P02)', () => {
  it('turns a role announcements path into its watch path', () => {
    expect(officialUpdatesHref('/app/lead/announcements')).toBe('/app/lead/watch');
    expect(officialUpdatesHref('/app/super/announcements')).toBe('/app/super/watch');
  });
});
