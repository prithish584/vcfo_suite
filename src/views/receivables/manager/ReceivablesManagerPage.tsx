import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requireAuth } from '@/auth/guards';
import { listMySheets } from '@/db/repositories/receivables';
import { EmptyState } from '@/components/ui/empty-state';
import { receivablesExternal } from '@/lib/receivables/external';
import { isReceivablesStaffRole } from '@/lib/receivables/roles';
import { ReceivablesManager } from '@/views/receivables/manager/ReceivablesManager';

/**
 * Receivables inside the staff shell (owner taste pass, 4 Dec 2026): `<shell>/receivables` renders
 * the workspace like MIS, with the shell's sidebar and top bar. A person on no sheet sees one
 * centred line, "! Not assigned to you"; there is no back link, since the shell is
 * still there. The repository decides which sheets the caller may edit.
 */
export async function ReceivablesManagerPage({ shellBase, searchParams }: { shellBase: string; searchParams: Promise<{ sheet?: string }> }) {
  const guard = await requireAuth();
  if (guard.ok === false) redirect(`/login?next=${encodeURIComponent(`${shellBase}/receivables`)}`);
  const { ctx } = guard;
  if (!isReceivablesStaffRole(ctx.role)) return <Unassigned />;

  const sheets = await listMySheets(ctx);
  if (!sheets.length) return <Unassigned />;

  const q = await searchParams;
  const sheetId = sheets.find((s) => s.id === q.sheet)?.id ?? sheets[0].id;
  return (
    <Suspense>
      <ReceivablesManager
        sheets={sheets.map((s) => ({ id: s.id, name: s.name, clientOrgName: s.clientOrgName }))}
        sheetId={sheetId}
        userName={ctx.name}
        homeHref={shellBase}
        settingsHref={`${shellBase}/settings`}
        external={receivablesExternal()}
        inShell
      />
    </Suspense>
  );
}

function Unassigned() {
  return (
    <div className="p-4 md:p-6">
      <EmptyState tone="notice" title="Not assigned to you" />
    </div>
  );
}

/** The staff shell segment of a receivables role. */
export function receivablesShellBase(role: string): string {
  if (role === 'super_admin') return '/app/super';
  if (role === 'admin') return '/app/admin';
  if (role === 'intern') return '/app/lead';
  return '/app/manager';
}
