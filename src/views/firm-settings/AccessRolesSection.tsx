'use client';

import { useState, type FormEvent } from 'react';
import { Copy, KeyRound, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { EFilingGrid, type EFilingColumn } from '@/components/dash/EFilingGrid';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Chip } from '@/components/ui/spectrum-chip';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state';
import { DangerConfirm } from '@/components/ui/danger-confirm';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FilterSelect } from '@/components/ui/native-select';
import { AccessGrid } from '@/components/access/AccessGrid';
import { useEditorKeys } from '@/components/access/use-access-editor';
import { useAccessRoles, useDeleteAccessRole, useSaveAccessRole, type AccessRoleDto } from '@/hooks/use-access-admin';
import { ACCESS_MODULES } from '@/lib/access/catalog';
import { canOpen } from '@/lib/access/effective';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';

/**
 * Firm settings > Profiles (Zoho-style profiles; docs/specs/access-control/PLAN.md). A profile is a
 * named set of boxes (View, Create, Edit, Delete, Approve, Export per module); the code calls it an
 * access role. One row per profile: the three default profiles (boxes editable, name fixed) and the
 * custom ones (new, clone, rename, delete). Deleting a profile that people use moves them to
 * another profile first (super admin only). A person's own extras are set on People > a person.
 */

type Draft = { id?: string; name: string; keys: string[]; system: boolean };

function moduleCount(keys: readonly string[]): number {
  return ACCESS_MODULES.filter((m) => canOpen({ role: 'admin', access: keys }, m.id)).length;
}

