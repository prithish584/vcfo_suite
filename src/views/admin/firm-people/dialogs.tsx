import { EmptyStateIllustrated } from '@/components/noir';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Briefcase, Check, FolderPlus, KeyRound, Loader2, Mail, ShieldMinus, ShieldPlus } from 'lucide-react';
import { DangerConfirm } from '@/components/ui/danger-confirm';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { cn } from '@/lib/utils';
import { NO_ADMIN, ROLE_LABEL } from './types';
import type { FirmPeopleState } from './use-firm-people';
import { PersonAccessDialog } from '@/components/access/AccessEditor';
import { LeaveEditor } from '@/views/settings/account/LeaveEditor';

/**
 * The Assign project and Change email dialogs, and the typed confirms for Delete person and Reset
 * two-step sign-in (B-14), shared by both People views.
 */
export function createFirmPeopleDialogs(ctx: FirmPeopleState) {
  const {
    emailTarget,
    emailDraft,
    setEmailDraft,
    emailSaving,
    assignTarget,
    assignProjectId,
    setAssignProjectId,
    assigning,
    closeChangeEmail,
    onChangeEmail,
    portfolio,
    leadName,
    managerName,
    attachedToPerson,
    closeAssign,
    onAssignProject,
    deleteTarget,
    setDeleteTarget,
    confirmDelete,
    resetTarget,
    setResetTarget,
    confirmResetTwoStep,
    roleTarget,
    setRoleTarget,
    confirmRoleChange,
    reportsToTarget,
    setReportsToTarget,
    admins,
    adminIdOfManager,
    reportingSaving,
    setManagerAdmin,
    accessTarget,
    setAccessTarget,
    peopleQuery,
    leaveTarget,
    setLeaveTarget,
  } = ctx;

  // "Reports to" opens from the row menu; picking an admin saves and closes (G-20).
  const reportsToDialog = (
    <Dialog open={reportsToTarget !== null} onOpenChange={(open) => !open && setReportsToTarget(null)}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Reports to</DialogTitle>
        </DialogHeader>
        {reportsToTarget ? (
          <Select
            value={adminIdOfManager(reportsToTarget.id) ?? NO_ADMIN}
            disabled={reportingSaving === reportsToTarget.id}
            onValueChange={(v) => {
              void setManagerAdmin(reportsToTarget, v === NO_ADMIN ? null : v);
              setReportsToTarget(null);
            }}
          >
            <SelectTrigger aria-label={`${reportsToTarget.name} reports to admin`}>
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
        ) : null}
      </DialogContent>
    </Dialog>
  );

  // Why Assign is off: nothing to attach, or no project picked in the list yet.
  const assignBlocker = firstBlocker([
    { when: !assignProjectId && portfolio.rows.length === 0, reason: 'No active projects to assign' },
    { when: !assignProjectId, reason: 'Pick a project', to: 'firm-assign-projects' },
  ]);

  const assignDialog = (
    <Dialog
      open={assignTarget !== null}
      onOpenChange={(open) => {
        if (!open) closeAssign();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign project</DialogTitle>
        </DialogHeader>
        {assignTarget ? (
          <>
            <p className="text-[12px] text-ink-muted">
              Attach a project to{' '}
              <span className="font-medium text-ink">{assignTarget.name}</span> (
              {ROLE_LABEL[assignTarget.role]}).{' '}
              {assignTarget.role === 'manager'
                ? 'They take over as project manager.'
                : 'They take over as delivery lead.'}
            </p>
            {portfolio.rows.length === 0 ? (
              <EmptyStateIllustrated
                icon={Briefcase}
                title="No active projects"
                className="py-8"
              />
            ) : (
              <div id="firm-assign-projects" className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-line p-1">
                {portfolio.rows.map((c) => {
                  const attached = attachedToPerson(c, assignTarget);
                  const selected = assignProjectId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={attached}
                      onClick={() => setAssignProjectId(selected ? null : c.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left transition-colors',
                        attached
                          ? 'cursor-default opacity-50'
                          : selected
                            ? 'bg-brand-soft ring-1 ring-brand/40'
                            : 'hover:bg-surface-sunken/40',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium">{c.company}</div>
                        <div className="truncate text-[11px] text-ink-muted">
                          Client {c.client} · PM {managerName(c.managerId)} · Lead{' '}
                          {leadName(c.leadId)} · {c.stage}
                        </div>
                      </div>
                      {attached ? (
                        <span className="mono shrink-0 text-[10px] text-ink-muted">
                          Assigned
                        </span>
                      ) : selected ? (
                        <Check className="h-4 w-4 shrink-0 text-brand" aria-hidden />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
            <DialogFooter>
              <SubmitBlockNote id="firm-assign-why" blocker={assignBlocker} className="sm:mr-auto" />
              <Button type="button" variant="outline" onClick={closeAssign}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={Boolean(assignBlocker) || assigning}
                aria-describedby={assignBlocker ? 'firm-assign-why' : undefined}
                className="gap-2"
                onClick={() => void onAssignProject()}
              >
                {assigning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FolderPlus className="h-4 w-4" />
                )}
                Assign
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );

  const emailDialog = (
    <Dialog
      open={emailTarget !== null}
      onOpenChange={(open) => {
        if (!open) closeChangeEmail();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change email</DialogTitle>
        </DialogHeader>
        {emailTarget ? (
          <>
            <p className="text-[12px] text-ink-muted">
              Update the sign-in email for{' '}
              <span className="font-medium text-ink">{emailTarget.name}</span>. They will use
              this address next time they log in.
            </p>
            <div>
              <Label htmlFor="people-change-email" className="text-[12px] text-ink-muted">
                New email
              </Label>
              <Input
                id="people-change-email"
                type="email"
                value={emailDraft}
                onChange={(e) => setEmailDraft(e.target.value)}
                className="mt-1.5 h-10 font-mono text-[13px]"
                // eslint-disable-next-line jsx-a11y/no-autofocus -- deliberate: focuses the first field when this form opens
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeChangeEmail} disabled={emailSaving}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={emailSaving}
                className="gap-2"
                onClick={() => void onChangeEmail()}
              >
                {emailSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                Save email
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );

  const dangerDialogs = (
    <>
      <PersonAccessDialog person={accessTarget} people={peopleQuery.data ?? []} onClose={() => setAccessTarget(null)} />
      <Dialog open={leaveTarget !== null} onOpenChange={(open) => !open && setLeaveTarget(null)}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{leaveTarget ? `Leave for ${leaveTarget.name}` : 'Leave'}</DialogTitle>
          </DialogHeader>
          {leaveTarget ? <LeaveEditor profileId={leaveTarget.id} onSaved={() => setLeaveTarget(null)} /> : null}
        </DialogContent>
      </Dialog>
      <DangerConfirm
        open={!!deleteTarget}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : undefined)}
        title={deleteTarget ? `Delete ${deleteTarget.name}?` : 'Delete person?'}
        body={deleteTarget ? `${deleteTarget.email} loses access at once. This cannot be undone.` : undefined}
        word="DELETE"
        confirm="Delete person"
        onConfirm={async () => {
          if (deleteTarget) await confirmDelete(deleteTarget);
        }}
      />
      <DangerConfirm
        open={!!resetTarget}
        onOpenChange={(open) => (!open ? setResetTarget(null) : undefined)}
        title={resetTarget ? `Reset two-step sign-in for ${resetTarget.name}?` : 'Reset two-step sign-in?'}
        body="They sign in with the password only until they set two-step up again."
        word="RESET"
        confirm="Reset two-step"
        icon={KeyRound}
        onConfirm={async () => {
          if (resetTarget) await confirmResetTwoStep(resetTarget);
        }}
      />
      <DangerConfirm
        open={!!roleTarget}
        onOpenChange={(open) => (!open ? setRoleTarget(null) : undefined)}
        title={
          roleTarget
            ? roleTarget.role === 'admin'
              ? `Make ${roleTarget.person.name} a firm admin?`
              : `Remove ${roleTarget.person.name} as firm admin?`
            : 'Change role?'
        }
        body={
          roleTarget?.role === 'admin'
            ? 'They see every client and can manage people and settings. Their access starts on the Admin role.'
            : 'They become a project manager and start on the Manager role. You can pick who they report to after.'
        }
        word={roleTarget?.role === 'admin' ? 'ADMIN' : 'REMOVE'}
        confirm={roleTarget?.role === 'admin' ? 'Make admin' : 'Remove admin'}
        icon={roleTarget?.role === 'admin' ? ShieldPlus : ShieldMinus}
        onConfirm={async () => {
          if (roleTarget) await confirmRoleChange(roleTarget.person, roleTarget.role);
        }}
      />
    </>
  );

  return { assignDialog, emailDialog, dangerDialogs, reportsToDialog };
}

export type FirmPeopleDialogs = ReturnType<typeof createFirmPeopleDialogs>;
