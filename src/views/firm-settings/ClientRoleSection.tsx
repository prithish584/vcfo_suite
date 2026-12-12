'use client';

import { useEffect, useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SkeletonRows } from '@/components/ui/empty-state';
import { useClientRole, useSaveClientRole } from '@/hooks/use-client-role';
import { ALL_PORTAL_KEYS, portalCardOn, portalKey } from '@/lib/access/client-portal';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';

/**
 * Firm settings › Roles › "Client role" (docs/specs/access-control/ONE-APP.md, P6). One box per
 * client Home card. Until the firm saves, every card is on. The boxes only hide cards on the
 * client's Home; the client's own data rules do not change.
 */
export function ClientRoleSection({ canEdit }: { canEdit: boolean }) {
  const role = useClientRole();
  const save = useSaveClientRole();
  const [keys, setKeys] = useState<string[] | null>(null);

  // Start from the saved role; with no saved role every card starts ticked.
  useEffect(() => {
    if (role.ready && keys === null) setKeys(role.keys ?? [...ALL_PORTAL_KEYS]);
  }, [role.ready, role.keys, keys]);

  const toggle = (id: string, on: boolean) =>
    setKeys((cur) => {
      const set = new Set(cur ?? []);
      if (on) set.add(portalKey(id));
      else set.delete(portalKey(id));
      return ALL_PORTAL_KEYS.filter((k) => set.has(k));
    });

  return (
    <DashSection title="Client role" meta="Cards on the client Home">
      {!role.ready || keys === null ? (
        <SkeletonRows rows={4} />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-ink-muted">Untick a card to hide it from every client&apos;s Home. Their data and pages do not change.</p>
          <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
            {role.cards.map((c) => (
              <li key={c.id}>
                <label className="flex items-center gap-2 text-[13.5px] text-ink">
                  <Checkbox
                    checked={portalCardOn(keys, c.id)}
                    disabled={!canEdit || save.isPending}
                    onCheckedChange={(v) => toggle(c.id, v === true)}
                    aria-label={c.label}
                  />
                  {c.label}
                </label>
              </li>
            ))}
          </ul>
          {canEdit ? (
            <div>
              <Button
                disabled={save.isPending}
                onClick={async () => {
                  try {
                    await save.mutateAsync(keys);
                    toastSuccess('Client role saved');
                  } catch (err) {
                    toastError('Not saved', errorMessage(err));
                  }
                }}
              >
                Save client role
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </DashSection>
  );
}
