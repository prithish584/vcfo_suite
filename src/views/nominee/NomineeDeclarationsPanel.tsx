'use client';

import { FileDown } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * INCORPORATION › POST-8 (Nominee shareholder): staff only. MGT-4 and MGT-5 are offline forms
 * signed and attached to MGT-6, so this panel gives their Word drafts; MGT-6 itself is the MCA
 * e-form below, with its SRN and the filed acknowledgement.
 */
export function NomineeDeclarationsPanel({ engagementId }: { engagementId: string }) {
  const href = (form: 'mgt-4' | 'mgt-5') =>
    `/api/engagements/${encodeURIComponent(engagementId)}/nominee-declarations?form=${form}`;
  return (
    <section
      aria-label="MGT-4 and MGT-5 drafts"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface px-4 py-3"
    >
      <div className="min-w-0 text-[14px]">
        <p className="m-0 font-medium">MGT-4 and MGT-5 drafts</p>
        <p className="m-0 text-[13px] text-ink-muted">
          Offline forms. Get them signed and attach them to MGT-6 on the MCA portal.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" asChild>
          <a href={href('mgt-4')} download>
            <FileDown className="h-4 w-4" aria-hidden /> MGT-4 draft
          </a>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <a href={href('mgt-5')} download>
            <FileDown className="h-4 w-4" aria-hidden /> MGT-5 draft
          </a>
        </Button>
      </div>
    </section>
  );
}
