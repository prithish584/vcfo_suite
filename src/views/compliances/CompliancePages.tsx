'use client';

import { useMemo, type ReactNode } from 'react';
import { useApp } from '@/context/AppContext';
import { ComplianceCalendarView } from '@/views/compliances/ComplianceCalendarView';
import { FilingsView } from '@/views/compliances/FilingsView';
import { ObligationsView } from '@/views/compliances/ObligationsView';
import { ObligationView } from '@/views/compliances/ObligationView';
import { RegistrationsView } from '@/views/compliances/RegistrationsView';
import { RegistrationView } from '@/views/compliances/RegistrationView';
import { EmptyState } from '@/components/ui/empty-state';
import { complianceEngagementsForRole } from '@/lib/compliance/incorporation-state';
import {
  preIncorporationIdsOf,
  type ComplianceScope,
} from '@/views/compliances/compliance-scope';
import { engagementsInOwnerScope, hasOwnerScope, ownerScopeSets } from '@/views/compliances/owner-scope';
import { OwnerScopeTabs } from '@/views/compliances/OwnerScopeTabs';
import { useOwnerScope } from '@/views/compliances/use-owner-scope';

/**
 * COMPLIANCES — the one call site of the shared module, for every shell.
 *
 * The route pages are server components, so this thin client wrapper is where
 * the scoped engagement roster is read off `useApp()` (already filtered by the
 * caller's `AuthContext`: a client's own company, a lead's assignments, a
 * manager's projects, the firm) and the pre-COI ids are derived once from
 * `isIncorporated`, the only source of that flag. The views stay
 * presentational and identical across shells; no view here or below touches
 * `db`.
 *
 * `basePath` is the shell's `…/compliances` root, passed by the route page so
 * client, intern, manager and admin each stay inside their own segment. The
 * audience only picks the wording of the pre-incorporation notice.
 */
function useComplianceScope({ list = true }: { list?: boolean } = {}): {
  settled: boolean;
  scope: ComplianceScope;
  /** A lead with no incorporated engagement has nothing here — one line says so. */
  leadHasNothing: boolean;
  /** The manager's and admin's Mine / Team / All tabs, or null for the other roles. */
  switcher: ReactNode;
} {
  const { user, engagements: roster, engagementsSettled, getStateForEngagement } = useApp();
  // Lead-only: compliances exist for incorporated engagements. Other roles
  // keep the whole roster and see the pre-COI notice instead.
  const all = useMemo(
    () => complianceEngagementsForRole(user?.role, roster, getStateForEngagement),
    [user?.role, roster, getStateForEngagement],
  );
  // Mine / Team / All (managers and admins): a remembered view choice that narrows the roster in
  // hand. It shows only for someone who manages a client of their own.
  const [owner, setOwner] = useOwnerScope();
  const sets = useMemo(() => ownerScopeSets(all, user?.id), [all, user?.id]);
  // A single record page is never narrowed: a link from the All view must still open.
  const switchable = list && hasOwnerScope(user?.role) && sets.mine.size > 0;
  const engagements = useMemo(
    () => (switchable ? engagementsInOwnerScope(all, owner, sets) : all),
    [switchable, all, owner, sets],
  );
  const preIncorporationIds = useMemo(
    () => preIncorporationIdsOf(engagements, getStateForEngagement),
    [engagements, getStateForEngagement],
  );
  const audience = user?.role === 'client' ? 'client' : 'staff';
  const narrowedTo = switchable && owner !== 'all' ? engagements : null;
  const scope = useMemo<ComplianceScope>(
    () => ({
      audience,
      engagements,
      preIncorporationIds,
      ...(narrowedTo ? { narrowedTo: new Set(narrowedTo.map((e) => e.id)) } : {}),
    }),
    [audience, engagements, preIncorporationIds, narrowedTo],
  );
  const leadHasNothing = engagementsSettled && user?.role === 'intern' && engagements.length === 0;
  const switcher = switchable ? <OwnerScopeTabs value={owner} onChange={setOwner} /> : null;
  return { settled: engagementsSettled, scope, leadHasNothing, switcher };
}

/** The Mine / Team / All tabs above the page, when the role has them. */
function WithSwitcher({ switcher, children }: { switcher: ReactNode; children: ReactNode }) {
  if (!switcher) return <>{children}</>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {switcher}
      {children}
    </div>
  );
}

/**
 * R-51: the lead always has Compliances (and Registrations) in the sidebar. With no
 * incorporated client yet every page says so in one line instead of sending the lead to Today.
 */
function NoIncorporatedClients() {
  return <EmptyState title="No incorporated clients yet" />;
}

