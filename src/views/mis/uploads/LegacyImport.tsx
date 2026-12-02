'use client';

import { useRef } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { useLegacyImport } from './use-legacy-import';

/**
 * Set-up from the client's existing MIS workbook. Shown to the manager while the book has no
 * report heads: the workbook's mapping sheet gives the service lines, report heads and ledger
 * mapping, so the first trial balance maps itself. The Upload data panel offers the same import as
 * its first row (`useLegacyImport`).
 */
export function LegacyImport({ bookId, month }: { bookId: string; month: string }) {
  const legacy = useLegacyImport(bookId, month);
  const input = useRef<HTMLInputElement>(null);
  return (
    <DashSection
      title="Set up from the client's existing MIS workbook"
      right={
        <Button size="sm" variant="secondary" disabled={legacy.pending} onClick={() => input.current?.click()}>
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
          if (f) legacy.run(f);
        }}
      />
    </DashSection>
  );
}
