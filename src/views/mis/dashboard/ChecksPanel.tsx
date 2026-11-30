'use client';

import { DashSection } from '@/components/dash/DashSection';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { useDraftMonth } from '@/hooks/use-mis';
import type { CheckStatus } from '@/lib/mis/model';

/**
 * The month's data checks (wireframe 1, "CHECKS"). A month can be published only when none fails;
 * the full dashboard around it arrives in milestone 4.
 */

const TONE: Record<CheckStatus, ChipTone> = { ok: 'ok', warn: 'warn', fail: 'bad', noted: 'prog' };
const WORD: Record<CheckStatus, string> = { ok: 'OK', warn: 'Check', fail: 'Fix', noted: 'Noted' };

export function ChecksPanel({ bookId, month }: { bookId: string; month: string }) {
  const draft = useDraftMonth(bookId, month);
  const checks = draft.data?.snapshot.checks ?? [];
  return (
    <DashSection title="Checks" meta={draft.data ? (draft.data.publishable ? 'Ready to publish' : 'Not ready to publish') : undefined} loading={draft.isLoading}>
      <ul className="flex flex-col divide-y divide-line-soft">
        {checks.map((c) => (
          <li key={c.code} className="flex items-start gap-3 py-2">
            <Chip tone={TONE[c.status]}>{WORD[c.status]}</Chip>
            <div className="min-w-0">
              <p className="text-[14px] text-ink">{c.label}</p>
              {c.detail ? <p className="text-[12.5px] text-ink-muted">{c.detail}</p> : null}
              {c.note ? <p className="text-[12.5px] italic text-ink-muted">Note: {c.note}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </DashSection>
  );
}
