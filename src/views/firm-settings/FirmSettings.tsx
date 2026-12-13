'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { SEO } from '@/components/SEO';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { AgendaLibrarySection } from '@/views/board-meetings/AgendaLibrarySection';
import { AgentSettingsLink } from '@/views/agents/AgentSettingsLink';
import { PageTransition } from '@/components/shell/PageTransition';
import { SkeletonRows } from '@/components/ui/empty-state';
import { SuperPageError } from '@/components/super/parts/super-parts';
import { useApp } from '@/context/AppContext';
import { isFirmWideAdmin } from '@/lib/auth';
import { useFirmSettings } from './use-firm-settings';
import {
  AssistCertifierSection,
  BrandingSection,
  FirmProfileSection,
  ReminderSection,
  SettingsHistorySection,
  WorkingCalendarSection,
} from './sections';
import { IntegrationsSection, PeopleRolesSection, ServiceTargetsSection } from './sections-extra';
import { OwnerPowersSection } from './OwnerPowersSection';
import { AccessRolesSection } from './AccessRolesSection';
import { PendingAccessChanges } from './PendingAccessChanges';
import { ClientRoleSection } from './ClientRoleSection';
import { useMyAccess } from '@/hooks/use-my-access';

/**
 * FIRM SETTINGS (G-02, prototype `super/SettingsScreen`) — one store for the firm's name,
 * logo, contact details, timezone, working days, holidays and default reminder days.
 *
 * Shown to the super admin (under Firm settings) and to firm admins
 * (`/app/admin/firm-settings`). Every change saves through `/api/firm-settings`, which writes
 * an audit event per field, and the settings history reads those events back. People and
 * roles (with Add person), Access and roles (docs/specs/access-control/PLAN.md), Service targets and Integrations are the
 * prototype's other cards (`sections-extra.tsx`). Firm admins with the Access box change
 * who sees which module there. Fees stay out of the page (R-37, no money).
 */
export function FirmSettingsBody() {
  const { user } = useApp();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const canEdit = isFirmWideAdmin(user?.role);
  const isSuper = user?.role === 'super_admin';
  const access = useMyAccess();
  const { query, settings, history, save, uploadLogo, removeLogo, logoSrc } = useFirmSettings();

  if (query.isPending) return <SkeletonRows rows={8} />;
  if (query.isError || !settings) {
    return <SuperPageError title="Firm settings could not load" error={query.error} onRetry={() => void query.refetch()} />;
  }

  const onSave = (patch: Parameters<typeof save.mutate>[0]) => save.mutate(patch);

  const tabs = [
    { key: 'reminders', label: 'Reminders' },
    { key: 'branding', label: 'Branding' },
    ...(canEdit
      ? [
          { key: 'roles', label: 'Roles' },
          { key: 'integrations', label: 'Integrations' },
          { key: 'checks', label: 'Filing checks' },
          { key: 'history', label: 'History' },
        ]
      : []),
  ];
  const wanted = searchParams.get('tab');
  const tab = tabs.find((t) => t.key === wanted)?.key ?? tabs[0]!.key;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b-1.5 border-line">
        <SpectrumTabs
          variant="underline"
          label="Firm settings"
          className="border-b-0"
          items={tabs}
          value={tab}
          onChange={(k) => router.replace(k === tabs[0]!.key ? pathname : `${pathname}?tab=${k}`, { scroll: false })}
        />
      </div>
      {tab === 'reminders' ? (
        <>
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-5">
              <WorkingCalendarSection settings={settings} canEdit={canEdit} save={onSave} />
            </div>
            <div className="flex min-w-0 flex-col gap-5">
              <ReminderSection settings={settings} canEdit={canEdit} save={onSave} />
              <ServiceTargetsSection settings={settings} canEdit={canEdit} save={onSave} />
            </div>
          </div>
          {/* Board meetings: the agenda master the notice picker reads (docs/specs/board-meetings/PLAN.md). */}
          <AgendaLibrarySection canEdit={canEdit} />
        </>
      ) : null}
      {tab === 'branding' ? (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <FirmProfileSection key={settings.updatedAt ?? 'new'} settings={settings} canEdit={canEdit} save={onSave} saving={save.isPending} />
          <BrandingSection settings={settings} canEdit={canEdit} logoSrc={logoSrc} uploadLogo={uploadLogo} removeLogo={removeLogo} />
        </div>
      ) : null}
      {tab === 'roles' && canEdit ? (
        <>
          <PeopleRolesSection viewerRole={user?.role} />
          {isSuper ? <OwnerPowersSection /> : null}
          {access.can('access.view') ? <PendingAccessChanges /> : null}
          {access.can('access.view') ? <AccessRolesSection canEdit={access.can('access.edit')} isSuper={isSuper} /> : null}
          {access.can('access.view') ? <ClientRoleSection canEdit={access.can('access.edit')} /> : null}
        </>
      ) : null}
      {tab === 'integrations' && canEdit ? (
        <>
          <IntegrationsSection isSuper={isSuper} />
          <AgentSettingsLink />
        </>
      ) : null}
      {tab === 'checks' && canEdit ? <AssistCertifierSection settings={settings} canEdit={canEdit} save={onSave} /> : null}
      {tab === 'history' && canEdit ? <SettingsHistorySection rows={history} /> : null}
    </div>
  );
}

/** The page form for `/app/admin/firm-settings`: the body under the top bar crumb. */
export default function FirmSettings({ path }: { path: string }) {
  return (
    <PageTransition>
      <SEO title="Firm settings — VCFO Suite" description="The firm's profile, calendar, branding and reminders." path={path} />
      <div className="flex flex-col gap-4">
        <h1 className="sr-only">Firm settings</h1>
        <FirmSettingsBody />
      </div>
    </PageTransition>
  );
}
