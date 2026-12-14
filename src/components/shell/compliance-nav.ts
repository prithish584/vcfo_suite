import { Briefcase, Building2, CalendarDays, Coins, FileSpreadsheet, Globe, ListChecks, Receipt, Users } from 'lucide-react';
import { SERVICE_LINES, serviceLineHref, type ServiceLineId } from '@/lib/compliance/service-lines';
import { TONE } from '@/components/shell/nav-tones';
import type { SidebarNavLeaf } from '@/components/shell/SidebarNavGroup';

/**
 * COMPLIANCES NAV — the one place that knows where each shell's
 * Compliances → Obligations / Calendar / Filings pages live.
 *
 * Every role has the same three children under `{base}/compliances/`. The base
 * is the shell's own segment for client, intern, admin and manager; the
 * super admin has no compliance routes of its own and, like its Firm / People
 * / Email entries, jumps into the firm scope at `/app/admin`.
 */
export function compliancesBasePath(role: string | undefined, staffBase: string): string {
  if (role === 'client') return '/app/client';
  if (role === 'intern') return '/app/lead';
  if (role === 'admin' || role === 'super_admin') return '/app/admin';
  return staffBase;
}

export function complianceCalendarPath(role: string | undefined, staffBase: string): string {
  return `${compliancesBasePath(role, staffBase)}/compliances/calendar`;
}

/** The leaves of the Compliances disclosure, in nav order (R-33: Obligations, Calendar, Filings). */
export function complianceLeaves(base: string): SidebarNavLeaf[] {
  return [
    { to: `${base}/compliances/obligations`, label: 'Compliances', icon: ListChecks, iconTone: TONE.work },
    { to: `${base}/compliances/calendar`, label: 'Calendar', icon: CalendarDays, iconTone: TONE.calendar },
    { to: `${base}/compliances/filings`, label: 'Filings', icon: FileSpreadsheet, iconTone: TONE.files },
  ];
}

export const SERVICE_LINE_ICON: Record<ServiceLineId, SidebarNavLeaf['icon']> = {
  gst: Receipt,
  'corporate-tax': Building2,
  tds: Coins,
  roc: Briefcase,
  payroll: Users,
  fema: Globe,
};

/**
 * The service lines under Compliances in the staff menu (CEO request, Dec 2026): one leaf per line,
 * in `SERVICE_LINES` order, each opening the Obligations page narrowed to that line (`?line=`).
 * The leaves sit under the shell's compliances root, so the access filter treats them as the
 * Compliances module and drops them for someone without it.
 */
export function serviceLineLeaves(base: string): SidebarNavLeaf[] {
  return SERVICE_LINES.map((l) => ({
    to: serviceLineHref(`${base}/compliances`, l.id),
    label: l.label,
    icon: SERVICE_LINE_ICON[l.id],
    iconTone: TONE.work,
  }));
}
