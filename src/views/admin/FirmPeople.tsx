'use client';

import { sep } from '@/lib/date-format';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { EmptyState } from '@/components/ui/empty-state';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2, Plus } from 'lucide-react';
import ManagersPage from '@/views/admin/managers/ManagersPage';
import { ROLE_LABEL, type PersonRole } from './firm-people/types';
import { useFirmPeople } from './firm-people/use-firm-people';
import { createPersonRow } from './firm-people/person-row';
import { createFirmPeopleDialogs } from './firm-people/dialogs';
import { NewPersonAccessFields } from '@/components/access/AccessEditor';
import { renderManagerView } from './firm-people/manager-view';
import { PeopleCard, PeopleProjectsGrid } from './firm-people/parts';

/** Select value for "reports to no admin" (Radix Select items cannot be empty). */
const NO_ADMIN = '__none';

type PeopleTab = 'managers' | 'admins' | 'leads' | 'clients' | 'projects' | 'removed' | 'developers';

/** The role Create person opens on, per tab. */
const TAB_ROLE: Partial<Record<PeopleTab, PersonRole>> = {
  managers: 'manager',
  admins: 'admin',
  leads: 'intern',
  developers: 'developer',
};

/**
 * Birds-eye people + portfolio for Admin and Project Manager, one tab per group (`?tab=`, so the
 * page reopens where the person was). The Managers tab holds the managers' book (the former
 * Managers page) above the manager accounts.
 */
