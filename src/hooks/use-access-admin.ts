'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccessLevel } from '@/lib/access/catalog';
import { MY_ACCESS_QUERY_KEY } from '@/hooks/use-my-access';
import { goToAppPage } from '@/lib/app-home-nav';

/** The admin side of access control: roles and one person's boxes (docs/specs/access-control/PLAN.md). */

export interface AccessRoleDto {
  id: string;
  name: string;
  description: string | null;
  systemKey: AccessLevel | null;
  keys: string[];
  people: number;
  updatedAt: string;
}

export interface PersonAccessDto {
  userId: string;
  name: string;
  email: string;
  level: AccessLevel;
  accessRoleId: string;
  roleName: string;
  roleKeys: string[];
  added: string[];
  removed: string[];
  keys: string[];
  /** Roles plus: engagement ids the person is limited to; null means every client. */
  clientIds: string[] | null;
  /** Roles plus: a change waiting for the super admin. */
  pending: AccessChangeDto | null;
}

export interface AccessChangeDto {
  id: string;
  targetUserId: string;
  targetName: string;
  requestedBy: string;
  requestedByName: string;
  kind: 'set' | 'clone';
  cloneFromName: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'replaced';
  roleName: string;
  gained: string[];
  lost: string[];
  clientIds: string[] | null;
  clientsBefore: string[] | null;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
}

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? 'request_failed');
  return data;
}

const send = <T>(url: string, method: string, body?: unknown): Promise<T> =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then((res) => readJson<T>(res));

export const ACCESS_ROLES_QUERY_KEY = ['access-roles'] as const;

export function useAccessRoles(enabled = true) {
  return useQuery({
    queryKey: ACCESS_ROLES_QUERY_KEY,
    enabled,
    queryFn: async () => (await readJson<{ roles: AccessRoleDto[] }>(await fetch('/api/access/roles'))).roles,
  });
}

function useInvalidateAccess() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ACCESS_ROLES_QUERY_KEY });
    void qc.invalidateQueries({ queryKey: ['person-access'] });
    void qc.invalidateQueries({ queryKey: MY_ACCESS_QUERY_KEY });
    void qc.invalidateQueries({ queryKey: ACCESS_CHANGES_QUERY_KEY });
  };
}

export function useSaveAccessRole() {
  const invalidate = useInvalidateAccess();
  return useMutation({
    mutationFn: (input: { id?: string; name: string; description?: string | null; keys: string[] }) =>
      input.id
        ? send<{ role: AccessRoleDto }>(`/api/access/roles/${input.id}`, 'PATCH', { name: input.name, description: input.description, keys: input.keys })
        : send<{ role: AccessRoleDto }>('/api/access/roles', 'POST', { name: input.name, description: input.description, keys: input.keys }),
    onSuccess: invalidate,
  });
}

export function useDeleteAccessRole() {
  const invalidate = useInvalidateAccess();
  return useMutation({
    mutationFn: (input: string | { id: string; moveTo?: string | null }) => {
      const { id, moveTo } = typeof input === 'string' ? { id: input, moveTo: null } : input;
      const query = moveTo ? `?moveTo=${encodeURIComponent(moveTo)}` : '';
      return send<{ ok: true; moved?: number }>(`/api/access/roles/${id}${query}`, 'DELETE');
    },
    onSuccess: invalidate,
  });
}

export function usePersonAccess(userId: string | null) {
  return useQuery({
    queryKey: ['person-access', userId],
    enabled: Boolean(userId),
    queryFn: async () => (await readJson<{ access: PersonAccessDto }>(await fetch(`/api/access/people/${userId}`))).access,
  });
}

export function useSavePersonAccess() {
  const invalidate = useInvalidateAccess();
  return useMutation({
    mutationFn: (input: { userId: string; accessRoleId: string; keys: string[]; clientIds?: string[] | null }) =>
      send<{ access: PersonAccessDto }>(`/api/access/people/${input.userId}`, 'PUT', {
        accessRoleId: input.accessRoleId,
        keys: input.keys,
        ...(input.clientIds !== undefined ? { clientIds: input.clientIds } : {}),
      }),
    onSuccess: invalidate,
  });
}

/** Roles plus: copy another person's access to this person in one step. */
export function useClonePersonAccess() {
  const invalidate = useInvalidateAccess();
  return useMutation({
    mutationFn: (input: { userId: string; fromUserId: string }) =>
      send<{ access: PersonAccessDto }>(`/api/access/people/${input.userId}/clone`, 'POST', { fromUserId: input.fromUserId }),
    onSuccess: invalidate,
  });
}

export const ACCESS_CHANGES_QUERY_KEY = ['access-changes'] as const;

/** Roles plus: access changes waiting for the super admin. */
export function useAccessChanges(enabled = true) {
  return useQuery({
    queryKey: ACCESS_CHANGES_QUERY_KEY,
    enabled,
    queryFn: async () => (await readJson<{ changes: AccessChangeDto[] }>(await fetch('/api/access/changes'))).changes,
  });
}

export function useDecideAccessChange() {
  const invalidate = useInvalidateAccess();
  return useMutation({
    mutationFn: (input: { id: string; decision: 'approve' | 'reject'; note?: string | null }) =>
      send<{ change: AccessChangeDto }>(`/api/access/changes/${input.id}`, 'POST', { decision: input.decision, note: input.note ?? null }),
    onSuccess: invalidate,
  });
}

/** Roles plus: start viewing the app as a person (read only), then open their workspace. */
export async function startViewAs(userId: string): Promise<void> {
  await send<{ ok: true }>('/api/access/view-as', 'POST', { userId });
  // A full load: the shell reads the view, and the proxy lets the admin into that workspace.
  goToAppPage('/');
}
