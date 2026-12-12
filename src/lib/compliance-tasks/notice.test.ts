import { describe, expect, it } from 'vitest';
import { complianceTaskNotice } from '@/lib/compliance-tasks/notice';

/** Compliance task notices: weight, detail, and never an empty body (BUG-06). */
describe('complianceTaskNotice', () => {
  const task = { name: 'GST return', dueDate: '2026-10-14', periodLabel: null, stage: 'review' };

  it('sends a submit for review with its status change', () => {
    expect(complianceTaskNotice('submitted', task, { from: 'in-progress' })).toEqual({
      title: 'Ready for review: GST return',
      body: 'Due 2026-10-14',
      weight: 'major',
      detail: { phase: 'Compliances', step: 'GST return', dueDate: '2026-10-14', from: 'In progress', to: 'Submitted for review' },
    });
  });

  it('carries the reviewer’s note as the reason of a send-back', () => {
    const notice = complianceTaskNotice('sent_back', task, { note: 'Fix the ITC figures' });
    expect(notice.weight).toBe('major');
    expect(notice.body).toBe('Fix the ITC figures');
    expect(notice.detail).toMatchObject({ from: 'Submitted for review', to: 'Rework required', reason: 'Fix the ITC figures' });
  });

  it('makes an approval and a comment minor, a client upload major', () => {
    expect(complianceTaskNotice('approved', task).weight).toBe('minor');
    expect(complianceTaskNotice('comment', task, { text: 'Done?' })).toMatchObject({ weight: 'minor', body: 'Done?' });
    expect(complianceTaskNotice('client_uploaded', task, { text: 'gstr3b.pdf' })).toMatchObject({ weight: 'major', title: 'File added: GST return', body: 'gstr3b.pdf' });
  });

  it('never leaves the body empty', () => {
    const bare = { name: 'Board minutes', dueDate: null, periodLabel: null };
    expect(complianceTaskNotice('submitted', bare).body).toBe('Ready for review: Board minutes');
    expect(complianceTaskNotice('approved', bare).body).toBe('Closed');
    expect(complianceTaskNotice('created', bare).body).toBe('New task: Board minutes');
  });
});