export default function FirmPeople() {
  const state = useFirmPeople();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const PersonRow = createPersonRow(state);
  const dialogs = createFirmPeopleDialogs(state);
  const { selectedManagerId, isAdmin } = state;

  if (selectedManagerId && isAdmin) {
    return renderManagerView({ ...state, ...dialogs, PersonRow });
  }

  const {
    user,
    staffBase,
    createOpen,
    setCreateOpen,
    showPassword,
    setShowPassword,
    isManager,
    canCreate,
    createRoles,
    form,
    dispatch,
    onCreate,
    newAccess,
    admins,
    developers,
    isSuperAdmin,
    managers,
    leads,
    clients,
    removedClients,
    portfolio,
    leadName,
    managerName,
    openManager,
    openCreate,
  } = state;
  const {
    assignDialog,
    emailDialog,
    dangerDialogs,
    reportsToDialog,
  } = dialogs;

  const tabs: { key: PeopleTab; label: string; count: number }[] = [
    ...(isAdmin
      ? [
          { key: 'managers' as const, label: 'Managers', count: managers.length },
          { key: 'admins' as const, label: 'Admins', count: admins.length },
        ]
      : []),
    { key: 'leads', label: 'Project leads', count: leads.length },
    { key: 'clients', label: 'Clients', count: clients.length },
    { key: 'projects', label: 'Projects', count: portfolio.rows.length },
    ...(removedClients.length > 0 ? [{ key: 'removed' as const, label: 'Removed', count: removedClients.length }] : []),
    ...(isSuperAdmin ? [{ key: 'developers' as const, label: 'Developers', count: developers.length }] : []),
  ];
  const wanted = searchParams.get('tab');
  const tab: PeopleTab = tabs.find((t) => t.key === wanted)?.key ?? tabs[0]!.key;
  // Create person opens on the current tab's role when the viewer may create it.
  const tabRole = TAB_ROLE[tab];
  const createRole: PersonRole = tabRole && createRoles.includes(tabRole) ? tabRole : isAdmin ? 'manager' : 'intern';
  const mayCreateAdmin = createRoles.includes('admin');

  return (
    <PageTransition>
      <SEO title="People — VCFO Suite" description="Portfolio people overview." path={`${staffBase}/people`} />
      {/* One row: the group tabs, and Create person on the right. */}
      <h1 className="sr-only">People</h1>
      <div className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-2 border-b-1.5 border-line">
        <SpectrumTabs
          variant="underline"
          label="People"
          className="border-b-0"
          items={tabs}
          value={tab}
          onChange={(k) => router.replace(`${pathname}?tab=${k}`, { scroll: false })}
        />
        {canCreate ? (
          <div className="mb-1.5 ml-auto">
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => openCreate(createRole)}
            >
              <Plus className="h-3.5 w-3.5" />
              Create person
            </Button>
          </div>
        ) : null}
      </div>

      {tab === 'managers' ? (
        <div className="grid gap-5">
          <ManagersPage embedded />
          <PeopleCard title="Manager accounts" count={managers.length}>
            {managers.length === 0 ? (
              <EmptyState
                title="No managers yet"
                className="m-4"
                action={
                  <Button size="sm" onClick={() => openCreate('manager')}>
                    Create manager
                  </Button>
                }
              />
            ) : (
              managers.map((m) => {
                const book = portfolio.rows.filter((c) => c.managerId === m.id);
                return (
                  <PersonRow
                    key={m.id}
                    person={m}
                    meta={`${book.length} project${book.length === 1 ? '' : 's'} · ${book.filter((b) => b.stuck).length} at risk`}
                    canManage={isAdmin}
                    canAssign={isAdmin}
                    onOpen={() => openManager(m.id)}
                  />
                );
              })
            )}
          </PeopleCard>
        </div>
      ) : null}
      {tab === 'admins' ? (
        <PeopleCard title="Admins" count={admins.length}>
          {admins.length === 0 ? (
            <EmptyState
              title="No admins"
              className="m-4"
              action={
                mayCreateAdmin ? (
                  <Button size="sm" onClick={() => openCreate('admin')}>
                    Create admin
                  </Button>
                ) : undefined
              }
            />
          ) : (
            admins.map((m) => (
              <PersonRow
                key={m.id}
                person={m}
                canManage={isAdmin && m.id !== user?.id && m.role !== 'super_admin'}
              />
            ))
          )}
        </PeopleCard>
      ) : null}
      {tab === 'leads' ? (
        <PeopleCard title="Project leads" count={leads.length}>
          {leads.length === 0 ? (
            <EmptyState
              title="No project leads yet"
              className="m-4"
              action={
                canCreate ? (
                  <Button size="sm" onClick={() => openCreate('intern')}>
                    Create lead
                  </Button>
                ) : undefined
              }
            />
          ) : (
            leads.map((m) => (
              <PersonRow
                key={m.id}
                person={m}
                meta={
                  isAdmin && m.reportsToManagerId
                    ? `Reports to ${managerName(m.reportsToManagerId)}`
                    : undefined
                }
                canManage={isAdmin || isManager}
                canAssign={isAdmin || isManager}
              />
            ))
          )}
        </PeopleCard>
      ) : null}
      {tab === 'clients' ? (
        <PeopleCard title="Client accounts" count={clients.length}>
          {clients.length === 0 ? (
            <EmptyState title="No client logins yet" className="m-4" />
          ) : (
            clients.map((m) => (
              <PersonRow
                key={m.id}
                person={m}
                canManage={isAdmin}
              />
            ))
          )}
        </PeopleCard>
      ) : null}
      {tab === 'projects' ? (
        <PeopleCard title="Clients & projects" count={portfolio.rows.length}>
          {portfolio.rows.length === 0 ? (
            <EmptyState title="No active projects" className="m-4" />
          ) : (
            <PeopleProjectsGrid
              rows={portfolio.rows}
              staffBase={staffBase}
              managerName={managerName}
              leadName={leadName}
            />
          )}
        </PeopleCard>
      ) : null}
      {tab === 'removed' ? (
        <PeopleCard title="Removed clients" count={removedClients.length}>
          {removedClients.length === 0 ? (
            <EmptyState title="No removed clients" className="m-4" />
          ) : (
            removedClients.map((c) => (
              <div key={c.id} className="border-b border-line-soft px-4 py-2.5 last:border-b-0">
                <div className="text-[14px] font-medium text-ink">{c.name}</div>
                <div className="text-[12.5px] text-ink-muted">
                  {c.email}
                  {c.phone ? ` · ${c.phone}` : ''}
                </div>
                <div className="mt-0.5 text-[12.5px] text-ink-muted">
                  {c.removedReason ?? 'Removed from their last project'}
                  {c.removedAt ? ` · ${sep(new Date(c.removedAt).toLocaleDateString())}` : ''}
                </div>
              </div>
            ))
          )}
        </PeopleCard>
      ) : null}
      {tab === 'developers' ? (
        <PeopleCard title="Developers" count={developers.length}>
          {developers.length === 0 ? (
            <EmptyState
              title="No developer accounts"
              className="m-4"
              action={
                <Button size="sm" onClick={() => openCreate('developer')}>
                  Create developer
                </Button>
              }
            />
          ) : (
            developers.map((m) => <PersonRow key={m.id} person={m} canManage={m.id !== user?.id} />)
          )}
        </PeopleCard>
      ) : null}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className={newAccess.level ? 'sm:max-w-3xl' : undefined}>
          <DialogHeader>
            <DialogTitle>Create person</DialogTitle>
          </DialogHeader>
          <form onSubmit={onCreate} className="space-y-3">
            <SpectrumTabs
              size="md"
              label="Role"
              items={createRoles.map((r) => ({ key: r, label: ROLE_LABEL[r] }))}
              value={form.role}
              onChange={(r) => dispatch({ type: 'patch', patch: { role: r as typeof form.role } })}
            />
            <div>
              <Label className="text-[12px]">Full name</Label>
              <Input
                className="mt-1"
                value={form.name}
                onChange={(e) => dispatch({ type: 'patch', patch: { name: e.target.value } })}
              />
            </div>
            <div>
              <Label className="text-[12px]">Work email</Label>
              <Input
                className="mt-1"
                type="email"
                required
                value={form.email}
                onChange={(e) => dispatch({ type: 'patch', patch: { email: e.target.value } })}
              />
            </div>
            <div>
              <Label className="text-[12px]">Temporary password</Label>
              <div className="mt-1 flex gap-2">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={form.password}
                  onChange={(e) => dispatch({ type: 'patch', patch: { password: e.target.value } })}
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            {form.role === 'intern' && isAdmin && (
              <div>
                <Label className="text-[12px]">Reports to (project manager)</Label>
                <Select
                  value={form.reportsToManagerId}
                  onValueChange={(v) =>
                    dispatch({ type: 'patch', patch: { reportsToManagerId: v } })
                  }
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Select manager" />
                  </SelectTrigger>
                  <SelectContent>
                    {managers.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {form.role === 'manager' && isAdmin && admins.length > 0 ? (
              <div>
                <Label className="text-[12px]">Reports to admin</Label>
                <Select
                  value={form.reportsToAdminId || NO_ADMIN}
                  onValueChange={(v) => dispatch({ type: 'patch', patch: { reportsToAdminId: v === NO_ADMIN ? '' : v } })}
                >
                  <SelectTrigger className="mt-1" aria-label="Reports to admin">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_ADMIN}>No admin</SelectItem>
                    {admins.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <NewPersonAccessFields state={newAccess} disabled={form.submitting} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.submitting} className="gap-2">
                {form.submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Create
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {assignDialog}
      {emailDialog}
      {reportsToDialog}
      {dangerDialogs}
    </PageTransition>
  );
}
