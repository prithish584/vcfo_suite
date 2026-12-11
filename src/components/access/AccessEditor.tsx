'use client';

import { useEffect, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { AccessGrid, AccessGridLegend } from '@/components/access/AccessGrid';
import { useAccessRoles, usePersonAccess, useSavePersonAccess, type AccessRoleDto } from '@/hooks/use-access-admin';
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

/** A person's Access dialog: their role and boxes, saved at once. Firm admins only. */
export function PersonAccessDialog({
  person,
  onClose,
}: {
  person: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const roles = useAccessRoles(Boolean(person));
  const current = usePersonAccess(person?.id ?? null);
  const save = useSavePersonAccess();
  const [choice, setChoice] = useState<AccessChoice | null>(null);

  useEffect(() => {
    if (current.data) setChoice({ roleId: current.data.accessRoleId, keys: current.data.keys });
  }, [current.data]);

  useEffect(() => {
    if (!person) setChoice(null);
  }, [person]);

  const onSave = async () => {
    if (!person || !choice) return;
    try {
      await save.mutateAsync({ userId: person.id, accessRoleId: choice.roleId, keys: choice.keys });
      toastSuccess('Access saved', person.name);
      onClose();
    } catch (err) {
      toastError('Access not saved', errorMessage(err));
    }
  };

  const loading = roles.isPending || current.isPending;
  const failed = roles.isError || current.isError;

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
          <AccessEditor level={current.data.level} roles={roles.data} value={choice} onChange={setChoice} disabled={save.isPending} />
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!choice || save.isPending} className="gap-2" onClick={() => void onSave()}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save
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
