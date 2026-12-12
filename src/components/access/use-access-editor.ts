'use client';

import { useEffect, useState } from 'react';
import { useAccessRoles, useSavePersonAccess, type AccessRoleDto } from '@/hooks/use-access-admin';
import { useMyAccess } from '@/hooks/use-my-access';
import type { AccessLevel } from '@/lib/access/catalog';
import { normaliseKeys } from '@/lib/access/effective';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';

/** Hooks behind the access editor (docs/specs/access-control/PLAN.md). */

/** A picked access role and the exact boxes ticked on top of it. */
export interface AccessChoice {
  roleId: string;
  keys: string[];
}

/** The system role of a level: the default role for a new person at that level. */
export function defaultRoleFor(roles: readonly AccessRoleDto[], level: AccessLevel): AccessRoleDto | undefined {
  return roles.find((r) => r.systemKey === level);
}

/** The admin's own keys, which cap what they can give; null for the super admin (no cap). */
export function useEditorKeys(): readonly string[] | null {
  const me = useMyAccess();
  if (!me.holder || me.holder.role === 'super_admin') return null;
  return me.holder.access ?? [];
}

/**
 * The access part of a Create person form. Picking the level (role) ticks that level's system
 * role; the admin may pick another role and tick more boxes. `apply` saves it for the new account
 * after the create call succeeds; it does nothing when the admin kept the level's defaults.
 */
export function useNewPersonAccess(level: AccessLevel | null, enabled: boolean) {
  const roles = useAccessRoles(enabled && level !== null);
  const save = useSavePersonAccess();
  const [choice, setChoice] = useState<AccessChoice | null>(null);
  const fallback = level && roles.data ? defaultRoleFor(roles.data, level) : undefined;

  useEffect(() => {
    if (!level || !fallback) {
      setChoice(null);
      return;
    }
    setChoice({ roleId: fallback.id, keys: normaliseKeys(fallback.keys, level) });
    // Reset when the level changes or the roles first arrive, not on every roles refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, fallback?.id]);

  const apply = async (userId: string | undefined): Promise<boolean> => {
    if (!userId || !choice || !level || !fallback) return true;
    const untouched = choice.roleId === fallback.id && choice.keys.join() === normaliseKeys(fallback.keys, level).join();
    if (untouched) return true;
    try {
      const res = await save.mutateAsync({ userId, accessRoleId: choice.roleId, keys: choice.keys });
      // Roles plus: a firm admin's access change waits for the super admin.
      if (res.access.pending) toastSuccess('Access sent for approval', 'The level\'s default access applies until then.');
      return true;
    } catch (err) {
      toastError('Person added, but access was not saved', errorMessage(err));
      return false;
    }
  };

  return { level, roles, choice, setChoice, apply };
}

