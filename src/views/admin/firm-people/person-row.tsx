import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Briefcase, CalendarOff, Eye, FolderPlus, KeyRound, UserCog, Loader2, Mail, MoreVertical, ShieldCheck, ShieldMinus, ShieldPlus, Trash2 } from 'lucide-react';
import { mayViewAs } from '@/lib/access/view-as-cookie';
import { mayDeleteAccountOfRole } from '@/lib/access/owner';
import { startViewAs } from '@/hooks/use-access-admin';
import { errorMessage, toastError } from '@/lib/toast-errors';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { shortCompany } from '@/components/super/parts/super-text';
import { clientIdentityTone } from '@/views/client-record/client-identity';
import { adminProjectPath } from '@/lib/projects/project-step-path';
import { cn } from '@/lib/utils';
import { PersonAvatar } from './parts';
import type { StaffRow } from './types';
import type { FirmPeopleState } from './use-firm-people';

/**
 * One person in a list, with their attached projects and the actions menu.
 * Built per render inside the page (as before the split), so it closes over
 * the page's current state. A project manager row names the admin it reports to
 * ("› Krishna"); the picker (G-20) and Assign project live in the row's menu.
 */
export function createPersonRow(ctx: FirmPeopleState) {
  const {
    user,
    staffBase,
    deletingId,
    onDelete,
    setResetTarget,
    openChangeEmail,
    projectsForPerson,
    openAssign,
    isAdmin,
    admins,
    reportingQuery,
    adminIdOfManager,
    setReportsToTarget,
    setAccessTarget,
    setLeaveTarget,
    setRoleTarget,
  } = ctx;

  function PersonRow({
    person,
    meta,
    canManage,
    canAssign,
    onOpen,
  }: {
    person: StaffRow;
    meta?: string;
    canManage: boolean;
    canAssign?: boolean;
    onOpen?: () => void;
  }) {
    const attachedProjects = canAssign ? projectsForPerson(person) : [];
    const showMenu = canManage && person.id !== user?.id;
    // Only the owner deletes a firm admin's account; the repository checks the same rule.
    const canDelete = showMenu && mayDeleteAccountOfRole(user?.role, person.role);
    const canPickAdmin = isAdmin && person.role === 'manager' && !reportingQuery.isPending;
    const adminId = person.role === 'manager' ? adminIdOfManager(person.id) : null;
    const adminFirst = adminId ? admins.find((a) => a.id === adminId)?.name.split(/\s+/)[0] : undefined;
    // Access boxes (docs/specs/access-control/PLAN.md): admins set them for staff, never their own.
    // Only the super admin (the owner) changes a firm admin's access.
    const canEditAccess =
      isAdmin &&
      person.id !== user?.id &&
      ((person.role === 'admin' && user?.role === 'super_admin') || person.role === 'manager' || person.role === 'intern');
    // Delegate on leave (Q6): a firm admin sets leave for any staff person; their own is in Profile.
    const canSetLeave =
      isAdmin && person.id !== user?.id && (person.role === 'admin' || person.role === 'manager' || person.role === 'intern');
    // View as (roles plus): see the app as this person, read only.
    const canViewAs = Boolean(user) && person.id !== user?.id && (person.status ?? 'active') === 'active' && mayViewAs(user?.role ?? '', person.role);
    // Make admin / Remove admin: firm admins and the super admin (src/lib/access/owner.ts,
    // mayManageAdmins). The server checks the same rule and keeps at least one firm admin.
    const isActive = (person.status ?? 'active') === 'active';
    const canMakeAdmin = isAdmin && person.id !== user?.id && isActive && (person.role === 'manager' || person.role === 'intern');
    const canRemoveAdmin = isAdmin && person.id !== user?.id && isActive && person.role === 'admin';
    const hasMenu = showMenu || canPickAdmin || Boolean(canAssign) || canEditAccess || canViewAs || canSetLeave || canMakeAdmin || canRemoveAdmin;
    // Firm admins and the super admin reset a staff member's two-step sign-in, only when it is on.
    const canResetTwoStep = isAdmin && person.role !== 'client' && Boolean(person.twoStepOn);
    return (
      <div className="border-b border-line-soft px-4 py-2.5 last:border-b-0">
        <div className="flex min-h-[30px] items-center justify-between gap-3">
          {onOpen ? (
            <button
              type="button"
              className="-mx-1 flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-1 py-0.5 text-left hover:bg-surface-sunken/60"
              onClick={onOpen}
            >
              <PersonAvatar name={person.name} />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium text-ink">
                  {person.name}
                  {adminFirst ? <span className="font-normal text-ink-muted"> › {adminFirst}</span> : null}
                </span>
                <span className="block truncate text-[12.5px] text-ink-muted">
                  {person.email}
                  {meta ? ` · ${meta}` : ''}
                </span>
              </span>
            </button>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <PersonAvatar name={person.name} />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium text-ink">
                  {person.name}
                  {adminFirst ? <span className="font-normal text-ink-muted"> › {adminFirst}</span> : null}
                </span>
                <span className="block truncate text-[12.5px] text-ink-muted">
                  {person.email}
                  {meta ? ` · ${meta}` : ''}
                </span>
              </span>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-1">
            {hasMenu ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="quiet"
                    size="sm"
                    className="w-control-sm min-w-0 px-0"
                    aria-label={`Actions for ${person.name}`}
                    disabled={deletingId === person.id}
                  >
                    {deletingId === person.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <MoreVertical className="h-4 w-4" />
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {canPickAdmin ? (
                    <DropdownMenuItem className="gap-2" onSelect={() => setReportsToTarget(person)}>
                      <UserCog className="h-3.5 w-3.5" />
                      Reports to…
                    </DropdownMenuItem>
                  ) : null}
                  {canAssign ? (
                    <DropdownMenuItem className="gap-2" onSelect={() => openAssign(person)}>
                      <FolderPlus className="h-3.5 w-3.5" />
                      Assign project
                    </DropdownMenuItem>
                  ) : null}
                  {canEditAccess ? (
                    <DropdownMenuItem className="gap-2" onSelect={() => setAccessTarget(person)}>
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Access
                    </DropdownMenuItem>
                  ) : null}
                  {canMakeAdmin ? (
                    <DropdownMenuItem className="gap-2" onSelect={() => setRoleTarget({ person, role: 'admin' })}>
                      <ShieldPlus className="h-3.5 w-3.5" />
                      Make admin
                    </DropdownMenuItem>
                  ) : null}
                  {canRemoveAdmin ? (
                    <DropdownMenuItem className="gap-2" onSelect={() => setRoleTarget({ person, role: 'manager' })}>
                      <ShieldMinus className="h-3.5 w-3.5" />
                      Remove admin
                    </DropdownMenuItem>
                  ) : null}
                  {canViewAs ? (
                    <DropdownMenuItem
                      className="gap-2"
                      onSelect={() => void startViewAs(person.id).catch((err) => toastError('Could not view as', errorMessage(err)))}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View as
                    </DropdownMenuItem>
                  ) : null}
                  {canSetLeave ? (
                    <DropdownMenuItem className="gap-2" onSelect={() => setLeaveTarget(person)}>
                      <CalendarOff className="h-3.5 w-3.5" />
                      Set leave
                    </DropdownMenuItem>
                  ) : null}
                  {showMenu ? (
                    <>
                      <DropdownMenuItem className="gap-2" onSelect={() => openChangeEmail(person)}>
                        <Mail className="h-3.5 w-3.5" />
                        Change email
                      </DropdownMenuItem>
                      {canResetTwoStep ? (
                        <DropdownMenuItem className="gap-2" onSelect={() => setResetTarget(person)}>
                          <KeyRound className="h-3.5 w-3.5" />
                          Reset two-step sign-in
                        </DropdownMenuItem>
                      ) : null}
                      {canDelete ? (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="gap-2 text-danger focus:text-danger" onSelect={() => onDelete(person)}>
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete person
                          </DropdownMenuItem>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
        {attachedProjects.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-10">
            {attachedProjects.slice(0, 4).map((p) => (
              <Link
                key={p.id}
                href={adminProjectPath({ id: p.id, slug: p.slug }, staffBase)}
                title={p.company}
                className={cn(
                  'inline-flex h-6 max-w-48 items-center gap-1.5 rounded-md border-1.5 px-2 text-[12px] font-medium transition-opacity hover:opacity-80',
                  clientIdentityTone(p.id),
                  p.stuck ? 'border-warning-mid' : 'border-transparent',
                )}
              >
                <Briefcase className="h-3 w-3 shrink-0 opacity-70" strokeWidth={1.6} aria-hidden />
                <span className="truncate">{shortCompany(p.company)}</span>
              </Link>
            ))}
            {attachedProjects.length > 4 ? (
              <span className="text-[12px] text-ink-muted">
                +{attachedProjects.length - 4} more
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  return PersonRow;
}
