'use client';

import { FileDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { shareFactsFromState, type ShareFacts } from '@/lib/share-docs/share-facts';

type Link = { label: string; doc: string; n?: number };

function linksFor(stepId: string, facts: ShareFacts): Link[] {
  if (stepId === 'post-5') return [{ label: 'SH-1 share certificates', doc: 'sh-1' }];
  if (stepId === 'post-7') {
    return [
      { label: 'CS certificate', doc: 'fcgpr-cs-certificate' },
      { label: 'Declaration', doc: 'fcgpr-declaration' },
    ];
  }
  return facts.transfers.map((t, i) => ({ label: `SH-4 #${i + 1}${t.transferee ? ` to ${t.transferee}` : ''}`, doc: 'sh-4', n: i + 1 }));
}

const TEXT: Record<string, { title: string; help: string }> = {
  'post-5': { title: 'SH-1 share certificate drafts', help: 'One certificate for each subscriber. The directors sign them.' },
  'post-7': {
    title: 'FC-GPR drafts',
    help: 'Get both signed and upload them below. The FIRC from Share capital infusion is used, so it is not asked for again.',
  },
  'post-12': { title: 'SH-4 drafts', help: 'One SH-4 for each transfer you add below. Save the step to see a new transfer here.' },
};

/**
 * INCORPORATION › POST-5, POST-7, POST-12: staff only. Word drafts for the step and, on FC-GPR,
 * the facts the drafts take from earlier steps so the intern can check them before filing.
 */
export function ShareDocsPanel({ engagementId, stepId }: { engagementId: string; stepId: string }) {
  const { engagements, getStateForEngagement } = useApp();
  const engagement = engagements.find((e) => e.id === engagementId);
  if (!engagement) return null;
  const facts = shareFactsFromState(getStateForEngagement(engagement) as never, {
    companyName: engagement.companyName,
    incorporationDate: engagement.incorporationDate ?? null,
    parentEntityName: engagement.parentEntityName,
    parentEntityAddress: engagement.parentEntityAddress,
    parentEntityRegistrationNumber: engagement.parentEntityRegistrationNumber,
  });
  const links = linksFor(stepId, facts);
  const text = TEXT[stepId];
  const href = (l: Link) =>
    `/api/engagements/${encodeURIComponent(engagementId)}/share-documents?doc=${l.doc}${l.n ? `&n=${l.n}` : ''}`;
  const foreignShares = facts.holders.filter((h) => h.foreign).reduce((n, h) => n + (h.shares ?? 0), 0);
  const facts7: Array<[string, string]> = [
    ['Foreign investor', facts.foreignInvestor.name ?? 'Not found'],
    ['Shares to the investor', foreignShares ? String(foreignShares) : 'Not found'],
    ['Face value', facts.nominalValue ? `INR ${facts.nominalValue}` : 'Not found'],
    ['Allotment date', facts.allotmentDate ?? 'Not found'],
  ];

  return (
    <section aria-label={text?.title} className="mb-4 rounded-md border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-[14px]">
          <p className="m-0 font-medium">{text?.title}</p>
          <p className="m-0 text-[13px] text-ink-muted">{text?.help}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {links.length === 0 ? (
            <span className="text-[13px] text-ink-muted">No transfers added yet.</span>
          ) : (
            links.map((l) => (
              <Button key={`${l.doc}-${l.n ?? 0}`} size="sm" variant="outline" asChild>
                <a href={href(l)} download>
                  <FileDown className="h-4 w-4" aria-hidden /> {l.label}
                </a>
              </Button>
            ))
          )}
        </div>
      </div>
      {stepId === 'post-7' ? (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
          {facts7.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="m-0">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}