export function AccessRolesSection({ canEdit, isSuper = false }: { canEdit: boolean; isSuper?: boolean }) {
  const roles = useAccessRoles();
  const remove = useDeleteAccessRole();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<AccessRoleDto | null>(null);

  const columns: EFilingColumn<AccessRoleDto>[] = [
    {
      key: 'name',
      header: 'Profile',
      render: (r) => (
        <span className="flex items-center gap-2">
          <span className="font-medium text-ink">{r.name}</span>
          {r.systemKey ? (
            <Chip raw fixed tone="idle">
              Default
            </Chip>
          ) : null}
        </span>
      ),
    },
    { key: 'people', header: 'People', width: '80px', align: 'center', render: (r) => <span className="mono">{r.people}</span> },
    {
      key: 'modules',
      header: 'Modules',
      width: '90px',
      align: 'center',
      render: (r) => (
        <span className="mono">
          {moduleCount(r.keys)}/{ACCESS_MODULES.length}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: '132px',
      align: 'right',
      render: (r) =>
        canEdit ? (
          <span className="flex justify-end gap-0.5">
            <Button
              size="sm"
              variant="quiet"
              aria-label={`Edit ${r.name}`}
              // Only the super admin (the owner) changes the Admin role's boxes.
              disabled={r.systemKey === 'admin' && !isSuper}
              title={r.systemKey === 'admin' && !isSuper ? 'Only the super admin can change the Admin profile' : undefined}
              onClick={() => setDraft({ id: r.id, name: r.name, keys: r.keys, system: Boolean(r.systemKey) })}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="quiet" aria-label={`Copy ${r.name}`} onClick={() => setDraft({ name: `${r.name} copy`, keys: r.keys, system: false })}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
            {r.systemKey ? null : (
              <Button size="sm" variant="quiet" aria-label={`Delete ${r.name}`} onClick={() => setDeleting(r)}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </span>
        ) : null,
    },
  ];

  return (
    <DashSection
      title="Profiles"
      headIcon={{ icon: KeyRound, tone: 'violet' }}
      meta={roles.data ? String(roles.data.length) : undefined}
      right={
        canEdit ? (
          <Button size="sm" onClick={() => setDraft({ name: '', keys: [], system: false })}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            New profile
          </Button>
        ) : null
      }
      flush
    >
      {roles.isPending ? (
        <SkeletonRows rows={3} className="p-2" />
      ) : roles.isError ? (
        <div className="p-2">
          <EmptyState title={errorMessage(roles.error, 'Profiles could not load')} action={<Button size="sm" variant="outline" onClick={() => void roles.refetch()}>Try again</Button>} />
        </div>
      ) : (
        <EFilingGrid caption="Profiles" columns={columns} rows={roles.data} rowKey={(r) => r.id} minWidth={420} empty="No profiles yet" />
      )}
      <RoleDialog draft={draft} onClose={() => setDraft(null)} />
      <DeleteProfileDialog profile={deleting} profiles={roles.data ?? []} isSuper={isSuper} onClose={() => setDeleting(null)} remove={remove} />
    </DashSection>
  );
}

/**
 * Delete a profile (Zoho: "transfer users to another profile, then delete"). Unused: type DELETE.
 * In use: pick where its people go first; only the super admin may move people.
 */
function DeleteProfileDialog({
  profile,
  profiles,
  isSuper,
  onClose,
  remove,
}: {
  profile: AccessRoleDto | null;
  profiles: AccessRoleDto[];
  isSuper: boolean;
  onClose: () => void;
  remove: ReturnType<typeof useDeleteAccessRole>;
}) {
  const [moveTo, setMoveTo] = useState('default');
  const inUse = (profile?.people ?? 0) > 0;
  const targets = [
    { value: 'default', label: 'Their role default (Project lead, Manager or Admin)' },
    ...profiles.filter((p) => p.id !== profile?.id && !p.systemKey).map((p) => ({ value: p.id, label: p.name })),
  ];
  const body = !profile ? null : !inUse ? (
    'Nobody uses this profile.'
  ) : !isSuper ? (
    `${profile.people} people use it. Only the super admin can move them to another profile.`
  ) : (
    <span className="flex flex-col gap-2">
      <span>
        {profile.people} people use it. Move them to another profile, then delete it. Their own extra boxes stay.
      </span>
      <FilterSelect size="md" aria-label="Move people to" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} options={targets} />
    </span>
  );
  return (
    <DangerConfirm
      open={profile !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={profile ? `Delete ${profile.name}?` : 'Delete profile?'}
      body={body}
      word="DELETE"
      confirm={inUse ? 'Move people and delete' : 'Delete profile'}
      onConfirm={async () => {
        if (!profile) return;
        if (inUse && !isSuper) {
          toastError('Profile not deleted', 'Only the super admin can move people to another profile');
          return;
        }
        try {
          const res = await remove.mutateAsync({ id: profile.id, moveTo: inUse ? moveTo : null });
          toastSuccess('Profile deleted', res.moved ? `${profile.name}: ${res.moved} people moved` : profile.name);
          onClose();
        } catch (err) {
          toastError('Profile not deleted', errorMessage(err));
        }
      }}
    />
  );
}

function RoleDialog({ draft, onClose }: { draft: Draft | null; onClose: () => void }) {
  return (
    <Dialog open={draft !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-3xl">
        {draft ? <RoleForm key={draft.id ?? `new:${draft.name}`} draft={draft} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function RoleForm({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const save = useSaveAccessRole();
  const editorKeys = useEditorKeys();
  const [name, setName] = useState(draft.name);
  const [keys, setKeys] = useState<string[]>(draft.keys);
  const valid = name.trim().length >= 2;
  // Why Save is off; the reason moves to the name box.
  const blocker = firstBlocker([{ when: !valid, reason: name.trim() ? 'Use at least 2 characters' : 'Name the role', to: 'role-name' }]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    try {
      await save.mutateAsync({ id: draft.id, name: name.trim(), keys });
      toastSuccess(draft.id ? 'Profile saved' : 'Profile created', name.trim());
      onClose();
    } catch (err) {
      toastError('Profile not saved', errorMessage(err));
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <DialogHeader>
        <DialogTitle>{draft.id ? `Edit ${draft.name}` : 'New profile'}</DialogTitle>
      </DialogHeader>
      <div>
        <Label htmlFor="role-name" className="text-[12px]">
          Profile name
        </Label>
        <Input
          id="role-name"
          className="mt-1"
          value={name}
          maxLength={60}
          disabled={draft.system}
          placeholder="MIS viewer"
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <p className="text-[11.5px] text-ink-muted">A box with a lock works only for people whose role allows it. Changes apply to everyone on this profile, except their own extras.</p>
      <div className="max-h-[52vh] overflow-y-auto">
        <AccessGrid level="admin" value={keys} onChange={setKeys} editorKeys={editorKeys} disabled={save.isPending} />
      </div>
      <DialogFooter>
        <SubmitBlockNote id="role-form-why" blocker={blocker} className="sm:mr-auto" />
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={Boolean(blocker) || save.isPending} className="gap-2" aria-describedby={blocker ? 'role-form-why' : undefined}>
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {draft.id ? 'Save' : 'Create profile'}
        </Button>
      </DialogFooter>
    </form>
  );
}