/** The same skeleton the views show while the register loads. */
function Settling({ label }: { label: string }) {
  return (
    <div className="surface p-4" aria-busy="true" aria-label={label}>
      <div className="h-64 animate-pulse rounded-md bg-surface-sunken/40" />
    </div>
  );
}

/**
 * The calendar opens even for a lead with no incorporated client: its default By act view is the
 * full statutory calendar, which every role sees whatever companies it holds (owner, 12 Nov 2026).
 */
export function ComplianceCalendarPage({ basePath }: { basePath: string }) {
  const { settled, scope, switcher } = useComplianceScope();
  if (!settled) return <Settling label="Loading calendar" />;
  return (
    <WithSwitcher switcher={switcher}>
      <ComplianceCalendarView basePath={basePath} scope={scope} />
    </WithSwitcher>
  );
}

export function FilingsPage({ basePath }: { basePath: string }) {
  const { settled, scope, leadHasNothing, switcher } = useComplianceScope();
  if (!settled) return <Settling label="Loading filings" />;
  if (leadHasNothing) return <NoIncorporatedClients />;
  return (
    <WithSwitcher switcher={switcher}>
      <FilingsView basePath={basePath} scope={scope} />
    </WithSwitcher>
  );
}

export function ObligationsPage({ basePath }: { basePath: string }) {
  const { settled, scope, leadHasNothing, switcher } = useComplianceScope();
  if (!settled) return <Settling label="Loading obligations" />;
  if (leadHasNothing) return <NoIncorporatedClients />;
  return (
    <WithSwitcher switcher={switcher}>
      <ObligationsView basePath={basePath} scope={scope} />
    </WithSwitcher>
  );
}

export function ObligationPage({ basePath, obligationId }: { basePath: string; obligationId: string }) {
  const { settled, scope, leadHasNothing } = useComplianceScope({ list: false });
  if (!settled) return <Settling label="Loading obligation" />;
  if (leadHasNothing) return <NoIncorporatedClients />;
  return <ObligationView basePath={basePath} scope={scope} obligationId={obligationId} />;
}

/**
 * Super admin Practice · Compliances (prototype PracticeCalendar) and Practice · Filings: the
 * staff calendar and register with the statutory and non-statutory filter, read across every
 * client. The super admin shell has no obligation or task pages, so a filing or a task opens
 * its client's project page.
 */
const SUPER_BASE = '/app/super/practice';
const superHrefs = {
  record: (row: { engagementId: string }) => `/app/super/projects/${encodeURIComponent(row.engagementId)}`,
  task: (t: { engagementId: string }) => `/app/super/projects/${encodeURIComponent(t.engagementId)}`,
};

export function SuperComplianceCalendarPage() {
  const { settled, scope, switcher } = useComplianceScope();
  if (!settled) return <Settling label="Loading calendar" />;
  return (
    <WithSwitcher switcher={switcher}>
      <ComplianceCalendarView basePath={SUPER_BASE} scope={scope} hrefs={superHrefs} />
    </WithSwitcher>
  );
}

export function SuperFilingsPage() {
  const { settled, scope, switcher } = useComplianceScope();
  if (!settled) return <Settling label="Loading filings" />;
  return (
    <WithSwitcher switcher={switcher}>
      <FilingsView basePath={SUPER_BASE} scope={scope} hrefs={superHrefs} />
    </WithSwitcher>
  );
}

/**
 * Registrations sit outside Compliances in the nav but read the same scoped
 * roster: `shellBase` is the shell's root (`/app/lead`, `/app/manager`,
 * `/app/admin`), so the list lives at `{shellBase}/registrations` and a step
 * opens in that shell's own project routes.
 */
export function RegistrationsPage({ shellBase, pagePath }: { shellBase: string; pagePath?: string }) {
  const { settled, scope, leadHasNothing, switcher } = useComplianceScope();
  if (!settled) return <Settling label="Loading registrations" />;
  if (leadHasNothing) return <NoIncorporatedClients />;
  return (
    <WithSwitcher switcher={switcher}>
      <RegistrationsView shellBase={shellBase} scope={scope} pagePath={pagePath} />
    </WithSwitcher>
  );
}

export function RegistrationPage({ shellBase, recordKey }: { shellBase: string; recordKey: string }) {
  const { settled, scope, leadHasNothing } = useComplianceScope({ list: false });
  if (!settled) return <Settling label="Loading registration" />;
  if (leadHasNothing) return <NoIncorporatedClients />;
  return <RegistrationView shellBase={shellBase} scope={scope} recordKey={recordKey} />;
}
