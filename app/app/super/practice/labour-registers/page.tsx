import { notFound } from 'next/navigation';

import { requireAuth } from '@/auth/guards';
import { listEngagements } from '@/db/repositories/engagements';
import { listBatches } from '@/db/repositories/labour-registers';
import { isIncorporated } from '@/lib/compliance/incorporation-state';
import { BatchPage } from '@/views/labour-registers/BatchPage';
import { LabourRegistersPage } from '@/views/labour-registers/LabourRegistersPage';
import { loadBatchView } from '@/views/labour-registers/load-batch';
import { loadCodeRulesView } from '@/views/labour-registers/load-code-rules';
import { CodeRulesPage } from '@/views/labour-registers/CodeRulesPage';
import { loadVerificationView } from '@/views/labour-registers/load-verification';
import { VerificationPage } from '@/views/labour-registers/VerificationPage';
import { UPLOAD_SLOTS } from '@/lib/labour-registers/parse';
import { loadMappingView } from '@/views/labour-registers/load-mapping';
import { MappingPage } from '@/views/labour-registers/MappingPage';
import { pageMetadata } from '@/lib/shell/page-metadata';
import { engagementsWithServiceOff } from '@/db/repositories/scope-services';

export const metadata = pageMetadata('Labour registers', 'Statutory labour registers, state by state');

/**
 * Route shell only. `?state=` and `?period=` carry the picker's choice across a refresh, and
 * `?batch=` opens one batch: its provenance, its close and its registers.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === 'string' ? (params[key] as string) : undefined);

  /* `?codes=1` opens the tracker of where each state has got to under the four codes. It
     belongs to no batch either: which rules govern Karnataka is the same question for every
     client in Karnataka. */
  if (one('codes')) {
    const guard = await requireAuth();
    if (!guard.ok) notFound();
    return <CodeRulesPage view={await loadCodeRulesView(guard.ctx)} shellBase="/app/super/practice" />;
  }

  /* `?verify=1` opens the layout-verification register. It belongs to no batch and no client:
     whether a form matches what the rules prescribe is the same question for everybody. */
  if (one('verify')) {
    const guard = await requireAuth();
    if (!guard.ok) notFound();
    return <VerificationPage view={await loadVerificationView(guard.ctx)} shellBase="/app/super/practice" />;
  }

  const batchId = one('batch');
  if (batchId) {
    const guard = await requireAuth();
    if (!guard.ok) notFound();

    /* `?map=` opens the column reconciliation for one slot of that batch. */
    const slot = one('map');
    if (slot && (UPLOAD_SLOTS as readonly string[]).includes(slot)) {
      const mapping = await loadMappingView(guard.ctx, batchId, slot as 'paysheet');
      if (!mapping) notFound();
      return <MappingPage view={mapping} shellBase="/app/super/practice" />;
    }

    const view = await loadBatchView(guard.ctx, batchId);
    if (!view) notFound();
    return <BatchPage view={view} canAttest={true} shellBase="/app/super/practice" />;
  }

  /* Opening a batch needs a client as well as a state, and this screen is state-first, so the
     clients this preparer can reach are listed here and chosen on the page. */
  const guard = await requireAuth();
  /* A client whose Scope tab turns labour registers off is not listed. */
  const off = guard.ok ? await engagementsWithServiceOff('svc-labour-registers') : new Set<string>();
  const all = guard.ok ? (await listEngagements(guard.ctx)).filter((e) => !off.has(e.id)) : [];
  /* The page disables Open, with the reason, for a company that is not incorporated yet. */
  const engagements = all.map((e) => ({ id: e.id, name: e.companyName, incorporated: isIncorporated(e), incorporationDate: e.incorporationDate ?? null }));

  /* Batches already opened, so last month is reachable without opening it again. */
  const byId = new Map(all.map((e) => [e.id, e.companyName]));
  const recent = guard.ok
    ? (await listBatches(guard.ctx)).slice(0, 6).map((b) => ({
        id: b.id,
        stateCode: b.stateCode,
        periodFrom: b.periodFrom,
        status: b.status,
        client: byId.get(b.engagementId) ?? 'Client',
      }))
    : [];

  return (
    <LabourRegistersPage
      shellBase="/app/super/practice"
      stateCode={one('state')}
      period={one('period')}
      canPrepare={true}
      engagements={engagements}
      lockedClientId={one('client')}
      recent={recent}
    />
  );
}
