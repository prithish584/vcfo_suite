'use client';

import { useEffect, useState } from 'react';
import { Copy, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { AccessGrid, AccessGridLegend } from '@/components/access/AccessGrid';
import {
  useAccessRoles,
  useClonePersonAccess,
  usePersonAccess,
  useSavePersonAccess,
  type AccessRoleDto,
  type PersonAccessDto,
} from '@/hooks/use-access-admin';
import { ClientLimitPicker } from '@/components/access/ClientLimitPicker';
import { Chip } from '@/components/ui/spectrum-chip';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { useApp } from '@/context/AppContext';
import { useEditorKeys, type AccessChoice, type useNewPersonAccess } from '@/components/access/use-access-editor';
import type { AccessLevel } from '@/lib/access/catalog';
import { normaliseKeys } from '@/lib/access/effective';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';

/**
 * Pick an access role, then tick or untick boxes on top of it (docs/specs/access-control/PLAN.md,
 * "Admin creates a new person"). Choosing a role ticks its boxes; changes after that are this
 * person's own extras and removals. Used inside Create person and the person's Access dialog.
 */

export function AccessEditor({
  level,
  roles,
  value,
  onChange,
  disabled,
}: {
  level: AccessLevel;
  roles: readonly AccessRoleDto[];
  value: AccessChoice;
  onChange: (next: AccessChoice) => void;
  disabled?: boolean;
}) {
  const editorKeys = useEditorKeys();
  const role = roles.find((r) => r.id === value.roleId);
  const base = role ? normaliseKeys(role.keys, level) : [];
  const customised = role ? base.join() !== normaliseKeys(value.keys, level).join() : false;

  const pickRole = (id: string) => {
    const next = roles.find((r) => r.id === id);
    if (next) onChange({ roleId: id, keys: normaliseKeys(next.keys, level) });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Label className="text-[12px]">Access role</Label>
          <Select value={value.roleId} onValueChange={pickRole} disabled={disabled}>
            <SelectTrigger className="mt-1" aria-label="Access role">
              <SelectValue placeholder="Pick a role" />
            </SelectTrigger>
            <SelectContent>
              {roles.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                  {r.systemKey ? '' : ' (custom)'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {customised ? (
          <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={disabled} onClick={() => role && pickRole(role.id)}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset to {role?.name}
          </Button>
        ) : null}
      </div>
      <AccessGridLegend level={level} showDiff />
      <div className="max-h-[46vh] overflow-y-auto">
        <AccessGrid
          level={level}
          value={value.keys}
          base={base}
          editorKeys={editorKeys}
          disabled={disabled || !role}
          onChange={(keys) => onChange({ roleId: value.roleId, keys })}
        />
      </div>
    </div>
  );
}

/** Someone whose access can be copied (Roles plus, clone). */
export interface AccessPersonOption {
  id: string;
  name: string;
  role: string;
}

/**
 * A person's Access dialog: their role, boxes and client limit. Firm admins only. The super admin's
 * save applies at once; a firm admin's save waits for the super admin (roles plus, owner Q4).
 * "Copy from" copies another person's whole access in one step, through the same rule.
 */
export function PersonAccessDialog({
  person,
  people = [],
  onClose,
}: {
  person: { id: string; name: string } | null;
  people?: readonly AccessPersonOption[];
  onClose: () => void;
}) {
  const { user } = useApp();
  const roles = useAccessRoles(Boolean(person));
  const current = usePersonAccess(person?.id ?? null);
  const save = useSavePersonAccess();
  const clone = useClonePersonAccess();
  const [choice, setChoice] = useState<AccessChoice | null>(null);
  const [clients, setClients] = useState<string[] | null>(null);
  const [tab, setTab] = useState<'modules' | 'clients'>('modules');
  const [copyFrom, setCopyFrom] = useState('');
  const applies = user?.role === 'super_admin';

  useEffect(() => {
    if (current.data) {
      setChoice({ roleId: current.data.accessRoleId, keys: current.data.keys });
      setClients(current.data.clientIds);
    }
  }, [current.data]);

  useEffect(() => {
    if (!person) {
      setChoice(null);
      setClients(null);
      setTab('modules');
      setCopyFrom('');
    }
  }, [person]);

  const done = (access: PersonAccessDto) => {
    if (access.pending && !applies) toastSuccess('Sent for approval', person?.name);
    else toastSuccess('Access saved', person?.name);
    onClose();
  };

  const onSave = async () => {
    if (!person || !choice) return;
    try {
      const res = await save.mutateAsync({ userId: person.id, accessRoleId: choice.roleId, keys: choice.keys, clientIds: clients });
      done(res.access);
    } catch (err) {
      toastError('Access not saved', errorMessage(err));
    }
  };

  const onCopy = async () => {
    if (!person || !copyFrom) return;
    try {
      const res = await clone.mutateAsync({ userId: person.id, fromUserId: copyFrom });
      done(res.access);
    } catch (err) {
      toastError('Access not copied', errorMessage(err));
    }
  };

  const loading = roles.isPending || current.isPending;
  const failed = roles.isError || current.isError;
  const busy = save.isPending || clone.isPending;
  const limitsClients = current.data ? current.data.level !== 'admin' : false;
  const copyOptions = people.filter((p) => p.id !== person?.id && p.id !== user?.id && (p.role === 'admin' || p.role === 'manager' || p.role === 'intern'));
  const pending = current.data?.pending ?? null;

  return (
    <Dialog open={person !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Access · {person?.name}</DialogTitle>
        </DialogHeader>
        {failed ? (
          <EmptyState tone="notice" title={errorMessage(roles.error ?? current.error, 'Access could not load')} />
        ) : loading || !choice || !current.data || !roles.data ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-ink-muted" />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {pending ? (
              <p className="flex items-center gap-2 text-[13px] text-ink-2">
                <Chip raw fixed tone="warn">
                  Waiting for approval
                </Chip>
                {pending.requestedByName} · {pending.roleName}
              </p>
            ) : null}
            {copyOptions.length > 0 ? (
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Label className="text-[12px]">Copy from</Label>
                  <Select value={copyFrom} onValueChange={setCopyFrom} disabled={busy}>
                    <SelectTrigger className="mt-1" aria-label="Copy access from">
                      <SelectValue placeholder="Pick a person" />
                    </SelectTrigger>
                    <SelectContent>
                      {copyOptions.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={!copyFrom || busy} onClick={() => void onCopy()}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
              </div>
            ) : null}
            {limitsClients ? (
              <SpectrumTabs
                label="Access"
                items={[
                  { key: 'modules', label: 'Modules' },
                  { key: 'clients', label: 'Clients', count: clients ? clients.length : undefined },
                ]}
                value={tab}
                onChange={(k) => setTab(k === 'clients' ? 'clients' : 'modules')}
              />
            ) : null}
            {tab === 'clients' && limitsClients ? (
              <ClientLimitPicker value={clients} onChange={setClients} disabled={busy} />
            ) : (
              <AccessEditor level={current.data.level} roles={roles.data} value={choice} onChange={setChoice} disabled={busy} />
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!choice || busy} className="gap-2" onClick={() => void onSave()}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {applies ? 'Save' : 'Send for approval'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NewPersonAccessFields({ state, disabled }: { state: ReturnType<typeof useNewPersonAccess>; disabled?: boolean }) {
  if (!state.level) return null;
  if (state.roles.isError) return <EmptyState tone="notice" title="Access roles could not load. The level's default access applies." />;
  if (!state.roles.data || !state.choice) {
    return (
      <div className="grid h-16 place-items-center">
        <Loader2 className="h-4 w-4 animate-spin text-ink-muted" />
      </div>
    );
  }
  return <AccessEditor level={state.level} roles={state.roles.data} value={state.choice} onChange={state.setChoice} disabled={disabled} />;
}
