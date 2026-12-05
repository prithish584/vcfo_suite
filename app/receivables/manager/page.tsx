import { redirect } from 'next/navigation';
import { requireAuth } from '@/auth/guards';
import { roleHomePath } from '@/lib/auth-routes';
import { isReceivablesStaffRole } from '@/lib/receivables/roles';
import { receivablesShellBase } from '@/views/receivables/manager/ReceivablesManagerPage';

export const dynamic = 'force-dynamic';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * /receivables/manager now opens Receivables inside the staff shell (owner taste pass, 4 Dec 2026),
 * keeping the query (sheet, tab, filters, the Outlook connect result). Old links, emails and the
 * Outlook return path still land here. Print and statement pages stay under this path.
 */
export default async function ReceivablesManagerRedirect({ searchParams }: Props) {
  const guard = await requireAuth();
  if (guard.ok === false) redirect('/login?next=/receivables/manager');
  const { ctx } = guard;
  if (!isReceivablesStaffRole(ctx.role)) redirect(roleHomePath(ctx.role));
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === 'string') q.set(key, value);
    else if (Array.isArray(value)) value.forEach((v) => q.append(key, v));
  }
  const query = q.toString();
  redirect(`${receivablesShellBase(ctx.role)}/receivables${query ? `?${query}` : ''}`);
}
