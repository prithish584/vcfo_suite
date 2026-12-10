'use client';

import type { ReactNode } from 'react';
import { FileSpreadsheet, FileText, Table2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { ReportFormat } from '@/lib/compliance/filing-report/filing-report';

const ITEMS: Array<{ format: ReportFormat; label: string; hint: string; Icon: typeof FileText }> = [
  { format: 'xlsx', label: 'Excel report', hint: 'Filings and a summary', Icon: FileSpreadsheet },
  { format: 'pdf', label: 'PDF report', hint: 'Filing Status Report', Icon: FileText },
  { format: 'csv', label: 'CSV (raw data)', hint: 'Plain rows for other tools', Icon: Table2 },
];

/**
 * The Export menu of the Filings pages (staff page head, staff bulk bar, client portal): Excel report,
 * PDF report, CSV (raw data). The caller gives the trigger button and what to do with the pick.
 */
export function FilingsExportMenu({ children, onPick, align = 'end' }: { children: ReactNode; onPick: (format: ReportFormat) => void; align?: 'start' | 'end' }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-[220px]">
        {ITEMS.map(({ format, label, hint, Icon }) => (
          <DropdownMenuItem key={format} onSelect={() => onPick(format)} className="flex items-start gap-2.5">
            <Icon className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
            <span>
              {label}
              <span className="block text-[12px] text-ink-muted">{hint}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
