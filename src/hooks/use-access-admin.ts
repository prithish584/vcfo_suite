'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccessLevel } from '@/lib/access/catalog';
import { MY_ACCESS_QUERY_KEY } from '@/hooks/use-my-access';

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
    mutationFn: (id: string) => send<{ ok: true }>(`/api/access/roles/${id}`, 'DELETE'),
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
    mutationFn: (input: { userId: string; accessRoleId: string; keys: string[] }) =>
      send<{ access: PersonAccessDto }>(`/api/access/people/${input.userId}`, 'PUT', { accessRoleId: input.accessRoleId, keys: input.keys }),
    onSuccess: invalidate,
  });
}
