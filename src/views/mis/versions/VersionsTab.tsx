'use client';

import { useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Modal } from '@/components/ui/modal';
import { useMisVersion, useMisVersions } from '@/hooks/use-mis';
import { compareSnapshots } from '@/lib/mis/compare';
import { DashboardView } from '../dashboard/DashboardTab';
import { monthLabel, rupees } from '../format';

/**
 * The Versions tab (wireframe 9): every Export of the month, newest first. View opens the frozen
 * dashboard exactly as it was published; Compare lists what moved since the version before.
 */
export function VersionsTab({ bookId, month }: { bookId: string; month: string }) {
  const versions = useMisVersions(bookId, month);
  const [view, setView] = useState<string | null>(null);
  const [compare, setCompare] = useState<{ before: string; after: string } | null>(null);
  const list = versions.data ?? [];

  if (versions.isLoading) return null;
  if (!list.length) return <EmptyState title={`${monthLabel(month)} has not been exported yet. Export saves it as v1 and downloads the Excel report.`} />;

  return (
    <DashSection title="Versions" meta={monthLabel(month)}>
      <ul className="flex flex-col divide-y divide-line-soft">
        {list.map((v, i) => (
          <li key={v.id} className="flex flex-wrap items-center gap-3 py-2 text-[13.5px]">
            <strong className="w-10 font-mono text-ink">v{v.seq}</strong>
            <span className="text-ink-2">{new Date(v.publishedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            <span className="text-ink-muted">{v.publishedByName}</span>
            {v.note ? <span className="min-w-0 flex-1 truncate italic text-ink-2">{v.note}</span> : <span className="flex-1" />}
            <Button size="sm" variant="secondary" onClick={() => setView(v.id)}>
              View
            </Button>
            <a className="text-[12.5px] font-medium text-brand-text underline-offset-2 hover:underline" href={`/api/mis/books/${bookId}/export?kind=report&version=${v.id}`}>
              Excel report
            </a>
            {list[i + 1] ? (
              <Button size="sm" variant="quiet" onClick={() => setCompare({ before: list[i + 1].id, after: v.id })}>
                Compare with v{list[i + 1].seq}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {view ? <VersionDialog id={view} onClose={() => setView(null)} /> : null}
      {compare ? <CompareDialog {...compare} onClose={() => setCompare(null)} /> : null}
    </DashSection>
  );
}

function VersionDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const v = useMisVersion(id);
  const snap = v.data?.snapshot;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={v.data ? `v${v.data.seq} as published` : 'Loading'} size="xl">
      {snap ? <DashboardView snapshot={snap} lineName={(lid) => snap.serviceLines.find((l) => l.id === lid)?.name ?? lid} /> : null}
    </Modal>
  );
}

function CompareDialog({ before, after, onClose }: { before: string; after: string; onClose: () => void }) {
  const a = useMisVersion(before);
  const b = useMisVersion(after);
  const diff = a.data && b.data ? compareSnapshots(a.data.snapshot, b.data.snapshot) : null;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={a.data && b.data ? `v${b.data.seq} against v${a.data.seq}` : 'Loading'}>
      {diff ? (
        diff.figures.length || diff.notesAdded.length || diff.notesRemoved.length ? (
          <div className="flex flex-col gap-3 text-[13.5px]">
            {diff.figures.length ? (
              <table className="w-full">
                <thead>
                  <tr className="text-left text-[12px] text-ink-muted">
                    <th className="py-1">Figure</th>
                    <th className="py-1 text-right">Before</th>
                    <th className="py-1 text-right">After</th>
                    <th className="py-1 text-right">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {diff.figures.map((f) => (
                    <tr key={f.label} className="border-t border-line-soft">
                      <td className="py-1">{f.label}</td>
                      <td className="py-1 text-right font-mono">{rupees(f.before)}</td>
                      <td className="py-1 text-right font-mono">{rupees(f.after)}</td>
                      <td className={`py-1 text-right font-mono ${f.change < 0 ? 'text-danger' : 'text-positive'}`}>{rupees(f.change)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {diff.notesAdded.map((t) => (
              <p key={`+${t}`}>Note added: {t}</p>
            ))}
            {diff.notesRemoved.map((t) => (
              <p key={`-${t}`} className="text-ink-muted">
                Note removed: {t}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-[13.5px] text-ink-2">No figure or note changed.</p>
        )
      ) : null}
    </Modal>
  );
}
