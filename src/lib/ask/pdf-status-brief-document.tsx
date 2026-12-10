import type { BriefBlock } from '@/lib/doc-kit/pdf';
import { BriefDoc } from '@/lib/doc-kit/pdf';
import { BRIEF_DISCLAIMER } from './pdf-brief-types';
import type { StatusBrief } from './status-brief';

/** C4 monthly status brief, on the SBC document kit. */
export function statusBriefBlocks(brief: StatusBrief): BriefBlock[] {
  return [
    { type: 'heading', text: 'Progress by phase' },
    {
      type: 'table',
      columns: [
        { key: 'phase', label: 'Phase', width: 3 },
        { key: 'done', label: 'Done', kind: 'number' },
        { key: 'total', label: 'Steps', kind: 'number' },
        { key: 'share', label: 'Progress', kind: 'pct' },
      ],
      rows: brief.phases.map((p) => ({ phase: p.label, done: p.done, total: p.total, share: p.total ? p.done / p.total : 0 })),
    },
    { type: 'heading', text: 'Done this month' },
    brief.doneThisMonth.length === 0 ? { type: 'paragraph', text: 'No steps were completed this month.' } : { type: 'bullets', items: brief.doneThisMonth },
    { type: 'heading', text: 'What is next' },
    { type: 'paragraph', text: brief.next ? `${brief.next.title} — with ${brief.next.withWhom}.` : 'Every checklist step is complete.' },
    { type: 'heading', text: 'Upcoming compliances' },
    brief.upcoming.length === 0
      ? { type: 'paragraph', text: 'Nothing is due in the next 30 days.' }
      : { type: 'table', columns: [{ key: 'name', label: 'Compliance', width: 3 }, { key: 'due', label: 'Due date', kind: 'date' }], rows: brief.upcoming.map((u) => ({ name: u.name, due: u.dueDate })) },
    { type: 'paragraph', text: BRIEF_DISCLAIMER },
  ];
}

export function StatusBriefDocument({ brief, date }: { brief: StatusBrief; date: string }) {
  return <BriefDoc meta={{ title: 'Status brief', client: brief.companyName, period: { label: brief.monthLabel, lines: [`Prepared on ${date}`] } }} blocks={statusBriefBlocks(brief)} />;
}
