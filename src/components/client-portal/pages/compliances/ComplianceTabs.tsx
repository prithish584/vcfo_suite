'use client';

/**
 * The four Compliances pages share one underline tab bar, as on the staff pages:
 * Obligations · Calendar · Filings · Budgets. The active tab is the page's own route key.
 * A page's own buttons go in `right`, on the same row as the tabs.
 * Staff who open a client record (`StaffPortalProvider`) already have the record's own tab row
 * (owner, 12 Dec 2026: no second row of tabs), so there only the page's own buttons show.
 */
import type { ReactNode } from 'react';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { usePortalOptional } from '../../PortalProvider';
import type { PortalRouteKey } from '../../routes';
import { Island } from './spectrum';

export type ComplianceTabKey = Extract<PortalRouteKey, 'obligations' | 'compliances' | 'filings' | 'budgets'>;

const TABS: ReadonlyArray<{ key: ComplianceTabKey; label: string }> = [
  { key: 'obligations', label: 'All compliances' },
  { key: 'compliances', label: 'Calendar' },
  { key: 'filings', label: 'Filings' },
  { key: 'budgets', label: 'Budgets' },
];

export function ComplianceTabs({ current, right }: { current: ComplianceTabKey; right?: ReactNode }) {
  const portal = usePortalOptional();
  // Outside the portal (a super admin on the client segment) the staff pages carry their own tabs.
  if (!portal) return null;
  if (portal.engagementId) return right ? <Island className="mb-4 flex justify-end gap-2">{right}</Island> : null;
  return (
    <Island className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-2 border-b-1.5 border-line">
      <SpectrumTabs
        variant="underline"
        className="border-b-0"
        label="Compliances"
        items={[...TABS]}
        value={current}
        onChange={(k) => portal.go(k as ComplianceTabKey)}
      />
      {right ? <div className="mb-1.5 ml-auto flex items-center gap-2">{right}</div> : null}
    </Island>
  );
}
