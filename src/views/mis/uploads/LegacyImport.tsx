'use client';

import { useRef } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { useMisActions } from '@/hooks/use-mis';
import { toastError, toastSuccess } from '@/lib/toast-errors';

/**
 * Set-up from the client's existing MIS workbook. Shown to the manager while the book has no
 * report heads: the workbook's mapping sheet gives the service lines, report heads and ledger
 * mapping, so the first trial balance maps itself.
 */
export function LegacyImport({ bookId, month }: { bookId: string; month: string }) {
  const actions = useMisActions(bookId, month);
  const input = useRef<HTMLInputElement>(null);
  return (
    <DashSection
      title="Set up from the client's existing MIS workbook"
      right={
        <Button size="sm" variant="secondary" disabled={actions.importLegacy.isPending} onClick={() => input.current?.click()}>
          Choose workbook
        </Button>
      }
    >
      <p className="text-[13px] text-ink-2">Upload the workbook the team uses today. Its mapping sheet gives the service lines, report heads and ledger mapping, so the first trial balance maps itself.</p>
      <input
        ref={input}
        type="file"
        accept=".xlsx"
        className="hidden"
        aria-label="Choose the MIS workbook"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          actions.importLegacy.mutate(f, {
            onSuccess: (r) => toastSuccess('Set-up imported', `${r.serviceLines} service lines, ${r.heads} report heads, ${r.ledgers} ledgers`),
            onError: (err) => toastError('Could not import the set-up', err.message),
          });
        }}
      />
    </DashSection>
  );
}
